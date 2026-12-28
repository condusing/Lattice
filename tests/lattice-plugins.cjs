'use strict';
// Plugins (server/plugins.cjs + server/plugin-worker.cjs): manifest checks,
// the sandbox, ctx.fetch rules, anonymity routing, limits, output schema,
// credential redaction, candidate forcing, disabled-by-default and the
// token-protected endpoints. Offline: every upstream is mocked.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn } = require('node:child_process');
const root = path.join(__dirname, '..');
const P = require('../server/plugins.cjs');
const A = require('../server/anonymity.cjs');
const R = require('../server/request.cjs');
const KT = require('../server/key-test.cjs');

const HOST = 'api.lattice-plugin-fixture.dev';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-plugins-'));
const manifest = (extra = {}) => ({ id: 'fixture', name: 'Fixture', version: '1.0.0', modules: ['email', 'username'], hosts: [HOST], description: 'Test plugin.', limitations: 'Test only.', ...extra });
function pluginSource(body, m = manifest()) { return `'use strict';\nexports.manifest = ${JSON.stringify(m)};\nexports.lookup = async function lookup(query, ctx) {\n${body}\n};\n`; }
function okResponse(obj, status = 200, headers = { 'content-type': 'application/json' }) { return { status, headers, body: Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)) }; }
function mockRequest(answer = () => okResponse({ ok: true })) { const calls = []; const fn = async (url, opts) => { calls.push({ url, opts }); return answer(url, opts); }; fn.calls = calls; return fn; }
// A plugin host over a temporary data folder with one plugin file in it.
async function hostWith(source, { request = mockRequest(), credentials = null, limits = {}, enable = true, id = 'fixture' } = {}) {
  const dataDir = tmp();
  fs.mkdirSync(path.join(dataDir, 'plugins'));
  fs.writeFileSync(path.join(dataDir, 'plugins', id + '.cjs'), source);
  const host = P.create({ dataDir, appDir: tmp(), request, credentials, limits });
  if (enable) await host.setEnabled(id, true);
  return { host, dataDir, request };
}
function memoryCredentials(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { list: () => [...map.keys()].map((p) => ({ provider: p, last4: map.get(p).slice(-4) })), get: async (p) => map.get(p) ?? null, set: async (p, k) => { map.set(p, k); return { provider: p, last4: k.slice(-4), backend: 'memory' }; }, remove: async (p) => map.delete(p), map };
}

/* ---------------- manifest ---------------- */
test('manifest validation: accepts a good manifest and both bundled examples, rejects the rest', async () => {
  assert.equal(P.validateManifest(manifest()).ok, true);
  assert.equal(P.validateManifest(manifest({ needsKey: { in: 'header', name: 'X-Api-Key' }, keyTest: { url: 'https://' + HOST + '/me' } })).ok, true);
  assert.equal(P.validateManifest(manifest({ needsKey: { query: 'apikey' } })).manifest.needsKey.in, 'query');
  const bad = {
    'missing id': { id: undefined }, 'uppercase id': { id: 'Fixture' }, 'no hosts': { hosts: [] }, 'ip host': { hosts: ['8.8.8.8'] },
    'localhost': { hosts: ['localhost'] }, 'local suffix': { hosts: ['printer.local'] }, 'url not host': { hosts: ['https://' + HOST] },
    'uppercase host': { hosts: ['API.Example.com'] }, 'wildcard': { hosts: ['*.example.org'] }, 'unknown module': { modules: ['image'] },
    'no modules': { modules: [] }, 'bad version': { version: 'one' }, 'cookie key header': { needsKey: { in: 'header', name: 'cookie' } },
    'host key header': { needsKey: { header: 'host' } }, 'bad key spec': { needsKey: { in: 'body', name: 'k' } }, 'no description': { description: '' },
    'unknown field': { run: 'x' }, 'keyTest off-host': { needsKey: { header: 'x-key' }, keyTest: { url: 'https://other.example.org/me' } }, 'markup name': { name: '<b>x</b>' },
  };
  for (const [label, extra] of Object.entries(bad)) assert.equal(P.validateManifest(manifest(extra)).ok, false, label);
  assert.equal(P.validateManifest(null).ok, false);
  assert.equal(P.validateManifest([]).ok, false);
  const host = P.create({ dataDir: tmp(), appDir: root });
  const listed = await host.list();
  const ids = listed.plugins.map((p) => p.id).sort();
  assert.deepEqual(ids, ['hackertarget-hostsearch', 'shodan-internetdb']);
  for (const p of listed.plugins) { assert.equal(p.valid, true, p.file); assert.equal(p.source, 'example'); }
});

test('a plugin with an invalid manifest or that throws on load is listed with an error and cannot run', async () => {
  const dataDir = tmp(); fs.mkdirSync(path.join(dataDir, 'plugins'));
  fs.writeFileSync(path.join(dataDir, 'plugins', 'bad.cjs'), pluginSource('return {status:"ok"}', manifest({ hosts: ['127.0.0.1'] })));
  fs.writeFileSync(path.join(dataDir, 'plugins', 'boom.cjs'), "require('fs'); exports.lookup = async () => ({});");
  fs.writeFileSync(path.join(dataDir, 'plugins', 'nolookup.cjs'), 'exports.manifest = ' + JSON.stringify(manifest({ id: 'nolookup' })) + ';');
  const host = P.create({ dataDir, appDir: tmp() });
  const { plugins } = await host.list();
  assert.equal(plugins.length, 3);
  for (const p of plugins) { assert.equal(p.valid, false, p.file); assert.equal(p.enabled, false); assert.ok(p.error); }
  assert.match(plugins.find((p) => p.file === 'boom.cjs').error, /cannot load modules/);
  assert.match(plugins.find((p) => p.file === 'bad.cjs').error, /hosts/);
  await assert.rejects(host.setEnabled('fixture', true), (e) => e.status === 404);
});

/* ---------------- sandbox ---------------- */
test('sandbox: no require(fs/child_process/http), no process, no global fetch, no Buffer, no timers, no eval or Function escape', async () => {
  const body = `
    const tryIt = (f) => { try { const v = f(); return v === undefined ? 'undefined' : typeof v; } catch (e) { return 'blocked: ' + String(e.message).slice(0, 80); } };
    return { status: 'ok', data: {
      fs: tryIt(() => require('fs')), child: tryIt(() => require('child_process')), http: tryIt(() => require('node:https')), net: tryIt(() => require('net')),
      process: typeof process, fetch: typeof fetch, Buffer: typeof Buffer, setTimeout: typeof setTimeout, globalRequire: typeof globalThis.require === 'function' ? 'stub' : 'none',
      evalEscape: tryIt(() => eval('process')), fnEscape: tryIt(() => Function('return process')()),
      ctorEscape: tryIt(() => ctx.fetch.constructor.constructor('return process')()),
      asyncCtorEscape: tryIt(() => (async () => {}).constructor('return process')),
      thisEscape: tryIt(() => this && this.constructor && this.constructor.constructor('return process')()),
      globalProcess: tryIt(() => globalThis.process.mainModule),
      wasm: typeof WebAssembly === 'object' ? tryIt(() => new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]))) : 'none',
    } };`;
  const { host } = await hostWith(pluginSource(body));
  const r = await host.run('fixture', 'email', 'a@example.com');
  assert.equal(r.status, 'ok', r.message);
  const d = r.data;
  for (const k of ['fs', 'child', 'http', 'net']) assert.match(d[k], /^blocked: Plugins cannot load modules/, k);
  assert.equal(d.process, 'undefined'); assert.equal(d.fetch, 'undefined'); assert.equal(d.Buffer, 'undefined'); assert.equal(d.setTimeout, 'undefined');
  for (const k of ['evalEscape', 'fnEscape', 'ctorEscape', 'asyncCtorEscape', 'globalProcess']) assert.match(d[k], /^blocked/, k);
  assert.match(d.thisEscape, /^(blocked|undefined)/);
  assert.ok(d.wasm === 'none' || /^blocked/.test(d.wasm), 'WebAssembly compilation is off');
});

/* ---------------- ctx.fetch rules ---------------- */
test('ctx.fetch: refuses hosts outside the manifest, http, ports, credentials in URLs and other methods; nothing is sent', async () => {
  const req = mockRequest();
  const body = `
    const out = {};
    for (const [k, u, o] of [['evil', 'https://evil.example.org/x'], ['sub', 'https://x.${HOST}/'], ['http', 'http://${HOST}/'], ['port', 'https://${HOST}:8443/'], ['creds', 'https://u:p@${HOST}/'], ['local', 'https://localhost/'], ['put', 'https://${HOST}/', { method: 'PUT' }], ['bad', 'not a url']]) {
      try { await ctx.fetch(u, o); out[k] = 'sent'; } catch (e) { out[k] = String(e.message); }
    }
    return { status: 'ok', data: out };`;
  const { host } = await hostWith(pluginSource(body), { request: req });
  const r = await host.run('fixture', 'email', 'a@example.com');
  assert.equal(r.status, 'ok');
  assert.match(r.data.evil, /not in this plugin's manifest/);
  assert.match(r.data.sub, /not in this plugin's manifest/);
  assert.match(r.data.http, /Only https/);
  assert.match(r.data.port, /ports/);
  assert.match(r.data.creds, /Credentials/);
  assert.match(r.data.local, /not in this plugin's manifest/);
  assert.match(r.data.put, /Only GET, POST and HEAD/);
  assert.match(r.data.bad, /Invalid URL/);
  assert.equal(req.calls.length, 0, 'no request left the server');
});

test('ctx.fetch: allowed host goes through request.cjs with the allowlist, size cap, timeout, no free headers; key is injected server-side and never visible to the plugin', async () => {
  const KEY = ['plk', 'live', 'Zq81xVt0Lm'].join('_');
  const req = mockRequest((url) => okResponse({ echoed: 'your key is ' + KEY, url: url.replace(KEY, 'K') }));
  const creds = memoryCredentials({ 'plugin.fixture': KEY });
  const body = `
    const r = await ctx.fetch('https://${HOST}/v1/lookup?' + ctx.query({ email: query }), { headers: { accept: 'application/json', cookie: 'sid=1', authorization: 'Bearer x', 'x-forwarded-for': '1.1.1.1' } });
    const d = await r.json();
    return { status: 'ok', data: { hasKey: ctx.hasKey, echoed: d.echoed, keys: Object.keys(ctx).sort().join(',') } };`;
  const { host } = await hostWith(pluginSource(body, manifest({ needsKey: { in: 'header', name: 'x-api-key' } })), { request: req, credentials: creds });
  const r = await host.run('fixture', 'email', 'a@example.com');
  assert.equal(r.status, 'ok', r.message);
  assert.equal(req.calls.length, 1);
  const { url, opts } = req.calls[0];
  assert.equal(new URL(url).hostname, HOST);
  assert.equal(new URL(url).searchParams.get('email'), 'a@example.com');
  assert.equal(opts.headers['x-api-key'], KEY, 'key added by the server');
  assert.deepEqual([...opts.credentialHeaders], ['x-api-key'], 'only the manifest key header is allowed as a credential');
  for (const h of ['cookie', 'authorization', 'x-forwarded-for']) assert.equal(opts.headers[h], undefined, h + ' dropped');
  assert.equal(opts.allowHost(HOST), true); assert.equal(opts.allowHost('evil.example.org'), false);
  assert.equal(opts.maxResponseBytes, P.LIMITS.maxResponseBytes);
  assert.equal(opts.timeoutMs, P.LIMITS.fetchTimeoutMs);
  assert.ok(opts.maxRedirects <= 2);
  assert.equal(r.data.hasKey, true);
  assert.doesNotMatch(JSON.stringify(r), new RegExp(KEY), 'the key never comes back');
  assert.match(r.data.echoed, /\[redacted key\]/);
  assert.equal(r.data.keys, 'fetch,hasKey,limits,log,module,query');
  // Query-parameter keys go in the URL, not in a header.
  const req2 = mockRequest();
  const { host: h2 } = await hostWith(pluginSource(`await ctx.fetch('https://${HOST}/x'); return { status: 'not_found' };`, manifest({ needsKey: { query: 'apikey' } })), { request: req2, credentials: memoryCredentials({ 'plugin.fixture': KEY }) });
  const r2 = await h2.run('fixture', 'username', 'someone');
  assert.equal(r2.status, 'not_found');
  assert.equal(new URL(req2.calls[0].url).searchParams.get('apikey'), KEY);
  assert.equal(req2.calls[0].opts.credentialHeaders, undefined);
  assert.match(r2.message, /not proof of absence/);
});

test('a keyed plugin without a key is not checked (unknown), and no request is made', async () => {
  const req = mockRequest();
  const { host } = await hostWith(pluginSource(`await ctx.fetch('https://${HOST}/'); return { status: 'ok' };`, manifest({ needsKey: { header: 'x-api-key' } })), { request: req, credentials: memoryCredentials() });
  const r = await host.run('fixture', 'email', 'a@example.com');
  assert.equal(r.status, 'not_configured');
  assert.match(r.message, /unknown, not a negative/);
  assert.equal(req.calls.length, 0);
});

test('request.cjs: plugin credential headers are per request only; the static map is not widened', () => {
  assert.equal(R.headersFor({ 'x-api-key': 'k' }, HOST)['x-api-key'], undefined);
  assert.equal(R.headersFor({ 'x-api-key': 'k' }, HOST, new Set(['x-api-key']))['x-api-key'], 'k');
  assert.equal(R.headersFor({ 'x-api-key': 'k' }, HOST)['x-api-key'], undefined, 'nothing persists between requests');
  assert.equal(R.headersFor({ cookie: 'a' }, HOST, new Set(['Cookie\r\n']))['cookie'], undefined);
});

/* ---------------- anonymity ---------------- */
test('anonymity: plugin requests take the request.cjs route (proxy open, kill switch, generic UA)', async () => {
  const opened = [];
  const prev = A.shared();
  A.setShared({ enabled: () => true, killSwitch: () => true, open: async (host, port) => { opened.push([host, port]); throw A.blocked('Blocked by the kill switch: the anonymity proxy is unreachable (test). Nothing was sent directly.'); }, status: () => ({}) });
  try {
    assert.equal(R.headersFor({ 'user-agent': 'PluginBot/1.0' }, HOST)['user-agent'], A.GENERIC_USER_AGENT, 'one generic UA while anonymity is on');
    // No request mock: the real server/request.cjs is used.
    const { host } = await hostWith(pluginSource(`try { await ctx.fetch('https://${HOST}/v1?q=' + encodeURIComponent(query)); return { status: 'ok' }; } catch (e) { return { status: 'unavailable', message: String(e.message).slice(0, 200) }; }`), { request: null });
    const r = await host.run('fixture', 'email', 'a@example.com');
    assert.deepEqual(opened, [[HOST, 443]], 'the tunnel was asked for the plugin host by name (DNS stays with the proxy)');
    assert.equal(r.status, 'unavailable');
    assert.match(r.message, /kill switch/);
    assert.match(r.message, /unknown, not a negative/);
  } finally { A.setShared(prev); }
});

/* ---------------- limits ---------------- */
test('limits: a hung lookup, an endless loop and a load-time loop all time out; the worker is stopped', async () => {
  const limits = { lookupTimeoutMs: 700 };
  for (const [label, body] of [['hang', 'await new Promise(() => {});'], ['loop', 'await Promise.resolve(); for (;;) {}']]) {
    const { host } = await hostWith(pluginSource(body), { limits });
    const t0 = Date.now();
    const r = await host.run('fixture', 'email', 'a@example.com');
    assert.equal(r.status, 'unavailable', label);
    assert.equal(r.code, 'timeout', label);
    assert.ok(Date.now() - t0 < 5000, label + ' stopped promptly');
  }
  // A request still in flight when the lookup times out is aborted, not left running.
  let aborted = false;
  const slow = async (url, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })); }, { once: true }));
  const { host: h3 } = await hostWith(pluginSource(`await ctx.fetch('https://${HOST}/slow'); return { status: 'ok' };`), { limits, request: slow });
  assert.equal((await h3.run('fixture', 'email', 'a@example.com')).code, 'timeout');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(aborted, true, 'in-flight plugin request aborted at the deadline');
  const dataDir = tmp(); fs.mkdirSync(path.join(dataDir, 'plugins'));
  fs.writeFileSync(path.join(dataDir, 'plugins', 'spin.cjs'), 'for (;;) {}');
  const { plugins } = await P.create({ dataDir, appDir: tmp() }).list();
  assert.equal(plugins[0].valid, false);
  assert.match(plugins[0].error, /timed out|could not be loaded/i);
});

test('limits: output size cap, request count cap and request body cap', async () => {
  const { host } = await hostWith(pluginSource(`return { status: 'ok', data: { big: 'x'.repeat(3000), list: Array.from({ length: 480 }, (_, i) => 'item-' + i + '-'.repeat(300)) } };`));
  const r = await host.run('fixture', 'email', 'a@example.com');
  assert.equal(r.status, 'unavailable');
  assert.equal(r.code, 'output_too_large');
  const req = mockRequest();
  const { host: h2 } = await hostWith(pluginSource(`let n = 0, err = ''; for (let i = 0; i < 20; i++) { try { await ctx.fetch('https://${HOST}/' + i); n++; } catch (e) { err = e.message; break; } } return { status: 'ok', data: { n, err } };`), { request: req });
  const r2 = await h2.run('fixture', 'email', 'a@example.com');
  assert.equal(r2.data.n, P.LIMITS.maxFetches);
  assert.match(r2.data.err, /exceeded/);
  assert.equal(req.calls.length, P.LIMITS.maxFetches);
  const { host: h3, request: req3 } = await hostWith(pluginSource(`try { await ctx.fetch('https://${HOST}/', { method: 'POST', body: 'x'.repeat(40000) }); return { status: 'ok' }; } catch (e) { return { status: 'unavailable', message: e.message }; }`));
  const r3 = await h3.run('fixture', 'email', 'a@example.com');
  assert.match(r3.message, /too large/);
  assert.equal(req3.calls.length, 0);
});

/* ---------------- schema ---------------- */
test('schema: malformed results are rejected and shown as unavailable (unknown), never negative', async () => {
  const cases = {
    'not an object': '"done"', 'array': '[]', 'null': 'null', 'bad status': '{ status: "found" }', 'negative status': '{ status: "clean" }',
    'unknown field': '{ status: "ok", identity: "Jane" }', 'data array': '{ status: "ok", data: [1] }', 'findings not array': '{ status: "ok", findings: {} }',
    'finding no value': '{ status: "ok", findings: [{ class: "observed", type: "email" }] }', 'finding bad type': '{ status: "ok", findings: [{ class: "observed", type: "ssn", value: "1" }] }',
    'finding unknown key': '{ status: "ok", findings: [{ class: "observed", type: "email", value: "a", score: 9 }] }', 'finding class not string': '{ status: "ok", findings: [{ class: 1, type: "email", value: "a" }] }',
    'too deep': '{ status: "ok", data: JSON.parse("[".repeat(0) + JSON.stringify({a:{b:{c:{d:{e:{f:{g:{h:{i:{j:1}}}}}}}}}})) }', 'message too long': '{ status: "ok", message: "x".repeat(600) }',
    'not json-serialisable': '{ status: "ok", data: { n: 10n } }', 'throws': '(() => { throw new Error("nope"); })()',
  };
  for (const [label, expr] of Object.entries(cases)) {
    const { host } = await hostWith(pluginSource('return ' + expr + ';'));
    const r = await host.run('fixture', 'email', 'a@example.com');
    assert.equal(r.status, 'unavailable', label);
    assert.match(r.message, /unknown, not a negative/, label);
    assert.equal(r.data, null, label);
  }
  // Direct validator checks.
  assert.equal(P.validateOutput({ status: 'ok', findings: [{ class: 'observed', type: 'email', value: 'a@b.co' }] }).ok, true);
  assert.equal(P.validateOutput({ status: 'ok', data: { a: 1 / 0 } }).ok, false);
});

test('modules and targets: a plugin only runs for its manifest modules with a valid target', async () => {
  const { host } = await hostWith(pluginSource(`return { status: 'ok' };`));
  await assert.rejects(host.run('fixture', 'phone', '+15555550100'), (e) => e.status === 400);
  await assert.rejects(host.run('fixture', 'email', 'not-an-email'), (e) => e.status === 400);
  await assert.rejects(host.run('fixture', 'image', 'x'), (e) => e.status === 400);
  assert.equal(P.validQuery('network', '8.8.8.8'), true); assert.equal(P.validQuery('network', 'example.org'), false);
  assert.equal(P.validQuery('domain', 'example.org'), true); assert.equal(P.validQuery('phone', '+442071838750'), true);
});

/* ---------------- redaction ---------------- */
test('redaction: credential fields, hashes, credential pairs, tokens and the plugin key are stripped from every output', async () => {
  const KEY = ['plk', 'test', 'Qw8Rt5Yu1Io'].join('_');
  const body = `return { status: 'ok', message: 'found with key ${KEY}', data: {
    breaches: [{ name: 'Forum', date: '2019-01-01', dataClasses: ['Emails'], password: 'hunter2', password_hash: 'x', hash: '5f4dcc3b5aa765d61d8327deb882cf99', salt: 'abc', cookies: 'sid=1' }],
    note: 'leak: a@b.co:hunter22 bcrypt $2b$12$abcdefghijklmnopqrstuuJ9n7xK1pQ2wE3rT4yU5iO6pA7sD8fG9h token=abcdefgh1234',
    api_key: 'k', session_id: 's', stealer_logs: [{ url: 'u', password: 'p' }], seed_phrase: 'w', authorization: 'Bearer abcdefghijkl',
  }, findings: [{ class: 'provider-reported', type: 'breach', value: 'Forum', note: 'sha1 ' + 'a'.repeat(40) }] };`;
  const { host } = await hostWith(pluginSource(body, manifest({ needsKey: { header: 'x-api-key' } })), { credentials: memoryCredentials({ 'plugin.fixture': KEY }) });
  const r = await host.run('fixture', 'email', 'a@example.com');
  assert.equal(r.status, 'ok', r.message);
  const text = JSON.stringify(r);
  for (const bad of ['hunter2', 'hunter22', '5f4dcc3b5aa765d61d8327deb882cf99', 'sid=1', 'stealer', 'seed_phrase', 'abcdefgh1234', 'Bearer abcdefghijkl', '$2b$12$', KEY, 'a'.repeat(40), '"salt"', '"api_key"', '"session_id"']) assert.ok(!text.includes(bad), 'removed: ' + bad);
  assert.equal(r.data.breaches[0].name, 'Forum');
  assert.equal(r.data.breaches[0].date, '2019-01-01');
  assert.deepEqual(r.data.breaches[0].dataClasses, ['Emails']);
});

/* ---------------- candidate forcing ---------------- */
test('candidate forcing: a plugin can never confirm identity', async () => {
  const body = `return { status: 'ok', data: { identity_confirmed: true, samePerson: true, nested: { isSamePerson: true, verified: true } }, findings: [
    { class: 'confirmed', type: 'account', value: 'github.com/someone' },
    { class: 'observed', type: 'person', value: 'Jane Doe' },
    { class: 'observed', type: 'name', value: 'J. Doe' },
    { class: 'provider-reported', type: 'email', value: 'x@y.co', confirmed: true },
    { class: 'observed', type: 'username', value: 'someone', confidence: 'certain' },
    { class: 'observed', type: 'location', value: 'Somewhere' },
    { class: 'candidate', type: 'account', value: 'a', confidence: 'high', identityConfirmed: true },
    { class: 'observed', type: 'domain', value: 'example.org', confidence: 'high' },
    { class: 'provider-reported', type: 'url', value: 'u', url: 'javascript:alert(1)' },
  ] };`;
  const { host } = await hostWith(pluginSource(body));
  const r = await host.run('fixture', 'username', 'someone');
  assert.equal(r.status, 'ok', r.message);
  assert.equal(r.identityConfirmed, false);
  const f = r.data.findings;
  assert.deepEqual(f.map((x) => x.class), ['candidate', 'candidate', 'candidate', 'candidate', 'candidate', 'candidate', 'candidate', 'observed', 'provider-reported']);
  assert.ok(f.every((x) => x.identityConfirmed === false));
  assert.ok(f.every((x) => !('confirmed' in x) && !('verified' in x)));
  assert.equal(f[0].forcedFrom, 'confirmed');
  assert.equal(f[6].confidence, 'medium', 'a candidate is never high confidence');
  assert.equal(f[7].confidence, 'high', 'observed technical facts keep their confidence');
  assert.equal(f[8].url, undefined, 'unsafe links are dropped');
  assert.equal(r.data.identity_confirmed, undefined); assert.equal(r.data.samePerson, undefined); assert.equal(r.data.nested.isSamePerson, undefined);
  assert.match(r.message, /set to candidate/);
});

/* ---------------- enable state ---------------- */
test('disabled by default; enabling pins the file hash, an edited file is disabled again', async () => {
  const dataDir = tmp(); fs.mkdirSync(path.join(dataDir, 'plugins'));
  const file = path.join(dataDir, 'plugins', 'fixture.cjs');
  fs.writeFileSync(file, pluginSource(`return { status: 'ok' };`));
  const host = P.create({ dataDir, appDir: root, request: mockRequest() });
  const first = await host.list();
  assert.ok(first.plugins.length >= 3);
  assert.ok(first.plugins.every((p) => p.enabled === false), 'every plugin, examples included, starts disabled');
  assert.deepEqual(await host.catalogEntries(), [], 'nothing in the catalog until enabled');
  await assert.rejects(host.run('fixture', 'email', 'a@example.com'), (e) => e.status === 409);
  await host.setEnabled('fixture', true);
  assert.equal((await host.run('fixture', 'email', 'a@example.com')).status, 'ok');
  const cat = await host.catalogEntries('email');
  assert.equal(cat.length, 1); assert.equal(cat[0].kind, 'plugin'); assert.equal(cat[0].verifiedIntegration, false); assert.deepEqual(cat[0].hosts, [HOST]);
  fs.writeFileSync(file, pluginSource(`return { status: 'ok', data: { changed: true } };`));
  const after = (await host.list()).plugins.find((p) => p.id === 'fixture');
  assert.equal(after.enabled, false); assert.equal(after.changedSinceEnabled, true);
  await assert.rejects(host.run('fixture', 'email', 'a@example.com'), (e) => e.status === 409);
  await host.setEnabled('fixture', false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'plugins.json'), 'utf8')).enabled.fixture, undefined);
});

test('plugin keys: stored as plugin.<id> in the credential store; the key test uses the manifest keyTest only', async () => {
  const creds = memoryCredentials();
  const { host } = await hostWith(pluginSource(`return { status: 'ok' };`, manifest({ needsKey: { header: 'x-api-key', label: 'Fixture API key' }, keyTest: { url: 'https://' + HOST + '/v1/me' } })), { credentials: creds });
  await host.setKey('fixture', 'abcd1234wxyz');
  assert.equal(creds.map.get('plugin.fixture'), 'abcd1234wxyz');
  const listed = (await host.list()).plugins.find((p) => p.id === 'fixture');
  assert.deepEqual({ set: listed.key.set, last4: listed.key.last4, required: listed.key.required, testable: listed.key.testable }, { set: true, last4: 'wxyz', required: true, testable: true });
  assert.doesNotMatch(JSON.stringify(listed), /abcd1234/);
  const req = mockRequest(() => okResponse({}, 401));
  const r = await KT.testPluginKey(listed, 'abcd1234wxyz', { requestImpl: req });
  assert.equal(r.state, 'invalid');
  assert.equal(req.calls[0].url, 'https://' + HOST + '/v1/me');
  assert.equal(req.calls[0].opts.headers['x-api-key'], 'abcd1234wxyz');
  assert.equal(req.calls[0].opts.maxRedirects, 0);
  assert.equal(req.calls[0].opts.allowHost('evil.example.org'), false);
  assert.doesNotMatch(JSON.stringify(r), /abcd1234/);
  assert.equal((await KT.testPluginKey({ ...listed, keyTest: null }, 'abcd1234wxyz', { requestImpl: req })).state, 'untested');
  await host.setKey('fixture', null);
  assert.equal(creds.map.has('plugin.fixture'), false);
});

/* ---------------- endpoints ---------------- */
test('endpoints: /plugins needs the API token and same origin; plugin keys are never readable; catalog lists enabled plugins', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'plugins'));
  fs.writeFileSync(path.join(dir, 'plugins', 'fixture.cjs'), pluginSource(`return { status: 'not_found' };`));
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  const base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  try {
    let ready = false; for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) { ready = true; break; } } catch {} await new Promise((r) => setTimeout(r, 50)); }
    assert.ok(ready, 'server started');
    const html = await (await fetch(base + '/lattice.html')).text();
    const token = html.match(/name="lattice-api-token" content="([^"]+)"/)[1];
    for (const f of ['frontend/providers/plugins.js', 'frontend/workbench/plugins-settings.js']) assert.equal((await fetch(base + '/' + f)).status, 200, f);
    assert.equal((await fetch(base + '/plugins')).status, 401, 'GET needs the token');
    const ok = await fetch(base + '/plugins', { headers: { 'x-lattice-token': token } });
    assert.equal(ok.status, 200);
    const listed = await ok.json();
    assert.ok(listed.plugins.every((p) => p.enabled === false));
    assert.equal(listed.folder, path.join(dir, 'plugins'));
    const post = (p, body, headers) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    assert.equal((await post('/plugins', { id: 'fixture', enabled: true }, { origin: base })).status, 401, 'POST needs the token');
    assert.equal((await post('/plugins', { id: 'fixture', enabled: true }, { 'x-lattice-token': token })).status, 403, 'POST needs same origin');
    assert.equal((await post('/plugins', { id: 'fixture', enabled: true }, { 'x-lattice-token': token, origin: 'https://evil.example.org' })).status, 403);
    assert.equal((await post('/plugins/run', { id: 'fixture', module: 'email', query: 'a@example.com' }, { origin: base })).status, 401, 'run needs the token');
    assert.equal((await post('/plugins/run', { id: 'fixture', module: 'email', query: 'a@example.com' }, { origin: base, 'x-lattice-token': token })).status, 409, 'disabled plugins do not run');
    const en = await post('/plugins', { id: 'fixture', enabled: true }, { origin: base, 'x-lattice-token': token });
    assert.equal(en.status, 200);
    assert.equal((await en.json()).plugins.find((p) => p.id === 'fixture').enabled, true);
    const run = await post('/plugins/run', { id: 'fixture', module: 'email', query: 'a@example.com' }, { origin: base, 'x-lattice-token': token });
    assert.equal(run.status, 200);
    const rec = await run.json();
    assert.equal(rec.status, 'not_found'); assert.equal(rec.name, 'Fixture (plugin)'); assert.equal(rec.identityConfirmed, false);
    const cat = await (await fetch(base + '/catalog?module=email')).json();
    assert.ok(cat.sources.some((x) => x.id.startsWith('plugin.fixture') && x.kind === 'plugin' && x.module === 'email'));
    assert.equal((await post('/plugins/key', { id: 'fixture', key: 'abcd1234' }, { origin: base })).status, 401, 'key route needs the token');
    assert.equal((await fetch(base + '/credentials/plugin.fixture', { headers: { 'x-lattice-token': token } })).status, 403, 'plugin keys are never readable by the page');
    assert.equal((await post('/credentials', { provider: 'plugin.fixture', key: 'abcd1234' }, { origin: base, 'x-lattice-token': token })).status, 403);
  } finally { child.kill(); await new Promise((r) => child.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('front end: plugin assets are registered and the sources hook runs after the module', () => {
  const assets = require('../server/frontend-assets.cjs'), html = fs.readFileSync(path.join(root, 'lattice.html'), 'utf8');
  for (const f of ['frontend/providers/plugins.js', 'frontend/workbench/plugins-settings.js']) { assert.equal(assets['/' + f], f); assert.ok(html.includes('src="' + f + '"'), f); }
  assert.match(fs.readFileSync(path.join(root, 'frontend/engine/run.js'), 'utf8'), /pluginLookups\(ctx\)/);
  for (const id of ['settings-tab-plugins', 'settings-pane-plugins', 'settings-plugins']) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /Unverified third-party code/);
  const docs = fs.readFileSync(path.join(root, 'docs/PLUGINS.md'), 'utf8');
  for (const w of ['ctx.fetch', 'manifest', 'needsKey', 'candidate', 'hosts']) assert.ok(docs.includes(w), 'docs mention ' + w);
});

test('docs: both code samples in docs/PLUGINS.md load as valid plugins', async () => {
  const docs = fs.readFileSync(path.join(root, 'docs/PLUGINS.md'), 'utf8');
  const blocks = [...docs.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => b.includes('exports.manifest'));
  assert.equal(blocks.length, 2);
  const dataDir = tmp(); fs.mkdirSync(path.join(dataDir, 'plugins'));
  blocks.forEach((b, i) => fs.writeFileSync(path.join(dataDir, 'plugins', 'doc' + i + '.cjs'), b));
  const { plugins } = await P.create({ dataDir, appDir: tmp() }).list();
  assert.deepEqual(plugins.map((p) => [p.valid, p.error]), [[true, null], [true, null]]);
});
