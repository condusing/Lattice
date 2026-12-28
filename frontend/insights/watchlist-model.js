'use strict';
/*
 * Lattice watchlist: the rules behind watched subjects, with no DOM.
 *
 * A watch is a lookup subject (module + query) that Lattice re-checks while
 * the app is open: daily, weekly or only when asked. Each check is an
 * ordinary lookup through the normal pipeline, saved as an ordinary History
 * run. This file decides when a watch is due and what changed since the last
 * check. It never makes a request.
 *
 * Change rules (the same ones Changes and the reports follow):
 *  - A source that was unavailable, rate limited, blocked or not run is
 *    unknown, never negative. An item counts as "no longer returned" only
 *    when every source that reported it last time answered again and did not
 *    report it. An item counts as new only when a source that reports it now
 *    had answered last time too, so a source coming back online is not news.
 *  - The baseline keeps the last answered state of each source: a check where
 *    a source is unavailable does not erase what it said before.
 *  - Candidate and generated items stay labelled as candidates. Nothing here
 *    turns a candidate into an identity.
 *  - Breaches carry metadata only: name, dates, data categories, providers.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeWatchlistModel = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var KEY = 'lattice.watchlist.v1';
  var SCHEMA = 1;
  var DAY = 24 * 60 * 60 * 1000;
  var INTERVALS = { daily: DAY, weekly: 7 * DAY, manual: null };
  var MODULES = { email: 'Email', username: 'Username', ip: 'IP / Domain', phone: 'Phone', crypto: 'Crypto' };
  var MAX_WATCHES = 200;
  var MAX_ITEMS = 400;
  var ANSWERED = { data: true, empty: true };
  var CLASS_LABEL = { observed: 'Observed', 'provider-reported': 'Provider-reported', inferred: 'Inferred', candidate: 'Candidate' };

  function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max || 300) : ''; }
  function num(v) { var n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; }

  function subjectKey(module, query) {
    var q = str(query, 400);
    if (module === 'username') q = q.replace(/^@+/, '');
    if (module === 'phone') q = q.replace(/[^\d+]/g, '');
    if (module !== 'crypto') q = q.toLowerCase();
    return module + '|' + q;
  }

  function watchable(module) { return Object.prototype.hasOwnProperty.call(MODULES, module); }

  /* ------------------------------ storage ------------------------------ */
  function emptyStore() { return { schema: SCHEMA, watches: [] }; }

  function cleanItem(x) {
    if (!x || typeof x !== 'object' || !str(x.key, 500)) return null;
    var out = { key: str(x.key, 500), kind: str(x.kind, 20) || 'identifier', value: str(x.value, 500), label: str(x.label, 120), cls: CLASS_LABEL[x.cls] ? x.cls : 'observed', sources: (Array.isArray(x.sources) ? x.sources : []).map(function (s) { return str(s, 160); }).filter(Boolean).slice(0, 20) };
    if (x.type) out.type = str(x.type, 20);
    if (x.url) out.url = str(x.url, 600);
    if (x.date) out.date = str(x.date, 40);
    if (Array.isArray(x.categories)) out.categories = x.categories.map(function (c) { return str(c, 100); }).filter(Boolean).slice(0, 30);
    return out;
  }

  function cleanSnapshot(s) {
    if (!s || typeof s !== 'object') return null;
    var sources = {};
    if (s.sources && typeof s.sources === 'object') Object.keys(s.sources).slice(0, 600).forEach(function (k) { var g = str(s.sources[k], 20); if (str(k, 160) && g) sources[str(k, 160)] = g; });
    return { at: num(s.at) || null, status: str(s.status, 30), sources: sources, items: (Array.isArray(s.items) ? s.items : []).map(cleanItem).filter(Boolean).slice(0, MAX_ITEMS), carried: (Array.isArray(s.carried) ? s.carried : []).map(function (x) { return str(x, 160); }).filter(Boolean).slice(0, 200) };
  }

  function cleanSummary(x) {
    if (!x || typeof x !== 'object') return null;
    var list = function (a) { return (Array.isArray(a) ? a : []).map(cleanItem).filter(Boolean).slice(0, 100); };
    return { at: num(x.at), baseline: x.baseline === true, added: list(x.added), removed: list(x.removed), unknownNow: Math.max(0, Number(x.unknownNow) || 0), cameBack: Math.max(0, Number(x.cameBack) || 0), unavailable: Math.max(0, Number(x.unavailable) || 0), text: str(x.text, 400) };
  }

  function cleanWatch(w) {
    if (!w || typeof w !== 'object') return null;
    var module = str(w.module, 20), query = str(w.query, 400);
    if (!watchable(module) || !query) return null;
    return {
      id: str(w.id, 80) || ('watch-' + subjectKey(module, query)),
      module: module, query: query,
      interval: Object.prototype.hasOwnProperty.call(INTERVALS, w.interval) ? w.interval : 'weekly',
      createdAt: num(w.createdAt) || Date.now(),
      lastCheckedAt: num(w.lastCheckedAt),
      lastAttemptAt: num(w.lastAttemptAt),
      lastStatus: str(w.lastStatus, 40),
      lastRunId: str(w.lastRunId, 120),
      lastChange: cleanSummary(w.lastChange),
      lastChangeAt: num(w.lastChangeAt),
      lastNews: cleanSummary(w.lastNews),
      unread: Math.max(0, Math.min(999, Number(w.unread) || 0)),
      baseline: cleanSnapshot(w.baseline)
    };
  }

  function parse(raw) {
    if (raw === null || raw === undefined || raw === '') return { ok: true, data: emptyStore() };
    var d;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (_) { return { ok: false, error: 'The saved watchlist could not be read; nothing was changed.' }; }
    if (!d || typeof d !== 'object' || !Array.isArray(d.watches)) return { ok: false, error: 'The saved watchlist has an unexpected format; nothing was changed.' };
    if (Number(d.schema) > SCHEMA) return { ok: false, error: 'The saved watchlist comes from a newer Lattice; it was not changed.' };
    var seen = {}, watches = [];
    d.watches.forEach(function (w) { var c = cleanWatch(w); if (!c) return; var k = subjectKey(c.module, c.query); if (seen[k]) return; seen[k] = true; watches.push(c); });
    return { ok: true, data: { schema: SCHEMA, watches: watches.slice(0, MAX_WATCHES) } };
  }

  function serialize(data) { return JSON.stringify({ schema: SCHEMA, watches: (data && data.watches || []).map(cleanWatch).filter(Boolean).slice(0, MAX_WATCHES) }); }

  /* Merge an imported file into the current list: new subjects are added,
     existing ones keep their own history. */
  function mergeImport(current, incoming) {
    var cur = parse(current), inc = parse(incoming);
    if (!cur.ok) return cur;
    if (!inc.ok) return inc;
    var have = {}, added = 0;
    cur.data.watches.forEach(function (w) { have[subjectKey(w.module, w.query)] = true; });
    inc.data.watches.forEach(function (w) { var k = subjectKey(w.module, w.query); if (have[k] || cur.data.watches.length >= MAX_WATCHES) return; have[k] = true; cur.data.watches.push(w); added++; });
    return { ok: true, data: cur.data, added: added, skipped: inc.data.watches.length - added };
  }

  function exportFile(data, now) {
    return JSON.stringify({ format: 'lattice.watchlist.export', exportedAt: new Date(num(now) || Date.now()).toISOString(), schema: SCHEMA, watches: parse(data).ok ? parse(data).data.watches : [] }, null, 2);
  }

  /* ----------------------------- scheduling ----------------------------- */
  function nextDue(w) {
    if (!w || INTERVALS[w.interval] == null) return null;
    if (!num(w.lastCheckedAt)) return num(w.createdAt) || 0;
    return w.lastCheckedAt + INTERVALS[w.interval];
  }
  function isDue(w, now) {
    var t = nextDue(w);
    if (t === null) return false;
    // A failed attempt (cancelled or interrupted) waits ten minutes before
    // the scheduler tries the same watch again.
    if (num(w.lastAttemptAt) && (!num(w.lastCheckedAt) || w.lastAttemptAt > w.lastCheckedAt) && now - w.lastAttemptAt < 10 * 60 * 1000) return false;
    return t <= now;
  }
  function isOverdue(w, now) { var t = nextDue(w); return t !== null && num(w.lastCheckedAt) !== null && now - t > (INTERVALS[w.interval] || 0) / 2; }
  function dueWatches(list, now) {
    return (list || []).filter(function (w) { return isDue(w, now); })
      .sort(function (a, b) { return (nextDue(a) || 0) - (nextDue(b) || 0); });
  }
  function unreadCount(list) { return (list || []).reduce(function (n, w) { return n + (w.unread > 0 ? 1 : 0); }, 0); }

  /* ------------------------------- diffing ------------------------------ */
  function answered(snap, source) {
    return !!(snap && snap.sources && ANSWERED[snap.sources[source]]);
  }
  function index(items) { var m = {}; (items || []).forEach(function (x) { if (x && x.key) m[x.key] = x; }); return m; }

  /* The baseline for the next check: what the newer snapshot says, plus,
     for each source that did not answer this time but had answered before,
     its earlier status and the items it reported then. */
  function mergeBaseline(prev, next) {
    next = cleanSnapshot(next) || { at: Date.now(), status: '', sources: {}, items: [], carried: [] };
    prev = cleanSnapshot(prev);
    if (!prev) return next;
    var carried = [];
    Object.keys(prev.sources).forEach(function (s) {
      if (answered(prev, s) && !answered(next, s)) { carried.push(s); next.sources[s] = prev.sources[s]; }
    });
    if (carried.length) {
      var have = index(next.items), set = {};
      carried.forEach(function (s) { set[s] = true; });
      prev.items.forEach(function (x) {
        if (have[x.key] || !x.sources.some(function (s) { return set[s]; })) return;
        next.items.push(x);
      });
    }
    next.carried = carried;
    next.items = next.items.slice(0, MAX_ITEMS);
    return next;
  }

  /* What changed between the baseline and a new check.
     opts.diff: optional { appeared, gone } from Changes' diffRuns (entities
     with key); when given, identifier changes are taken from it, then the
     same unknown-source rules are applied. */
  function summarize(prev, next, opts) {
    opts = opts || {};
    next = cleanSnapshot(next);
    prev = cleanSnapshot(prev);
    var at = (next && next.at) || Date.now();
    var unavailable = next ? Object.keys(next.sources).filter(function (s) { return !answered(next, s); }).length : 0;
    if (!prev) return { at: at, baseline: true, added: [], removed: [], unknownNow: 0, cameBack: 0, unavailable: unavailable, text: 'First check saved as the starting point. Later checks show what is new since then.' };
    var pi = index(prev.items), ni = index(next.items);
    var appearedKeys = next.items.filter(function (x) { return !pi[x.key]; }).map(function (x) { return x.key; });
    var goneKeys = prev.items.filter(function (x) { return !ni[x.key]; }).map(function (x) { return x.key; });
    if (opts.diff && Array.isArray(opts.diff.appeared) && Array.isArray(opts.diff.gone)) {
      // Identifiers come from diffRuns; breaches and accounts from the snapshots.
      var diffApp = {}, diffGone = {};
      opts.diff.appeared.forEach(function (e) { if (e && e.key) diffApp[e.key] = true; });
      opts.diff.gone.forEach(function (e) { if (e && e.key) diffGone[e.key] = true; });
      appearedKeys = appearedKeys.filter(function (k) { return ni[k].kind !== 'identifier' || diffApp[k]; });
      goneKeys = goneKeys.filter(function (k) { return pi[k].kind !== 'identifier' || diffGone[k]; });
    }
    var added = [], removed = [], unknownNow = 0, cameBack = 0;
    appearedKeys.forEach(function (k) {
      var x = ni[k];
      // New only if at least one source reporting it had answered last time.
      if (!x.sources.length || x.sources.some(function (s) { return answered(prev, s); })) added.push(x);
      else cameBack++;
    });
    goneKeys.forEach(function (k) {
      var x = pi[k];
      // Gone only if every source that reported it answered this time.
      if (x.sources.length && x.sources.every(function (s) { return answered(next, s); })) removed.push(x);
      else unknownNow++;
    });
    var order = { breach: 0, account: 1, identifier: 2 };
    var sort = function (a, b) { return (order[a.kind] - order[b.kind]) || (a.cls === 'candidate') - (b.cls === 'candidate') || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0); };
    added.sort(sort); removed.sort(sort);
    return { at: at, baseline: false, added: added, removed: removed, unknownNow: unknownNow, cameBack: cameBack, unavailable: unavailable, text: summaryText({ added: added, removed: removed, unknownNow: unknownNow, cameBack: cameBack, unavailable: unavailable }) };
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function countKinds(list) { var c = { breach: 0, account: 0, identifier: 0 }; (list || []).forEach(function (x) { c[x.kind] = (c[x.kind] || 0) + 1; }); return c; }
  function summaryText(s) {
    var c = countKinds(s.added), parts = [];
    if (c.breach) parts.push(plural(c.breach, 'new breach', 'new breaches'));
    if (c.account) parts.push(plural(c.account, 'new account or profile', 'new accounts or profiles'));
    if (c.identifier) parts.push(plural(c.identifier, 'new identifier', 'new identifiers'));
    var text = parts.length ? parts.join(', ') : 'Nothing new';
    if (s.removed.length) text += '; ' + plural(s.removed.length, 'item', 'items') + ' no longer returned by sources';
    if (s.unavailable) text += '; ' + plural(s.unavailable, 'source', 'sources') + ' unavailable (unknown)';
    return text + '.';
  }
  function hasNews(s) { return !!(s && !s.baseline && s.added && s.added.length); }

  return {
    KEY: KEY, SCHEMA: SCHEMA, INTERVALS: INTERVALS, MODULES: MODULES, CLASS_LABEL: CLASS_LABEL, MAX_WATCHES: MAX_WATCHES,
    subjectKey: subjectKey, watchable: watchable, emptyStore: emptyStore, parse: parse, serialize: serialize, cleanWatch: cleanWatch,
    cleanSnapshot: cleanSnapshot, mergeImport: mergeImport, exportFile: exportFile,
    nextDue: nextDue, isDue: isDue, isOverdue: isOverdue, dueWatches: dueWatches, unreadCount: unreadCount,
    answered: answered, mergeBaseline: mergeBaseline, summarize: summarize, summaryText: summaryText, hasNews: hasNews, countKinds: countKinds
  };
});
