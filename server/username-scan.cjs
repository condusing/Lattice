'use strict';

// One username scan across every bundled catalog, checked once per site.
//
// The URL-status catalog, WhatsMyName, Maigret and Sherlock overlap heavily
// (GitHub, Reddit, Steam ... appear in three or four of them). The plan
// normalizes every definition to the profile site it checks (host without
// www./m./api. prefixes, or the parent domain for username-subdomain
// templates) and gives each site to exactly one catalog, in this order:
//
//   1. the URL-status catalog, when the browser runs it in the same lookup
//      (it page-verifies its hits),
//   2. WhatsMyName (page-content markers on both sides),
//   3. Maigret (status, marker and redirect rules),
//   4. Sherlock.
//
// Definitions that lose to another catalog are counted as duplicates, never
// as checked, absent or unknown. The plan then runs on the scan lane of the
// outbound transport: a bounded global pool, at most two requests per host,
// a short time budget per check and header-only requests for rules that read
// only the status or the final URL. Results stream back one line at a time.

const integrated = require('./integrated-catalogs.cjs');
const wmn = require('./wmn.cjs');
const urlStatus = require('./catalog/username.cjs');
const canaryMod = require('./canary.cjs');

// Per-process canary verdicts (server/canary.cjs): one control request per
// hit site, reused for 6 h across scans.
const sharedCanary = canaryMod.createCanary();

const USERNAME = /^[A-Za-z0-9_.-]{1,64}$/;
const SOURCES = ['wmn', 'maigret', 'sherlock'];
const LABEL = { wmn: 'WhatsMyName content checks', maigret: 'Maigret catalog checks', sherlock: 'Sherlock catalog checks', variants: 'WhatsMyName variant checks' };
const DEFAULTS = Object.freeze({ concurrency: 128, timeoutMs: 5000, bodyBytes: 384 * 1024, maxVariants: 6 });

// What an HTTP 404 means for a Maigret or Sherlock status-code rule.
// 'not_found' reads it as "no account here", as upstream Maigret does;
// 'inconclusive' would keep it unknown. This is the one switch for that
// decision (the streamed scan and the per-site probe both read it).
// Timeouts, network errors, 401/403, 429, 5xx and challenge pages are
// unaffected: they stay unknown or blocked.
const PLAIN_404_RESULT = 'not_found';

// Tiers. The quick tier is every WhatsMyName and Sherlock site plus the
// highest-ranked Maigret sites (by the catalog's popularity rank); it is
// checked first and reported as the main result. Everything else in the
// plan, and every variant handle, is the deep tier, which keeps streaming
// afterwards until it finishes or is stopped.
const QUICK_TIER = Object.freeze({ maigretTop: 900 });

// Site key for a profile URL template. Templates use {u}, {username}, {} or
// {account} as the username placeholder.
function siteKey(template, entry) {
  let raw = String(template || '')
    .replaceAll('{urlMain}', String(entry?.urlMain || ''))
    .replaceAll('{urlSubpath}', String(entry?.urlSubpath || ''))
    .replace(/\{username\}|\{account\}|\{u\}|\{\}/g, 'latticeuserprobe');
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  let host = u.hostname.toLowerCase().replace(/\.$/, '');
  // A username subdomain ({u}.example.com) is one site: example.com's.
  if (host.startsWith('latticeuserprobe.')) return 'sub:' + host.slice('latticeuserprobe.'.length).replace(/^www\./, '');
  host = host.replace(/^(?:www\d?|m|mobile|api|api-v\d|old|new)\./, '');
  return 'host:' + host;
}

// Request key: the exact request template a definition sends (its probe URL
// when it has one). Two sites that query the same endpoint are one check.
function requestKey(template, entry) {
  const raw = String(template || '')
    .replaceAll('{urlMain}', String(entry?.urlMain || ''))
    .replaceAll('{urlSubpath}', String(entry?.urlSubpath || ''))
    .replace(/\{username\}|\{account\}|\{u\}|\{\}/g, '{u}');
  return 'req:' + raw.toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/+$/, '');
}
function profileTemplate(source, entry) {
  if (source === 'wmn') return typeof entry.uri_pretty === 'string' && entry.uri_pretty.includes('{account}') ? entry.uri_pretty : entry.uri_check;
  const o = entry.original || {};
  return o.url || entry.urlTemplate;
}

// Every catalog's runnable definitions with their site keys, computed once.
let cachedIndex = null;
function catalogIndex() {
  if (cachedIndex) return cachedIndex;
  const urlHosts = new Map();
  for (const [name, , template] of urlStatus.templates) {
    const k = siteKey(template);
    if (k && !urlHosts.has(k)) urlHosts.set(k, name);
  }
  const apiKeys = new Set();
  for (const [name, , template] of urlStatus.templates) if (urlStatus.apiNames.has(name)) { const k = siteKey(template); if (k) apiKeys.add(k); }
  const lists = {
    wmn: wmn.sites.map((s) => ({ source: 'wmn', id: s.id, name: s.name, key: siteKey(profileTemplate('wmn', s)) || 'wmn:' + s.id, req: requestKey(s.uri_check), category: s.cat || null })),
  };
  for (const source of ['maigret', 'sherlock']) {
    lists[source] = integrated.catalogs[source].filter((e) => !e.reason).map((e) => ({
      source, id: e.id, name: e.name, key: siteKey(profileTemplate(source, e), e.original) || source + ':' + e.id, req: requestKey(e.urlTemplate, e.original) + (e.method === 'POST' ? ' ' + JSON.stringify(e.requestPayload || '') : ''),
      typ: e.typ, absenceOnly: e.absenceOnly, rank: Number(e.original?.alexaRank) > 0 ? Number(e.original.alexaRank) : Infinity, tags: Array.isArray(e.original?.tags) ? e.original.tags.filter((t) => typeof t === 'string' && /^[A-Za-z0-9 _-]{1,24}$/.test(t)).slice(0, 4) : [],
    }));
  }
  cachedIndex = { urlHosts, apiKeys, lists };
  return cachedIndex;
}

// The deduplicated plan. Pure: no network.
function plan({ sources = SOURCES, withUrlCatalog = false, withApi = false } = {}) {
  const { urlHosts, apiKeys, lists } = catalogIndex();
  const owner = new Map();
  if (withUrlCatalog) for (const [k, name] of urlHosts) owner.set(k, { source: 'url', name });
  // Sites the keyless username APIs answer exactly are not re-checked.
  if (withApi) for (const k of apiKeys) if (!owner.has(k)) owner.set(k, { source: 'api', name: k });
  const jobs = [], stats = {};
  for (const source of SOURCES) {
    const totals = source === 'wmn'
      ? { totalDefinitions: wmn.totalDefinitions, runnable: lists.wmn.length }
      : { totalDefinitions: integrated.catalogs[source].length, runnable: lists[source].length };
    const s = stats[source] = { ...totals, planned: 0, duplicates: 0, duplicateOf: {}, requested: sources.includes(source) };
    if (source !== 'wmn') {
      const all = integrated.catalogs[source];
      s.limited = all.filter((e) => !e.reason && e.absenceOnly).length;
      s.notRunnable = all.filter((e) => e.reason).map(({ id, name, reason }) => ({ id, name, reason }));
    }
    if (!s.requested) continue;
    for (const def of lists[source]) {
      const prev = owner.get(def.key) || owner.get(def.req);
      if (prev) { s.duplicates++; s.duplicateOf[prev.source] = (s.duplicateOf[prev.source] || 0) + 1; continue; }
      owner.set(def.key, { source, name: def.name });
      owner.set(def.req, { source, name: def.name });
      s.planned++;
      jobs.push(def);
    }
  }
  // Quick tier: WhatsMyName, Sherlock and the top-ranked Maigret sites,
  // ordered first. Order inside each tier stays catalog order.
  const ranked = jobs.filter((j) => j.source === 'maigret' && j.rank !== Infinity).sort((a, b) => a.rank - b.rank).slice(0, QUICK_TIER.maigretTop);
  const top = new Set(ranked);
  for (const j of jobs) j.tier = j.source !== 'maigret' || top.has(j) ? 'quick' : 'deep';
  const ordered = jobs.filter((j) => j.tier === 'quick').concat(jobs.filter((j) => j.tier === 'deep'));
  const tiers = { quick: ordered.filter((j) => j.tier === 'quick').length, deep: ordered.filter((j) => j.tier === 'deep').length };
  return { jobs: ordered, stats, tiers, uniqueSites: new Set([...owner.keys()].filter((k) => !k.startsWith('req:'))).size };
}

function evidenceFor(def) {
  if (def.source === 'wmn') return 'content_marker';
  return integrated.evidenceKind(def.typ, def.absenceOnly);
}

// Run one definition for one username. `send` is the outbound transport
// (server/request.cjs `request`, or a stub in tests).
async function checkOne(def, username, send, signal, opts) {
  const base = { s: def.source, id: def.id, name: def.name };
  const t0 = Date.now();
  try {
    if (def.source === 'wmn') {
      const { site, url } = wmn.buildUrl(def.id, username);
      const up = await send(url, { method: 'GET', probe: true, lane: 'scan', timeoutMs: opts.timeoutMs, maxRedirects: 0, maxResponseBytes: opts.bodyBytes, signal });
      return { ...base, status: wmn.classify(site, up.status, up.body.toString('utf8')), http: up.status, url, profileUrl: wmn.profileUrl(def.id, username), category: def.category, evidence: 'content_marker', ms: Date.now() - t0 };
    }
    const p = integrated.build(def.source, def.id, username);
    if (p.skipped) return { ...base, status: 'not_checked', reason: p.reason, ms: 0 };
    const statusOnly = p.entry.typ === 'status_code' || p.entry.typ === 'response_url';
    const up = await send(p.url, { method: p.method, headers: p.headers, body: p.body, probe: true, lane: 'scan', timeoutMs: opts.timeoutMs, maxRedirects: 3, maxResponseBytes: opts.bodyBytes, headersOnly: statusOnly && !p.entry.errs.length, signal });
    const body = up.body ? up.body.toString('utf8') : '';
    return { ...base, status: integrated.classify(p.entry, up.status, body, up.finalUrl, { plain404: PLAIN_404_RESULT }), http: up.status, url: p.url, profileUrl: profileUrlFor(def, username) || p.url, evidence: evidenceFor(def), ...(def.tags.length ? { tags: def.tags } : {}), ms: Date.now() - t0 };
  } catch (e) {
    if (signal?.aborted) throw e;
    // Timeouts, DNS failures, refused or reset connections and denied
    // redirects say nothing about the account: unknown, never not-found.
    const msg = String(e?.message || '');
    const reason = /timeout/i.test(msg) ? 'timeout' : /redirect/i.test(msg) ? 'redirect' : /unresolved|ENOTFOUND|EAI_AGAIN/i.test(msg) ? 'dns' : 'error';
    return { ...base, status: 'unavailable', reason, ms: Date.now() - t0 };
  }
}
function profileUrlFor(def, username) {
  const e = integrated.catalogs[def.source]?.[def.id];
  const raw = e?.original?.url;
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.replaceAll('{urlMain}', String(e.original.urlMain || '')).replaceAll('{urlSubpath}', String(e.original.urlSubpath || '')).replace(/\{username\}|\{\}/g, encodeURIComponent(username)));
    return u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}

// Runs the plan and calls `emit(line)` for each event. Returns the summary.
// Canary calibration of one positive row. The control check runs in the
// same worker slot (so the pool size still bounds requests in flight) with
// the same per-site timeout. A catch-all site's row becomes unknown with a
// reason; a failed control keeps the hit as it was.
// Also used by the per-site fallback routes (/integrated-probe, /wmn-probe)
// so both paths share one verdict cache.
async function calibrate(r, def, send, signal, opts, canary = sharedCanary) {
  const v = await canary.check(def.source + ':' + def.id, async (control) => (await checkOne({ tags: [], ...def }, control, send, signal, opts)).status);
  if (signal?.aborted || !v || !v.catchAll) return r;
  // The row keeps its category tags; it loses its profile link (a catch-all
  // page is not a profile).
  const { profileUrl, url, ...rest } = r;
  return { ...rest, status: 'inconclusive', reason: canaryMod.REASON, reasonText: canaryMod.REASON_TEXT, calibrated: true };
}

async function scan({ username, sources = SOURCES, withUrlCatalog = false, withApi = false, variants = [], quickOnly = false, calibrate: calibrateHits = true, canary = sharedCanary, signal, send, emit, concurrency, timeoutMs, bodyBytes }) {
  if (typeof username !== 'string' || !USERNAME.test(username)) throw Object.assign(new Error('Invalid username'), { status: 400 });
  sources = (Array.isArray(sources) ? sources : SOURCES).filter((s) => SOURCES.includes(s));
  const opts = { concurrency: Math.max(1, Math.min(256, Number(concurrency) || DEFAULTS.concurrency)), timeoutMs: Math.max(1000, Math.min(15000, Number(timeoutMs) || DEFAULTS.timeoutMs)), bodyBytes: Number(bodyBytes) || DEFAULTS.bodyBytes };
  const p = plan({ sources, withUrlCatalog, withApi });
  const vlist = (Array.isArray(variants) ? variants : []).filter((v) => typeof v === 'string' && USERNAME.test(v) && v !== username).slice(0, DEFAULTS.maxVariants);
  // Quick-tier checks first, then the deep tier, then variant handles.
  // quickOnly (Settings > Search, quick scan): the deep tier of the main
  // handle is left out and reported as skipped; those sites stay unknown.
  // Variant handles, an explicit per-run choice, still run.
  let work = p.jobs.map((def) => [def, username, def.tier]);
  const skippedDeep = quickOnly === true ? work.filter((w) => w[2] !== 'quick').length : 0;
  if (quickOnly === true) work = work.filter((w) => w[2] === 'quick');
  if (sources.includes('wmn')) for (const v of vlist) for (const def of p.jobs) if (def.source === 'wmn') work.push([def, v, 'deep']);
  const quickTotal = work.filter((w) => w[2] === 'quick').length;
  const started = Date.now();
  emit({ type: 'plan', username, sources, withUrlCatalog, withApi, variants: vlist, stats: p.stats, uniqueSites: p.uniqueSites, total: work.length, tiers: { quick: quickTotal, deep: work.length - quickTotal }, skippedDeep, calibrate: calibrateHits !== false, concurrency: opts.concurrency, timeoutMs: opts.timeoutMs });
  const counts = { candidate: 0, not_found: 0, unknown: 0, not_checked: 0 };
  // Catch-all sites set to unknown by the canary (a subset of unknown).
  let catchAll = 0, quickCatchAll = 0;
  let next = 0, done = 0, quickDone = 0, quickSent = false;
  const quickCounts = { candidate: 0, not_found: 0, unknown: 0, not_checked: 0 };
  // Sent once, when the last quick-tier check has answered (deep-tier
  // checks may already be running in the free pool slots).
  const quickTier = () => { if (quickSent) return; quickSent = true; emit({ type: 'tier', tier: 'quick', done: quickTotal, total: quickTotal, elapsedMs: Date.now() - started, counts: { ...quickCounts }, catchAll: quickCatchAll }); };
  if (quickTotal === 0) quickTier();
  async function worker() {
    while (next < work.length && !signal?.aborted) {
      const [def, u, tier] = work[next++];
      let r;
      try {
        r = await checkOne(def, u, send, signal, opts);
        if (calibrateHits !== false && r.status === 'candidate') r = await calibrate(r, def, send, signal, opts, canary);
      } catch (e) { if (signal?.aborted) return; r = { s: def.source, id: def.id, name: def.name, status: 'unavailable', reason: 'error' }; }
      if (signal?.aborted) return;
      if (u !== username) { r.s = 'variants'; r.username = u; }
      done++;
      if (r.status === 'candidate') counts.candidate++;
      else if (r.status === 'not_found') counts.not_found++;
      else if (r.status === 'not_checked') counts.not_checked++;
      else counts.unknown++;
      if (r.calibrated) { catchAll++; if (tier === 'quick') quickCatchAll++; }
      if (tier === 'quick') { r.tier = 'quick'; const k = r.status === 'candidate' || r.status === 'not_found' || r.status === 'not_checked' ? r.status : 'unknown'; quickCounts[k]++; }
      emit({ type: 'r', ...r });
      if (tier === 'quick' && ++quickDone === quickTotal) quickTier();
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, work.length) }, worker));
  const summary = { type: 'done', cancelled: !!signal?.aborted, elapsedMs: Date.now() - started, attempted: Math.min(next, work.length), completed: done, total: work.length, counts, catchAll };
  emit(summary);
  return summary;
}

module.exports = { siteKey, plan, scan, checkOne, calibrate, catalogIndex, sharedCanary, LABEL, SOURCES, DEFAULTS, QUICK_TIER, PLAIN_404_RESULT };
