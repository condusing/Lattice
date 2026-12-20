'use strict';
/*
 * Lattice archive snapshots for deleted links: when a profile page a lookup
 * found now answers 404 or 410, ask the Internet Archive's availability API
 * (archive.org/wayback/available) for its closest capture, so the page can
 * still be reviewed as it was.
 *
 * A capture is a historical observation: it shows what the page held when it
 * was archived, never that the account still exists or who runs it. Only a
 * capture the archive recorded with a 2xx answer counts; an archived error
 * page is not a copy. No capture is unknown, never a negative (most pages are
 * never archived), and a failed lookup is unknown. Nothing here changes a
 * score or makes a candidate an identity.
 *
 * Gone links come from profile fingerprints (status unknown, reason http_404
 * or http_410). The Changes view links "Not seen again" URLs to the archive's
 * capture list (a plain link; no request is made until it is opened).
 *
 * Node and browser (window.LatticeWayback). Lookups take an injected fetch.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeWayback = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var SCHEMA = 'lattice-wayback/1';
  var NOTE = 'Pages a lookup found that now answer 404 or 410, with the Internet Archive\u2019s closest capture. A capture shows what the page held when it was archived, not that the account still exists or who runs it. No capture is unknown, never a negative: most pages are never archived. Nothing here changes a score or decides identity.';
  var API = 'https://archive.org/wayback/available?url=';
  var MAX = 8, TIMEOUT = 10000;
  var STATE = { archived: 'Archived copy', none: 'No capture', unknown: 'Unknown' };

  function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim().slice(0, n || 600); }
  /* http(s) URL without credentials, or null. */
  function cleanUrl(u) {
    try { var x = new URL(str(u)); return (x.protocol === 'https:' || x.protocol === 'http:') && !x.username && !x.password && x.hostname.indexOf('.') > 0 ? x.href : null; } catch (_) { return null; }
  }
  /* The archive's list of every capture of a URL (opened by the user only). */
  function calendarUrl(u) { var c = cleanUrl(u); return c ? 'https://web.archive.org/web/*/' + c : null; }
  function availabilityUrl(u) { var c = cleanUrl(u); return c ? API + encodeURIComponent(c) : null; }

  /* Gone links in a result: profile pages that answered 404 or 410 when read. */
  function goneLinks(r) {
    var fp = r && r.data && r.data.local && r.data.local.profileFingerprints, out = [], seen = Object.create(null);
    var profiles = fp && Array.isArray(fp.profiles) ? fp.profiles : [];
    profiles.forEach(function (p) {
      if (!p || p.status !== 'unknown' || !/^http_(404|410)$/.test(String(p.reason || ''))) return;
      var u = cleanUrl(p.url);
      if (!u || seen[u] || out.length >= MAX) return;
      seen[u] = 1;
      out.push({ url: u, site: str(p.site, 80) || null, answer: Number(String(p.reason).slice(5)) });
    });
    return out;
  }

  /* Wayback timestamp (YYYYMMDDhhmmss) -> YYYY-MM-DD, or null. */
  function tsDate(ts) {
    var m = /^(\d{4})(\d{2})(\d{2})/.exec(String(ts || ''));
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var d = new Date(t).toISOString().slice(0, 10);
    return d === m[1] + '-' + m[2] + '-' + m[3] && +m[1] >= 1996 ? d : null;
  }
  /* Availability API answer -> { state, snapshot? }. Throws on an answer
     that is not the API's shape (the caller records unknown). */
  function parseAvailable(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d) || !('archived_snapshots' in d)) throw new Error('Unexpected Wayback schema');
    var c = d.archived_snapshots && d.archived_snapshots.closest;
    if (!c || c.available !== true) return { state: 'none' };
    var url = str(c.url), date = tsDate(c.timestamp);
    if (!/^https?:\/\/web\.archive\.org\/web\/\d{4,14}[a-z_]*\//.test(url) || !date) throw new Error('Unexpected Wayback snapshot');
    if (!/^2\d\d$/.test(String(c.status))) return { state: 'none', archivedError: Number(c.status) || null };
    return { state: 'archived', snapshot: { url: url.replace(/^http:/, 'https:'), timestamp: String(c.timestamp).slice(0, 14), date: date } };
  }

  /* Looks up each gone link (at most MAX, one at a time). fetchImpl is
     fetch-like; opts.signal cancels. Never throws: failures are unknown. */
  async function lookup(links, fetchImpl, opts) {
    var items = [], o = opts || {};
    var list = (Array.isArray(links) ? links : []).slice(0, MAX);
    for (var i = 0; i < list.length; i++) {
      var l = list[i], item = { url: l.url, site: l.site || null, answer: l.answer || null, state: 'unknown', calendar: calendarUrl(l.url) };
      items.push(item);
      if (o.signal && o.signal.aborted) { item.reason = 'cancelled'; continue; }
      var api = availabilityUrl(l.url);
      if (!api || typeof fetchImpl !== 'function') { item.reason = 'not_checked'; continue; }
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null, timer = null, stop = null;
      try {
        if (ctrl) { timer = setTimeout(function (c) { c.abort(); }, o.timeoutMs || TIMEOUT, ctrl); if (o.signal) { stop = function (c) { return function () { c.abort(); }; }(ctrl); o.signal.addEventListener('abort', stop, { once: true }); } }
        var res = await fetchImpl(api, { signal: ctrl ? ctrl.signal : undefined, credentials: 'omit' });
        if (res.status === 429) { item.reason = 'rate_limited'; continue; }
        if (!res.ok) { item.reason = 'http_' + res.status; continue; }
        var p = parseAvailable(JSON.parse(await res.text()));
        item.state = p.state;
        if (p.snapshot) item.snapshot = p.snapshot;
        if (p.archivedError) item.archivedError = p.archivedError;
      } catch (e) { item.state = 'unknown'; item.reason = o.signal && o.signal.aborted ? 'cancelled' : 'error'; }
      finally { if (timer) clearTimeout(timer); if (stop && o.signal) o.signal.removeEventListener('abort', stop); }
    }
    return { schema: SCHEMA, note: NOTE, checkedAt: o.now || null, items: items, counts: count(items) };
  }
  function count(items) {
    var c = { links: items.length, archived: 0, none: 0, unknown: 0 };
    items.forEach(function (x) { c[x.state in STATE ? x.state : 'unknown']++; });
    return c;
  }
  /* Saved snapshot data of a result (re-validated: it may come from a file). */
  function forRun(r) {
    var w = r && r.data && r.data.local && r.data.local.waybackSnapshots;
    if (!w || !Array.isArray(w.items)) return null;
    var items = w.items.slice(0, MAX).map(function (x) {
      var u = x && cleanUrl(x.url);
      if (!u) return null;
      var it = { url: u, site: str(x.site, 80) || null, answer: Number(x.answer) || null, state: x.state in STATE ? x.state : 'unknown', calendar: calendarUrl(u) };
      if (it.state === 'archived') {
        var s = x.snapshot || {}, su = str(s.url);
        if (!/^https:\/\/web\.archive\.org\/web\/\d{4,14}[a-z_]*\//.test(su) || !tsDate(s.timestamp)) it.state = 'unknown';
        else it.snapshot = { url: su, timestamp: String(s.timestamp).slice(0, 14), date: tsDate(s.timestamp) };
      }
      return it;
    }).filter(Boolean);
    return items.length ? { schema: SCHEMA, note: NOTE, items: items, counts: count(items) } : null;
  }

  // -------------------------------------------------------------- render

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function summary(w) {
    var c = w.counts;
    return c.links + ' gone link' + (c.links === 1 ? '' : 's') + ' \u00b7 ' + c.archived + ' archived' + (c.none ? ' \u00b7 ' + c.none + ' no capture' : '') + (c.unknown ? ' \u00b7 ' + c.unknown + ' unknown' : '');
  }
  function rowHtml(x) {
    var name = x.site || x.url;
    var st = x.state === 'archived' ? 'Captured ' + x.snapshot.date : x.state === 'none' ? 'No capture (unknown, not a negative)' : 'Archive not reached (unknown)';
    var link = x.state === 'archived' ? '<a class="lt-wb-link" href="' + esc(x.snapshot.url) + '" target="_blank" rel="noopener noreferrer">Open archived copy</a>' : (x.calendar ? '<a class="lt-wb-link" href="' + esc(x.calendar) + '" target="_blank" rel="noopener noreferrer">All captures</a>' : '');
    return '<li data-state="' + esc(x.state) + '"><span class="lt-wb-name" title="' + esc(x.url) + '">' + esc(name) + '</span><span class="lt-wb-state">' + esc((x.answer ? 'Now ' + x.answer + ' \u00b7 ' : '') + st) + '</span>' + link + '</li>';
  }
  function sectionHtml(w) {
    if (!w || !w.items || !w.items.length) return '';
    return '<section class="result-section lt-wayback" data-archived="' + w.counts.archived + '"><h3>Archived copies <span class="lt-agree-badge" data-state="single">' + w.counts.archived + ' of ' + w.counts.links + '</span></h3>' +
      '<p class="lt-wayback-sum">' + esc(summary(w)) + '</p><ul class="lt-wayback-list">' + w.items.map(rowHtml).join('') + '</ul><p class="result-note lt-wayback-note">' + esc(NOTE) + '</p></section>';
  }
  function sectionElement(w, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    var h = sectionHtml(w);
    if (!d || !h) return null;
    var t = d.createElement('template'); t.innerHTML = h;
    return t.content.firstElementChild;
  }
  function mdEsc(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\n+/g, ' '); }
  function markdownSection(w) {
    if (!w || !w.items || !w.items.length) return '';
    var out = ['## Archived copies', '', NOTE, '', summary(w), ''];
    w.items.forEach(function (x) { out.push('- ' + mdEsc(x.site || x.url) + ' (' + mdEsc(x.url) + '): ' + (x.state === 'archived' ? 'captured ' + x.snapshot.date + ', ' + mdEsc(x.snapshot.url) : x.state === 'none' ? 'no capture (unknown, not a negative)' : 'archive not reached (unknown)')); });
    return out.join('\n');
  }
  function htmlSection(w) {
    if (!w || !w.items || !w.items.length) return '';
    return '<h2>Archived copies</h2><p class="note">' + esc(NOTE) + '</p><p>' + esc(summary(w)) + '</p><ul class="lt-wayback-list">' + w.items.map(rowHtml).join('') + '</ul>';
  }
  var EXPORT_CSS = '.lt-wayback-list{list-style:none;padding:0;margin:8px 0;font-size:12.5px}.lt-wayback-list li{display:flex;flex-wrap:wrap;gap:4px 10px;padding:4px 0;border-top:1px solid #eef2ec}.lt-wb-name{font-weight:600;overflow-wrap:anywhere}.lt-wb-state{color:#6e6e73}';

  return {
    SCHEMA: SCHEMA, NOTE: NOTE, MAX: MAX, EXPORT_CSS: EXPORT_CSS,
    cleanUrl: cleanUrl, calendarUrl: calendarUrl, availabilityUrl: availabilityUrl, goneLinks: goneLinks, tsDate: tsDate, parseAvailable: parseAvailable, lookup: lookup, forRun: forRun,
    sectionHtml: sectionHtml, sectionElement: sectionElement, markdownSection: markdownSection, htmlSection: htmlSection, esc: esc,
  };
});
