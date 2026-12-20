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
  censys: ['api.platform.censys.io', [200, { result: { balance: 100 } }], [401, { title: 'Unauthorized' }]],
  fullhunt: ['fullhunt.io', [200, { status: 200, user: {} }], [401, { status: 401, message: 'Unauthorized' }]],
  netlas: ['app.netlas.io', [200, { plan: { name: 'Community' } }], [401, { detail: 'Invalid token.' }]],
  criminalip: ['api.criminalip.io', [200, { status: 200, message: 'success', data: {} }], [200, { status: 401, message: 'invalid api key' }]],
  whoisxml: ['user.whoisxmlapi.com', [200, { data: [] }], [401, { code: 401, messages: 'Access restricted' }]],
  dnsdumpster: ['api.dnsdumpster.com', [200, { a: [] }], [401, { error: 'Invalid API key' }]],
  ipqualityscore: ['www.ipqualityscore.com', [200, { success: true, fraud_score: 0 }], [200, { success: false, message: 'Invalid or unauthorized key. Please check the API key and try again.' }]],
  ipgeolocation: ['api.ipgeolocation.io', [200, { ip: '8.8.8.8' }], [401, { message: 'Provided API key is not valid.' }]],
  ipdata: ['api.ipdata.co', [200, { ip: '8.8.8.8' }], [401, { message: 'You have not provided a valid API Key.' }]],
  pulsedive: ['pulsedive.com', [404, { error: 'Indicator not found.' }], [401, { error: 'Invalid API key.' }]],
  abusech: ['threatfox-api.abuse.ch', [200, { query_status: 'no_result' }], [401, { query_status: 'unknown_auth_key' }]],
  safebrowsing: ['safebrowsing.googleapis.com', [200, {}], [400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }]],
  hybridanalysis: ['www.hybrid-analysis.com', [200, { auth_level: 100 }], [401, { message: 'Invalid API key' }]],
  zerobounce: ['api.zerobounce.net', [200, { Credits: '120' }], [200, { Credits: '-1' }]],
  neverbounce: ['api.neverbounce.com', [200, { status: 'success', credits_info: {} }], [200, { status: 'auth_failure', message: 'Invalid API key' }]],
  kickbox: ['api.kickbox.com', [200, { balance: 10, success: true }], [401, { success: false, message: 'Unauthorized' }]],
  numlookup: ['api.numlookupapi.com', [200, { quotas: { month: {} } }], [401, { message: 'Invalid authentication credentials' }]],
  twilio: ['lookups.twilio.com', [200, { valid: true }], [401, { code: 20003, message: 'Authenticate' }]],
  blockcypher: ['api.blockcypher.com', [200, { token: 'x', limits: {} }], [401, { error: 'Unauthorized' }]],
  blockchair: ['api.blockchair.com', [200, { data: { valid_until: 'x' } }], [402, { data: null, context: { code: 402, error: 'Invalid API token' } }]],
  nvidia: ['integrate.api.nvidia.com', [200, { choices: [] }], [401, { status: 401, title: 'Unauthorized' }]],
};

test('every settings provider has a tester and a mock case', () => {
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'frontend', 'workbench', 'settings.js'), 'utf8');
  const fields = [...src.slice(src.indexOf('__lattice_env.fields = [')).matchAll(/\["([a-z]+)", "/g)].map((m) => m[1]);
  assert.ok(fields.length >= 39, 'at least 39 providers in settings');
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
    const b64 = Buffer.from(KEY).toString('base64');
    assert.ok(url.includes(encodeURIComponent(KEY)) || Object.values(opts.headers).some((v) => String(v).includes(KEY) || String(v) === 'Basic ' + b64), 'the key is sent');
    // A key in a header must survive request.cjs's host-scoped credential filter.
    const sent = require('../server/request.cjs').headersFor(opts.headers, host);
    for (const [h, v] of Object.entries(opts.headers)) if (String(v).includes(KEY) || String(v).includes(b64)) assert.equal(sent[h.toLowerCase()], v, h + ' is allowed for ' + host);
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

test('provider-specific answers for the added providers', async () => {
  const st = async (id, status, body) => (await KT.testKey(id, KEY, { requestImpl: mock(status, body) })).state;
  assert.equal(await st('ipqualityscore', 200, { success: false, message: 'You have exceeded your request quota of 5000 per month.' }), 'rate_limited');
  assert.equal(await st('ipqualityscore', 200, { success: false, message: 'Something odd' }), 'unreachable');
  assert.equal(await st('ipdata', 403, { message: 'You have exceeded your quota.' }), 'rate_limited');
  assert.equal(await st('ipdata', 403, { message: 'Forbidden' }), 'invalid');
  assert.equal(await st('pulsedive', 200, { error: 'Rate limit exceeded.' }), 'rate_limited');
  assert.equal(await st('pulsedive', 404, '<html>missing</html>'), 'unreachable', 'a bare 404 is not a key verdict');
  assert.equal(await st('criminalip', 200, { status: 429, message: 'limit' }), 'rate_limited');
  assert.equal(await st('abusech', 200, '<html>portal</html>'), 'unreachable');
  assert.equal(await st('safebrowsing', 400, { error: { message: 'Invalid JSON payload' } }), 'unreachable', 'a request error is not a key verdict');
  const sb = await KT.testKey('safebrowsing', KEY, { requestImpl: mock(403, { error: { status: 'PERMISSION_DENIED' } }) });
  assert.equal(sb.state, 'invalid'); assert.match(sb.message, /not enabled/);
  assert.equal(await st('zerobounce', 200, { error: 'x' }), 'unreachable');
  assert.equal(await st('neverbounce', 200, { status: 'throttle_triggered' }), 'rate_limited');
  assert.equal(await st('neverbounce', 200, { status: 'general_failure' }), 'unreachable');
  const kb = await KT.testKey('kickbox', KEY, { requestImpl: mock(403, { success: false, message: 'Insufficient balance' }) });
  assert.equal(kb.state, 'valid'); assert.match(kb.message, /no verification credits/);
  assert.equal(await st('kickbox', 403, { success: false, message: 'Forbidden' }), 'invalid');
  assert.equal(await st('blockchair', 402, { context: { code: 402, error: 'Limit exceeded' } }), 'rate_limited');
  assert.equal(await st('blockchair', 430, {}), 'rate_limited');
  // Twilio: the "SID:token" key goes only as HTTP Basic credentials to lookups.twilio.com.
  const tw = mock(200, { valid: true });
  const SID_TOKEN = 'AC' + 'f'.repeat(32) + ':' + 't'.repeat(32); // synthetic, built at run time
  await KT.testKey('twilio', SID_TOKEN, { requestImpl: tw });
  assert.equal(tw.calls[0].opts.headers.authorization, 'Basic ' + Buffer.from(SID_TOKEN).toString('base64'));
  assert.doesNotMatch(tw.calls[0].url, /ACfff/);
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
  for (const id of KT.ids) assert.doesNotMatch(id, /hudson|proxynova|breachdirectory|dehashed|snusbase|leakcheck|intelx|leakix|hlr/i);
  for (const h of KT.HOSTS) assert.doesNotMatch(h, /hudsonrock|proxynova|breachdirectory|dehashed|snusbase|leakcheck|intelx|leakix|hlr/i);
  // Twilio Lookup is tested with a basic lookup only: no caller-name or SIM-swap package.
  assert.doesNotMatch(KT.PROVIDERS.twilio.req('x').url, /fields=|caller_name|sim_swap|identity/i);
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

test('wired lookups: IPinfo, GreyNoise, IPQualityScore, Pulsedive (IP/Domain) and Numlookup (Phone) are keyed, switchable and catalogued', () => {
  const fs = require('node:fs'), read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const ip = read('frontend/modules/ip-domain.js'), phone = read('frontend/modules/phone.js'), prefs = require('../frontend/runtime/search-prefs.js');
  const { isAllowedHost } = require('../server/catalog/registry.cjs');
  for (const [id, host] of [['ipinfo', 'ipinfo.io'], ['greynoise', 'api.greynoise.io'], ['ipqualityscore', 'www.ipqualityscore.com'], ['pulsedive', 'pulsedive.com']]) {
    assert.match(ip, new RegExp('__lattice_env\\.keyed\\(\\s*ctx,\\s*"' + id + '"'), id + ' runs through keyed()');
    assert.ok(prefs.PROVIDERS.ip.some(([x]) => x === id), id + ' can be switched off for IP lookups');
    assert.equal(isAllowedHost(host), true, host + ' is in the source catalog');
  }
  assert.match(phone, /__lattice_env\.keyed\(\s*ctx,\s*"numlookup"/);
  assert.ok(prefs.PROVIDERS.phone.some(([x]) => x === 'numlookup'));
  assert.equal(isAllowedHost('api.numlookupapi.com'), true);
  // Not-applicable to ranges, never a negative.
  assert.match(ip, /"IPinfo", "GreyNoise", "IPQualityScore IP reputation", "Pulsedive"\]/);
  // IPQualityScore carries its key in the path: redacted in records and never cached by URL.
  const t = read('frontend/engine/core-transport.js');
  assert.match(t, /ipqualityscore\\\.com\$\/i\.test\(u\.hostname\)\) u\.pathname = u\.pathname\.replace/);
  assert.match(t, /ipqualityscore\\\.com\$\/i\.test\(parsed\.hostname\)\) return null/);
});
