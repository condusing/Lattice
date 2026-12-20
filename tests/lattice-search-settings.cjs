'use strict';
// Settings > Search and the Veriphone card. Offline only: the preference
// module runs in Node, the engine runs in a node:vm realm with a mocked
// fetch, and the username scan runs against a stub transport. Synthetic
// identifiers only; no request leaves the process.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const SP = require('../frontend/runtime/search-prefs.js');

const FILES = [
  'frontend/vendor/libphonenumber.js', 'frontend/loader.js', 'frontend/engine/phone-numbering.js',
  'frontend/engine/core-transport.js', 'frontend/engine/identifiers.js', 'frontend/providers/breach-context.js',
  'frontend/modules/ip-domain.js', 'frontend/modules/phone.js', 'frontend/engine/run.js', 'frontend/engine/bootstrap.js',
];
function engine({ backend = true, routes = () => null, local = {} } = {}) {
  const calls = [];
  const sandbox = {
    console, URL, URLSearchParams, Headers, Response, AbortController, DOMException, TextEncoder, TextDecoder,
    setTimeout, clearTimeout, crypto: globalThis.crypto, performance,
    document: { querySelector: () => null },
    location: { protocol: 'http:', hostname: '127.0.0.1', href: 'http://127.0.0.1:3000/' },
    localStorage: { getItem: () => null, setItem() {} },
    navigator: { language: 'en-US' },
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.LatticeRuntime = { hasLocalBackend: () => backend };
  sandbox.OSINTv6 = { corsConfig: { enabled: true }, getKey: () => '' };
  sandbox.fetch = async (input, init = {}) => {
    const u = new URL(String(input), 'http://127.0.0.1:3000/');
    if (u.pathname === '/proxy') {
      const body = JSON.parse(init.body || '{}');
      calls.push(body);
      const r = await routes(body.url, body, init);
      if (r instanceof Error) throw r;
      if (!r) return new Response('{"error":"fixture 404"}', { status: 404, headers: { 'Content-Type': 'application/json' } });
      return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status || 200, headers: { 'Content-Type': 'application/json' } });
    }
    calls.push({ url: u.pathname });
    if (local[u.pathname]) { const r = local[u.pathname](JSON.parse(init.body || '{}')); return new Response(JSON.stringify(r.body), { status: r.status || 200 }); }
    return new Response(JSON.stringify({ error: 'fixture unavailable' }), { status: 503 });
  };
  vm.createContext(sandbox);
  for (const f of FILES) vm.runInContext(read(f), sandbox, { filename: f });
  return { E: sandbox.LatticeEngine, calls };
}
const FTC = { '/ftc-check': () => ({ status: 503, body: { error: 'x' } }) };
const VP_KEY = '0123456789abcdef0123456789ABCDEF';

/* ---------- preferences ---------- */

test('search prefs: defaults, clamping and unknown keys dropped', () => {
  const d = SP.normalize(null);
  assert.deepEqual(d, { usernameTier: 'deep', usernameConcurrency: 128, usernameTimeoutMs: 5000, calibrateHits: true, readProfiles: true, requestTimeoutMs: 14000, resultView: 'all', minConfidence: 'low', sourceFilter: 'all', exportFormat: 'json', pivotHopCap: 6, candidateLeads: true, pivotHop: false, disabledProviders: [], historySkip: [] });
  const n = SP.normalize({ usernameTier: 'quick', usernameConcurrency: '64', usernameTimeoutMs: 999999, requestTimeoutMs: 1, pivotHopCap: 50, resultView: 'nope', disabledProviders: ['phone:veriphone', 'phone:veriphone', 'phone:hlr', 42, 'email:holehe'], historySkip: ['text', 'bogus'], localOnly: true, includeStealer: true });
  assert.equal(n.usernameTier, 'quick');
  assert.equal(n.usernameConcurrency, 64);
  assert.equal(n.usernameTimeoutMs, 5000, 'out-of-list value falls back to the default');
  assert.equal(n.requestTimeoutMs, 14000);
  assert.equal(n.pivotHopCap, 10, 'pivot cap is clamped to 10');
  assert.equal(SP.normalize({ pivotHopCap: 0 }).pivotHopCap, 1);
  assert.equal(n.resultView, 'all');
  assert.deepEqual(n.disabledProviders, ['email:holehe', 'phone:veriphone']);
  assert.deepEqual(n.historySkip, ['text']);
  assert.equal('localOnly' in n, false, 'no local-only preference exists');
  assert.equal(Object.keys(n).some((k) => /stealer/i.test(k)), false, 'no stealer-log preference exists');
  // Every concurrency and timeout choice stays inside the server's safe bounds.
  assert.ok(SP.CHOICES.usernameConcurrency.every((x) => x >= 8 && x <= 128));
  assert.ok(SP.CHOICES.usernameTimeoutMs.every((x) => x >= 2000 && x <= 10000));
  assert.ok(SP.CHOICES.requestTimeoutMs.every((x) => x >= 5000 && x <= 60000));
});

test('search prefs: saved with the existing settings storage and turned into engine options', () => {
  const mem = new Map(), store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  SP.save(store, { usernameTier: 'quick', requestTimeoutMs: 30000, disabledProviders: ['phone:veriphone'], candidateLeads: false, pivotHopCap: 3 });
  assert.equal(SP.STORAGE_KEY, 'lattice.searchPrefs.v1');
  assert.ok(mem.has('lattice.searchPrefs.v1'));
  const p = SP.load(store);
  assert.deepEqual(SP.toEngineOptions(p), { requestTimeoutMs: 30000, disabledProviders: ['phone:veriphone'], usernameScanTier: 'quick', usernameConcurrency: 128, usernameTimeoutMs: 5000, usernameCalibrate: true, readProfiles: true, deepPivotHopCap: 3, deepHarvestCandidates: false });
  mem.set('lattice.searchPrefs.v1', '{not json');
  assert.deepEqual(SP.load(store), SP.normalize(null), 'unreadable prefs fall back to defaults');
  // The key is persisted to state.json by the local server, like history prefs.
  assert.match(read('local-storage.js'), /'lattice\.searchPrefs\.v1'/);
  assert.match(read('server/local-storage.cjs'), /'lattice\.searchPrefs\.v1'/);
});

test('search prefs: result view hides by confidence and status, never turns unknown into a negative', () => {
  const p = SP.normalize({ resultView: 'hide-not-found', minConfidence: 'medium' });
  assert.equal(SP.siteVisible(p, { status: 'found', confidence: 'high' }), true);
  assert.equal(SP.siteVisible(p, { status: 'found', confidence: 'low' }), false);
  assert.equal(SP.siteVisible(p, { status: 'not_found' }), false);
  assert.equal(SP.siteVisible(p, { status: 'unknown' }), true);
  const hits = SP.normalize({ resultView: 'hits-only' });
  assert.equal(SP.siteVisible(hits, { status: 'unknown' }), false);
  assert.equal(SP.siteVisible(hits, { status: 'found', confidence: 'low' }), true);
  assert.equal(SP.shouldSaveHistory(SP.normalize({ historySkip: ['phone'] }), 'phone'), false);
  assert.equal(SP.shouldSaveHistory(SP.normalize({ historySkip: ['phone'] }), 'email'), true);
  // The Accounts view reads the preference and labels what it hid.
  const u = read('frontend/modules/username.js');
  assert.match(u, /SP\.siteVisible\(view, x\)/);
  assert.match(u, /hidden is not absent/);
  // History auto-save, export default and source filter are wired.
  assert.match(read('frontend/insights/controller.js'), /SP\.shouldSaveHistory\(/);
  assert.match(read('frontend/workbench/result-renderer.js'), /__lattice_env\.exportAs\(fmt, r\)/);
  assert.match(read('frontend/workbench/lookup.js'), /searchPrefs\.sourceFilter === "data"/);
  assert.match(read('frontend/workbench/lookup.js'), /\.\.\.searchOptions,/);
});

/* ---------- engine wiring ---------- */

test('provider toggles: a provider switched off for a module is not sent anything and reads as not checked', async () => {
  const routes = (url) => {
    if (url.includes('apilayer.net')) return { body: { valid: true, country_name: 'United States of America', country_code: 'US', carrier: 'AT&T Mobility LLC', line_type: 'mobile' } };
    if (url.includes('api.veriphone.io')) return { body: { status: 'success', phone_valid: true, phone_type: 'mobile', carrier: 'Verizon Wireless', mode: 'static' } };
    return null;
  };
  const { E, calls } = engine({ routes, local: FTC });
  const r = plain(await E.run('phone', '+17025550100', { localOnly: false, useKeyed: true, useFootprint: false, disabledProviders: ['phone:veriphone'], getKey: async (id) => (['veriphone', 'numverify'].includes(id) ? VP_KEY : '') }));
  const vp = r.data.sources.find((s) => s.name === 'Veriphone validation (static)');
  assert.equal(vp.status, 'not_checked');
  assert.match(vp.message, /turned off for this module in Settings > Search/);
  assert.match(vp.message, /unknown, not a negative/);
  assert.equal(calls.some((c) => String(c.url).includes('veriphone')), false, 'no request reached Veriphone');
  assert.equal(r.data.sources.find((s) => s.name === 'NumVerify / APILayer number verification').status, 'ok', 'other providers still run');
  // The same provider stays on for other modules: the switch is per module.
  const other = engine({ routes, local: FTC });
  const r2 = plain(await other.E.run('phone', '+17025550100', { localOnly: false, useKeyed: true, useFootprint: false, disabledProviders: ['email:hibp'], getKey: async (id) => (id === 'veriphone' ? VP_KEY : '') }));
  assert.equal(r2.data.sources.find((s) => s.name === 'Veriphone validation (static)').status, 'ok');
});

test('Veriphone: with a key set, Phone shows carrier and line type labelled as numbering-plan information', async () => {
  const seen = [];
  const routes = (url, body) => {
    if (url.includes('api.veriphone.io/v3/verify')) { seen.push(body); return { body: { status: 'success', phone: '+17025550100', phone_valid: true, phone_type: 'mobile', phone_region: 'Nevada', country: 'United States', country_code: 'US', international_number: '+1 702-555-0100', local_number: '(702) 555-0100', carrier: 'Verizon Wireless', mode: 'static' } }; }
    return null;
  };
  const { E } = engine({ routes, local: FTC });
  const r = plain(await E.run('phone', '+17025550100', { localOnly: false, useKeyed: true, useFootprint: false, getKey: async (id) => (id === 'veriphone' ? VP_KEY : '') }));
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /mode=static/);
  assert.equal(seen[0].headers.Authorization, 'Bearer ' + VP_KEY);
  const vp = r.data.sources.find((s) => s.name === 'Veriphone validation (static)');
  assert.equal(vp.status, 'ok');
  assert.equal(vp.data.carrier, 'Verizon Wireless');
  assert.equal(vp.data.lineType, 'mobile');
  assert.match(vp.data.note, /Numbering-plan information/);
  assert.match(vp.data.note, /not a live location/);
  const prof = r.data.local.numberProfile;
  assert.equal(prof.carrier, 'Verizon Wireless');
  assert.equal(prof.lineType, 'mobile');
  assert.match(prof.carrierReportedBy, /Veriphone/);
  assert.ok(r.data.notes.some((n) => /not an exact address or the subscriber's live location/.test(n)));
});

test('Veriphone key format check: 32 hex characters, either case', () => {
  const s = read('frontend/workbench/settings.js');
  const m = s.match(/\n    veriphone: \{[^\n]*format: (\/[^\n]*?\/[a-z]*) \},/);
  assert.ok(m, 'veriphone registry entry has a format');
  const re = vm.runInNewContext(m[1]);
  for (const ok of ['0123456789abcdef0123456789abcdef', 'ABCDEF0123456789ABCDEF0123456789', '0123456789abcdef0123456789ABCDEF']) assert.equal(re.test(ok), true, ok);
  for (const bad of ['0123456789abcdef0123456789abcde', '0123456789abcdef0123456789abcdef0', 'g123456789abcdef0123456789abcdef', '']) assert.equal(re.test(bad), false, bad);
});

test('Veriphone Test key: valid and invalid come only from Veriphone; every failure is unknown', async () => {
  const cases = [
    [{ status: 200, body: { email: 'x@example.com', counter: 12, active: true, payg: 0, limit: 1000, plan: 'FREE' } }, 'valid', /988 lookups left/],
    [{ status: 401, body: { status: 'error', code: 401, type: 'Unauthorized', message: 'API key or token required' } }, 'invalid', /rejected this key/],
    [{ status: 401, body: { error: 'something else' } }, 'unknown', /not a verdict/],
    [{ status: 402, body: { status: 'error', code: 402, type: 'PaymentRequired' } }, 'valid', /no credits left/],
    [{ status: 503, body: { error: 'down' } }, 'unknown', /not a verdict/],
    [{ status: 200, body: { active: false, limit: 10, counter: 0 } }, 'unknown', /inactive/],
    [new Error('network'), 'unknown', /not a verdict/],
  ];
  for (const [answer, state, msg] of cases) {
    const seen = [];
    const { E } = engine({ routes: (url, body) => { seen.push(body); return answer; } });
    const r = await E.testVeriphoneKey(VP_KEY);
    assert.equal(r.state, state, JSON.stringify(answer.body || 'throw'));
    assert.match(r.message, msg);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, 'https://api.veriphone.io/v3/credits', 'the credits endpoint uses no lookup credit');
    assert.equal(seen[0].headers.Authorization, 'Bearer ' + VP_KEY);
    assert.doesNotMatch(r.message, new RegExp(VP_KEY), 'the key is never echoed');
  }
  const none = engine({ backend: false });
  assert.equal((await none.E.testVeriphoneKey(VP_KEY)).state, 'unknown');
  assert.equal((await engine().E.testVeriphoneKey('')).state, 'unknown');
});

test('request timeout: clamped to 5-60 s and applied to provider requests', async () => {
  const { E } = engine();
  assert.equal(E.requestTimeoutMs({}), 14000);
  assert.equal(E.requestTimeoutMs({ requestTimeoutMs: 1 }), 5000);
  assert.equal(E.requestTimeoutMs({ requestTimeoutMs: 999999 }), 60000);
  assert.equal(E.requestTimeoutMs({ requestTimeoutMs: 20000 }), 20000);
  // A provider that never answers is cut off at the configured 5 s, not 14 s,
  // and reads as timed out (unknown).
  const hang = (url, body, init) => new Promise((resolve, reject) => { init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }); });
  const h = engine({ routes: (url, body, init) => (url.includes('veriphone') ? hang(url, body, init) : null), local: FTC });
  const t0 = Date.now();
  const r = plain(await h.E.run('phone', '+17025550100', { localOnly: false, useKeyed: true, useFootprint: false, requestTimeoutMs: 5000, getKey: async (id) => (id === 'veriphone' ? VP_KEY : '') }));
  const took = Date.now() - t0;
  assert.ok(took >= 4500 && took < 12000, 'took ' + took + ' ms');
  const vp = r.data.sources.find((s) => s.name === 'Veriphone validation (static)');
  assert.equal(vp.status, 'timeout');
  assert.equal(r.data.local.numberProfile.lineType, 'unknown');
});

test('Deep Dive: candidate leads switch and pivot cap reach the engine', () => {
  const d = read('frontend/modules/deep-dive.js');
  assert.match(d, /if \(ctx\.options\.deepHarvestCandidates === false\) return;/);
  assert.match(d, /payloadHarvest: \{ enabled: ctx\.options\.deepHarvestCandidates !== false/);
  assert.match(d, /Number\(ctx\.options\.deepPivotHopCap\) \|\| 6/);
  assert.match(read('frontend/workbench/lookup.js'), /deepPivotHopCap: searchOptions\.deepPivotHopCap \|\| 6,/);
});

test('Deep Dive: with candidate leads off, payload-harvested identifiers are not added', async () => {
  const DEEP = ['frontend/engine/core-transport.js', 'frontend/engine/identifiers.js', 'frontend/modules/crypto.js', 'frontend/modules/text.js', 'frontend/modules/image.js', 'frontend/modules/deep-dive.js'];
  const run = async (harvest) => {
    const fetch = async (url, opts = {}) => {
      const req = JSON.parse(opts.body);
      if (/api\.github\.com\/users\//.test(req.url)) return new Response(JSON.stringify({ login: 'synthetic_user', blog: 'https://example-lead.org', email: 'lead@example-lead.org', bio: 'contact lead@example-lead.org' }), { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ error: 'unmocked' }), { status: 503, headers: { 'content-type': 'application/json' } });
    };
    const factories = [];
    const context = vm.createContext({ document: {}, location: {}, fetch, Response, Headers, URL, AbortController, setTimeout, clearTimeout, console, crypto: globalThis.crypto, TextEncoder });
    Object.assign(context, { __LatticeFrontend: { register: (_n, f) => factories.push(f) }, LatticeRuntime: { hasLocalBackend: () => true }, OSINTv6: { corsConfig: { enabled: true }, getKey: async () => '' } });
    context.window = context;
    for (const f of DEEP) vm.runInContext(read(f), context, { filename: f });
    const env = Object.create(null);
    factories.map((f) => f(env)).forEach((i) => i && i());
    env.impl = { crypto: env.cryptoModule, text: env.text, image: env.image, deep: env.deep, username: async (c) => { c.sources.push({ name: 'Synthetic profile API', status: 'ok', data: { bio: 'contact lead@example-lead.org' } }); }, email: async () => {}, ip: async () => {}, phone: async () => {} };
    const ctx = env.context('deep', 'synthetic_user', { getKey: async () => '', deepRounds: 2, deepBudget: 80, deepHarvestCandidates: harvest });
    await env.deep(ctx);
    return plain(ctx.local.investigation);
  };
  const on = await run(true), off = await run(false);
  assert.equal(off.payloadHarvest.enabled, false);
  assert.match(off.payloadHarvest.note, /turned off in Settings > Search/);
  assert.equal(on.payloadHarvest.enabled, true);
  const has = (inv) => JSON.stringify(inv.findings || inv).includes('lead@example-lead.org');
  assert.equal(has(on), true, 'with the switch on, the reported email becomes a candidate lead');
  assert.equal(has(off), false, 'with the switch off, it is left out');
  const lead = (on.findings || []).find((f) => f.value === 'lead@example-lead.org');
  if (lead) assert.equal(lead.confidence, 'candidate');
  assert.ok(!(off.findings || []).some((f) => f.confidence === 'confirmed'), 'nothing is promoted to identity');
});

/* ---------- username scan ---------- */

test('username scan: quick-only skips the deep tier and reports the skipped count; concurrency and timeout stay bounded', async () => {
  const scan = require('../server/username-scan.cjs');
  const lines = [], calls = [];
  const send = async (url, opts) => { calls.push(opts); return { status: 404, headers: {}, body: Buffer.from('not found'), finalUrl: url }; };
  const summary = await scan.scan({ username: 'synthetic_user', quickOnly: true, concurrency: 64, timeoutMs: 3000, send, emit: (l) => lines.push(l) });
  const plan = lines.find((l) => l.type === 'plan');
  assert.ok(plan.skippedDeep > 0, 'deep-tier checks are counted as skipped');
  assert.equal(plan.tiers.deep, 0);
  assert.equal(plan.total, plan.tiers.quick);
  assert.equal(plan.concurrency, 64);
  assert.equal(plan.timeoutMs, 3000);
  assert.ok(calls.every((o) => o.timeoutMs === 3000));
  assert.equal(summary.total, plan.tiers.quick);
  assert.ok(!lines.some((l) => l.type === 'r' && l.tier !== 'quick'), 'no deep-tier site was checked');
  const full = scan.plan({});
  assert.equal(plan.skippedDeep, full.tiers.deep);
  // The local server clamps what the page sends.
  const proxy = read('local-proxy.cjs');
  assert.match(proxy, /quickOnly:d\.quickOnly===true, concurrency:Math\.max\(8,Math\.min\(128,Number\(d\.concurrency\)\|\|128\)\), timeoutMs:Math\.max\(2000,Math\.min\(10000,Number\(d\.timeoutMs\)\|\|5000\)\)/);
  // The page sends the Settings values and records skipped catalogs.
  const client = read('frontend/providers/catalog-integrations.js');
  assert.match(client, /const quickOnly = o\.usernameScanTier === "quick";/);
  assert.match(client, /quickOnly: true/);
  assert.match(client, /for \(const id of offBySettings\) __lattice_env\.skippedBySettings\(ctx, SCAN_LABEL\[id\]\);/);
  assert.match(client, /deep-tier checks were skipped and those sites are unknown, not absent/);
});

/* ---------- Settings markup ---------- */

test('Settings: Search pane, Veriphone row and guide are present; hard rules hold', () => {
  const html = read('lattice.html');
  for (const id of ['settings-tab-search', 'settings-pane-search', 'search-usernameConcurrency', 'search-usernameTimeoutMs', 'search-requestTimeoutMs', 'search-resultView', 'search-sourceFilter', 'search-candidateLeads', 'search-pivotHop', 'search-pivotHopCap', 'search-providers', 'search-exportFormat', 'search-history', 'search-reset', 'provider-test-btn', 'provider-test-select', 'provider-test-status', 'settings-find', 'settings-overview']) assert.match(html, new RegExp('id="' + id + '"'), id);
  // Veriphone is a normal provider row; the featured card is gone.
  for (const id of ['veriphone-card', 'veriphone-key-slot']) assert.doesNotMatch(html, new RegExp('id="' + id + '"'), id);
  for (const name of ['search-usernameTier', 'search-minConfidence']) assert.match(html, new RegExp('name="' + name + '"'), name);
  const dialog = html.slice(html.indexOf('<dialog id="settings-dialog"'), html.indexOf('</dialog>', html.indexOf('<dialog id="settings-dialog"')));
  assert.doesNotMatch(dialog, /local-only|localOnly/i, 'no local-only toggle');
  assert.doesNotMatch(dialog, /stealer[^.]*(toggle|switch|checkbox)|id="[^"]*stealer/i, 'no stealer-log control');
  const vp = /veriphone: \{[^\n]*\}/.exec(read('frontend/workbench/settings.js'))[0];
  assert.match(vp, /group: "Phone[^"]*"/, 'Veriphone sits in the Phone group');
  assert.match(vp, /site: "https:\/\/veriphone\.io"/);
  assert.match(vp, /not live location/);
  const guide = html.slice(html.indexOf('id="g-settings"'), html.indexOf('id="g-exporting"'));
  for (const s of ['Search', 'Scan depth', 'Parallel site checks', 'Provider request timeout', 'Minimum confidence', 'candidate leads', 'Export button format', 'Test a key', 'Invalid key', 'Couldn&rsquo;t reach', 'Veriphone']) assert.ok(guide.includes(s), 'guide mentions ' + s);
  for (const f of ['frontend/runtime/search-prefs.js', 'frontend/workbench/search-settings.js']) {
    assert.equal(require('../server/frontend-assets.cjs')['/' + f], f, f + ' is registered');
    const src = read(f);
    assert.doesNotMatch(src, /stealer|localOnly\s*[:=]\s*true/i, f);
    assert.doesNotMatch(src, /innerHTML/, f);
  }
  assert.doesNotMatch(read('frontend/styles/settings.css'), /border-radius: 50%; background: var\(--positive\)/, 'no status dots');
});
