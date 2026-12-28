'use strict';
/*
 * Operator anonymity: route every outbound lookup request through Tor or a
 * proxy the investigator runs, so providers see the proxy's address instead
 * of the investigator's. Default off.
 *
 *  - Tor: the local Tor SOCKS port (127.0.0.1:9050 for the tor service,
 *    127.0.0.1:9150 for Tor Browser). With "separate circuits" on, each
 *    provider site gets its own SOCKS username, so Tor (IsolateSOCKSAuth, on
 *    by default) uses a separate circuit per provider: providers cannot link
 *    your requests to each other by exit address.
 *  - SOCKS5 or HTTP proxy you supply (VPN client, your own server).
 *  - DNS goes through the proxy: SOCKS5 connects by host name (remote
 *    resolution, like socks5h) and HTTP CONNECT names the host, so no lookup
 *    is made on this computer.
 *  - Kill switch (fail closed): when the proxy cannot be reached, lookups are
 *    blocked instead of going out directly.
 *
 * This hides your network address. It does not hide an API key: a keyed
 * request still identifies your account to that provider. It does not, and
 * must not, get around a site's bans, rate limits or captchas.
 *
 * Proxy username and password are kept in memory for this launch only.
 */
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MODES = new Set(['tor', 'socks5', 'http']);
const TOR_PORTS = [9050, 9150];
const DEFAULTS = Object.freeze({ enabled: false, mode: 'tor', host: '127.0.0.1', port: 9050, killSwitch: true, isolate: true });
// The User-Agent of Tor Browser's Firefox ESR base on Windows: the largest
// anonymity set for a browser-like client. Sent on every request while
// anonymity is on (callers cannot override it).
const GENERIC_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; rv:128.0) Gecko/20100101 Firefox/128.0';
// Fixed public endpoint for "Check my exit IP": Tor Project's own check API.
const EXIT_CHECK = Object.freeze({ host: 'check.torproject.org', path: '/api/ip' });
const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

// Default Tor host. 127.0.0.1 unless LATTICE_TOR_HOST names another host,
// such as the "tor" service in docker-compose.yml (socks5://tor:9050). An
// invalid value falls back to 127.0.0.1. Users could already enter any proxy
// host in Settings; this only changes the default and where Find Tor looks.
function torHostFrom(env = process.env) {
  const h = String(env.LATTICE_TOR_HOST || '').trim().replace(/^\[|\]$/g, '');
  return h && h.length <= 253 && (net.isIP(h) || HOST_RE.test(h)) ? h : '127.0.0.1';
}

function blocked(message) { return Object.assign(new Error(message), { status: 503, code: 'ANONYMITY_BLOCKED' }); }

function clean(input = {}, prev = DEFAULTS, torHost = '127.0.0.1') {
  const out = { ...prev };
  if ('enabled' in input) out.enabled = input.enabled === true;
  if ('killSwitch' in input) out.killSwitch = input.killSwitch !== false;
  if ('isolate' in input) out.isolate = input.isolate !== false;
  if ('mode' in input) { if (!MODES.has(input.mode)) throw Object.assign(new Error('Unknown proxy type.'), { status: 400 }); out.mode = input.mode; }
  if ('host' in input) {
    const h = String(input.host == null ? '' : input.host).trim().replace(/^\[|\]$/g, '');
    if (!h || h.length > 253 || !(net.isIP(h) || HOST_RE.test(h))) throw Object.assign(new Error('Enter a proxy host name or IP address.'), { status: 400 });
    out.host = h;
  }
  if ('port' in input) {
    const p = Number(input.port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw Object.assign(new Error('Enter a port from 1 to 65535.'), { status: 400 });
    out.port = p;
  }
  if (out.mode === 'tor' && !('host' in input) && prev.mode !== 'tor') out.host = torHost;
  return out;
}

// Reads exactly n bytes from a socket that is not yet handed to TLS.
function reader(socket) {
  let buf = Buffer.alloc(0), want = 0, waiting = null;
  const onData = (d) => { buf = Buffer.concat([buf, d]); pump(); };
  const onEnd = () => { if (waiting) { const w = waiting; waiting = null; w.reject(new Error('Proxy closed the connection')); } };
  function pump() { if (waiting && buf.length >= want) { const out = buf.subarray(0, want); buf = buf.subarray(want); const w = waiting; waiting = null; w.resolve(out); } }
  socket.on('data', onData); socket.on('end', onEnd); socket.on('close', onEnd);
  return {
    read(n) { return new Promise((resolve, reject) => { want = n; waiting = { resolve, reject }; pump(); }); },
    until(marker, max = 16384) {
      return new Promise((resolve, reject) => {
        const check = () => { const i = buf.indexOf(marker); if (i >= 0) { const out = buf.subarray(0, i + marker.length); buf = buf.subarray(i + marker.length); socket.off('data', tick); resolve(out); return true; } if (buf.length > max) { socket.off('data', tick); reject(new Error('Proxy reply too long')); return true; } return false; };
        const tick = () => { check(); };
        if (!check()) socket.on('data', tick);
      });
    },
    // Hand the socket over: stop reading, give back any bytes already buffered.
    release() { socket.off('data', onData); socket.off('end', onEnd); socket.off('close', onEnd); if (buf.length) socket.unshift(buf); buf = Buffer.alloc(0); },
  };
}

function withTimeout(promise, ms, socket, signal) {
  return new Promise((resolve, reject) => {
    let done = false;
    const fin = (err, v) => { if (done) return; done = true; clearTimeout(t); signal?.removeEventListener('abort', onAbort); if (err) { socket?.destroy(); reject(err); } else resolve(v); };
    const onAbort = () => fin(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' }));
    const t = setTimeout(() => fin(Object.assign(new Error('Proxy timeout'), { code: 'ETIMEDOUT' })), Math.max(1, ms));
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    socket?.once('error', (e) => fin(e));
    promise.then((v) => fin(null, v), (e) => fin(e));
  });
}

async function socks5Handshake(socket, host, port, auth) {
  const r = reader(socket);
  socket.write(Buffer.from(auth ? [5, 2, 0, 2] : [5, 1, 0]));
  const [ver, method] = await r.read(2);
  if (ver !== 5) throw new Error('Not a SOCKS5 proxy');
  if (method === 2) {
    if (!auth) throw new Error('Proxy wants a username and password');
    const u = Buffer.from(String(auth.username).slice(0, 255)), p = Buffer.from(String(auth.password).slice(0, 255));
    socket.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([p.length]), p]));
    const [, status] = await r.read(2);
    if (status !== 0) throw new Error('Proxy refused the username or password');
  } else if (method !== 0) throw new Error('Proxy offers no usable sign-in method');
  // Connect by name (ATYP 3): the proxy resolves it, nothing is looked up here.
  let addr;
  if (net.isIPv4(host)) addr = Buffer.from([1, ...host.split('.').map(Number)]);
  else if (net.isIPv6(host)) { const w = expand6(host); addr = Buffer.concat([Buffer.from([4]), Buffer.from(w.flatMap((x) => [x >> 8, x & 255]))]); }
  else { const h = Buffer.from(host); if (h.length > 255) throw new Error('Host name too long'); addr = Buffer.concat([Buffer.from([3, h.length]), h]); }
  socket.write(Buffer.concat([Buffer.from([5, 1, 0]), addr, Buffer.from([port >> 8, port & 255])]));
  const head = await r.read(4);
  if (head[0] !== 5) throw new Error('Bad SOCKS reply');
  if (head[1] !== 0) throw Object.assign(new Error('Proxy could not reach the site (SOCKS error ' + head[1] + ')'), { socksReply: head[1] });
  const len = head[3] === 1 ? 4 : head[3] === 4 ? 16 : (await r.read(1))[0];
  await r.read(len + 2);
  r.release();
  return socket;
}
function expand6(ip) {
  const [a, b] = ip.split('::'); const L = a ? a.split(':') : [], R = b != null && b ? b.split(':') : [];
  const fill = b != null ? Array(8 - L.length - R.length).fill('0') : [];
  return [...L, ...fill, ...R].map((x) => parseInt(x || '0', 16));
}

async function httpConnect(socket, host, port, auth) {
  const r = reader(socket);
  const target = (net.isIPv6(host) ? '[' + host + ']' : host) + ':' + port;
  let msg = 'CONNECT ' + target + ' HTTP/1.1\r\nHost: ' + target + '\r\n';
  if (auth) msg += 'Proxy-Authorization: Basic ' + Buffer.from(auth.username + ':' + auth.password).toString('base64') + '\r\n';
  socket.write(msg + '\r\n');
  const head = (await r.until(Buffer.from('\r\n\r\n'))).toString('latin1');
  const m = /^HTTP\/1\.[01] (\d{3})/.exec(head);
  if (!m) throw new Error('Not an HTTP proxy');
  if (m[1] === '407') throw new Error('Proxy wants a username and password');
  if (m[1] !== '200') throw new Error('Proxy refused the tunnel (HTTP ' + m[1] + ')');
  r.release();
  return socket;
}

function siteOf(host) { const p = String(host || '').toLowerCase().split('.'); return p.slice(-2).join('.'); }

function create({ dataDir = null, connect = (o) => net.connect(o), file = 'anonymity.json', torHost = torHostFrom() } = {}) {
  const cfgPath = dataDir ? path.join(dataDir, file) : null;
  const start = { ...DEFAULTS, host: torHost };
  let cfg = { ...start };
  try { if (cfgPath && fs.existsSync(cfgPath)) cfg = clean(JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {}, start, torHost); } catch { cfg = { ...start }; }
  let auth = null;
  const launchSecret = crypto.randomBytes(12).toString('hex');
  const stats = { proxied: 0, blocked: 0, direct: 0 };
  let lastError = null;

  function persist() {
    if (!cfgPath) return;
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true, mode: 0o700 });
    const tmp = cfgPath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, cfgPath);
  }
  function status() { return { ...cfg, torHost, auth: !!auth, stats: { ...stats }, lastError, userAgent: cfg.enabled ? GENERIC_USER_AGENT : null }; }
  function update(input = {}) {
    cfg = clean(input, cfg, torHost);
    if ('username' in input || 'password' in input) {
      const u = String(input.username || ''), p = String(input.password || '');
      if (u.length > 255 || p.length > 255 || /[\r\n]/.test(u + p)) throw Object.assign(new Error('Username or password too long.'), { status: 400 });
      auth = u ? { username: u, password: p } : null;
    }
    persist();
    return status();
  }
  // SOCKS credentials for one request: the user's own for a SOCKS5 proxy, or
  // a per-site name for Tor so each provider gets its own circuit.
  function socksAuth(targetHost) {
    if (cfg.mode === 'tor') return cfg.isolate ? { username: 'lattice-' + crypto.createHash('sha256').update(siteOf(targetHost)).digest('hex').slice(0, 16), password: launchSecret } : null;
    return auth;
  }
  async function tunnel(host, port, { timeoutMs = 15000, signal } = {}) {
    const socket = connect({ host: cfg.host, port: cfg.port });
    socket.setNoDelay?.(true);
    const ready = new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
    const work = ready.then(() => (cfg.mode === 'http' ? httpConnect(socket, host, port, auth) : socks5Handshake(socket, host, port, socksAuth(host))));
    return withTimeout(work, Math.min(timeoutMs, 30000), socket, signal);
  }
  /*
   * open(host, port) -> { socket } through the proxy, or { direct: true } when
   * anonymity is off, or when the proxy failed and the kill switch is off.
   * With the kill switch on, a proxy failure throws ANONYMITY_BLOCKED.
   */
  async function open(host, port, opts = {}) {
    if (!cfg.enabled) return { direct: true };
    try { const socket = await tunnel(host, port, opts); stats.proxied++; lastError = null; return { socket }; }
    catch (e) {
      if (e && e.code === 'ABORT_ERR') throw e;
      lastError = String((e && e.message) || 'Proxy unreachable').slice(0, 160);
      // A SOCKS reply from a working proxy (the site itself is unreachable
      // over Tor) is not a proxy failure: never fall back to direct for it.
      if (cfg.killSwitch || (e && e.socksReply)) { stats.blocked++; throw blocked(e && e.socksReply ? 'Blocked: the anonymity proxy could not reach this site (' + lastError + '). Nothing was sent directly.' : 'Blocked by the kill switch: the anonymity proxy is unreachable (' + lastError + '). Nothing was sent directly.'); }
      stats.direct++;
      return { direct: true, fallback: true };
    }
  }
  // Is a Tor SOCKS port listening? A SOCKS5 greeting, nothing else is sent.
  async function detectTor({ host = torHost, ports = TOR_PORTS, timeoutMs = 1500 } = {}) {
    const one = async (port) => {
      const socket = connect({ host, port });
      try {
        await withTimeout(new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); }).then(async () => {
          const r = reader(socket); socket.write(Buffer.from([5, 1, 0])); const [v, m] = await r.read(2);
          if (v !== 5 || m !== 0) throw new Error('not socks');
        }), timeoutMs, socket);
        socket.destroy();
        return { port, open: true };
      } catch { socket.destroy(); return { port, open: false }; }
    };
    const found = await Promise.all(ports.map(one));
    return { host, ports: found, port: (found.find((x) => x.open) || {}).port || null };
  }
  /*
   * "Check my exit IP": one GET to the Tor Project's check API along the same
   * route lookups take (through the proxy when on). Returns the address the
   * internet sees and whether it is a Tor exit. Off: shows your direct address.
   */
  async function checkExit({ signal, timeoutMs = 20000, httpsRequest = require('node:https').request } = {}) {
    const route = await open(EXIT_CHECK.host, 443, { timeoutMs, signal });
    const tls = require('node:tls');
    const opts = { method: 'GET', host: EXIT_CHECK.host, path: EXIT_CHECK.path, servername: EXIT_CHECK.host, headers: { 'user-agent': cfg.enabled ? GENERIC_USER_AGENT : 'Mozilla/5.0', accept: 'application/json' }, timeout: timeoutMs };
    if (route.socket) Object.assign(opts, { defaultPort: 443, createConnection: () => tls.connect({ socket: route.socket, servername: EXIT_CHECK.host, ALPNProtocols: ['http/1.1'] }) });
    // The tunnel is used for this one request only: always release it.
    const body = await new Promise((resolve, reject) => {
      const req = httpsRequest(opts, (res) => { const chunks = []; let n = 0; res.on('data', (c) => { n += c.length; if (n > 16384) { req.destroy(new Error('Reply too large')); return; } chunks.push(c); }); res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') })); res.on('error', reject); });
      req.on('timeout', () => req.destroy(new Error('Exit check timed out'))); req.on('error', reject);
      signal?.addEventListener('abort', () => req.destroy(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })), { once: true });
      req.end();
    }).finally(() => { route.socket?.destroy(); });
    let d = null; try { d = JSON.parse(body.text); } catch {}
    const ip = d && typeof d.IP === 'string' && net.isIP(d.IP) ? d.IP : null;
    if (body.status !== 200 || !ip) throw Object.assign(new Error('The exit check did not return an address.'), { status: 502 });
    return { ip, isTor: d.IsTor === true, via: route.socket ? (cfg.mode === 'tor' ? 'Tor' : cfg.mode === 'http' ? 'HTTP proxy' : 'SOCKS5 proxy') : 'direct', fallback: !!route.fallback, checkedAt: new Date().toISOString(), source: 'https://' + EXIT_CHECK.host + EXIT_CHECK.path };
  }
  return { status, update, open, tunnel, detectTor, checkExit, socksAuth, enabled: () => cfg.enabled, killSwitch: () => cfg.killSwitch, config: () => ({ ...cfg }) };
}

let shared = null;
function sharedInstance() {
  if (!shared) {
    let dir = null;
    try { dir = require('./local-storage.cjs').dataDir; } catch {}
    shared = create({ dataDir: dir });
  }
  return shared;
}
function setShared(inst) { shared = inst; }

module.exports = { create, shared: sharedInstance, setShared, clean, torHostFrom, DEFAULTS, TOR_PORTS, GENERIC_USER_AGENT, EXIT_CHECK, socks5Handshake, httpConnect, blocked };
