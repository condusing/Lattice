'use strict';
// Settings > API keys > Test: the generic key tester (server/key-test.cjs)
// against mocked HTTP answers for every provider, plus the /key-test route
// guard. Nothing leaves the machine; keys are synthetic.
const test = require('node:test'), assert = require('node:assert/strict');
const path = require('node:path');
const KT = require('../server/key-test.cjs');
const KEY = 'k3yValue0123456789abcdef0123456789';

// A mock transport: records the request and answers with a fixed status/body.
function mock(status, body, { throws = false } = {}) {
  const calls = [];
  const fn = async (url, opts) => { calls.push({ url, opts }); if (throws) throw new Error('connect ECONNREFUSED ' + url); return { status, body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body ?? {})) }; };
  fn.calls = calls;
  return fn;
}

// Per provider: the host the key may go to, and a valid / invalid answer from that provider.
const CASES = {
  footprint: ['api.digifootprint.dev', [400, { error: { code: 'validation_error' } }], [401, { error: { code: 'invalid_api_key' } }]],
  hibp: ['haveibeenpwned.com', [200, { SubscriptionName: 'Pwned 1' }], [401, { statusCode: 401 }]],
  intelbase: ['api.intelbase.is', [422, { detail: 'email required' }], [401, '']],
  github: ['api.github.com', [200, { resources: {} }], [401, { message: 'Bad credentials' }]],
  hunter: ['api.hunter.io', [200, { data: { email: 'x' } }], [401, { errors: [{ id: 'authentication_failed' }] }]],
  abstract: ['phonevalidation.abstractapi.com', [200, { valid: true }], [401, { error: { code: 'unauthorized' } }]],
  numverify: ['apilayer.net', [200, { valid: true, number: '14158586273' }], [200, { success: false, error: { code: 101, type: 'invalid_access_key' } }]],
  veriphone: ['api.veriphone.io', [200, { active: true, limit: 1000, counter: 1 }], [401, { status: 'error', code: 401, type: 'Unauthorized' }]],
  shodan: ['api.shodan.io', [200, { plan: 'dev' }], [401, '<html>401 Unauthorized</html>']],
  abuseipdb: ['api.abuseipdb.com', [200, { data: { ipAddress: '8.8.8.8' } }], [401, { errors: [{ status: 401 }] }]],
  virustotal: ['www.virustotal.com', [200, { data: {} }], [401, { error: { code: 'WrongCredentialsError' } }]],
  securitytrails: ['api.securitytrails.com', [200, { success: true }], [401, 'Please check user credentials']],
  etherscan: ['api.etherscan.io', [200, { status: '1', message: 'OK', result: { ethusd: '1' } }], [200, { status: '0', message: 'NOTOK', result: 'Invalid API Key (#err2)' }]],
  ipinfo: ['ipinfo.io', [200, { token: 'x', requests: {} }], [403, { status: 403, error: { title: 'Unknown token' } }]],
  greynoise: ['api.greynoise.io', [200, { offering: 'community' }], [401, { message: 'unauthorized' }]],
  urlscan: ['urlscan.io', [200, { limits: {} }], [401, { message: 'API key supplied but not found in database!' }]],
  otx: ['otx.alienvault.com', [200, { username: 'x' }], [403, { detail: 'Authentication required' }]],
  emailrep: ['emailrep.io', [200, { reputation: 'high' }], [401, { status: 'fail', reason: 'invalid api key' }]],
  nvidia: ['integrate.api.nvidia.com', [200, { choices: [] }], [401, { status: 401, title: 'Unauthorized' }]],
};

test('every settings provider has a tester and a mock case', () => {
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'frontend', 'workbench', 'settings.js'), 'utf8');
  const fields = [...src.slice(src.indexOf('__lattice_env.fields = [')).matchAll(/\["([a-z]+)", "/g)].map((m) => m[1]);
  assert.ok(fields.length >= 19, 'at least 19 providers in settings');
  for (const id of fields) { assert.ok(KT.PROVIDERS[id], 'tester for ' + id); assert.ok(CASES[id], 'mock case for ' + id); }
  assert.deepEqual(Object.keys(CASES).sort(), KT.ids.slice().sort());
});

for (const [id, [host, ok, bad]] of Object.entries(CASES)) {
  test(id + ': valid, invalid, rate-limited, unreachable; key only to ' + host + ' and never echoed', async () => {
    const good = mock(...ok);
    const r1 = await KT.testKey(id, KEY, { requestImpl: good });
    assert.equal(r1.state, 'valid', id + ' valid'); assert.equal(r1.label, 'Valid');
    assert.equal(good.calls.length, 1);
    const { url, opts } = good.calls[0];
    assert.equal(new URL(url).hostname, host);
    assert.equal(new URL(url).protocol, 'https:');
    assert.equal(opts.allowHost(host), true); assert.equal(opts.allowHost('evil.example'), false);
    assert.equal(opts.maxRedirects, 0, 'no redirects carry the key elsewhere');
    assert.ok(url.includes(encodeURIComponent(KEY)) || Object.values(opts.headers).some((v) => String(v).includes(KEY)), 'the key is sent');
    const r2 = await KT.testKey(id, KEY, { requestImpl: mock(...bad) });
    assert.equal(r2.state, 'invalid', id + ' invalid'); assert.equal(r2.label, 'Invalid key');
    const r3 = await KT.testKey(id, KEY, { requestImpl: mock(429, { message: 'Too many requests' }) });
    assert.equal(r3.state, 'rate_limited', id + ' 429'); assert.equal(r3.label, 'Rate-limited');
    const r4 = await KT.testKey(id, KEY, { requestImpl: mock(0, '', { throws: true }) });
    assert.equal(r4.state, 'unreachable'); assert.equal(r4.label, "Couldn't reach");
    assert.match(r4.message, /not a verdict on the key/);
    const r5 = await KT.testKey(id, KEY, { requestImpl: mock(503, '<html>down</html>') });
    assert.equal(r5.state, 'unreachable', 'a 5xx is unknown, never invalid');
    for (const r of [r1, r2, r3, r4, r5]) assert.doesNotMatch(JSON.stringify(r), new RegExp(KEY), 'key never in the result');
  });
}

test('provider-specific answers: APILayer body errors, Etherscan rate limit, Veriphone 402, GitHub secondary limit', async () => {
  assert.equal((await KT.testKey('numverify', KEY, { requestImpl: mock(200, { success: false, error: { code: 104 } }) })).state, 'rate_limited');
  const https = await KT.testKey('numverify', KEY, { requestImpl: mock(200, { success: false, error: { code: 105 } }) });
  assert.equal(https.state, 'valid'); assert.match(https.message, /HTTPS/);
  assert.equal((await KT.testKey('numverify', KEY, { requestImpl: mock(200, { success: false, error: { code: 999 } }) })).state, 'unreachable');
  assert.equal((await KT.testKey('etherscan', KEY, { requestImpl: mock(200, { status: '0', result: 'Max rate limit reached' }) })).state, 'rate_limited');
  assert.equal((await KT.testKey('etherscan', KEY, { requestImpl: mock(200, { status: '0', result: 'Something else' }) })).state, 'unreachable');
  const vp = await KT.testKey('veriphone', KEY, { requestImpl: mock(402, {}) });
  assert.equal(vp.state, 'valid'); assert.match(vp.message, /no credits/);
  assert.equal((await KT.testKey('veriphone', KEY, { requestImpl: mock(200, '<html>portal</html>') })).state, 'unreachable', 'a 200 that is not Veriphone stays unknown');
  assert.equal((await KT.testKey('urlscan', KEY, { requestImpl: mock(400, { message: 'Invalid API key format', status: 400 }) })).state, 'invalid');
  assert.equal((await KT.testKey('urlscan', KEY, { requestImpl: mock(400, { message: 'Bad request' }) })).state, 'unreachable');
  assert.equal((await KT.testKey('github', KEY, { requestImpl: mock(403, { message: 'API rate limit exceeded' }) })).state, 'rate_limited');
});

test('input validation: unknown provider and empty or odd keys are refused without a request', async () => {
  const m = mock(200, {});
  await assert.rejects(KT.testKey('__proto__', KEY, { requestImpl: m }), { status: 400 });
  await assert.rejects(KT.testKey('dehashed', KEY, { requestImpl: m }), { status: 400 });
  await assert.rejects(KT.testKey('hibp', '', { requestImpl: m }), { status: 400 });
  await assert.rejects(KT.testKey('hibp', 'a b', { requestImpl: m }), { status: 400 });
  await assert.rejects(KT.testKey('hibp', 'x'.repeat(401), { requestImpl: m }), { status: 400 });
  assert.equal(m.calls.length, 0);
});

test('hard rules: no stealer-log or raw-credential sources, no HLR', () => {
  for (const id of KT.ids) assert.doesNotMatch(id, /hudson|proxynova|breachdirectory|dehashed|snusbase|hlr/i);
  for (const h of KT.HOSTS) assert.doesNotMatch(h, /hudsonrock|proxynova|breachdirectory|dehashed|snusbase|hlr/i);
});

test('/key-test route: needs the local token, refuses unknown providers, never echoes the key', async () => {
  const fs = require('node:fs'), os = require('node:os'), net = require('node:net'), { spawn } = require('node:child_process');
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-keytest-'));
  const child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dataDir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port;
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
    const html = await (await fetch(base + '/lattice.html')).text();
    const token = /name="lattice-api-token" content="([^"]+)"/.exec(html)[1];
    const post = (body, headers = {}) => fetch(base + '/key-test', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) });
    assert.equal((await post({ provider: 'hibp', key: KEY })).status, 401, 'token required');
    const bad = await post({ provider: 'snusbase', key: KEY }, { 'x-lattice-token': token });
    assert.equal(bad.status, 400);
    assert.doesNotMatch(await bad.text(), new RegExp(KEY));
    const empty = await post({ provider: 'hibp', key: '' }, { 'x-lattice-token': token });
    assert.equal(empty.status, 400);
  } finally { child.kill(); await new Promise((r) => child.once('exit', r)); fs.rmSync(dataDir, { recursive: true, force: true }); }
});
