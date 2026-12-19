'use strict';
/*
 * Lattice timeline sanity checks: dated facts a result already holds, put in
 * order, with impossible or suspicious sequences flagged.
 *
 * Dates read (only when a source reports them):
 *   account created  - provider fields (GitHub/GitLab/Mastodon createdAt),
 *                      profile fingerprints (GitHub created_at, JSON-LD
 *                      dateCreated), Deep Dive "account created"/"joined";
 *   first/last seen  - Deep Dive provider attributes (incl. on-chain activity);
 *   breach dated     - breach metadata (breach date, never contents);
 *   domain           - RDAP registration / last changed / expiry.
 *
 * Checks: a date in the future; created or first seen after the last activity
 * of the same account; a breach or account dated before the site existed
 * (small founding-year table); a breach of a site dated before the account on
 * that site was created; an email domain registered after an account using
 * an address at it was created; linked findings whose lifetimes never overlap.
 * Comparisons keep a one-day margin and the precision a source gives (a year
 * only date spans the whole year). A missing date is unknown, never a flag.
 * Flags are cautions to review: they never change a score or an identity.
 *
 * All dates are UTC, shown as YYYY-MM-DD. Node and browser
 * (window.LatticeTimeline). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeTimeline = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var SCHEMA = 'lattice-timeline/1';
  var NOTE = 'Dated facts the sources reported, in order (UTC). Flags mark sequences that look impossible or odd; sources can be wrong, accounts can be re-created and domains re-registered. A missing date is unknown, and no flag changes a score or decides identity.';
  var DAY = 86400000, MAX_EVENTS = 80, SHOW = 12;
  var KIND = { created: 'Account created', 'first-seen': 'First seen', 'last-seen': 'Last seen', breach: 'Breach dated', 'domain-registered': 'Domain registered', 'domain-updated': 'Domain record changed', 'domain-expires': 'Domain expires' };
  // Earliest public year of a few well-known sites (conservative: founding or
  // launch year, whichever is earlier, and the year of the oldest accounts a
  // site carries over: GitHub's first accounts are from Oct 2007, Twitch keeps
  // Justin.tv accounts (2007), TikTok musical.ly accounts (2014), DEV's first
  // account is Dec 2015). Keys: lowercase letters and digits.
  var FOUNDED = { linkedin: 2002, myspace: 2003, facebook: 2004, gravatar: 2004, flickr: 2004, reddit: 2005, youtube: 2005, twitter: 2006, tumblr: 2007, dropbox: 2007, github: 2007, twitch: 2007, pinterest: 2009, instagram: 2010, lichess: 2010, gitlab: 2011, snapchat: 2011, canva: 2012, telegram: 2013, keybase: 2014, dubsmash: 2014, tiktok: 2014, discord: 2015, devto: 2015, mastodon: 2016, bluesky: 2019, threads: 2023 };
  var CHECK = { future: 'Date in the future', 'created-after-activity': 'Created after last activity', 'before-site': 'Dated before the site existed', 'breach-before-account': 'Breach before the account', 'domain-after-account': 'Domain registered after the account', 'no-overlap': 'Linked lifetimes do not overlap', order: 'Out of order' };

  function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 120); }
  function inRange(t) { return Number.isFinite(t) && t >= Date.UTC(1990, 0, 1) && t < Date.UTC(2101, 0, 1); }
  /* Parsed date: { min, max, precision, date } in UTC, or null when unreadable. */
  function parseDate(v) {
    if (v == null || v === '' || typeof v === 'boolean') return null;
    var s = String(v).trim(), m, t;
    if (typeof v === 'number' && Number.isInteger(v) && v >= 1990 && v <= 2100) s = String(v);
    else if (typeof v === 'number' || /^\d{9,13}$/.test(s)) { t = Number(s); t = t > 1e11 ? t : t * 1000; return inRange(t) ? { min: t, max: t, precision: 'time', date: new Date(t).toISOString().slice(0, 10) } : null; }
    if ((m = /^(\d{4})$/.exec(s))) { t = Date.UTC(+m[1], 0, 1); return inRange(t) ? { min: t, max: Date.UTC(+m[1] + 1, 0, 1) - 1, precision: 'year', date: m[1] } : null; }
    if ((m = /^(\d{4})-(\d{2})$/.exec(s)) && +m[2] >= 1 && +m[2] <= 12) { t = Date.UTC(+m[1], +m[2] - 1, 1); return inRange(t) ? { min: t, max: Date.UTC(+m[1], +m[2], 1) - 1, precision: 'month', date: s } : null; }
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) { t = Date.UTC(+m[1], +m[2] - 1, +m[3]); return inRange(t) && new Date(t).toISOString().slice(0, 10) === s ? { min: t, max: t + DAY - 1, precision: 'day', date: s } : null; }
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return null;
    // A date-time without a zone is read as UTC (Date.parse would use the
    // machine's local zone and shift the day).
    s = s.replace(' ', 'T');
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) s += 'Z';
    t = Date.parse(s);
    return inRange(t) ? { min: t, max: t, precision: 'time', date: new Date(t).toISOString().slice(0, 10) } : null;
  }
  /* Site a name refers to: its first word (or that word before its first dot)
     must be the site itself, optionally with a count or "scrape" suffix
     ("LinkedIn Scrape", "Twitter200M", "dev.to", "Mastodon.social candidate").
     "Canvas", "Threadless" or "Discordia" are other sites: unknown, no flag. */
  function siteKey(name) {
    var w = String(name || '').toLowerCase().trim().replace(/^https?:\/\/(www\.)?/, '').split(/[\s(\/,:;|]+/)[0] || '';
    var cands = [w.replace(/[^a-z0-9]/g, ''), w.split('.')[0].replace(/[^a-z0-9]/g, '')];
    for (var i = 0; i < cands.length; i++) {
      var m = /^([a-z]+?)(\d+[a-z]?|scraped?|scrape|scraping)?$/.exec(cands[i]);
      if (m && Object.prototype.hasOwnProperty.call(FOUNDED, m[1])) return m[1];
      if (Object.prototype.hasOwnProperty.call(FOUNDED, cands[i])) return cands[i];
    }
    return null;
  }

  // ------------------------------------------------------------- collect

  function collect(r) {
    var out = [], seen = Object.create(null);
    var data = r && r.data || {}, local = data.local || {};
    function add(kind, value, o) {
      var d = parseDate(value);
      if (!d || !KIND[kind]) return null;
      var dup = kind + '|' + (o.key || o.subject) + '|' + d.date;
      if (seen[dup]) return null;
      seen[dup] = 1;
      var e = { id: 't' + (out.length + 1), kind: kind, label: KIND[kind], date: d.date, precision: d.precision, subject: str(o.subject, 80), source: str(o.source, 80) || null, site: o.site || null, ref: o.ref || null, key: o.key || o.subject, min: d.min, max: d.max };
      if (o.domain) e.domain = String(o.domain).toLowerCase();
      if (o.emailDomain) e.emailDomain = String(o.emailDomain).toLowerCase();
      if (o.findingId) e.findingId = o.findingId;
      out.push(e);
      return e;
    }
    (Array.isArray(data.sources) ? data.sources : []).slice(0, 300).forEach(function (s) {
      if (!s || s.status !== 'ok' || !s.data || typeof s.data !== 'object' || s.crossModule) return;
      if (s.data.createdAt != null) add('created', s.data.createdAt, { subject: s.name, source: s.name, site: siteKey(s.name), ref: 'source:' + str(s.name, 80), key: 'site:' + (siteKey(s.name) || str(s.name, 60)) });
    });
    var fp = local.profileFingerprints;
    if (fp && Array.isArray(fp.profiles)) fp.profiles.slice(0, 60).forEach(function (p) {
      if (!p || p.status !== 'read' || !p.created) return;
      var label = p.kind === 'email' ? 'Gravatar' : p.site || p.id;
      add('created', p.created, { subject: label, source: (p.via || []).slice(0, 2).join(', ') || label, site: siteKey(label), ref: 'profile:' + p.id, key: 'site:' + (siteKey(label) || str(label, 60)) });
    });
    var br = local.breachExposure;
    if (br && Array.isArray(br.breaches)) br.breaches.slice(0, 100).forEach(function (b) {
      if (b && b.name) add('breach', b.date, { subject: b.name, source: (b.providers || []).slice(0, 2).join(', ') || 'breach metadata', site: siteKey(b.name), ref: 'breach:' + str(b.name, 80), key: 'breach:' + str(b.name, 80).toLowerCase() });
    });
    var reg = local.registration;
    if (r && r.source === 'ip' && reg && reg.domain) {
      var o = { subject: reg.domain, source: reg.source || 'RDAP', domain: reg.domain, ref: 'domain:' + reg.domain, key: 'domain:' + String(reg.domain).toLowerCase() };
      add('domain-registered', reg.registered, o); add('domain-updated', reg.updated, o); add('domain-expires', reg.expires, o);
    }
    var inv = local.investigation;
    if (inv && Array.isArray(inv.attributes)) {
      var fById = Object.create(null);
      (inv.findings || []).forEach(function (f) { if (f && f.id) fById[f.id] = f; });
      inv.attributes.slice(0, 200).forEach(function (a) {
        if (!a || !a.label) return;
        var f = fById[a.seedId];
        if (!f || f.excluded) return;
        var lab = String(a.label).toLowerCase(), kind = null;
        if (lab === 'account created' || lab === 'joined') kind = 'created';
        else if (lab === 'first seen') kind = 'first-seen';
        else if (lab === 'last seen') kind = 'last-seen';
        else if (lab === 'registered' && f.kind === 'domain') kind = 'domain-registered';
        if (!kind) return;
        var src = str(a.source, 60);
        add(kind, a.value, { subject: str(f.value, 60) + (kind === 'domain-registered' ? '' : ' \u00b7 ' + src), source: src, site: kind === 'domain-registered' ? null : siteKey(src), ref: 'finding:' + f.id, findingId: f.id, key: kind === 'domain-registered' ? 'domain:' + String(f.value).toLowerCase() : f.id + '|' + src.toLowerCase(), domain: kind === 'domain-registered' ? f.value : null, emailDomain: f.kind === 'email' && /@/.test(f.value) ? String(f.value).split('@').pop() : null });
      });
    }
    out.sort(function (x, y) { return x.min - y.min || x.id.localeCompare(y.id); });
    return out.slice(0, MAX_EVENTS);
  }

  // -------------------------------------------------------------- checks

  function before(a, b) { return a.max + DAY < b.min; }
  function flag(items, check, severity, text, evs) {
    var refs = evs.map(function (e) { return e.id; });
    var sig = check + '|' + refs.slice().sort().join(',');
    if (items.some(function (x) { return x.sig === sig; })) return;
    items.push({ sig: sig, check: check, title: CHECK[check], severity: severity, text: text, dates: evs.map(function (e) { return { date: e.date, label: e.label, subject: e.subject, source: e.source }; }), refs: refs });
  }
  function q(e) { return e.label.toLowerCase() + ' ' + e.date + ' (' + e.subject + ')'; }
  function check(events, r, now) {
    var items = [];
    var START = { created: 1, 'first-seen': 1 };
    events.forEach(function (e) {
      if (e.kind !== 'domain-expires' && e.min > now + DAY) flag(items, 'future', 'major', e.label + ' ' + e.date + ' for ' + e.subject + ' is in the future.', [e]);
      if ((e.kind === 'created' || e.kind === 'breach') && e.site && FOUNDED[e.site] && e.max + DAY < Date.UTC(FOUNDED[e.site], 0, 1))
        flag(items, 'before-site', 'major', q(e) + ' is before the site existed (from ' + FOUNDED[e.site] + ').', [e]);
    });
    events.forEach(function (a) {
      events.forEach(function (b) {
        if (a === b) return;
        if (a.key === b.key && START[a.kind] && b.kind === 'last-seen' && before(b, a)) flag(items, 'created-after-activity', 'major', q(a) + ' is after ' + q(b) + '.', [b, a]);
        if (a.key === b.key && a.kind === 'domain-registered' && b.kind === 'domain-updated' && before(b, a)) flag(items, 'order', 'major', 'The domain record changed (' + b.date + ') before it was registered (' + a.date + ').', [b, a]);
        if (a.kind === 'breach' && b.kind === 'created' && a.site && a.site === b.site && before(a, b)) flag(items, 'breach-before-account', 'minor', q(a) + ' is before ' + q(b) + '; the breach may list an older or re-created account.', [a, b]);
        if (a.kind === 'domain-registered' && b.kind === 'created' && b.emailDomain && b.emailDomain === a.domain && before(b, a)) flag(items, 'domain-after-account', 'minor', q(b) + ' uses an address at ' + a.domain + ', registered later (' + a.date + '); domains can lapse and be re-registered, and an address can be added to an account later.', [b, a]);
      });
    });
    // Linked Deep Dive findings whose dated lifetimes (start and end both known) never overlap.
    var inv = r && r.data && r.data.local && r.data.local.investigation;
    if (inv && Array.isArray(inv.edges)) {
      var life = Object.create(null);
      events.forEach(function (e) {
        if (!e.findingId) return;
        var l = life[e.findingId] = life[e.findingId] || { s: null, e: null, se: null, ee: null };
        if (START[e.kind] && (l.s == null || e.min < l.s)) { l.s = e.min; l.se = e; }
        if (e.kind === 'last-seen' && (l.e == null || e.max > l.e)) { l.e = e.max; l.ee = e; }
      });
      inv.edges.slice(0, 300).forEach(function (g) {
        var x = g && life[g.from], y = g && life[g.to];
        if (!x || !y || !x.se || !x.ee || !y.se || !y.ee) return;
        if (x.e + DAY < y.s) flag(items, 'no-overlap', 'minor', 'Linked findings were never active at the same time: ' + q(x.ee) + ', ' + q(y.se) + '.', [x.ee, y.se]);
        else if (y.e + DAY < x.s) flag(items, 'no-overlap', 'minor', 'Linked findings were never active at the same time: ' + q(y.ee) + ', ' + q(x.se) + '.', [y.ee, x.se]);
      });
    }
    items.forEach(function (x) { delete x.sig; });
    return items.sort(function (a, b) { return (b.severity === 'major') - (a.severity === 'major'); }).slice(0, 40);
  }

  /*
   * forRun(r, { now }) -> { schema, note, events, items, counts }
   * events: sorted dated facts (no internal fields); items: flags.
   */
  function forRun(r, opts) {
    var now = opts && Number.isFinite(opts.now) ? opts.now : Date.now();
    var evs = [];
    try { evs = r && typeof r === 'object' ? collect(r) : []; } catch (_) { evs = []; }
    var items = check(evs, r, now);
    var pub = evs.map(function (e) {
      var o = { id: e.id, date: e.date, kind: e.kind, label: e.label, subject: e.subject, source: e.source, ref: e.ref };
      if (e.precision !== 'day' && e.precision !== 'time') o.precision = e.precision;
      return o;
    });
    return { schema: SCHEMA, note: NOTE, events: pub, items: items, counts: { events: pub.length, major: items.filter(function (x) { return x.severity === 'major'; }).length, minor: items.filter(function (x) { return x.severity === 'minor'; }).length } };
  }

  /* Why? lines: flags are cautions, an ordered timeline is support; no deltas. */
  function explainLines(run) {
    var support = [], caution = [], unknown = [];
    if (!run || !run.events || !run.events.length) return { support: support, caution: caution, unknown: unknown };
    run.items.forEach(function (x) { caution.push({ text: 'Timeline (caution, not scored, ' + x.severity + '): ' + x.text, delta: null }); });
    if (!run.items.length && run.events.length >= 2) support.push({ text: 'Timeline (support, not scored): ' + run.events.length + ' dated events, no impossible sequence found', delta: null });
    unknown.push({ text: 'Facts without a date are not compared (unknown, not a flag)' });
    return { support: support, caution: caution, unknown: unknown };
  }

  // -------------------------------------------------------------- render

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function summary(run) {
    var c = run.counts;
    return c.events + ' dated event' + (c.events === 1 ? '' : 's') + ' \u00b7 ' + (run.items.length ? run.items.length + ' flag' + (run.items.length === 1 ? '' : 's') : 'no flags');
  }
  function badgeHtml(run) {
    var n = run.items.length, major = run.counts.major > 0;
    return '<span class="lt-agree-badge lt-timeline-badge" data-state="' + (n ? 'conflict' : 'agree') + '"' + (major ? ' data-severity="major"' : '') + '>' + (n ? n + ' flag' + (n === 1 ? '' : 's') : 'In order') + '</span>';
  }
  function cardHtml(x) {
    return '<div class="lt-conflict-card lt-timeline-card" data-check="' + esc(x.check) + '" data-severity="' + esc(x.severity) + '">' +
      '<p class="lt-conflict-head"><b>' + esc(x.title) + '</b><span class="lt-conflict-sev lt-conflict-sev-' + esc(x.severity) + '">' + esc(x.severity) + '</span></p>' +
      '<p class="lt-conflict-val">' + esc(x.text) + '</p></div>';
  }
  function eventsHtml(events, max) {
    var shown = events.slice(0, max);
    return '<ol class="lt-timeline-list">' + shown.map(function (e) {
      return '<li data-kind="' + esc(e.kind) + '"><time>' + esc(e.date) + '</time><span><b>' + esc(e.label) + '</b> ' + esc(e.subject) + (e.source && e.source !== e.subject ? ' <small>' + esc(e.source) + '</small>' : '') + '</span></li>';
    }).join('') + '</ol>' + (events.length > max ? '<p class="lt-timeline-more">+' + (events.length - max) + ' more in exports</p>' : '');
  }
  /* "Timeline" section for a result ('' when no dated facts). */
  function sectionHtml(run) {
    if (!run || !run.events || !run.events.length) return '';
    return '<section class="result-section lt-timeline" data-flags="' + run.items.length + '"><h3>Timeline ' + badgeHtml(run) + '</h3>' +
      '<p class="lt-timeline-sum">' + esc(summary(run)) + '</p>' +
      (run.items.length ? '<div class="lt-timeline-flags">' + run.items.map(cardHtml).join('') + '</div>' : '') +
      eventsHtml(run.events, SHOW) + '<p class="result-note lt-timeline-note">' + esc(NOTE) + '</p></section>';
  }
  function sectionElement(run, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    var h = sectionHtml(run);
    if (!d || !h) return null;
    var t = d.createElement('template'); t.innerHTML = h;
    return t.content.firstElementChild;
  }
  function mdEsc(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\n+/g, ' '); }
  function markdownSection(run) {
    if (!run || !run.events || !run.events.length) return '';
    var out = ['## Timeline', '', NOTE, '', summary(run), ''];
    run.items.forEach(function (x) { out.push('- **' + mdEsc(x.title) + '** (' + x.severity + '): ' + mdEsc(x.text)); });
    if (run.items.length) out.push('');
    run.events.forEach(function (e) { out.push('- ' + e.date + ' ' + mdEsc(e.label) + ': ' + mdEsc(e.subject) + (e.source && e.source !== e.subject ? ' (' + mdEsc(e.source) + ')' : '')); });
    return out.join('\n');
  }
  function htmlSection(run) {
    if (!run || !run.events || !run.events.length) return '';
    return '<h2>Timeline</h2><p class="note">' + esc(NOTE) + '</p><p>' + esc(summary(run)) + '</p>' + run.items.map(cardHtml).join('') + eventsHtml(run.events, MAX_EVENTS);
  }
  var EXPORT_CSS = '.lt-timeline-list{list-style:none;padding:0;margin:8px 0;font-size:12.5px}.lt-timeline-list li{display:flex;gap:10px;padding:4px 0;border-top:1px solid #eef2ec}.lt-timeline-list time{flex:none;font-variant-numeric:tabular-nums;color:#6e6e73}.lt-timeline-list span{min-width:0;overflow-wrap:anywhere}.lt-timeline-list small{color:#8d8d90}';

  return {
    SCHEMA: SCHEMA, NOTE: NOTE, FOUNDED: FOUNDED, EXPORT_CSS: EXPORT_CSS,
    parseDate: parseDate, siteKey: siteKey, collect: collect, forRun: forRun, explainLines: explainLines,
    sectionHtml: sectionHtml, sectionElement: sectionElement, markdownSection: markdownSection, htmlSection: htmlSection, esc: esc,
  };
});
