'use strict';
/*
 * Where the server listens and who may use it.
 *
 * Default: 127.0.0.1 only, exactly as before. The Host header must name the
 * loopback origin, cross-origin API calls are refused, and the per-launch
 * API token protects key and anonymity routes.
 *
 * LATTICE_HOST=0.0.0.0 (or another address) is an explicit opt-in for a
 * container or a trusted network. Then:
 *  - every request except GET /health needs the access session: open the
 *    access link (/?access=TOKEN) once and the server sets an HttpOnly,
 *    SameSite=Strict cookie; the token is LATTICE_ACCESS_TOKEN or, when that
 *    is unset, a random one printed at start-up;
 *  - every API call also needs the per-launch API token header
 *    (X-Lattice-Token), which only the page served to a signed-in browser
 *    carries;
 *  - the Host and Origin checks accept the loopback origins plus the exact
 *    origins in LATTICE_PUBLIC_ORIGIN. A wildcard is rejected, never matched.
 */
const net = require('node:net');
const crypto = require('node:crypto');

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const COOKIE = 'lattice_access';
const ACCESS_RE = /^[A-Za-z0-9_-]{24,256}$/;

function fail(status, message, code) { return Object.assign(new Error(message), { status, code }); }

function parseHost(value) {
  const h = String(value == null || value === '' ? '127.0.0.1' : value).trim().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || net.isIP(h)) return h;
  throw new Error('LATTICE_HOST must be an IP address such as 127.0.0.1 or 0.0.0.0.');
}

/* Exact origins only: scheme http or https, a host, an optional port, and
 * nothing else. "*", "null", paths, queries and credentials are refused. */
function parseOrigins(value) {
  const out = [];
  for (const raw of String(value || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    if (raw.includes('*') || raw === 'null') throw new Error('LATTICE_PUBLIC_ORIGIN must list exact origins; wildcards are not allowed.');
    let u; try { u = new URL(raw); } catch { throw new Error('LATTICE_PUBLIC_ORIGIN has an invalid origin: ' + raw.slice(0, 80)); }
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname || u.username || u.password || (u.pathname && u.pathname !== '/') || u.search || u.hash) throw new Error('LATTICE_PUBLIC_ORIGIN entries must look like http://host:port with no path: ' + raw.slice(0, 80));
    out.push(u.origin);
  }
  return out;
}

function config(env = process.env, port = Number(env.PORT || 3000)) {
  const host = parseHost(env.LATTICE_HOST);
  const exposed = !LOOPBACK_HOSTS.has(host);
  const publicOrigins = parseOrigins(env.LATTICE_PUBLIC_ORIGIN);
  const origins = new Set(['http://127.0.0.1:' + port, 'http://localhost:' + port, ...publicOrigins]);
  const hosts = new Set([...origins].map((o) => new URL(o).host.toLowerCase()));
  let accessToken = null, generated = false;
  if (exposed) {
    const given = String(env.LATTICE_ACCESS_TOKEN || '').trim();
    if (given) { if (!ACCESS_RE.test(given)) throw new Error('LATTICE_ACCESS_TOKEN must be 24 to 256 letters, digits, "-" or "_".'); accessToken = given; }
    else { accessToken = crypto.randomBytes(32).toString('base64url'); generated = true; }
  }
  const secureCookie = publicOrigins.length > 0 && publicOrigins.every((o) => o.startsWith('https:'));
  return Object.freeze({ host, port, exposed, origins, hosts, publicOrigins, accessToken, generated, secureCookie });
}

function equal(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function sessionValue(cfg) { return crypto.createHmac('sha256', cfg.accessToken).update('lattice-session-v1').digest('base64url'); }
function cookieOf(req, name = COOKIE) {
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
  return '';
}
function hasSession(req, cfg) { return !cfg.exposed || equal(cookieOf(req), sessionValue(cfg)); }
function sessionCookie(cfg) { return COOKIE + '=' + sessionValue(cfg) + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000' + (cfg.secureCookie ? '; Secure' : ''); }

/* Host header and Origin must name an allowed origin (no wildcard). */
function assertHost(req, cfg) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!cfg.hosts.has(host)) throw fail(403, cfg.exposed ? 'Host not allowed. Add this address to LATTICE_PUBLIC_ORIGIN.' : 'Loopback access required');
  if (req.headers.origin && !cfg.origins.has(String(req.headers.origin))) throw fail(403, 'Cross-origin API request denied');
  if (req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'Cross-site API request denied');
}

/* Links printed at start-up. */
function accessUrl(cfg) {
  const base = cfg.publicOrigins[0] || 'http://127.0.0.1:' + cfg.port;
  return base + '/?access=' + (cfg.generated ? cfg.accessToken : '<your LATTICE_ACCESS_TOKEN>');
}
function startupWarning(cfg) {
  if (!cfg.exposed) return '';
  return [
    '',
    'WARNING: Lattice is listening on ' + (cfg.host.includes(':') ? '[' + cfg.host + ']' : cfg.host) + ':' + cfg.port + ', not only on this computer.',
    'Anyone who can reach this port can try to use the app, and with the access token they can run lookups with your API keys and read your saved history and cases.',
    'Every request needs the access token; keep it secret and publish the port only to networks you trust.',
    'Open this link once in your browser to sign in (it sets a cookie for this browser):',
    '  ' + accessUrl(cfg),
    cfg.generated ? 'This token changes every time the server starts. Set LATTICE_ACCESS_TOKEN to keep one.' : 'Using the token from LATTICE_ACCESS_TOKEN.',
    '',
  ].join('\n');
}

const SIGN_IN_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lattice: access link needed</title></head><body style="font:16px system-ui;max-width:34rem;margin:3rem auto;padding:0 1rem;color:#1d1d1f"><h1 style="font-size:1.4rem">Access link needed</h1><p>This Lattice server is reachable beyond its own computer, so it asks for its access token.</p><p>Open the link the server printed when it started (it looks like <code>/?access=…</code>), or the address with <code>?access=</code> and your <code>LATTICE_ACCESS_TOKEN</code>.</p><p>With Docker: <code>docker compose logs lattice</code>.</p></body></html>';

/*
 * Gate one request. Returns null to continue, or { status, headers, body }
 * for the caller to send. `document` marks the page, its scripts, styles and
 * icons; everything else is an API call and needs the API token too.
 */
function gate(req, cfg, { pathname, searchParams, document, apiToken, tokenMatches }) {
  if (!cfg.exposed) return null;
  if (req.method === 'GET' && pathname === '/health') return null;
  const access = searchParams && searchParams.get('access');
  if (access != null && req.method === 'GET' && document) {
    if (!equal(access, cfg.accessToken)) return { status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, body: SIGN_IN_PAGE };
    const rest = new URLSearchParams(searchParams); rest.delete('access');
    const q = rest.toString();
    return { status: 303, headers: { Location: (pathname === '/' ? '/lattice.html' : pathname) + (q ? '?' + q : ''), 'Set-Cookie': sessionCookie(cfg), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }, body: '' };
  }
  if (!hasSession(req, cfg)) {
    return document ? { status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, body: SIGN_IN_PAGE }
      : { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: 'Access token required. Open the access link the server printed at start-up.', code: 'ACCESS_REQUIRED' }) };
  }
  if (!document && !tokenMatches(req, apiToken)) return { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: 'Local API token required.', code: 'TOKEN_REQUIRED' }) };
  return null;
}

module.exports = { LOOPBACK_HOSTS, COOKIE, config, parseHost, parseOrigins, assertHost, hasSession, sessionCookie, sessionValue, gate, accessUrl, startupWarning, SIGN_IN_PAGE };
