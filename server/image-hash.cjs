'use strict';

// Small image toolkit for profile fingerprints: decode an avatar (PNG, GIF
// first frame, JPEG through the vendored jpeg-js decoder), reduce it to
// grayscale, compute 64-bit perceptual hashes (dHash and aHash) and encode a
// small RGB thumbnail as PNG. Pure JavaScript plus node:zlib; nothing is
// written to disk. WebP, SVG, AVIF, interlaced PNG and anything malformed
// return null (no hash: the avatar signal stays unknown, never negative).

const zlib = require('node:zlib');
const jpegDecode = require('./vendor/jpeg-js-decoder.cjs');

// Decoding is synchronous on the server's event loop, so the pixel budget is
// kept to what an avatar or a social preview image needs (2.5 MP, e.g.
// 1580 x 1580 or 2048 x 1220); a larger image is not decoded (unknown).
const LIMITS = Object.freeze({ maxPixels: 2500 * 1000, maxSide: 4096, jpegMemoryMB: 64 });

function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.slice(0, 4).toString('latin1') === 'GIF8') return 'gif';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  const head = buf.slice(0, 256).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg';
  return null;
}

const sizeOk = (w, h) => w > 0 && h > 0 && w <= LIMITS.maxSide && h <= LIMITS.maxSide && w * h <= LIMITS.maxPixels;

// ---- PNG (non-interlaced, every bit depth and colour type) ----
function decodePng(buf) {
  let pos = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.slice(pos + 4, pos + 8).toString('latin1');
    const data = buf.slice(pos + 8, pos + 8 + len);
    if (data.length < len) return null;
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (!sizeOk(w, h) || interlace !== 0 || !idat.length) return null;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!channels || ![1, 2, 4, 8, 16].includes(depth)) return null;
  const bpp = Math.max(1, (channels * depth) >> 3), stride = Math.ceil((w * channels * depth) / 8);
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * h + 1024 }); } catch { return null; }
  if (raw.length < (stride + 1) * h) return null;
  const out = Buffer.alloc(w * h * 4), cur = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    raw.copy(cur, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = cur[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (f !== 0) return null;
      cur[i] = v & 255;
    }
    const sample = (idx) => { // idx-th sample in the row, scaled to 0..255
      if (depth === 8) return cur[idx];
      if (depth === 16) return cur[idx * 2];
      const per = 8 / depth, byte = cur[Math.floor(idx / per)], shift = 8 - depth * (idx % per + 1);
      const v = (byte >> shift) & ((1 << depth) - 1);
      return ctype === 3 ? v : Math.round((v * 255) / ((1 << depth) - 1));
    };
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      let r, g, bl, al = 255;
      if (ctype === 0) { r = g = bl = sample(x); if (trns && trns.length >= 2 && depth <= 8 && sample(x) === Math.round((trns.readUInt16BE(0) * 255) / ((1 << depth) - 1))) al = 0; }
      else if (ctype === 2) { r = sample(x * 3); g = sample(x * 3 + 1); bl = sample(x * 3 + 2); }
      else if (ctype === 3) { const i = sample(x); if (!palette || i * 3 + 2 >= palette.length) return null; r = palette[i * 3]; g = palette[i * 3 + 1]; bl = palette[i * 3 + 2]; if (trns && i < trns.length) al = trns[i]; }
      else if (ctype === 4) { r = g = bl = sample(x * 2); al = sample(x * 2 + 1); }
      else { r = sample(x * 4); g = sample(x * 4 + 1); bl = sample(x * 4 + 2); al = sample(x * 4 + 3); }
      out[o] = r; out[o + 1] = g; out[o + 2] = bl; out[o + 3] = al;
    }
    cur.copy(prev);
  }
  return { width: w, height: h, data: out };
}

// ---- GIF (first image, LZW) ----
function decodeGif(buf) {
  const w = buf.readUInt16LE(6), h = buf.readUInt16LE(8), flags = buf[10];
  if (!sizeOk(w, h)) return null;
  let pos = 13, global = null, transparent = -1;
  if (flags & 0x80) { const n = 3 * (1 << ((flags & 7) + 1)); global = buf.slice(pos, pos + n); pos += n; }
  while (pos < buf.length) {
    const b = buf[pos++];
    if (b === 0x21) { // extension
      const label = buf[pos++];
      if (label === 0xf9 && buf[pos] >= 4 && (buf[pos + 1] & 1)) transparent = buf[pos + 4];
      while (pos < buf.length && buf[pos] !== 0) pos += buf[pos] + 1;
      pos++;
    } else if (b === 0x2c) {
      const ix = buf.readUInt16LE(pos), iy = buf.readUInt16LE(pos + 2), iw = buf.readUInt16LE(pos + 4), ih = buf.readUInt16LE(pos + 6), f = buf[pos + 8];
      pos += 9;
      // The frame's own size is checked too: a tiny file must not declare a
      // 65535 x 65535 frame and make the decoder allocate and loop over it.
      if (!sizeOk(iw, ih)) return null;
      let table = global;
      if (f & 0x80) { const n = 3 * (1 << ((f & 7) + 1)); table = buf.slice(pos, pos + n); pos += n; }
      if (!table) return null;
      const minCode = buf[pos++];
      if (minCode < 2 || minCode > 8) return null;
      const chunks = [];
      while (pos < buf.length && buf[pos] !== 0) { chunks.push(buf.slice(pos + 1, pos + 1 + buf[pos])); pos += buf[pos] + 1; }
      const indices = lzw(Buffer.concat(chunks), minCode, iw * ih);
      if (!indices) return null;
      // Interlaced frames store rows in four passes; map stored row -> image row.
      const rowOf = [];
      if (f & 0x40) { for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let r = start; r < ih; r += step) rowOf.push(r); }
      else for (let r = 0; r < ih; r++) rowOf.push(r);
      const out = Buffer.alloc(w * h * 4, 255);
      for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
        const px = ix + x, py = iy + rowOf[y];
        if (px >= w || py >= h) continue;
        const i = indices[y * iw + x], o = (py * w + px) * 4;
        if (i === transparent || i * 3 + 2 >= table.length) { out[o + 3] = 0; continue; }
        out[o] = table[i * 3]; out[o + 1] = table[i * 3 + 1]; out[o + 2] = table[i * 3 + 2];
      }
      return { width: w, height: h, data: out };
    } else if (b === 0x3b) break;
    else return null;
  }
  return null;
}
// GIF LZW with flat prefix/suffix tables: memory and time are bounded by
// the 4096-entry dictionary and the output count, whatever the input.
function lzw(data, minCode, count) {
  const clear = 1 << minCode, eoi = clear + 1, out = new Uint8Array(count);
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), len = new Uint16Array(4096);
  for (let k = 0; k < clear; k++) { prefix[k] = -1; suffix[k] = k; first[k] = k; len[k] = 1; }
  let size = minCode + 1, next = eoi + 1, prev = -1, n = 0, bits = 0, acc = 0, i = 0;
  while (n < count) {
    while (bits < size) { if (i >= data.length) return n ? out : null; acc |= data[i++] << bits; bits += 8; }
    const code = acc & ((1 << size) - 1); acc >>>= size; bits -= size;
    if (code === clear) { size = minCode + 1; next = eoi + 1; prev = -1; continue; }
    if (code === eoi) break;
    let entry;
    if (code < next && (code < clear || code > eoi)) entry = code;
    else if (code === next && prev >= 0) entry = -1; // KwKwK: prev + first(prev)
    else return null;
    if (prev >= 0 && next < 4096) {
      const fc = entry === -1 ? first[prev] : first[entry];
      prefix[next] = prev; suffix[next] = fc; first[next] = first[prev]; len[next] = len[prev] + 1;
      if (entry === -1) entry = next;
      next++;
      if (next === 1 << size && size < 12) size++;
    } else if (entry === -1) return null;
    // Write the entry backwards from its last byte.
    const l = len[entry], end = n + l;
    for (let c = entry, pos = end - 1; c >= 0; c = prefix[c], pos--) if (pos < count) out[pos] = suffix[c];
    n = Math.min(count, end);
    prev = entry;
  }
  return out;
}

function decodeJpeg(buf) {
  try {
    const img = jpegDecode(buf, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: LIMITS.maxPixels / 1e6, maxMemoryUsageInMB: LIMITS.jpegMemoryMB });
    return sizeOk(img.width, img.height) ? { width: img.width, height: img.height, data: img.data } : null;
  } catch { return null; }
}

// Decoded RGBA ({width, height, data}) or null.
function decode(buf) {
  const kind = sniff(buf);
  try {
    if (kind === 'png') return decodePng(buf);
    if (kind === 'gif') return decodeGif(buf);
    if (kind === 'jpeg') return decodeJpeg(buf);
  } catch { return null; }
  return null;
}

// Area-average resample of RGBA (alpha composited over white) to tw x th.
// Returns { gray: Float64Array, rgb: Uint8Array }.
function resample(img, tw, th) {
  const { width: w, height: h, data } = img;
  const gray = new Float64Array(tw * th), rgb = new Uint8Array(tw * th * 3);
  for (let ty = 0; ty < th; ty++) {
    const y0 = (ty * h) / th, y1 = ((ty + 1) * h) / th;
    for (let tx = 0; tx < tw; tx++) {
      const x0 = (tx * w) / tw, x1 = ((tx + 1) * w) / tw;
      let r = 0, g = 0, b = 0, wsum = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const wx = Math.min(x + 1, x1) - Math.max(x, x0), wt = wx * wy;
          if (wt <= 0) continue;
          const o = (y * w + x) * 4, a = data[o + 3] / 255;
          r += (data[o] * a + 255 * (1 - a)) * wt; g += (data[o + 1] * a + 255 * (1 - a)) * wt; b += (data[o + 2] * a + 255 * (1 - a)) * wt; wsum += wt;
        }
      }
      const i = ty * tw + tx;
      r /= wsum || 1; g /= wsum || 1; b /= wsum || 1;
      rgb[i * 3] = Math.round(r); rgb[i * 3 + 1] = Math.round(g); rgb[i * 3 + 2] = Math.round(b);
      gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }
  return { gray, rgb };
}

const toHex = (bits) => { let s = ''; for (let i = 0; i < 64; i += 4) s += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16); return s; };

// 64-bit difference hash: 9x8 grayscale, each bit = left pixel brighter than
// right by more than DHASH_TOLERANCE grey levels, so flat areas hash as 0
// instead of flipping on resampling noise between sizes and formats.
const DHASH_TOLERANCE = 2;
function dHash(img) {
  const { gray } = resample(img, 9, 8), bits = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(gray[y * 9 + x] - gray[y * 9 + x + 1] > DHASH_TOLERANCE ? 1 : 0);
  return toHex(bits);
}
// 64-bit average hash: 8x8 grayscale against its mean. Also returns the
// standard deviation, used to spot blank or single-colour placeholders.
function aHash(img) {
  const { gray } = resample(img, 8, 8);
  const mean = gray.reduce((a, b) => a + b, 0) / 64;
  const sd = Math.sqrt(gray.reduce((a, b) => a + (b - mean) ** 2, 0) / 64);
  return { hash: toHex([...gray].map((v) => (v > mean ? 1 : 0))), sd };
}

const POP = Array.from({ length: 16 }, (_, i) => (i & 1) + ((i >> 1) & 1) + ((i >> 2) & 1) + ((i >> 3) & 1));
function hamming(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !/^[0-9a-f]+$/.test(a + b)) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  return d;
}

// ---- PNG encoder for thumbnails (RGB, 8-bit, filter 0) ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(width, height, rgba, channels = 4) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : 2;
  const rows = Buffer.alloc((width * channels + 1) * height);
  for (let y = 0; y < height; y++) { rows[y * (width * channels + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * width * channels, width * channels).copy(rows, y * (width * channels + 1) + 1); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// A square thumbnail (center crop) as a data: URI, re-encoded here so no
// third-party bytes, markup or metadata reach the page.
function thumbnail(img, side = 48) {
  const s = Math.min(img.width, img.height), ox = Math.floor((img.width - s) / 2), oy = Math.floor((img.height - s) / 2);
  const crop = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) Buffer.from(img.data.buffer, img.data.byteOffset + ((oy + y) * img.width + ox) * 4, s * 4).copy(crop, y * s * 4);
  const { rgb } = resample({ width: s, height: s, data: crop }, side, side);
  return 'data:image/png;base64,' + encodePng(side, side, rgb, 3).toString('base64');
}

// Everything the fingerprint needs from one image buffer, or null.
function fingerprintImage(buf) {
  const format = sniff(buf);
  const img = decode(buf);
  if (!img) return { format, decoded: false };
  const a = aHash(img);
  const dh = dHash(img);
  // Very few gradient bits (a plain logo, a mostly flat image): the hash is
  // too generic to tell two images apart, so it is never used for a match.
  const lowDetail = hamming(dh, '0000000000000000') < 6;
  return { format, decoded: true, width: img.width, height: img.height, dhash: dh, ahash: a.hash, flat: a.sd < 4, lowDetail, thumb: thumbnail(img) };
}

module.exports = { LIMITS, sniff, decode, decodePng, decodeGif, decodeJpeg, dHash, aHash, hamming, encodePng, thumbnail, fingerprintImage, crc32 };
