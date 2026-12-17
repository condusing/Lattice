// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.imageField = function imageField(exifrData, toolData, exifNames, toolNames) {
    for (const name of exifNames) {
      const v = exifrData?.[name];
      if (v !== undefined && v !== null && v !== "")
        return { value: v, source: "exifr: " + name };
    }
    for (const name of toolNames) {
      const v = toolData?.[name];
      if (v !== undefined && v !== null && v !== "")
        return { value: v, source: "ExifTool: " + name };
    }
    return { value: null, source: "Not present in extracted metadata" };
  };

  // ── Local image helpers ────────────────────────────────────────────
  // Perceptual hashes from a 32×32 luma grid (row-major, 0–255). aHash is an
  // 8×8 mean threshold; dHash compares horizontal neighbours on a 9×8 grid.
  // Both are similarity fingerprints for manual comparison, never identity.
  __lattice_env.imagePerceptualHashes = function imagePerceptualHashes(gray, size = 32) {
    if (!gray || gray.length < size * size) return null;
    const area = (x0, y0, x1, y1) => {
      let sum = 0, n = 0;
      for (let y = Math.floor(y0); y < Math.max(Math.floor(y0) + 1, Math.ceil(y1)); y++)
        for (let x = Math.floor(x0); x < Math.max(Math.floor(x0) + 1, Math.ceil(x1)); x++) { sum += gray[Math.min(size - 1, y) * size + Math.min(size - 1, x)]; n++; }
      return sum / n;
    };
    const grid = (w, h) => {
      const out = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(area(x * size / w, y * size / h, (x + 1) * size / w, (y + 1) * size / h));
      return out;
    };
    const toHex = (bits) => {
      let hex = "";
      for (let i = 0; i < bits.length; i += 4) hex += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16);
      return hex;
    };
    // A small tolerance keeps flat regions from flipping bits on floating-
    // point noise (a uniform image hashes to all zeros, not a pattern).
    const eps = 0.5;
    const a = grid(8, 8), mean = a.reduce((s, v) => s + v, 0) / a.length;
    const d = grid(9, 8), dBits = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) dBits.push(d[y * 9 + x] > d[y * 9 + x + 1] + eps ? 1 : 0);
    return { aHash: toHex(a.map((v) => (v > mean + eps ? 1 : 0))), dHash: toHex(dBits) };
  };

  __lattice_env.imageHashDistance = function imageHashDistance(a, b) {
    a = String(a || ""); b = String(b || "");
    if (!/^[0-9a-f]+$/i.test(a) || a.length !== b.length || !/^[0-9a-f]+$/i.test(b)) return null;
    let n = 0;
    for (let i = 0; i < a.length; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { n += x & 1; x >>= 1; } }
    return n;
  };

  // "2024:05:01 14:03:22" + "+02:00" → "2024-05-01T14:03:22+02:00".
  __lattice_env.exifDateIso = function exifDateIso(value, offset) {
    const m = String(value || "").match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    const off = String(offset || "").trim();
    const zone = /^[+-]\d{2}:\d{2}$/.test(off) ? off : /^Z$/i.test(off) ? "Z" : "";
    return m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4] + ":" + m[5] + ":" + (m[6] || "00") + zone;
  };

  // GPSDateStamp ("2024:05:01") + GPSTimeStamp ([12, 3, 22.5] or "12:03:22")
  // are UTC by definition in the EXIF spec.
  __lattice_env.exifGpsUtc = function exifGpsUtc(dateStamp, timeStamp) {
    const d = String(dateStamp || "").match(/^(\d{4})[:-](\d{2})[:-](\d{2})$/);
    if (!d) return null;
    let parts = Array.isArray(timeStamp) ? timeStamp.map(Number) : String(timeStamp || "").split(":").map(Number);
    if (parts.length < 2 || parts.some((x) => !Number.isFinite(x))) return null;
    const [h, mi, s = 0] = parts;
    if (h > 23 || mi > 59 || s >= 61) return null;
    const p = (x) => String(Math.floor(x)).padStart(2, "0");
    return d[1] + "-" + d[2] + "-" + d[3] + "T" + p(h) + ":" + p(mi) + ":" + p(s) + "Z";
  };

  // XMP-MM History entries (stEvt:action/when/softwareAgent) in whichever
  // shape the parser returned them.
  __lattice_env.imageEditHistory = function imageEditHistory(meta) {
    const found = [], seenEvents = new Set();
    const visit = (v, depth) => {
      if (!v || depth > 4 || found.length >= 20) return;
      if (Array.isArray(v)) { v.forEach((x) => visit(x, depth + 1)); return; }
      if (typeof v !== "object") return;
      const action = v.action ?? v["stEvt:action"], when = v.when ?? v["stEvt:when"], agent = v.softwareAgent ?? v["stEvt:softwareAgent"];
      if (action || agent) {
        const key = [action, when, agent].map((x) => String(x ?? "")).join("|");
        if (seenEvents.has(key)) return;
        seenEvents.add(key);
        found.push({ action: action ? String(action).slice(0, 60) : null, when: when ? String(when).slice(0, 40) : null, softwareAgent: agent ? String(agent).slice(0, 120) : null, changed: v.changed ? String(v.changed).slice(0, 80) : null });
        return;
      }
      for (const [k, x] of Object.entries(v)) if (/^(?:history|li|seq|bag|rdf:li|rdf:seq|xmpMM:History)$/i.test(k) || depth > 0) visit(x, depth + 1);
    };
    if (meta && typeof meta === "object") {
      visit(meta.History ?? meta.history, 0);
      for (const sec of Object.values(meta.sections || {})) if (sec && typeof sec === "object") visit(sec.History ?? sec.history, 0);
    }
    return found;
  };

  __lattice_env.EDITING_SOFTWARE_RE = /photoshop|lightroom|gimp|snapseed|picsart|affinity|pixelmator|capture one|darktable|canva|facetune|luminar|paint\.net|krita|vsco|meitu|faceapp|remini/i;

  __lattice_env.localExifTool = async function localExifTool(ctx, bytes) {
    const rec = {
      name: "ExifTool (local optional)",
      status: "pending",
      requestedAt: __lattice_env.stamp(),
      data: null,
    };
    ctx.sources.push(rec);
    if (ctx.options.localOnly) {
      rec.status = "not_checked";
      rec.message = "Skipped in Local-only mode; no outbound request was made.";
      rec.completedAt = __lattice_env.stamp();
      return null;
    }
    if (!__lattice_env.isLocalPage || !window.OSINTv6.corsConfig.enabled) {
      rec.status = "not_configured";
      rec.message =
        "Start the local server and install ExifTool to use this option.";
      return null;
    }
    const ctrl = new AbortController(),
      timer = setTimeout(() => ctrl.abort(), 19000),
      cancel = () => ctrl.abort();
    ctx.signal?.addEventListener("abort", cancel, { once: true });
    try {
      const r = await fetch("/exiftool", {
        method: "POST",
        signal: ctrl.signal,
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/octet-stream",
        },
        body: bytes,
      });
      rec.httpStatus = r.status;
      const d = await r.json();
      if (!r.ok) {
        rec.status = r.status === 429 ? "rate_limited" : "unavailable";
        rec.message = d.error || "ExifTool unavailable";
        return null;
      }
      if (
        !d.metadata ||
        typeof d.metadata !== "object" ||
        Array.isArray(d.metadata)
      )
        throw Error("Invalid ExifTool response");
      rec.data = __lattice_env.scrub(d.metadata);
      rec.status = "ok";
      rec.message =
        "Read by installed ExifTool on the local server; image not uploaded to a public service.";
      return rec.data;
    } catch (e) {
      rec.status = ctx.signal?.aborted ? "cancelled" : "unavailable";
      rec.message =
        e.name === "AbortError"
          ? "ExifTool timed out or was cancelled."
          : e.message;
      return null;
    } finally {
      clearTimeout(timer);
      ctx.signal?.removeEventListener("abort", cancel);
      rec.completedAt = __lattice_env.stamp();
    }
  };

  __lattice_env.image = async function image(ctx) {
    const f = ctx.query;
    if (!(f instanceof File)) throw Error("Choose an image file.");
    if (f.size > 25 * 1024 * 1024) throw Error("Image limit is 25 MiB.");
    if (!f.type.startsWith("image/"))
      throw Error("Choose a supported image file.");
    ctx.query = f.name;
    let dimensions = null, perceptual = null;
    try {
      if (typeof createImageBitmap === "function") {
        const bitmap = await createImageBitmap(f);
        dimensions = { width: bitmap.width, height: bitmap.height };
        // Perceptual hash, computed on this device from a 32×32 grayscale
        // render (EXIF orientation applied by the browser decoder).
        try {
          const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(32, 32) : Object.assign(document.createElement("canvas"), { width: 32, height: 32 });
          const g = canvas.getContext("2d", { willReadFrequently: true });
          g.imageSmoothingEnabled = true;
          g.imageSmoothingQuality = "high";
          g.drawImage(bitmap, 0, 0, 32, 32);
          const px = g.getImageData(0, 0, 32, 32).data, gray = new Array(1024);
          for (let i = 0; i < 1024; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
          perceptual = __lattice_env.imagePerceptualHashes(gray, 32);
        } catch (_) { perceptual = null; }
        bitmap.close();
      }
    } catch (_) {}
    const bytes = await f.arrayBuffer();
    const hex = (buffer) =>
      buffer
        ? Array.from(new Uint8Array(buffer), (b) =>
            b.toString(16).padStart(2, "0"),
          ).join("")
        : null;
    let digest = null,
      sha1 = null;
    try {
      if (!globalThis.crypto?.subtle) throw Error("Web Crypto unavailable");
      [digest, sha1] = await Promise.all([
        crypto.subtle.digest("SHA-256", bytes),
        crypto.subtle.digest("SHA-1", bytes),
      ]);
    } catch (_) {
      ctx.notes.push(
        "Hashing was unavailable in this browser context; local metadata extraction was still attempted.",
      );
    }
    ctx.local = {
      name: f.name,
      sizeBytes: f.size,
      mime: f.type,
      dimensions,
      sha256: hex(digest),
      sha1ForExactMatch: hex(sha1),
      perceptualHash: perceptual
        ? { ...perceptual, algorithm: "aHash 8×8 mean and dHash 9×8 gradient over a 32×32 grayscale render", note: "Computed locally for near-duplicate comparison (Hamming distance ≤ 10 of 64 bits suggests a visually similar image). It is never sent anywhere and does not identify a person or prove provenance." }
        : { aHash: null, dHash: null, note: "Not computed: this browser could not decode the image to a canvas." },
    };
    const rec = {
      name: "Local EXIF parser (exifr)",
      status: "pending",
      requestedAt: __lattice_env.stamp(),
      data: null,
    };
    ctx.sources.push(rec);
    try {
      if (!window.exifr) throw Error("Bundled EXIF parser unavailable");
      const options = {
        gps: true,
        exif: true,
        iptc: true,
        xmp: true,
        tiff: true,
        reviveValues: false,
        multiSegment: true,
      };
      const result = await exifr.parse(f, options);
      const grouped = await exifr.parse(f, { ...options, mergeOutput: false });
      rec.data = result ? __lattice_env.scrub({ ...result, sections: grouped || {} }) : null;
      rec.status = result ? "ok" : "empty";
      rec.message = result
        ? "Extracted locally. Dates are shown as stored; a timezone is not assumed."
        : "No supported metadata was returned. This does not establish authenticity or absence of editing.";
    } catch (e) {
      rec.status = "unavailable";
      rec.message = e.message;
    }
    rec.completedAt = __lattice_env.stamp();
    const extra = ctx.options.useExiftool
        ? await __lattice_env.localExifTool(ctx, bytes)
        : null,
      meta = rec.data || {};
    const pick = (a, b) => __lattice_env.imageField(meta, extra, a, b);
    const summary = {
      dateTaken: pick(
        ["DateTimeOriginal"],
        ["ExifIFD:DateTimeOriginal", "XMP-exif:DateTimeOriginal"],
      ),
      digitizedDate: pick(
        ["CreateDate"],
        ["ExifIFD:CreateDate", "XMP-xmp:CreateDate"],
      ),
      modifiedDate: pick(
        ["ModifyDate"],
        ["IFD0:ModifyDate", "XMP-xmp:ModifyDate"],
      ),
      captureTimeOffset: pick(
        ["OffsetTimeOriginal"],
        ["ExifIFD:OffsetTimeOriginal"],
      ),
      orientation: pick(["Orientation"], ["IFD0:Orientation"]),
      imageDescription: pick(
        ["ImageDescription", "Description"],
        ["IFD0:ImageDescription", "XMP-dc:Description"],
      ),
      cameraMake: pick(["Make"], ["IFD0:Make", "XMP-tiff:Make"]),
      cameraModel: pick(["Model"], ["IFD0:Model", "XMP-tiff:Model"]),
      lensModel: pick(["LensModel"], ["ExifIFD:LensModel", "XMP-aux:Lens"]),
      software: pick(
        ["Software", "CreatorTool"],
        ["IFD0:Software", "XMP-xmp:CreatorTool"],
      ),
      exposureTime: pick(["ExposureTime"], ["ExifIFD:ExposureTime"]),
      apertureFNumber: pick(["FNumber"], ["ExifIFD:FNumber"]),
      iso: pick(["ISO", "PhotographicSensitivity"], ["ExifIFD:ISO"]),
      latitude: { value: null, source: "Not present in extracted metadata" },
      longitude: { value: null, source: "Not present in extracted metadata" },
      gpsAltitudeMeters: {
        value: null,
        source: "Not present in extracted metadata",
      },
      caveat:
        "Metadata is self-reported and can be stripped or edited. Date and coordinates do not establish authenticity, current location, or identity.",
    };
    const validGPS = (a, b) =>
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a) <= 90 &&
      Math.abs(b) <= 180;
    let lat = meta.latitude,
      lon = meta.longitude,
      gpsSource = "exifr: GPS";
    const toolLat = extra?.["Composite:GPSLatitude"],
      toolLon = extra?.["Composite:GPSLongitude"];
    if (validGPS(lat, lon) && validGPS(toolLat, toolLon)) {
      summary.gpsComparison =
        Math.abs(lat - toolLat) < 0.000001 && Math.abs(lon - toolLon) < 0.000001
          ? "exifr and ExifTool agree within 0.000001 degrees"
          : "Sources disagree; inspect raw metadata, do not average";
      if (summary.gpsComparison.startsWith("Sources disagree"))
        summary.alternateExifToolCoordinates = {
          latitude: toolLat,
          longitude: toolLon,
        };
    }
    if (
      meta.DateTimeOriginal &&
      extra?.["ExifIFD:DateTimeOriginal"] &&
      String(meta.DateTimeOriginal) !==
        String(extra["ExifIFD:DateTimeOriginal"])
    )
      summary.dateComparison =
        "exifr and ExifTool report different capture dates; inspect raw metadata.";
    if (!validGPS(lat, lon)) {
      lat = toolLat;
      lon = toolLon;
      gpsSource = "ExifTool: Composite GPS";
    }
    if (validGPS(lat, lon)) {
      summary.latitude = { value: lat, source: gpsSource };
      summary.longitude = { value: lon, source: gpsSource };
      __lattice_env.link(
        ctx,
        "Open embedded coordinates in OpenStreetMap",
        "https://www.openstreetmap.org/?mlat=" +
          lat +
          "&mlon=" +
          lon +
          "#map=14/" +
          lat +
          "/" +
          lon,
      );
      __lattice_env.link(
        ctx,
        "Open embedded coordinates in Google Maps",
        "https://www.google.com/maps/search/?api=1&query=" +
          encodeURIComponent(lat + "," + lon),
      );
    }
    const altitude = meta.GPSAltitude,
      ref =
        typeof meta.GPSAltitudeRef === "number"
          ? meta.GPSAltitudeRef
          : meta.GPSAltitudeRef?.[0];
    if (Number.isFinite(altitude) && (ref === 0 || ref === 1))
      summary.gpsAltitudeMeters = {
        value: ref === 1 ? -altitude : altitude,
        source: "exifr: GPSAltitude and GPSAltitudeRef",
      };
    else if (Number.isFinite(extra?.["Composite:GPSAltitude"]))
      summary.gpsAltitudeMeters = {
        value: extra["Composite:GPSAltitude"],
        source: "ExifTool: Composite GPSAltitude",
      };
    // ── Extended metadata (each field keeps its {value, source} shape) ──
    const sections = meta.sections && typeof meta.sections === "object" ? meta.sections : {};
    const deepPick = (names, toolNames = []) => {
      const direct = pick(names, toolNames);
      if (direct.value !== null) return direct;
      for (const [secName, sec] of Object.entries(sections)) {
        if (!sec || typeof sec !== "object") continue;
        for (const n of names) {
          const k = Object.keys(sec).find((x) => x.toLowerCase() === n.toLowerCase());
          const v = k ? sec[k] : undefined;
          if (v !== undefined && v !== null && v !== "") return { value: v, source: "exifr " + secName + ": " + k };
        }
      }
      return direct;
    };
    const absent = (why) => ({ value: null, source: why || "Not present in extracted metadata" });
    const textValue = (f) => (f.value === null ? f : { value: Array.isArray(f.value) ? f.value.map(String).join(", ").slice(0, 300) : typeof f.value === "object" ? JSON.stringify(f.value).slice(0, 300) : String(f.value).slice(0, 300), source: f.source });
    // GPS direction, speed, positioning error and the UTC GPS clock.
    const dir = deepPick(["GPSImgDirection"], ["GPS:GPSImgDirection", "Composite:GPSImgDirection"]);
    const dirRef = deepPick(["GPSImgDirectionRef"], ["GPS:GPSImgDirectionRef"]);
    summary.gpsImageDirectionDegrees = Number.isFinite(Number(dir.value)) && dir.value !== null
      ? { value: Math.round(Number(dir.value) * 100) / 100, source: dir.source + (dirRef.value ? " (reference " + (String(dirRef.value).startsWith("M") ? "magnetic north" : "true north") + ")" : " (reference not recorded)") }
      : absent();
    const speed = deepPick(["GPSSpeed"], ["GPS:GPSSpeed"]), speedRef = deepPick(["GPSSpeedRef"], ["GPS:GPSSpeedRef"]);
    summary.gpsSpeed = Number.isFinite(Number(speed.value)) && speed.value !== null
      ? { value: Number(speed.value) + " " + ({ K: "km/h", M: "mph", N: "knots" }[String(speedRef.value || "K")[0]] || "km/h"), source: speed.source }
      : absent();
    const hpe = deepPick(["GPSHPositioningError"], ["GPS:GPSHPositioningError"]);
    summary.gpsHorizontalErrorMeters = Number.isFinite(Number(hpe.value)) && hpe.value !== null ? { value: Number(hpe.value), source: hpe.source } : absent();
    const gpsDate = deepPick(["GPSDateStamp"], ["GPS:GPSDateStamp"]), gpsTime = deepPick(["GPSTimeStamp"], ["GPS:GPSTimeStamp"]);
    const gpsUtc = __lattice_env.exifGpsUtc(gpsDate.value, gpsTime.value);
    summary.gpsTimestampUtc = gpsUtc ? { value: gpsUtc, source: "GPSDateStamp + GPSTimeStamp (UTC by EXIF definition)" } : absent();
    // Capture/modify/digitize timestamps with their recorded UTC offsets.
    const offOrig = summary.captureTimeOffset.value;
    const offMod = deepPick(["OffsetTime"], ["ExifIFD:OffsetTime"]).value;
    const offDig = deepPick(["OffsetTimeDigitized"], ["ExifIFD:OffsetTimeDigitized"]).value;
    const withOffset = (field, off, label) => {
      const iso = __lattice_env.exifDateIso(field.value, off);
      if (!iso) return absent();
      return { value: iso, source: field.source + (off && /[+-]\d{2}:\d{2}|Z/i.test(String(off)) ? " + " + label : " (no UTC offset recorded; local clock time)") };
    };
    summary.dateTakenWithOffset = withOffset(summary.dateTaken, offOrig, "OffsetTimeOriginal");
    summary.digitizedDateWithOffset = withOffset(summary.digitizedDate, offDig, "OffsetTimeDigitized");
    summary.modifiedDateWithOffset = withOffset(summary.modifiedDate, offMod, "OffsetTime");
    const subSec = deepPick(["SubSecTimeOriginal"], ["ExifIFD:SubSecTimeOriginal"]);
    summary.subSecondTime = subSec.value !== null ? textValue(subSec) : absent();
    if (gpsUtc && /[+-]\d{2}:\d{2}|Z$/.test(String(summary.dateTakenWithOffset.value || ""))) {
      const diff = Math.round((Date.parse(summary.dateTakenWithOffset.value) - Date.parse(gpsUtc)) / 60000);
      summary.clockConsistency = Number.isFinite(diff)
        ? { value: Math.abs(diff) <= 2 ? "Camera clock and GPS clock agree within 2 minutes" : "Camera clock differs from the GPS clock by " + diff + " minutes; inspect raw metadata", source: "DateTimeOriginal+offset compared with GPS UTC" }
        : absent();
    }
    // Camera body, lens and capture software.
    summary.lensMake = textValue(deepPick(["LensMake"], ["ExifIFD:LensMake"]));
    summary.lensSpecification = textValue(deepPick(["LensSpecification", "LensInfo"], ["ExifIFD:LensInfo", "Composite:LensID"]));
    summary.cameraSerialNumber = textValue(deepPick(["BodySerialNumber", "SerialNumber", "CameraSerialNumber"], ["ExifIFD:SerialNumber", "MakerNotes:SerialNumber"]));
    summary.lensSerialNumber = textValue(deepPick(["LensSerialNumber"], ["ExifIFD:LensSerialNumber"]));
    summary.cameraOwnerName = textValue(deepPick(["CameraOwnerName", "OwnerName"], ["ExifIFD:OwnerName"]));
    summary.focalLength = textValue(deepPick(["FocalLength"], ["ExifIFD:FocalLength"]));
    summary.flash = textValue(deepPick(["Flash"], ["ExifIFD:Flash"]));
    // Authorship and IPTC/XMP descriptive fields.
    summary.artist = textValue(deepPick(["Artist", "creator", "By-line", "Byline"], ["IFD0:Artist", "XMP-dc:Creator", "IPTC:By-line"]));
    summary.copyright = textValue(deepPick(["Copyright", "rights", "CopyrightNotice"], ["IFD0:Copyright", "XMP-dc:Rights", "IPTC:CopyrightNotice"]));
    summary.headline = textValue(deepPick(["Headline", "title", "ObjectName"], ["XMP-photoshop:Headline", "IPTC:Headline", "XMP-dc:Title"]));
    summary.caption = textValue(deepPick(["Caption", "Caption-Abstract", "description"], ["IPTC:Caption-Abstract", "XMP-dc:Description"]));
    summary.keywords = textValue(deepPick(["Keywords", "subject"], ["IPTC:Keywords", "XMP-dc:Subject"]));
    summary.iptcLocation = (() => {
      const parts = [["Sub-location", "Sublocation", "Location"], ["City"], ["Province-State", "State"], ["Country-PrimaryLocationName", "Country"]].map((n) => deepPick(n).value).filter((v) => v !== null && v !== "");
      return parts.length ? { value: parts.map(String).join(", ").slice(0, 200), source: "IPTC/XMP location fields (typed by a person or software, not GPS)" } : absent();
    })();
    // Edit history and editing-software signals.
    const history = __lattice_env.imageEditHistory(meta);
    if (history.length) ctx.local.editHistory = history;
    summary.editHistory = history.length
      ? { value: history.slice(0, 8).map((h) => [h.action, h.when, h.softwareAgent].filter(Boolean).join(" · ")).join(" → ").slice(0, 400), source: "XMP-MM History (" + history.length + " event" + (history.length === 1 ? "" : "s") + ")" }
      : absent("No XMP edit history recorded (absence does not prove the file is unedited)");
    summary.documentIds = textValue(deepPick(["DocumentID", "OriginalDocumentID", "InstanceID"], ["XMP-xmpMM:DocumentID", "XMP-xmpMM:OriginalDocumentID"]));
    const softwareNames = [summary.software.value, ...history.map((h) => h.softwareAgent)].filter(Boolean).map(String);
    const editor = softwareNames.find((x) => __lattice_env.EDITING_SOFTWARE_RE.test(x));
    summary.editingSoftwareDetected = editor
      ? { value: "Yes — " + editor.slice(0, 120), source: "Software/CreatorTool or XMP history names an editing application" }
      : softwareNames.length
        ? { value: "No editing application named", source: "Software/CreatorTool and XMP history inspected; this does not prove the image is unedited" }
        : absent("No software fields recorded; editing status unknown");
    if (summary.modifiedDate.value && summary.dateTaken.value && String(summary.modifiedDate.value) !== String(summary.dateTaken.value))
      summary.modifiedAfterCapture = { value: "ModifyDate differs from DateTimeOriginal", source: "exifr: ModifyDate vs DateTimeOriginal" };
    ctx.local.metadataSummary = __lattice_env.scrub(summary);
    // Entity graph: the image, where its metadata places it, what captured or
    // edited it, and its fingerprints. Metadata is self-reported.
    {
      const graph = __lattice_env.graphEmitter();
      const img = graph.entity("image", f.name || "Image", { mime: f.type, sizeBytes: f.size, source: "local file" });
      if (Number.isFinite(summary.latitude.value) && Number.isFinite(summary.longitude.value))
        graph.link(img, graph.entity("location", summary.latitude.value + ", " + summary.longitude.value, { altitudeMeters: summary.gpsAltitudeMeters.value, directionDegrees: summary.gpsImageDirectionDegrees.value, source: summary.latitude.source }), "geotagged at (metadata)", { kind: "candidate", source: summary.latitude.source });
      const device = [summary.cameraMake.value, summary.cameraModel.value].filter(Boolean).map(String).join(" ").trim();
      if (device) graph.link(img, graph.entity("device", device, { lens: summary.lensModel.value, serial: summary.cameraSerialNumber.value, source: summary.cameraModel.source }), "captured with (metadata)", { kind: "candidate", source: summary.cameraModel.source || summary.cameraMake.source });
      if (summary.software.value) graph.link(img, graph.entity("software", String(summary.software.value).slice(0, 120), { source: summary.software.source }), "processed by (metadata)", { kind: "candidate", source: summary.software.source });
      for (const h of history.slice(0, 6)) if (h.softwareAgent) graph.link(img, graph.entity("software", h.softwareAgent, { source: "XMP-MM History" }), "edited with (XMP history)", { kind: "candidate", source: "XMP-MM History" });
      if (summary.artist.value) graph.link(img, graph.entity("person", summary.artist.value, { source: summary.artist.source }), "credited to (metadata)", { kind: "candidate", source: summary.artist.source });
      if (ctx.local.sha256) graph.link(img, graph.entity("hash", ctx.local.sha256, { algorithm: "sha256", source: "Web Crypto (local)" }), "file hash", { kind: "observed", source: "Web Crypto (local)" });
      if (perceptual?.dHash) graph.link(img, graph.entity("hash", "dhash:" + perceptual.dHash, { algorithm: "dHash", source: "local perceptual hash" }), "perceptual hash", { kind: "observed", source: "local perceptual hash" });
      ctx.local.graph = graph.toJSON();
    }
    if (ctx.options.reverseGeocode) {
      if (
        !Number.isFinite(summary.latitude.value) ||
        !Number.isFinite(summary.longitude.value)
      )
        __lattice_env.omitted(
          ctx,
          "OpenStreetMap approximate reverse geocoding",
          "No valid embedded GPS coordinates were found; no location was sent.",
        );
      else if (!__lattice_env.isLocalPage || !window.OSINTv6.corsConfig.enabled)
        __lattice_env.omitted(
          ctx,
          "OpenStreetMap approximate reverse geocoding",
          "Start the local server for optional reverse geocoding.",
        );
      else
        await __lattice_env.source(
          ctx,
          "OpenStreetMap approximate reverse geocoding",
          "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" +
            encodeURIComponent(summary.latitude.value) +
            "&lon=" +
            encodeURIComponent(summary.longitude.value) +
            "&zoom=14&addressdetails=1",
          {},
          (d) => {
            if (!d || typeof d.display_name !== "string")
              throw Error("No usable reverse-geocoding result");
            return {
              nearbyMapFeature: d.display_name,
              address: d.address,
              attribution: d.licence,
              notice:
                "Nearest mapped feature or area; not a verified address, photograph location or current location.",
            };
          },
        );
    }
    if (ctx.options.checkCommons && !sha1)
      __lattice_env.omitted(
        ctx,
        "Wikimedia Commons exact SHA-1 search",
        "Not checked because SHA-1 hashing was unavailable.",
      );
    if (ctx.options.checkCommons && sha1) {
      await __lattice_env.source(
        ctx,
        "Wikimedia Commons exact SHA-1 search",
        "https://commons.wikimedia.org/w/api.php?action=query&list=allimages&aisha1=" +
          hex(sha1) +
          "&aiprop=url%7Ctimestamp%7Csize%7Csha1%7Cmime&ailimit=20&format=json&origin=*",
        {},
        (d) => {
          if (!Array.isArray(d?.query?.allimages))
            throw Error("Unexpected Wikimedia Commons response");
          return {
            matchType: "Exact file hash; not a visual similarity search",
            matches: d.query.allimages.map((x) => ({
              name: x.name,
              descriptionUrl: x.descriptionurl,
              fileUrl: x.url,
              uploadedAt: x.timestamp,
              sha1: x.sha1,
              width: x.width,
              height: x.height,
              mime: x.mime,
            })),
            moreResults: !!d.continue,
            note: "Only Commons current indexed files; an empty result does not prove the image is absent elsewhere. SHA-1 is used for lookup, not security verification.",
          };
        },
      );
    }
    if (ctx.options.checkHashlookup && !sha1)
      __lattice_env.omitted(
        ctx,
        "CIRCL Hashlookup exact SHA-1 search",
        "Not checked because SHA-1 hashing was unavailable.",
      );
    if (ctx.options.checkHashlookup && sha1) {
      await __lattice_env.source(
        ctx,
        "CIRCL Hashlookup exact SHA-1 search",
        "https://hashlookup.circl.lu/lookup/sha1/" + hex(sha1),
        {},
        (d) => {
          // CIRCL documents a SHA-1 field in successful lookup records and 404 for no match.
          const requested = hex(sha1).toLowerCase();
          const returned = d && typeof d === "object" && !Array.isArray(d) ? d["SHA-1"] : null;
          if (typeof returned !== "string" || !/^[0-9a-f]{40}$/i.test(returned) || returned.toLowerCase() !== requested)
            throw Error("Unexpected or mismatched SHA-1 in provider response");
          // Reject conflicting digest aliases rather than trusting an internally contradictory record.
          for (const alias of ["sha1", "SHA1", "sha-1"]) {
            if (Object.hasOwn(d, alias) && (typeof d[alias] !== "string" || !/^[0-9a-f]{40}$/i.test(d[alias]) || d[alias].toLowerCase() !== requested))
              throw Error("Conflicting SHA-1 in provider response");
          }
          return {source: "CIRCL Hashlookup", sha1: returned.toLowerCase(),
            filesize: d.FileSize, filename: d.FileName, knownFile: true,
            note: "An exact hash record does not prove provenance, authorship, malware, ownership, or intent."};
        },
      );
    }
    for (const [n, u] of [
      ["Yandex Images — manual reverse search", "https://yandex.com/images/search?rpt=imageview"],
      ["Google Lens — manual reverse search", "https://lens.google.com/"],
      [
        "Bing Visual Search — manual reverse search",
        "https://www.bing.com/images/search?view=detailv2&iss=sbiupload",
      ],
      ["TinEye — manual reverse search", "https://tineye.com/"],
      ["ExifTool documentation", "https://exiftool.org/"],
      [
        "Wikimedia Commons media search",
        "https://commons.wikimedia.org/wiki/Special:MediaSearch",
      ],
      ["Openverse — manual media search", "https://openverse.org/"],
      [
        "Internet Archive — manual media search",
        "https://archive.org/details/image",
      ],
    ])
      __lattice_env.link(ctx, n, u);
    ctx.notes.push(
      "Image metadata and hashes are processed locally when supported. If enabled, Wikimedia Commons and CIRCL Hashlookup receive only a file hash, not the image. Optional ExifTool and reverse geocoding require the local server. Manual reverse-image services (Google Lens, Bing, Yandex, TinEye) are links only: Lattice never uploads the image, and you choose whether to upload it yourself; review their privacy policies. The perceptual hash is computed locally and stays on this device.",
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
