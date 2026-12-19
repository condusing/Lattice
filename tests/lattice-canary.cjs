'use strict';
// Offline: canary calibration of username hits (server/canary.cjs and the
// streamed scan in server/username-scan.cjs). A site that also answers
// positively for a random control handle is a catch-all: its result becomes
// unknown with a reason, never found and never not found. The transport is a
// stub and the frontend files run in a node:vm sandbox; no network.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const scan = require('../server/username-scan.cjs');
const canaryMod = require('../server/canary.cjs');
const integrated = require('../server/integrated-catalogs.cjs');
const SP = require('../frontend/runtime/search-prefs.js');

const USER = 'synthetic_user', CONTROL = 'zqctrlprobe7x2k';
const hostOf = (u) => new URL(u).hostname;

// Two quick-tier Sherlock status-code sites from the real plan: A answers 200
// for any handle (catch-all), B answers 200 only for the real handle. Every
// other site answers 404.
function fixture() {
  const p = scan.plan({ sources: ['sherlock'] });
  const picks = [];
  for (const j of p.jobs) {
    const e = integrated.catalogs.sherlock[j.id];
    if (j.tier !== 'quick' || e.typ !== 'status_code' || e.errs.length) continue;
    const real = integrated.build('sherlock', j.id, USER), ctl = integrated.build('sherlock', j.id, CONTROL);
    if (real.skipped || ctl.skipped || real.method !== 'GET') continue;
    if (picks.some((x) => hostOf(x.real) === hostOf(real.url))) continue;
    picks.push({ job: j, real: real.url, control: ctl.url });
    if (picks.length === 2) break;
  }
  assert.equal(picks.length, 2, 'two status-code sites found in the plan');
  const [A, B] = picks;
  const calls = [];
  const send = async (url, opts) => {
    calls.push({ url, opts });
    const ok = hostOf(url) === hostOf(A.real) || url === B.real;
    return { status: ok ? 200 : 404, headers: {}, body: Buffer.alloc(0), finalUrl: url };
  };
  return { A, B, calls, send, planTotal: p.tiers.quick };
}
async function run(f, extra = {}) {
  const lines = [];
  const summary = await scan.scan({ username: USER, sources: ['sherlock'], quickOnly: true, concurrency: 64, timeoutMs: 3000, send: f.send, emit: (l) => lines.push(l), ...extra });
  const rows = lines.filter((l) => l.type === 'r');
  return { lines, rows, summary, plan: lines[0], tier: lines.find((l) => l.type === 'tier'), row: (j) => rows.find((r) => r.id === j.job.id) };
}
const controlCalls = (calls) => calls.filter((c) => c.url.includes(CONTROL));

test('control usernames: 14 lowercase letters and digits, starting with a letter, never repeated', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const u = canaryMod.controlUsername();
    assert.match(u, /^[a-z][a-z0-9]{13}$/);
    seen.add(u);
  }
  assert.equal(seen.size, 200);
  assert.equal(canaryMod.CANARY.ttlMs, 6 * 60 * 60 * 1000, 'verdicts are cached for 6 h');
});

test('a catch-all site is set to unknown with a reason; a real site keeps its hit', async () => {
  const f = fixture();
  const canary = canaryMod.createCanary({ control: () => CONTROL });
  const r = await run(f, { canary });
  const a = r.row(f.A), b = r.row(f.B);
  // Catch-all: unknown (inconclusive) with the reason, never found, never not found.
  assert.equal(a.status, 'inconclusive');
  assert.equal(a.reason, 'catch_all');
  assert.equal(a.reasonText, 'site answers positively for any username');
  assert.equal(a.calibrated, true);
  assert.equal(a.profileUrl, undefined, 'a catch-all row carries no profile link');
  assert.notEqual(a.status, 'not_found');
  // Real site: the control got a 404, so the hit stands.
  assert.equal(b.status, 'candidate');
  assert.ok(b.profileUrl);
  assert.equal(b.calibrated, undefined);
  // Counts: one candidate, one catch-all counted inside unknown.
  assert.equal(r.summary.counts.candidate, 1);
  assert.equal(r.summary.catchAll, 1);
  assert.equal(r.tier.catchAll, 1);
  assert.equal(r.summary.counts.candidate + r.summary.counts.not_found + r.summary.counts.unknown + r.summary.counts.not_checked, r.plan.total);
  assert.equal(r.plan.calibrate, true);
});

test('the canary runs only for sites that returned a positive, within the scan limits', async () => {
  const f = fixture();
  const canary = canaryMod.createCanary({ control: () => CONTROL });
  const r = await run(f, { canary });
  const ctl = controlCalls(f.calls);
  assert.equal(ctl.length, 2, 'one control request per hit site, none for the 404 sites');
  assert.deepEqual(ctl.map((c) => c.url).sort(), [f.A.control, f.B.control].sort());
  assert.equal(f.calls.length, r.rows.filter((x) => x.status !== 'not_checked').length + 2, 'the scan sends only two extra requests (rules that reject the handle send nothing)');
  // The control uses the same lane and the Search-settings timeout.
  assert.ok(ctl.every((c) => c.opts.lane === 'scan' && c.opts.timeoutMs === 3000 && c.opts.probe === true));
  // A scan with no positives sends no control requests at all.
  const quiet = { ...f, calls: [] };
  quiet.send = async (url, opts) => { quiet.calls.push({ url, opts }); return { status: 404, headers: {}, body: Buffer.alloc(0), finalUrl: url }; };
  await run(quiet, { canary: canaryMod.createCanary({ control: () => CONTROL }) });
  assert.equal(controlCalls(quiet.calls).length, 0);
});

test('canary verdicts are cached per site and reused until the TTL passes', async () => {
  let clock = 1_000_000;
  const f = fixture();
  const canary = canaryMod.createCanary({ control: () => CONTROL, now: () => clock });
  await run(f, { canary });
  assert.equal(controlCalls(f.calls).length, 2);
  assert.equal(canary.size(), 2);
  // Second scan within the TTL: no control requests, same verdicts.
  f.calls.length = 0;
  clock += 5 * 60 * 60 * 1000;
  const again = await run(f, { canary });
  assert.equal(controlCalls(f.calls).length, 0, 'cached verdicts are reused');
  assert.equal(again.row(f.A).reason, 'catch_all');
  assert.equal(again.row(f.B).status, 'candidate');
  assert.ok(canary.stats.cacheHits >= 2);
  // After 6 h the site is calibrated again.
  f.calls.length = 0;
  clock += 2 * 60 * 60 * 1000;
  await run(f, { canary });
  assert.equal(controlCalls(f.calls).length, 2, 'expired verdicts are checked again');
  // Concurrent asks for one site share a single control request.
  const c2 = canaryMod.createCanary({ control: () => CONTROL });
  let n = 0;
  const slow = async () => { n++; await new Promise((r) => setTimeout(r, 20)); return 'candidate'; };
  const vs = await Promise.all([c2.check('s:1', slow), c2.check('s:1', slow), c2.check('s:1', slow)]);
  assert.equal(n, 1);
  assert.ok(vs.every((v) => v.catchAll === true));
});

test('a failed control proves nothing: the hit is kept and nothing is cached', async () => {
  const f = fixture();
  const inner = f.send;
  f.send = async (url, opts) => { if (url.includes(CONTROL)) { f.calls.push({ url, opts }); throw new Error('Upstream timeout'); } return inner(url, opts); };
  const canary = canaryMod.createCanary({ control: () => CONTROL });
  const r = await run(f, { canary });
  assert.equal(r.row(f.A).status, 'candidate');
  assert.equal(r.row(f.B).status, 'candidate');
  assert.equal(r.summary.catchAll, 0);
  assert.equal(canary.size(), 0, 'a timed-out control leaves no verdict');
});

test('turning calibration off sends no control requests and keeps catalog hits as reported', async () => {
  const f = fixture();
  const canary = canaryMod.createCanary({ control: () => CONTROL });
  const r = await run(f, { canary, calibrate: false });
  assert.equal(r.plan.calibrate, false);
  assert.equal(controlCalls(f.calls).length, 0);
  assert.equal(r.row(f.A).status, 'candidate');
  assert.equal(r.summary.catchAll, 0);
  assert.equal(canary.size(), 0);
});

test('Settings > Search: "Calibrate hits with a control username" defaults on, persists and reaches the server', () => {
  assert.equal(SP.DEFAULTS.calibrateHits, true);
  assert.equal(SP.normalize(null).calibrateHits, true);
  assert.equal(SP.normalize({ calibrateHits: 'no' }).calibrateHits, true, 'a non-boolean falls back to on');
  const mem = new Map(), store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  SP.save(store, { calibrateHits: false });
  assert.equal(SP.load(store).calibrateHits, false);
  assert.equal(SP.toEngineOptions(SP.load(store)).usernameCalibrate, false);
  assert.equal(SP.toEngineOptions(SP.normalize(null)).usernameCalibrate, true);
  // The page sends calibrate:false only when the toggle is off; the server
  // calibrates unless told not to.
  assert.match(read('frontend/providers/catalog-integrations.js'), /o\.usernameCalibrate === false \? \{ calibrate: false \} : \{\}/);
  assert.match(read('local-proxy.cjs'), /calibrate:d\.calibrate!==false/);
  // Markup: the switch is wired like the other Search prefs, and documented.
  const html = read('lattice.html');
  assert.match(html, /<input type="checkbox" id="search-calibrateHits" role="switch" data-search-pref="calibrateHits">/);
  assert.match(html, /<b>Calibrate hits with a control username<\/b>/);
  const guide = html.slice(html.indexOf('id="g-settings"'), html.indexOf('id="g-exporting"'));
  assert.ok(guide.includes('Calibrate hits with a control username'));
  assert.ok(/catch-all/.test(guide) && /unknown/.test(guide));
});

// Frontend: the merged Accounts summary and the streamed client.
function sandbox(fetchImpl) {
  const factories = [];
  const box = {
    console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout, AbortController, crypto: globalThis.crypto,
    fetch: async (...args) => fetchImpl(...args),
    __LatticeFrontend: { register: (name, fn) => factories.push(fn) },
    LatticeProviderAdapters: { profileSites: () => [], usernameApiNames: () => new Set() },
  };
  box.window = box;
  vm.createContext(box);
  for (const f of ['frontend/catalog/username-catalog.js', 'frontend/modules/username.js', 'frontend/providers/catalog-integrations.js']) vm.runInContext(read(f), box, { filename: f });
  const env = { isLocalPage: true, stamp: () => 'Fri 2026-12-18 9:00 PM CST (UTC-06:00)', providerDisabled: () => false, skippedBySettings: () => {} };
  factories.map((fn) => fn(env)).forEach((i) => typeof i === 'function' && i());
  return { box, env };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test('Accounts summary: a catch-all site is unknown with the reason and counted', () => {
  const { box } = sandbox(async () => { throw new Error('no fetch'); });
  const sources = [{ name: 'Sherlock catalog checks', status: 'ok', data: { results: [
    { id: 1, name: 'CatchAllSite', status: 'inconclusive', reason: 'catch_all', calibrated: true },
    { id: 2, name: 'RealSite', status: 'candidate', profileUrl: 'https://real.example/synthetic_user', evidence: 'status_only' },
    { id: 3, name: 'GoneSite', status: 'not_found' },
  ] } }];
  const sum = plain(box.LatticeUsernameIntel.mergeSites({ query: USER, sources, local: {} }));
  const ca = sum.sites.find((x) => x.site === 'CatchAllSite');
  assert.equal(ca.status, 'unknown', 'catch-all is unknown, never negative');
  assert.equal(ca.catchAll, true);
  assert.equal(ca.reason, 'site answers positively for any username');
  assert.equal(ca.sources[0].reason, 'catch_all');
  assert.equal(sum.counts.catchAll, 1);
  assert.equal(sum.counts.found, 1);
  assert.equal(sum.counts.notFound, 1);
  assert.equal(sum.counts.unknown, 1);
  // The Accounts view prints the count line.
  const src = read('frontend/modules/username.js');
  assert.match(src, /catch-all site" \+ \(catchAll === 1 \? "" : "s"\) \+ " set to unknown/);
  assert.match(src, /li\.dataset\.reason = "catch_all"/);
});

test('streamed client: sends calibrate:false only when the toggle is off and notes catch-all sites in the source message', async () => {
  const bodies = [];
  const lines = [
    { type: 'plan', username: USER, sources: ['sherlock'], variants: [], stats: { sherlock: { totalDefinitions: 3, runnable: 3, planned: 2, duplicates: 0, duplicateOf: {}, notRunnable: [], limited: 0 } }, uniqueSites: 2, total: 2, tiers: { quick: 2, deep: 0 }, skippedDeep: 0, calibrate: true },
    { type: 'r', s: 'sherlock', id: 1, name: 'CatchAllSite', status: 'inconclusive', reason: 'catch_all', reasonText: 'site answers positively for any username', calibrated: true, tier: 'quick' },
    { type: 'r', s: 'sherlock', id: 2, name: 'RealSite', status: 'candidate', profileUrl: 'https://real.example/synthetic_user', tier: 'quick' },
    { type: 'tier', tier: 'quick', done: 2, total: 2, counts: { candidate: 1, not_found: 0, unknown: 1, not_checked: 0 }, catchAll: 1 },
    { type: 'done', cancelled: false, completed: 2, total: 2, counts: { candidate: 1, not_found: 0, unknown: 1, not_checked: 0 }, catchAll: 1 },
  ];
  const { env } = sandbox(async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(lines.map((l) => JSON.stringify(l)).join('\n') + '\n', { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
  });
  for (const calibrate of [true, false]) {
    const ctx = { query: USER, sources: [], options: { useSherlock: true, usernameScanTier: 'quick', usernameCalibrate: calibrate } };
    assert.equal(await env.usernameCatalogScan(ctx, {}), 'streamed');
    const rec = ctx.sources.find((s) => s.name === 'Sherlock catalog checks');
    assert.match(rec.message, /1 catch-all site set to unknown \(it answers positively for any username\)/);
    assert.equal(rec.data.results.find((x) => x.name === 'CatchAllSite').reason, 'catch_all');
  }
  assert.equal('calibrate' in bodies[0], false, 'default on: the server calibrates without being asked');
  assert.equal(bodies[1].calibrate, false);
});

test('a shared control that proves nothing (failed or its scan was cancelled) is not a verdict: the waiter runs its own', async () => {
  // A new scan cancels the one before it, so two scans can wait on one
  // control request. The cancelled owner rejects; the waiter must neither
  // inherit that rejection nor lose calibration.
  const c = canaryMod.createCanary({ control: () => CONTROL });
  let release;
  const owner = c.check('s:1', () => new Promise((_, reject) => { release = () => reject(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })); }));
  let waiterRuns = 0;
  const waiter = c.check('s:1', async () => { waiterRuns++; return 'candidate'; });
  await new Promise((r) => setImmediate(r));
  release();
  await assert.rejects(owner, /Cancelled/, 'the owner sees its own cancellation');
  assert.deepEqual(await waiter, { catchAll: true, cached: false });
  assert.equal(waiterRuns, 1, 'the waiter ran its own control once');
  assert.equal(c.cached('s:1').catchAll, true);
  // A shared control that times out (null) also leaves the waiter to try.
  const c2 = canaryMod.createCanary({ control: () => CONTROL });
  let n = 0;
  const [a, b] = await Promise.all([
    c2.check('s:2', async () => { n++; await new Promise((r) => setTimeout(r, 10)); return 'unavailable'; }),
    c2.check('s:2', async () => { n++; return 'not_found'; }),
  ]);
  assert.equal(a, null);
  assert.deepEqual(b, { catchAll: false, cached: false });
  assert.equal(n, 2);
});

test('cross-scan race: cancelling the first scan does not turn the second scan\'s hits into errors', async () => {
  const f = fixture();
  const canary = canaryMod.createCanary({ control: () => CONTROL });
  const ac = new AbortController();
  // Scan 1's control requests hang until it is cancelled.
  const hang = async (url, opts) => {
    if (!url.includes(CONTROL)) return f.send(url, opts);
    return new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })), { once: true }));
  };
  const first = scan.scan({ username: USER, sources: ['sherlock'], quickOnly: true, concurrency: 64, timeoutMs: 3000, canary, signal: ac.signal, send: hang, emit: () => {} });
  await new Promise((r) => setTimeout(r, 30));
  const second = run(f, { canary });
  await new Promise((r) => setTimeout(r, 30));
  ac.abort();
  assert.equal((await first).cancelled, true);
  const r = await second;
  assert.equal(r.row(f.A).status, 'inconclusive');
  assert.equal(r.row(f.A).reason, 'catch_all');
  assert.equal(r.row(f.B).status, 'candidate');
  assert.equal(r.rows.filter((x) => x.reason === 'error').length, 0, 'no hit became an error');
});

test('a catch-all row keeps its category tags; the fallback routes share the calibration', async () => {
  const canary = canaryMod.createCanary({ control: () => CONTROL });
  const row = { s: 'sherlock', id: 7, name: 'Tagged', status: 'candidate', url: 'https://x.example/u', profileUrl: 'https://x.example/u', tags: ['gaming'] };
  const f = fixture();
  const def = { source: 'sherlock', id: f.A.job.id, name: f.A.job.name };
  const out = await scan.calibrate(row, def, f.send, null, { timeoutMs: 3000, bodyBytes: 1024 }, canary);
  assert.equal(out.calibrated, true);
  assert.equal(out.status, 'inconclusive');
  assert.deepEqual(out.tags, ['gaming'], 'category tags survive calibration');
  assert.equal(out.profileUrl, undefined);
  assert.equal(out.url, undefined);
  // WhatsMyName: the control is checked with the same site rule.
  const site = require('../server/wmn.cjs').sites[0];
  const wrow = { id: site.id, name: site.name, category: site.cat, status: 'candidate', url: 'u', profileUrl: 'p' };
  const wcalls = [];
  const wout = await scan.calibrate(wrow, { source: 'wmn', id: site.id, name: site.name, category: site.cat }, async (url) => { wcalls.push(url); return { status: 404, headers: {}, body: Buffer.alloc(0), finalUrl: url }; }, null, { timeoutMs: 3000, bodyBytes: 1024 }, canary);
  assert.equal(wcalls.length, 1);
  assert.ok(wcalls[0].includes(CONTROL));
  assert.equal(wout.status, 'candidate', 'a site that tells handles apart keeps the hit');
  // Wiring: /integrated-probe and /wmn-probe calibrate hits unless the page
  // sends calibrate:false, and the per-catalog fallback sends it when off.
  const proxy = read('local-proxy.cjs');
  assert.match(proxy, /const calibrateProbe=\(out,def,label,signal,on\)=>on===false\|\|out\.status!=='candidate'\?out:usernameScan\.calibrate\(/);
  assert.equal((proxy.match(/await calibrateProbe\(out,/g) || []).length, 2, 'both fallback routes calibrate');
  const client = read('frontend/providers/catalog-integrations.js');
  assert.equal((client.match(/username:(?:u|ctx\.query),\.\.\.\(ctx\.options\.usernameCalibrate===false\?\{calibrate:false\}:\{\}\)/g) || []).length, 2);
});
