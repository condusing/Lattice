'use strict';
// Docker and network binding, offline: the image runs as a non-root user with
// a HEALTHCHECK; the server still binds 127.0.0.1 by default; LATTICE_HOST is
// an explicit opt-in that makes every request need the access token (and every
// API call the API token); Host/Origin checks never become a wildcard; compose
// publishes to 127.0.0.1 only and keeps Tor optional. Nothing leaves 127.0.0.1.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), http = require('node:http'), vm = require('node:vm');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const exposure = require('../server/exposure.cjs');
const anonymity = require('../server/anonymity.cjs');

async function freePort() { const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise((r) => s.close(r)); return p; }
function req(port, p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { host: '127.0.0.1:' + port, ...headers } }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: t })); });
    r.on('error', reject); if (body) r.write(body); r.end();
  });
}
async function startServer(extraEnv) {
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), LATTICE_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-docker-')), ...extraEnv };
  for (const k of ['LATTICE_HOST', 'LATTICE_PUBLIC_ORIGIN', 'LATTICE_ACCESS_TOKEN', 'LATTICE_LAUNCH_ID']) if (!(k in extraEnv)) delete env[k];
  const child = spawn(process.execPath, [path.join(root, 'local-proxy.cjs')], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const end = Date.now() + 10000;
  while (Date.now() < end) { try { const h = await req(port, '/health'); if (h.status === 200) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
  return { port, child, output: () => out, stop: () => new Promise((r) => { child.once('exit', r); child.kill('SIGTERM'); }) };
}

test('Dockerfile: Node LTS slim, non-root user, HEALTHCHECK on /health, /data volume, port exposed', () => {
  const d = read('Dockerfile');
  const from = d.match(/^FROM\s+(\S+)/m)[1];
  assert.match(from, /^node:(\d+)[-.\w]*slim$/, from);
  assert.equal(Number(from.match(/^node:(\d+)/)[1]) % 2, 0, 'an even (LTS) Node major');
  const users = [...d.matchAll(/^USER\s+(\S+)/gm)].map((m) => m[1]);
  assert.ok(users.length >= 1, 'USER set'); assert.ok(!['root', '0', '0:0'].includes(users.at(-1)), 'last USER is not root');
  assert.ok(d.indexOf('USER ' + users.at(-1)) < d.indexOf('CMD'), 'USER before CMD');
  assert.match(d, /^HEALTHCHECK [\s\S]*?\/health/m);
  assert.match(d, /^VOLUME \["\/data"\]/m); assert.match(d, /LATTICE_DATA_DIR=\/data/); assert.match(d, /^EXPOSE 3000$/m);
  assert.match(d, /LATTICE_HOST=0\.0\.0\.0/, 'the container opts in explicitly');
  assert.match(d, /^CMD \["node", "local-proxy\.cjs"\]$/m);
  const ignore = read('.dockerignore').split('\n').map((s) => s.trim());
  for (const x of ['.git', 'tests', 'desktop', '**/node_modules', '.env', 'vendor/holehe']) assert.ok(ignore.includes(x), '.dockerignore has ' + x);
});

test('bind default stays 127.0.0.1; LATTICE_HOST is the only opt-in', () => {
  const c = exposure.config({}, 3000);
  assert.equal(c.host, '127.0.0.1'); assert.equal(c.exposed, false); assert.equal(c.accessToken, null);
  assert.deepEqual([...c.origins].sort(), ['http://127.0.0.1:3000', 'http://localhost:3000']);
  for (const h of ['127.0.0.1', '::1', 'localhost']) assert.equal(exposure.config({ LATTICE_HOST: h }, 3000).exposed, false, h);
  assert.equal(exposure.config({ LATTICE_HOST: '0.0.0.0' }, 3000).exposed, true);
  assert.equal(exposure.config({ LATTICE_HOST: '' }, 3000).host, '127.0.0.1');
  for (const bad of ['lattice.example.com', '0.0.0.0; rm', '*']) assert.throws(() => exposure.config({ LATTICE_HOST: bad }, 3000), /LATTICE_HOST/);
  const src = read('local-proxy.cjs');
  assert.match(src, /server\.listen\(PORT,EXPOSE\.host,/);
  assert.doesNotMatch(src, /listen\([^)]*'0\.0\.0\.0'/, 'never hard-codes a public bind');
  assert.doesNotMatch(read('launch.cjs') + read('start.sh') + read('start.bat'), /LATTICE_HOST/, 'the zip launchers never opt in');
});

test('server without LATTICE_HOST: loopback behaviour unchanged, no access gate', async () => {
  const s = await startServer({});
  try {
    const page = await req(s.port, '/lattice.html'); assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /lattice-served-origins/);
    assert.equal((await req(s.port, '/catalog')).status, 200, 'open API routes work without a token on loopback, as before');
    assert.equal((await req(s.port, '/health', { headers: { host: 'evil.example:' + s.port } })).status, 403);
    assert.equal(JSON.parse((await req(s.port, '/health')).text).buildId, require('../build-version.json').buildId);
    assert.doesNotMatch(s.output(), /WARNING/);
  } finally { await s.stop(); }
});

test('LATTICE_HOST=0.0.0.0 requires the access token and the API token, and warns', async () => {
  const token = 'synthetic_access_' + 'x'.repeat(24);
  const s = await startServer({ LATTICE_HOST: '0.0.0.0', LATTICE_ACCESS_TOKEN: token });
  try {
    assert.match(s.output(), /WARNING: Lattice is listening on 0\.0\.0\.0:\d+, not only on this computer/);
    assert.match(s.output(), /Anyone who can reach this port can try to use the app/);
    assert.doesNotMatch(s.output(), new RegExp(token), 'a token from the environment is not printed');
    const h = JSON.parse((await req(s.port, '/health')).text);
    assert.equal(h.status, 'ok'); assert.equal(h.launchId, undefined, 'unauthenticated health is minimal');
    assert.equal((await req(s.port, '/lattice.html')).status, 401);
    assert.equal((await req(s.port, '/')).status, 401);
    assert.equal((await req(s.port, '/frontend/runtime/capability.js')).status, 401);
    for (const p of ['/catalog', '/local/storage?key=lattice.theme.v1', '/provider-health', '/credentials']) assert.equal((await req(s.port, p)).status, 401, p);
    assert.equal((await req(s.port, '/?access=wrong_' + 'y'.repeat(30))).status, 401);
    const signIn = await req(s.port, '/?access=' + token + '&local=1');
    assert.equal(signIn.status, 303); assert.equal(signIn.headers.location, '/lattice.html?local=1', 'token stripped from the address');
    const cookie = String(signIn.headers['set-cookie']).split(';')[0];
    assert.match(String(signIn.headers['set-cookie']), /HttpOnly/); assert.match(String(signIn.headers['set-cookie']), /SameSite=Strict/);
    assert.doesNotMatch(cookie, new RegExp(token), 'the cookie is not the token itself');
    const page = await req(s.port, '/lattice.html', { headers: { cookie } });
    assert.equal(page.status, 200);
    const api = page.text.match(/name="lattice-api-token" content="([^"]+)"/)[1];
    assert.match(page.text, /<meta name="lattice-served-origins" content="http:\/\/127\.0\.0\.1:\d+ http:\/\/localhost:\d+">/);
    assert.equal((await req(s.port, '/frontend/runtime/capability.js', { headers: { cookie } })).status, 200);
    assert.equal((await req(s.port, '/catalog', { headers: { cookie } })).status, 401, 'cookie alone is not enough for an API call');
    assert.equal((await req(s.port, '/catalog', { headers: { 'x-lattice-token': api } })).status, 401, 'API token alone is not enough');
    assert.equal((await req(s.port, '/catalog', { headers: { cookie, 'x-lattice-token': api } })).status, 200);
    const put = await req(s.port, '/local/storage', { method: 'POST', headers: { cookie, 'x-lattice-token': api, origin: 'http://127.0.0.1:' + s.port, 'content-type': 'application/json' }, body: JSON.stringify({ key: 'lattice.theme.v1', value: 'dark' }) });
    assert.equal(put.status, 200);
    const evil = await req(s.port, '/local/storage', { method: 'POST', headers: { cookie, 'x-lattice-token': api, origin: 'http://evil.example', 'content-type': 'application/json' }, body: '{}' });
    assert.equal(evil.status, 403);
    assert.equal((await req(s.port, '/catalog', { headers: { cookie, 'x-lattice-token': api, host: 'evil.example:' + s.port } })).status, 403);
  } finally { await s.stop(); }
});

test('generated access token is printed once as a link when LATTICE_ACCESS_TOKEN is unset', async () => {
  const s = await startServer({ LATTICE_HOST: '0.0.0.0' });
  try {
    const m = s.output().match(/http:\/\/127\.0\.0\.1:\d+\/\?access=([A-Za-z0-9_-]{40,})/);
    assert.ok(m, s.output());
    assert.equal((await req(s.port, '/?access=' + m[1])).status, 303);
    assert.match(s.output(), /changes every time the server starts/);
  } finally { await s.stop(); }
});

test('origin checks are exact, never a wildcard; LATTICE_PUBLIC_ORIGIN adds exact origins', async () => {
  for (const bad of ['*', 'http://*.example.com', 'null', 'http://lattice.lan/app', 'ftp://lattice.lan', 'http://u:p@lattice.lan', 'http://lattice.lan?x=1', 'nonsense']) assert.throws(() => exposure.parseOrigins(bad), /LATTICE_PUBLIC_ORIGIN/, bad);
  assert.deepEqual(exposure.parseOrigins('http://192.168.1.20:3000, https://lattice.lan/'), ['http://192.168.1.20:3000', 'https://lattice.lan']);
  const c = exposure.config({ LATTICE_HOST: '0.0.0.0', LATTICE_PUBLIC_ORIGIN: 'http://192.168.1.20:8080' }, 3000);
  assert.ok(c.origins.has('http://192.168.1.20:8080')); assert.ok(c.hosts.has('192.168.1.20:8080'));
  for (const o of c.origins) assert.doesNotMatch(o, /\*/);
  const check = (headers) => { try { exposure.assertHost({ headers }, c); return 'ok'; } catch (e) { return e.status; } };
  assert.equal(check({ host: '192.168.1.20:8080', origin: 'http://192.168.1.20:8080' }), 'ok');
  assert.equal(check({ host: '192.168.1.20:8081' }), 403);
  assert.equal(check({ host: '192.168.1.20:8080', origin: 'http://192.168.1.21:8080' }), 403);
  assert.equal(check({ host: 'anything.example' }), 403);
  assert.equal(check({ host: '127.0.0.1:3000', 'sec-fetch-site': 'cross-site' }), 403);
  assert.throws(() => exposure.config({ LATTICE_HOST: '0.0.0.0', LATTICE_ACCESS_TOKEN: 'short' }, 3000), /LATTICE_ACCESS_TOKEN/);
  assert.equal(exposure.config({ LATTICE_HOST: '0.0.0.0', LATTICE_PUBLIC_ORIGIN: 'https://lattice.lan' }, 3000).secureCookie, true);
  const s = await startServer({ LATTICE_HOST: '0.0.0.0', LATTICE_ACCESS_TOKEN: 'synthetic_access_' + 'z'.repeat(24), LATTICE_PUBLIC_ORIGIN: 'http://lattice.test:8080' });
  try {
    assert.equal((await req(s.port, '/health', { headers: { host: 'lattice.test:8080' } })).status, 200);
    assert.equal((await req(s.port, '/health', { headers: { host: 'lattice.test:8081' } })).status, 403);
    assert.match(s.output(), /http:\/\/lattice\.test:8080\/\?access=<your LATTICE_ACCESS_TOKEN>/);
  } finally { await s.stop(); }
});

test('the page treats a served origin as its server only when the server lists it', () => {
  const src = read('frontend/runtime/capability.js');
  const run = (meta, href) => {
    const u = new URL(href);
    const doc = { querySelector: (sel) => (sel.includes('lattice-local-backend') ? {} : sel.includes('lattice-served-origins') && meta != null ? { content: meta } : null) };
    const ctx = { window: {}, document: doc, location: u }; ctx.window.document = doc; ctx.window.location = u;
    vm.runInNewContext(src, ctx); return ctx.window.LatticeRuntime.hasLocalBackend(doc, u);
  };
  assert.equal(run(null, 'http://127.0.0.1:3000/lattice.html'), true);
  assert.equal(run(null, 'http://192.168.1.20:3000/lattice.html'), false);
  assert.equal(run('http://127.0.0.1:3000 http://192.168.1.20:3000', 'http://192.168.1.20:3000/lattice.html'), true);
  assert.equal(run('http://127.0.0.1:3000', 'http://192.168.1.20:3000/lattice.html'), false);
  assert.equal(run('*', 'http://192.168.1.20:3000/lattice.html'), false);
});

test('the page sends the API token on same-origin calls only', () => {
  const html = read('lattice.html');
  assert.ok(html.indexOf('frontend/runtime/api-token.js') > 0 && html.indexOf('frontend/runtime/api-token.js') < html.indexOf('frontend/features/theme.js'), 'loaded first');
  assert.equal(require('../server/frontend-assets.cjs')['/frontend/runtime/api-token.js'], 'frontend/runtime/api-token.js');
  const seen = [];
  class Headers { constructor(h) { this.m = new Map(); if (h instanceof Headers) h.m.forEach((v, k) => this.m.set(k, v)); else for (const [k, v] of Object.entries(h || {})) this.m.set(k.toLowerCase(), v); } has(k) { return this.m.has(k.toLowerCase()); } set(k, v) { this.m.set(k.toLowerCase(), v); } get(k) { return this.m.get(k.toLowerCase()); } }
  const xhrHeaders = [];
  function XHR() {} XHR.prototype.open = function () {}; XHR.prototype.setRequestHeader = function (k, v) { xhrHeaders.push([k, v]); }; XHR.prototype.send = function () {};
  const token = 'synthetic-api-token-0123456789';
  const win = { location: new URL('http://127.0.0.1:3000/lattice.html'), document: { querySelector: () => ({ content: token }) }, fetch: (input, init) => { const h = init && init.headers; seen.push([String(input), !h ? undefined : typeof h.get === 'function' ? h.get('x-lattice-token') : h['X-Lattice-Token']]); return Promise.resolve(); }, XMLHttpRequest: XHR };
  vm.runInNewContext(read('frontend/runtime/api-token.js'), { window: win, Headers, URL, Request: function Request() {} });
  win.fetch('/proxy', { method: 'POST' }); win.fetch('https://api.example.com/x'); win.fetch('/key-test', { headers: { 'X-Lattice-Token': 'explicit-0123456789abcdef' } });
  assert.deepEqual(seen, [['/proxy', token], ['https://api.example.com/x', undefined], ['/key-test', 'explicit-0123456789abcdef']]);
  const x = new win.XMLHttpRequest(); x.open('GET', '/local/storage?key=a'); x.send();
  const y = new win.XMLHttpRequest(); y.open('GET', 'https://other.example/'); y.send();
  const z = new win.XMLHttpRequest(); z.open('POST', '/credentials'); z.setRequestHeader('X-Lattice-Token', 'explicit'); z.send();
  assert.deepEqual(xhrHeaders, [['X-Lattice-Token', token], ['X-Lattice-Token', 'explicit']]);
});

test('compose: 127.0.0.1 by default, LAN exposure explained, Tor only under the tor profile', () => {
  const y = read('docker-compose.yml');
  const ports = [...y.matchAll(/^\s+- "([^"]+)"$/gm)].map((m) => m[1]).filter((p) => /\d+:\d+/.test(p));
  assert.deepEqual(ports, ['127.0.0.1:3000:3000'], 'only a loopback publish');
  assert.match(y, /To use it from your LAN/); assert.match(y, /LATTICE_PUBLIC_ORIGIN/);
  assert.match(y, /LATTICE_ACCESS_TOKEN: \$\{LATTICE_ACCESS_TOKEN:-\}/);
  const tor = y.slice(y.indexOf('\n  tor:'), y.indexOf('\nvolumes:'));
  assert.match(tor, /profiles: \["tor"\]/); assert.doesNotMatch(tor, /\n\s+ports:/, 'tor publishes no port');
  assert.match(tor, /SocksPolicy reject \*/);
  assert.match(y, /LATTICE_TOR_HOST: tor/); assert.match(y, /socks5:\/\/tor:9050/);
  assert.match(y, /- lattice-data:\/data/); assert.match(y, /init: true/); assert.match(y, /cap_drop:\s*\n\s*- ALL/);
});

test('anonymity accepts the compose Tor host, and only as an explicit, valid setting', () => {
  assert.equal(anonymity.torHostFrom({}), '127.0.0.1');
  assert.equal(anonymity.torHostFrom({ LATTICE_TOR_HOST: 'tor' }), 'tor');
  for (const bad of ['tor;rm', 'a b', '*', 'x'.repeat(300)]) assert.equal(anonymity.torHostFrom({ LATTICE_TOR_HOST: bad }), '127.0.0.1', bad);
  const a = anonymity.create({ torHost: 'tor' });
  assert.equal(a.status().host, 'tor'); assert.equal(a.status().torHost, 'tor'); assert.equal(a.status().enabled, false, 'still off by default');
  assert.equal(a.update({ mode: 'socks5', host: '10.0.0.5' }).host, '10.0.0.5');
  assert.equal(a.update({ mode: 'tor' }).host, 'tor', 'switching back to Tor uses the configured Tor host');
  assert.equal(anonymity.create({ torHost: '127.0.0.1' }).status().host, '127.0.0.1');
  assert.equal(anonymity.DEFAULTS.host, '127.0.0.1');
  assert.equal(a.update({ host: 'tor', port: 9050 }).host, 'tor', 'a non-loopback proxy host such as tor is accepted');
});

test('image workflow: multi-arch push to ghcr.io/condusing/lattice on v* tags with GITHUB_TOKEN', () => {
  const y = read('.github/workflows/docker.yml');
  assert.match(y, /push:\s*\n\s*tags: \['v\*'\]/); assert.match(y, /workflow_dispatch:/);
  for (const m of y.matchAll(/uses:\s*(\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, 'pinned: ' + m[1]);
  assert.match(y, /^permissions:\n  contents: read$/m); assert.match(y, /packages: write/);
  assert.match(y, /ghcr\.io\/condusing\/lattice/); assert.match(y, /platforms: linux\/amd64,linux\/arm64/);
  assert.match(y, /password: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(y, /push: \$\{\{ startsWith\(github\.ref, 'refs\/tags\/v'\) \}\}/);
});
