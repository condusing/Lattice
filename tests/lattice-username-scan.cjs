'use strict';
// Offline: the streamed username scan. One check per site across the
// URL-status, WhatsMyName, Maigret and Sherlock catalogs, a bounded pool,
// short per-check budgets, header-only requests for status rules, unknown
// (never not-found) for timeouts and errors, progressive streaming and
// cancellation. The outbound transport is replaced by a stub; no network.
const test = require('node:test'), assert = require('node:assert/strict');
const net = require('node:net');
const reqMod = require('../server/request.cjs');
const scan = require('../server/username-scan.cjs');
const integrated = require('../server/integrated-catalogs.cjs');
const wmn = require('../server/wmn.cjs');
const canaryMod = require('../server/canary.cjs');
// Canary calibration is on by default; every scan here gets its own verdict
// cache and a fixed control handle so stub outcomes and call counts are the
// same on every run (the shared per-process cache and random controls are
// covered in tests/lattice-canary.cjs).
const freshCanary = () => canaryMod.createCanary({ control: () => 'zqctrlprobe7x2k' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Deterministic pseudo-random latency and outcome per URL.
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function stubTransport({ latency = [5, 40], timeoutShare = 0.05, inflight = { now: 0, max: 0 }, calls = [] } = {}) {
  return async (url, opts) => {
    calls.push({ url, opts });
    inflight.now++; inflight.max = Math.max(inflight.max, inflight.now);
    try {
      const h = hash(url);
      const ms = latency[0] + (h % (latency[1] - latency[0] + 1));
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, ms);
        opts.signal?.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })); }, { once: true });
      });
      if ((h % 1000) / 1000 < timeoutShare) throw new Error('Upstream timeout');
      const kind = h % 5;
      if (kind === 0) return { status: 200, headers: {}, body: Buffer.from('<html>profile</html>'), finalUrl: url };
      if (kind === 1) return { status: 404, headers: {}, body: Buffer.alloc(0), finalUrl: url };
      if (kind === 2) return { status: 403, headers: {}, body: Buffer.alloc(0), finalUrl: url };
      if (kind === 3) return { status: 429, headers: {}, body: Buffer.alloc(0), finalUrl: url };
      return { status: 200, headers: {}, body: Buffer.from('not found'), finalUrl: url };
    } finally { inflight.now--; }
  };
}

test('site keys normalise prefixes, placeholders and username subdomains', () => {
  assert.equal(scan.siteKey('https://www.github.com/{u}'), 'host:github.com');
  assert.equal(scan.siteKey('https://github.com/{username}'), 'host:github.com');
  assert.equal(scan.siteKey('https://m.example.com/@{}'), 'host:example.com');
  assert.equal(scan.siteKey('https://api.example.com/users/{account}'), 'host:example.com');
  assert.equal(scan.siteKey('https://{u}.tumblr.com'), 'sub:tumblr.com');
  assert.equal(scan.siteKey('https://{username}.www.example.net/'), 'sub:example.net');
  assert.equal(scan.siteKey('{urlMain}/u/{username}', { urlMain: 'https://forum.example.org' }), 'host:forum.example.org');
  assert.equal(scan.siteKey('not a url'), null);
});

test('the plan checks every site once across catalogs and accounts for every runnable definition', () => {
  for (const opts of [{}, { withUrlCatalog: true, withApi: true }]) {
    const p = scan.plan(opts);
    const keys = p.jobs.map((j) => j.key);
    assert.equal(new Set(keys).size, keys.length, 'no site key is planned twice');
    for (const s of scan.SOURCES) {
      const st = p.stats[s];
      assert.equal(st.planned + st.duplicates, st.runnable, s + ': planned + duplicates = runnable');
      assert.equal(st.planned, p.jobs.filter((j) => j.source === s).length);
    }
    if (opts.withUrlCatalog) {
      const { urlHosts } = scan.catalogIndex();
      assert.ok(!keys.some((k) => urlHosts.has(k)), 'sites the URL-status catalog checks are not re-checked');
      assert.ok(p.stats.wmn.duplicateOf.url > 0 && p.stats.maigret.duplicateOf.url > 0);
    }
  }
  // The Maigret bundle is the full upstream list.
  const p = scan.plan();
  assert.equal(p.stats.maigret.totalDefinitions, 28490);
  assert.equal(p.stats.maigret.runnable, integrated.summary('maigret').sites.length);
  assert.equal(p.stats.wmn.runnable, wmn.sites.length);
  // Priority: WhatsMyName keeps sites it shares with Maigret and Sherlock.
  assert.ok(p.stats.maigret.duplicateOf.wmn > 0 && p.stats.sherlock.duplicateOf.wmn > 0);
  assert.equal(p.stats.wmn.duplicateOf.maigret, undefined);
});

test('a full-catalog scan streams every site once, bounded, with unknown for timeouts and blocks', async (t) => {
  const inflight = { now: 0, max: 0 }, calls = [], lines = [];
  let firstAt = null;
  const t0 = Date.now();
  const summary = await scan.scan({ username: 'synthetic_user', canary: freshCanary(), concurrency: 96, timeoutMs: 6000, send: stubTransport({ inflight, calls }), emit: (l) => { lines.push(l); if (l.type === 'r' && firstAt === null) firstAt = Date.now() - t0; } });
  const elapsed = Date.now() - t0;
  const plan = lines[0];
  assert.equal(plan.type, 'plan');
  const results = lines.filter((l) => l.type === 'r');
  assert.equal(results.length, plan.total);
  assert.equal(summary.completed, plan.total);
  assert.equal(lines.at(-1).type, 'done');
  assert.ok(inflight.max <= 96, 'never more than the pool size in flight (' + inflight.max + ')');
  assert.ok(inflight.max >= 64, 'the pool is actually used (' + inflight.max + ')');
  assert.ok(firstAt < elapsed / 10, 'results stream while the scan runs (first after ' + firstAt + ' ms of ' + elapsed + ' ms)');
  assert.equal(new Set(calls.map((c) => c.opts.method + ' ' + c.url + ' ' + (c.opts.body || ''))).size, calls.length, 'no request is sent twice');
  // Every check used the scan lane with a short budget.
  assert.ok(calls.every((c) => c.opts.lane === 'scan' && c.opts.timeoutMs === 6000 && c.opts.probe === true));
  // Status-only rules never download the page.
  const byUrl = new Map(calls.map((c) => [c.url, c.opts]));
  const statusOnly = results.filter((r) => r.s !== 'wmn' && integrated.catalogs[r.s][r.id].typ === 'status_code' && !integrated.catalogs[r.s][r.id].errs.length);
  assert.ok(statusOnly.length > 1000);
  assert.ok(statusOnly.every((r) => !r.url || byUrl.get(r.url)?.headersOnly === true));
  const marker = results.filter((r) => r.s !== 'wmn' && integrated.catalogs[r.s][r.id].typ === 'message' && r.url);
  assert.ok(marker.length && marker.every((r) => byUrl.get(r.url)?.headersOnly === false));
  // Timeouts and errors are unknown with a reason, never not found.
  const timeouts = results.filter((r) => r.reason === 'timeout');
  assert.ok(timeouts.length > 0 && timeouts.every((r) => r.status === 'unavailable'));
  for (const r of results) if (r.http === 403) assert.equal(r.status, 'blocked');
  for (const r of results) if (r.http === 429) assert.equal(r.status, 'rate_limited');
  assert.equal(summary.counts.candidate + summary.counts.not_found + summary.counts.unknown + summary.counts.not_checked, plan.total);
  t.diagnostic(`mocked full-catalog scan: ${plan.total} checks, ${plan.uniqueSites} unique sites, 96 at a time, 5-40 ms stub latency: ${elapsed} ms (first result after ${firstAt} ms)`);
  console.log(JSON.stringify({ mockedFullCatalogScan: { checks: plan.total, uniqueSites: plan.uniqueSites, concurrency: 96, stubLatencyMs: [5, 40], elapsedMs: elapsed, firstResultMs: firstAt, maxInFlight: inflight.max } }));
});

test('cancelling stops new checks; nothing unfinished is reported', async () => {
  const ac = new AbortController(), lines = [];
  const p = scan.scan({ username: 'synthetic_user', canary: freshCanary(), concurrency: 32, signal: ac.signal, send: stubTransport({ latency: [20, 30] }), emit: (l) => { lines.push(l); if (l.type === 'r' && lines.length === 200) ac.abort(); } });
  const summary = await p;
  assert.equal(summary.cancelled, true);
  const results = lines.filter((l) => l.type === 'r');
  assert.ok(results.length < 260, 'stopped near the abort point (' + results.length + ')');
  assert.ok(summary.completed < summary.total);
});

test('variants run on WhatsMyName sites only and are labelled as variants', async () => {
  const lines = [];
  await scan.scan({ username: 'synthetic_user', canary: freshCanary(), sources: ['wmn'], variants: ['synthetic.user', 'synthetic_user', '../bad'], concurrency: 64, send: stubTransport({ latency: [1, 3] }), emit: (l) => lines.push(l) });
  const plan = lines[0];
  assert.deepEqual(plan.variants, ['synthetic.user']);
  const v = lines.filter((l) => l.type === 'r' && l.s === 'variants');
  assert.equal(v.length, plan.stats.wmn.planned);
  assert.ok(v.every((r) => r.username === 'synthetic.user'));
});

test('/username-scan streams NDJSON, requires same origin and a valid username, and a new scan cancels the previous one', async () => {
  const original = reqMod.request;
  let aborted = 0;
  reqMod.request = async (url, opts) => new Promise((resolve) => {
    const t = setTimeout(() => resolve({ status: 404, headers: {}, body: Buffer.alloc(0), finalUrl: url }), 30);
    opts.signal?.addEventListener('abort', () => { clearTimeout(t); aborted++; resolve({ status: 499, headers: {}, body: Buffer.alloc(0) }); }, { once: true });
  });
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  process.env.PORT = String(port);
  delete require.cache[require.resolve('../local-proxy.cjs')];
  const { server } = require('../local-proxy.cjs');
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + port;
  const post = (body, headers = { origin }) => fetch(origin + '/username-scan', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ username: 'synthetic_user' }, {})).status, 403);
    assert.equal((await post({ username: '../etc' })).status, 400);
    const first = await post({ username: 'synthetic_user', sources: ['sherlock'] });
    assert.equal(first.status, 200);
    assert.match(first.headers.get('content-type'), /application\/x-ndjson/);
    const reader = first.body.getReader(), dec = new TextDecoder();
    let text = '';
    while (!text.includes('"type":"r"')) { const { value, done } = await reader.read(); if (done) break; text += dec.decode(value, { stream: true }); }
    const plan = JSON.parse(text.split('\n')[0]);
    assert.equal(plan.type, 'plan');
    assert.deepEqual(plan.sources, ['sherlock']);
    // A second scan supersedes the first.
    const second = await post({ username: 'synthetic_user', sources: ['sherlock'] });
    for (;;) { const { value, done } = await reader.read(); if (done) break; text += dec.decode(value, { stream: true }); }
    assert.match(text, /"type":"cancelled"/);
    assert.ok(aborted > 0, 'in-flight checks of the first scan were aborted');
    const all = await second.text();
    const lines = all.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.at(-1).type, 'done');
    assert.equal(lines.filter((l) => l.type === 'r').length, lines[0].total);
    assert.ok(lines.filter((l) => l.type === 'r').every((l) => l.status !== 'candidate'));
  } finally {
    reqMod.request = original;
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});

test('the plan puts a quick tier of the highest-signal sites first', () => {
  for (const opts of [{}, { withUrlCatalog: true, withApi: true }]) {
    const p = scan.plan(opts);
    assert.ok(p.tiers.quick >= 1000 && p.tiers.quick <= 1500, 'quick tier is about 1,000-1,500 sites (' + p.tiers.quick + ')');
    assert.equal(p.tiers.quick + p.tiers.deep, p.jobs.length);
    // Quick-tier jobs come first, then the deep tier.
    const firstDeep = p.jobs.findIndex((j) => j.tier === 'deep');
    assert.equal(firstDeep, p.tiers.quick);
    assert.ok(p.jobs.slice(firstDeep).every((j) => j.tier === 'deep'));
    // Every WhatsMyName and Sherlock site is quick; quick Maigret sites are the top-ranked ones.
    assert.ok(p.jobs.filter((j) => j.source !== 'maigret').every((j) => j.tier === 'quick'));
    const quickM = p.jobs.filter((j) => j.source === 'maigret' && j.tier === 'quick');
    assert.equal(quickM.length, scan.QUICK_TIER.maigretTop);
    const worstQuick = Math.max(...quickM.map((j) => j.rank));
    assert.ok(p.jobs.filter((j) => j.source === 'maigret' && j.tier === 'deep').every((j) => j.rank >= worstQuick));
  }
});

test('the scan reports the quick tier once, after its last check and before the deep tier ends', async () => {
  const lines = [];
  const summary = await scan.scan({ username: 'synthetic_user', canary: freshCanary(), variants: ['synthetic.user'], concurrency: 128, send: stubTransport({ latency: [1, 6] }), emit: (l) => lines.push(l) });
  const plan = lines[0];
  assert.equal(plan.tiers.quick + plan.tiers.deep, plan.total);
  const tiers = lines.map((l, i) => [l, i]).filter(([l]) => l.type === 'tier');
  assert.equal(tiers.length, 1);
  const [tier, at] = tiers[0];
  assert.equal(tier.tier, 'quick');
  const quickRows = lines.filter((l) => l.type === 'r' && l.tier === 'quick');
  assert.equal(quickRows.length, plan.tiers.quick);
  assert.ok(lines.slice(at + 1).every((l) => l.type !== 'r' || l.tier !== 'quick'), 'every quick-tier result precedes the tier line');
  assert.equal(Object.values(tier.counts).reduce((a, b) => a + b, 0), plan.tiers.quick);
  assert.ok(at < lines.length - 1 && lines.at(-1).type === 'done');
  // Variant handles are deep-tier work.
  assert.ok(lines.filter((l) => l.type === 'r' && l.s === 'variants').every((l) => l.tier !== 'quick'));
  assert.equal(summary.completed, plan.total);
});

test('defaults: 128 checks at a time, 5 s per check', () => {
  assert.equal(scan.DEFAULTS.concurrency, 128);
  assert.equal(scan.DEFAULTS.timeoutMs, 5000);
});

test('a 404 on a Maigret or Sherlock status-code rule is not found; failures and blocks stay unknown', () => {
  // User-approved rule (2026-12-18): read a 404 as upstream Maigret does.
  assert.equal(scan.PLAIN_404_RESULT, 'not_found');
  const opt = { plain404: scan.PLAIN_404_RESULT };
  const rule = { typ: 'status_code', errs: [], present: [], absent: [] };
  assert.equal(integrated.classify(rule, 404, '', '', opt), 'not_found');
  assert.equal(integrated.classify({ ...rule, errCode: 410 }, 404, '', '', opt), 'not_found');
  assert.equal(integrated.classify({ ...rule, errCode: 410 }, 410, '', '', opt), 'not_found');
  assert.equal(integrated.classify(rule, 200, '', '', opt), 'candidate');
  assert.equal(integrated.classify(rule, 403, '', '', opt), 'blocked');
  assert.equal(integrated.classify(rule, 401, '', '', opt), 'blocked');
  assert.equal(integrated.classify(rule, 429, '', '', opt), 'rate_limited');
  assert.equal(integrated.classify(rule, 503, '', '', opt), 'unavailable');
  assert.equal(integrated.classify(rule, 0, '', '', opt), 'unavailable');
  assert.equal(integrated.classify({ ...rule, errs: ['Just a moment'] }, 404, 'Just a moment...', '', opt), 'blocked', 'a challenge page is blocked, not absent');
  assert.equal(integrated.classify(rule, 410, '', '', opt), 'inconclusive', 'other non-2xx codes stay unknown');
  // Marker rules are unaffected by the 404 switch.
  assert.equal(integrated.classify({ typ: 'message', errs: [], present: ['profile'], absent: ['missing'] }, 404, '', '', opt), 'inconclusive');
  // Without the switch, classify keeps the conservative reading.
  assert.equal(integrated.classify(rule, 404, ''), 'inconclusive');
});

test('the streamed scan applies the 404 rule; timeouts stay unknown', async () => {
  const sherlock = integrated.catalogs.sherlock;
  const lines = [];
  const send = async (url) => { if (/timeout/.test(url)) throw new Error('Upstream timeout'); return { status: 404, headers: {}, body: Buffer.alloc(0), finalUrl: url }; };
  await scan.scan({ username: 'synthetic_user', canary: freshCanary(), sources: ['sherlock', 'maigret'], concurrency: 128, send, emit: (l) => lines.push(l) });
  const rows = lines.filter((l) => l.type === 'r' && l.http === 404);
  const statusRows = rows.filter((r) => integrated.catalogs[r.s][r.id].typ === 'status_code');
  assert.ok(statusRows.length > 1000);
  assert.ok(statusRows.every((r) => r.status === 'not_found'), 'status-code 404s are not found');
  assert.ok(sherlock.length > 0);
  const timeouts = [];
  await scan.scan({ username: 'synthetic_user', canary: freshCanary(), sources: ['sherlock'], concurrency: 64, send: async () => { throw new Error('Upstream timeout'); }, emit: (l) => { if (l.type === 'r') timeouts.push(l); } });
  const ran = timeouts.filter((r) => r.status !== 'not_checked'); // handles a site's own rule rejects are never requested
  assert.ok(ran.length > 100 && ran.every((r) => r.status === 'unavailable' && r.reason === 'timeout'));
});
