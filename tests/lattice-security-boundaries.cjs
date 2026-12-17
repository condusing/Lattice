'use strict';
// Security boundaries: private-network and SSRF checks, redirect policy,
// secret redaction, export sanitization, the local API token, OS-backed
// credential storage (file fallback exercised here) and the token-protected
// routes on the real loopback server. Offline; outbound requests are refused
// before any network I/O.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn } = require('node:child_process');
const req = require('../server/request.cjs');
const S = require('../shared/sanitize.js');
const sec = require('../server/security.cjs');
const { CredentialStore } = require('../server/credential-store.cjs');
const root = path.join(__dirname, '..');

test('private, reserved and special-purpose addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.5.4', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '198.18.0.1', '224.0.0.1', '255.255.255.255', '192.0.2.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2001:db8::1', '2002:7f00:0001::1', '2002:c0a8:0101::1', '2001::1'])
    assert.equal(req.isPrivate(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '2002:0808:0808::1']) assert.equal(req.isPrivate(ip), false, ip);
  for (const host of ['localhost', 'printer.local', 'db.internal', 'app.localhost', 'nas.home.arpa', 'router.lan']) assert.ok(req.blockedNames.test(host), host);
});

test('URL policy: HTTPS only, no credentials or ports, catalog hosts only', async () => {
  assert.throws(() => req.safeUrl('http://api.github.com/x'), /HTTPS/);
  assert.throws(() => req.safeUrl('https://user:pw@api.github.com/x'), /credentials/);
  assert.throws(() => req.safeUrl('https://api.github.com:8443/x'), /ports/);
  assert.throws(() => req.safeUrl('https://evil.example/x'), /catalog/);
  assert.throws(() => req.safeUrl('https://169.254.169.254/latest/meta-data'), /catalog/);
  assert.ok(req.safeUrl('https://api.github.com/users/x'));
  await assert.rejects(req.publicLookup('127.0.0.1'), /Private/);
  await assert.rejects(req.publicLookup('metadata.internal'), /Private hostname/);
  assert.equal(req.approxSameSite('api.github.com', 'API.github.com.'), true);
  assert.equal(req.approxSameSite('api.github.com', 'evil.github.com'), false);
  // Credential headers are host-scoped: a key header never travels to another host.
  assert.ok(!Object.keys(req.headersFor({ 'hibp-api-key': 'k', accept: 'application/json' }, 'api.github.com')).map(k => k.toLowerCase()).includes('hibp-api-key'));
  assert.ok(Object.keys(req.headersFor({ 'hibp-api-key': 'k' }, 'haveibeenpwned.com')).map(k => k.toLowerCase()).includes('hibp-api-key'));
});

test('secrets are redacted from strings and removed from objects; credential contents are dropped', () => {
  const text = 'GET https://x.example/a?apikey=ABCDEF123456&q=1 Authorization: Bearer abc.def.ghijklmnop sk-live-ABCDEFGHIJKLMNOPQRST ghp_' + 'a'.repeat(36) + ' AKIA' + 'B'.repeat(16) + ' dfp_secret123 "hibp-api-key":"0123456789abcdef"';
  const r = S.redactString(text, ['my-saved-key-123']);
  assert.doesNotMatch(r, /ABCDEF123456|abc\.def\.ghijklmnop|sk-live-ABCDEFGHIJKLMNOPQRST|ghp_a{10}|AKIAB{4}|dfp_secret123|0123456789abcdef/);
  assert.match(r, /q=1/);
  assert.equal(S.redactString('key is my-saved-key-123 here', ['my-saved-key-123']), 'key is [redacted key] here');
  const obj = { name: 'XposedOrNot', apiKey: 'k1', headers: { Authorization: 'Bearer t', accept: 'json' }, data: { records: [{ breachName: 'Forum', exposedDataCategories: ['Passwords'], password: 'hunter2', hash: 'deadbeef', salt: 's' }], stealer_logs: [{ url: 'x' }], session_id: 'abc', cookies: 'sid=1', tokenCount: 3 } };
  const out = S.sanitize(obj, { report: true });
  const json = JSON.stringify(out.value);
  assert.doesNotMatch(json, /k1|Bearer t|hunter2|deadbeef|"salt"|stealer|sid=1|"abc"/);
  assert.match(json, /"breachName":"Forum"/); assert.match(json, /"tokenCount":3/); assert.match(json, /"accept":"json"/);
  assert.ok(out.removed.includes('apiKey') && out.removed.includes('headers.Authorization') && out.removed.includes('data.stealer_logs'));
  const big = S.sanitize({ a: 'x'.repeat(5000), list: Array.from({ length: 300 }, (_, i) => i), deep: { a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } } }, { maxString: 100, maxArray: 10, maxDepth: 4 });
  assert.equal(big.a.length, 101); assert.equal(big.list.length, 11); assert.equal(big.deep.a.b.c, '[truncated]');
  const loop = { x: 1 }; loop.self = loop; assert.equal(S.sanitize(loop).self, '[circular]');
  assert.equal(S.sanitize(JSON.parse('{"__proto__":{"polluted":1},"ok":1}')).polluted, undefined);
  assert.equal({}.polluted, undefined);
});

test('output encoding and export helpers neutralise injection', () => {
  assert.equal(S.escapeHtml('<img src=x onerror="a(\'1\')">`'), '&lt;img src=x onerror=&quot;a(&#39;1&#39;)&quot;&gt;&#96;');
  assert.equal(S.csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(S.csvCell('@SUM(1)'), '"\'@SUM(1)"');
  assert.equal(S.safeHref('javascript:alert(1)'), null); assert.equal(S.safeHref('data:text/html,x'), null);
  assert.equal(S.safeHref('https://example.org/a'), 'https://example.org/a');
  const exp = sec.sanitizeExport({ settings: { keys: { hibp: { apiKey: 'zzz' } } }, note: 'password=hunter22' });
  assert.doesNotMatch(JSON.stringify(exp), /zzz|hunter22/);
  assert.equal(sec.safeMessage('fail\nwith key=SECRET1234 and\u0007bell', []), 'fail with key=[redacted] and bell');
});

test('local API token: random per launch, injected into the served page, compared in constant time', () => {
  const a = sec.createToken(), b = sec.createToken();
  assert.notEqual(a, b); assert.ok(a.length >= 40);
  assert.match(sec.injectToken('<html><head><title>x</title>', a), new RegExp('<head><meta name="lattice-api-token" content="' + a + '">'));
  assert.throws(() => sec.injectToken('<head>', '"><script>'), /Invalid/);
  assert.equal(sec.tokenMatches({ headers: { 'x-lattice-token': a } }, a), true);
  assert.equal(sec.tokenMatches({ headers: { 'x-lattice-token': b } }, a), false);
  assert.equal(sec.tokenMatches({ headers: {} }, a), false);
  assert.throws(() => sec.assertToken({ headers: {} }, a), e => e.status === 401);
});

test('credential store keeps keys out of plain files and reports whether it is OS-backed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-cred-'));
  const store = new CredentialStore({ dataDir: dir, backend: 'file' });
  assert.equal(store.status().osBacked, false); assert.match(store.status().label, /not OS-backed/);
  await store.set('haveibeenpwned', 'hibp-0123456789abcdef');
  assert.deepEqual(store.list().map(x => [x.provider, x.last4, x.backend]), [['haveibeenpwned', 'cdef', 'file']]);
  const onDisk = fs.readFileSync(path.join(dir, 'credentials.json'), 'utf8');
  assert.doesNotMatch(onDisk, /0123456789abcdef/);
  assert.equal(await store.get('haveibeenpwned'), 'hibp-0123456789abcdef');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'credentials.json')).mode & 0o077, 0, 'owner-only');
  // Tampering is detected (authenticated encryption, provider bound as AAD).
  const idx = JSON.parse(onDisk); idx.providers.other = idx.providers.haveibeenpwned; fs.writeFileSync(path.join(dir, 'credentials.json'), JSON.stringify(idx));
  assert.equal(await store.get('other'), null);
  await assert.rejects(store.set('../etc', 'x'), /Invalid provider/);
  await assert.rejects(store.set('ok', 'line\nbreak'), /Invalid key/);
  assert.equal(await store.remove('haveibeenpwned'), true);
  assert.equal(await store.get('haveibeenpwned'), null);
  for (const b of ['dpapi', 'keychain', 'secret-service']) assert.equal(new CredentialStore({ dataDir: dir, backend: b }).status().osBacked, true);
});

async function freePort() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }

test('loopback server: provider health is readable, credentials and resets need the page token', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-sec-')), port = await freePort(), base = `http://127.0.0.1:${port}`, origin = base;
  const child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  try {
    let ok = false; for (let i = 0; i < 100 && !ok; i++) { try { ok = (await fetch(base + '/health')).ok; } catch {} if (!ok) await new Promise(r => setTimeout(r, 50)); }
    assert.ok(ok, 'server started');
    const page = await (await fetch(base + '/')).text();
    const token = (page.match(/<meta name="lattice-api-token" content="([A-Za-z0-9_-]+)">/) || [])[1];
    assert.ok(token, 'token in served page');
    const again = await (await fetch(base + '/')).text();
    assert.ok(again.includes(token), 'stable for the launch');
    const health = await (await fetch(base + '/provider-health')).json();
    assert.ok(Array.isArray(health.providers) && health.historyHours === 24);
    const j = { 'Content-Type': 'application/json', Origin: origin };
    // A blocked private destination is refused before any request and recorded as a policy error, without the path.
    assert.equal((await fetch(base + '/proxy', { method: 'POST', headers: j, body: JSON.stringify({ url: 'https://127.0.0.1/secret-path', method: 'GET' }) })).status, 403);
    // Credentials: no token -> 401; cross-origin -> 403; with token -> stored, listed masked, readable.
    assert.equal((await fetch(base + '/credentials', { method: 'POST', headers: j, body: JSON.stringify({ provider: 'haveibeenpwned', key: 'hibp-key-999999' }) })).status, 401);
    assert.equal((await fetch(base + '/credentials', { method: 'POST', headers: { ...j, Origin: 'http://evil.test', 'X-Lattice-Token': token }, body: JSON.stringify({ provider: 'x', key: 'y-123456' }) })).status, 403);
    assert.equal((await fetch(base + '/credentials', { headers: { Origin: origin } })).status, 401);
    const set = await fetch(base + '/credentials', { method: 'POST', headers: { ...j, 'X-Lattice-Token': token }, body: JSON.stringify({ provider: 'haveibeenpwned', key: 'hibp-key-999999' }) });
    assert.equal(set.status, 200);
    const list = await (await fetch(base + '/credentials', { headers: { Origin: origin, 'X-Lattice-Token': token } })).json();
    assert.deepEqual(list.credentials.map(c => [c.provider, c.last4]), [['haveibeenpwned', '9999']]);
    assert.equal(list.store.osBacked, false);
    assert.doesNotMatch(JSON.stringify(list), /hibp-key-999999/);
    const one = await (await fetch(base + '/credentials/haveibeenpwned', { headers: { Origin: origin, 'X-Lattice-Token': token } })).json();
    assert.equal(one.key, 'hibp-key-999999');
    assert.equal((await fetch(base + '/credentials/haveibeenpwned', { headers: { Origin: origin } })).status, 401);
    assert.equal((await fetch(base + '/provider-health/reset', { method: 'POST', headers: j })).status, 401);
    assert.equal((await fetch(base + '/provider-health/reset', { method: 'POST', headers: { ...j, 'X-Lattice-Token': token } })).status, 200);
    assert.doesNotMatch(fs.readFileSync(path.join(dir, 'credentials.json'), 'utf8'), /hibp-key-999999/);
  } finally { child.kill(); }
});
