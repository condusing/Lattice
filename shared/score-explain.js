'use strict';
/*
 * Lattice score explanations: one "Why?" model and one renderer for every
 * score Lattice shows.
 *
 * Each scorer's result is turned into the same structure:
 *   { schema, kind, title, score, scoreText, basis,
 *     raised:  [{ text, delta }],   signals that raised it
 *     lowered: [{ text, delta }],   signals that lowered it
 *     unknown: [{ text }],          what could not be read; never counted against it
 *     sources: [{ label, counted, items: [{ name, url }] }],
 *     notes:   [text], descriptive: true }
 *
 * basis says how the parts add up to the score:
 *   sum   - score = sum of every delta (risk points, case-link confidence);
 *   count - score = number of counted source families (each +1);
 *   steps - score = the level index, built from step deltas (account tiers,
 *           fingerprint match strength);
 *   label - descriptive label with no arithmetic (rarity, finding status).
 *
 * Descriptive only. Building an explanation never changes a score, a
 * classification or a candidate; it reads what the scorer already decided.
 * Unknown, unavailable and not-checked sources are listed as unknown and are
 * never placed under "lowered".
 *
 * Usable from Node and the browser (window.LatticeScoreExplain). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeScoreExplain = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var SCHEMA = 'lattice-score-explain/1';
  var MAX_ITEMS = 40;
  var NOTE = 'Why? describes how Lattice reached this score. Unknown checks are never counted against it, and nothing here confirms identity.';

  function str(v, n) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n || 300); }
  function num(v) { var x = Number(v); return Number.isFinite(x) ? Math.round(x * 100) / 100 : null; }
  function safeUrl(u) {
    if (typeof u !== 'string' || !u) return null;
    try { var x = new URL(u); return (x.protocol === 'https:' || x.protocol === 'http:') && !x.username && !x.password ? x.href : null; } catch (_) { return null; }
  }
  function entry(e) {
    if (e == null) return null;
    if (typeof e === 'string') return e.trim() ? { text: str(e), delta: null } : null;
    var t = str(e.text);
    if (!t) return null;
    return { text: t, delta: e.delta == null ? null : num(e.delta) };
  }
  function list(a, max) { return (Array.isArray(a) ? a : []).map(entry).filter(Boolean).slice(0, max || MAX_ITEMS); }
  function sourceItem(it) {
    if (it == null) return null;
    if (typeof it === 'string') return it.trim() ? { name: str(it, 120), url: null } : null;
    var name = str(it.name || it.url, 120);
    return name ? { name: name, url: safeUrl(it.url) } : null;
  }

  /* make(o): the one constructor. Every adapter goes through it. */
  function make(o) {
    o = o || {};
    var lowered = [], unknown = [];
    (Array.isArray(o.lowered) ? o.lowered : []).forEach(function (e) {
      // An entry flagged unknown is moved to unknown: unknown never lowers.
      if (e && typeof e === 'object' && e.unknown) unknown.push(e); else lowered.push(e);
    });
    unknown = unknown.concat(Array.isArray(o.unknown) ? o.unknown : []);
    var seenU = Object.create(null);
    var basis = ['sum', 'count', 'steps', 'label'].indexOf(o.basis) >= 0 ? o.basis : 'label';
    return {
      schema: SCHEMA,
      kind: str(o.kind, 40) || 'score',
      title: str(o.title, 120) || 'Score',
      score: o.score == null ? null : (num(o.score)),
      scoreText: str(o.scoreText, 120) || (o.score == null ? 'Not scored' : String(num(o.score))),
      basis: basis,
      raised: list(o.raised),
      lowered: list(lowered),
      unknown: list(unknown).map(function (u) { return { text: u.text }; }).filter(function (u) { if (seenU[u.text]) return false; seenU[u.text] = true; return true; }),
      sources: (Array.isArray(o.sources) ? o.sources : []).map(function (s) {
        if (!s) return null;
        var label = str(s.label, 120);
        if (!label) return null;
        return { label: label, counted: s.counted !== false, items: (Array.isArray(s.items) ? s.items : []).map(sourceItem).filter(Boolean).slice(0, 12) };
      }).filter(Boolean).slice(0, MAX_ITEMS),
      notes: (Array.isArray(o.notes) ? o.notes : []).map(function (n) { return str(n, 400); }).filter(Boolean).slice(0, 8),
      descriptive: true,
    };
  }

  function sumDeltas(ex) {
    var t = 0;
    (ex.raised || []).concat(ex.lowered || []).forEach(function (e) { if (e.delta != null) t += e.delta; });
    return Math.round(t * 100) / 100;
  }
  /* The total the parts add up to, for sum/count/steps; null for label. */
  function total(ex) {
    if (!ex || ex.score == null) return null;
    if (ex.basis === 'sum' || ex.basis === 'steps') return sumDeltas(ex);
    if (ex.basis === 'count') return ex.sources.filter(function (s) { return s.counted; }).length;
    return null;
  }
  function consistent(ex) {
    if (!ex || ex.score == null || ex.basis === 'label') return true;
    var t = total(ex);
    return t != null && Math.abs(t - ex.score) < 0.011;
  }
  /* Structural check used by tests and by exports. */
  function valid(ex) {
    if (!ex || ex.schema !== SCHEMA || typeof ex.title !== 'string' || !ex.title) return false;
    if (!Array.isArray(ex.raised) || !Array.isArray(ex.lowered) || !Array.isArray(ex.unknown) || !Array.isArray(ex.sources) || !Array.isArray(ex.notes)) return false;
    if (ex.score !== null && typeof ex.score !== 'number') return false;
    return ex.raised.concat(ex.lowered).every(function (e) { return e && typeof e.text === 'string' && (e.delta === null || typeof e.delta === 'number'); }) &&
      ex.unknown.every(function (u) { return u && typeof u.text === 'string'; });
  }

  /* Contradiction flags (shared/contradictions.js) on the link being scored:
     caution entries under "Lowered it" with no delta, so the score and its
     arithmetic stay exactly as the scorer decided. */
  var CONFLICT_NOTE = 'Conflicts are listed as cautions to review; they do not change this score and do not decide identity.';
  function conflictCautions(list) {
    return (Array.isArray(list) ? list : []).slice(0, 8).map(function (c) {
      if (!c || !Array.isArray(c.values)) return null;
      var groups = [];
      c.values.forEach(function (v) { if (v) { var i = Number(v.group) || 0; (groups[i] = groups[i] || []).push('\u201c' + str(v.value, 80) + '\u201d (' + str(v.source, 60) + ')'); } });
      return { text: 'Conflict (caution, not scored): ' + str(c.attribute, 40) + ' ' + groups.filter(Boolean).map(function (g) { return g.join(', '); }).join(' vs ') + (c.severity === 'major' ? ', major' : ''), delta: null };
    }).filter(Boolean);
  }

  function signed(d) { return d > 0 ? '+' + d : String(d).replace('-', '\u2212'); }
  function pct(n) { return Math.round(n * 100) + '%'; }

  // ---------------------------------------------------------------- adapters

  /* Independent-source score (shared/source-families.js score(), optionally
     weighed by shared/username-rarity.js weigh()). opts.urls: {sourceName:url}
     or opts.url for every source; opts.title. */
  function fromIndependence(sc, opts) {
    if (!sc) return null;
    opts = opts || {};
    var raised = [], lowered = [], unknown = [], notes = [];
    var fams = Array.isArray(sc.families) ? sc.families : [], excl = Array.isArray(sc.excluded) ? sc.excluded : [];
    fams.forEach(function (f) { raised.push({ text: 'Independent source family: ' + f.label + (f.sources && f.sources.length ? ' (' + f.sources.slice(0, 4).join(', ') + ')' : ''), delta: 1 }); });
    if (fams.length === 1) lowered.push({ text: 'Single source family: nothing independent corroborates it yet', delta: null });
    var dup = fams.filter(function (f) { return f.sources && f.sources.length > 1; });
    if (dup.length) notes.push('Sources that share upstream data counted once: ' + dup.map(function (f) { return f.label + ' (' + f.sources.length + ' sources)'; }).join(', ') + '.');
    var ur = sc.usernameRarity;
    if (ur && ur.weight < 1) lowered.push({ text: (ur.label || 'Handle') + ' \u00d7' + ur.weight + ': weighs ' + (sc.weighted != null ? sc.weighted : Math.round(sc.count * ur.weight * 100) / 100) + ' of ' + sc.count + (ur.reason ? ' (' + ur.reason + ')' : ''), delta: null });
    else if (ur) notes.push((ur.label || 'Handle rarity') + ': username evidence keeps full weight' + (ur.reason ? ' (' + ur.reason + ')' : '') + '.');
    if (sc.rarityExempt) notes.push(sc.rarityExempt);
    if (!fams.length) unknown.push({ text: 'No external source family supports this yet' });
    excl.forEach(function (f) { notes.push(f.label + ': listed, not counted.'); });
    var urlOf = function (nm) { return opts.urls && opts.urls[nm] || opts.url || null; };
    var sources = fams.map(function (f) { return { label: f.label, counted: true, items: (f.sources || []).map(function (n) { return { name: n, url: urlOf(n) }; }) }; })
      .concat(excl.map(function (f) { return { label: f.label, counted: false, items: (f.sources || []).map(function (n) { return { name: n, url: null }; }) }; }));
    return make({ kind: 'independence', title: opts.title || 'Evidence strength', score: sc.count, scoreText: sc.label + (ur && ur.weight < 1 ? ' \u00b7 weighs ' + (sc.weighted != null ? sc.weighted : Math.round(sc.count * ur.weight * 100) / 100) : ''), basis: 'count', raised: raised, lowered: lowered, unknown: unknown, sources: sources, notes: notes.concat(Array.isArray(opts.notes) ? opts.notes : [], ['Unknown or unavailable sources add nothing and are never counted against it.']) });
  }

  /* Username rarity (shared/username-rarity.js score()/brief()). */
  function fromRarity(r, opts) {
    if (!r) return null;
    var w = r.weight == null ? 1 : r.weight, raised = [], lowered = [], unknown = [];
    var scan = r.scan;
    if (w < 1) lowered.push({ text: (r.reason || r.label) + ': username-only matches weigh \u00d7' + w, delta: null });
    else raised.push({ text: (r.reason || r.label) + ': username-only matches keep full weight', delta: null });
    if (scan && scan.checked) (scan.share >= 0.15 ? lowered : raised).push({ text: 'Reported on ' + pct(scan.share) + ' of ' + scan.checked + ' checked sites', delta: null });
    else unknown.push({ text: 'Share of sites reporting this handle: not enough sites answered to use it' });
    return make({ kind: 'rarity', title: (opts && opts.title) || 'Handle rarity', score: r.score, scoreText: r.label + ' (' + (Number(r.score) || 0).toFixed(2) + ')', basis: 'label', raised: raised, lowered: lowered, unknown: unknown,
      sources: [{ label: 'Bundled reference data', counted: true, items: ['Common words, first names and surnames lists shipped with Lattice'] }].concat(scan && scan.checked ? [{ label: 'This lookup', counted: true, items: [scan.found + ' of ' + scan.checked + ' checked sites reported it'] }] : []),
      notes: [r.matchNote || '', 'Rarity only ever weighs username evidence down; an unchecked handle counts as neutral.'] });
  }

  var EVIDENCE_TEXT = { api: 'provider API', content_marker: 'page content marker', page_verified: 'page fetched and verified', redirect: 'redirect rule only', status_only: 'HTTP status only', absence_marker: 'absence marker only' };
  var EVIDENCE_RANK = { api: 3, content_marker: 2, page_verified: 2, redirect: 1, status_only: 1, absence_marker: 1 };
  var TIERS = ['low', 'medium', 'high'];
  var CATCH_ALL = 'Catch-all site: it also answered positively for a random control username, so a hit there proves nothing; set to unknown';
  /* Username Accounts row (frontend/modules/username.js mergeSites()). Mirrors
     its tier rule as steps: evidence, agreement, disagreement. */
  function fromAccountRow(x, opts) {
    if (!x) return null;
    opts = opts || {};
    var srcs = Array.isArray(x.sources) ? x.sources : [];
    var found = srcs.filter(function (s) { return s.status === 'found'; }), neg = srcs.filter(function (s) { return s.status === 'not_found'; }), unk = srcs.filter(function (s) { return s.status !== 'found' && s.status !== 'not_found'; });
    var unknown = unk.map(function (s) { return { text: s.source + ': ' + (s.reason === 'catch_all' ? CATCH_ALL.toLowerCase() : (s.status === 'unknown' ? 'blocked, unavailable or inconclusive' : str(s.status).replace(/_/g, ' ')) + ' (unknown, not negative)') }; });
    var sources = [{ label: x.site + ' (site data)', counted: true, items: found.map(function (s) { return { name: s.source + ' \u00b7 ' + (EVIDENCE_TEXT[s.evidence] || s.evidence || 'status'), url: x.url }; }) }];
    if (neg.length) sources.push({ label: 'Disagreeing checks', counted: true, items: neg.map(function (s) { return s.source + ': not found'; }) });
    var notes = [];
    if (opts.rarity && opts.rarity.weight < 1) notes.push(opts.rarity.label + ': a match on this handle alone is weak (link strength weighs \u00d7' + opts.rarity.weight + '); the tier itself is unchanged.');
    if (x.status !== 'found') {
      if (x.catchAll) unknown.unshift({ text: CATCH_ALL });
      return make({ kind: 'account', title: x.site + ' account', score: null, scoreText: x.status === 'not_found' ? 'Not found' : 'Unknown', basis: 'label', raised: [], lowered: neg.length && x.status === 'not_found' ? [{ text: neg.length + ' check' + (neg.length === 1 ? '' : 's') + ' reported no account (markers can be outdated)', delta: null }] : [], unknown: unknown.length ? unknown : [{ text: 'Check blocked or unavailable' }], sources: sources, notes: notes });
    }
    var best = x.bestEvidence || (found.map(function (s) { return s.evidence; }).sort(function (a, b) { return (EVIDENCE_RANK[b] || 0) - (EVIDENCE_RANK[a] || 0); })[0]);
    var sc = EVIDENCE_RANK[best] || 1, n = found.length;
    var raised = [], lowered = [];
    var e = sc >= 3 ? 2 : sc === 2 ? 1 : 0;
    raised.push({ text: 'Best evidence: ' + (EVIDENCE_TEXT[best] || best || 'HTTP status only') + (e === 0 ? ' (weakest kind)' : ''), delta: e });
    var t = sc >= 3 || (sc === 2 && n >= 2) ? 2 : sc === 2 || n >= 2 ? 1 : 0;
    if (t - e > 0) raised.push({ text: n + ' catalogs agree (' + found.map(function (s) { return s.source; }).join(', ') + ')', delta: t - e });
    else if (n >= 2) notes.push(n + ' catalogs agree; the best evidence already sets the tier.');
    if (neg.length) {
      var d = t > 0 ? -1 : 0;
      lowered.push({ text: neg.length + ' check' + (neg.length === 1 ? '' : 's') + ' disagree (' + neg.map(function (s) { return s.source; }).join(', ') + '): disputed', delta: d });
      t += d;
    }
    if (sc < 2) lowered.push({ text: 'Status only: the page content was not verified', delta: null });
    var level = x.confidence && TIERS.indexOf(x.confidence) >= 0 ? TIERS.indexOf(x.confidence) : t;
    return make({ kind: 'account', title: x.site + ' account', score: level, scoreText: TIERS[level] + ' confidence', basis: 'steps', raised: raised, lowered: lowered, unknown: unknown, sources: sources, notes: notes.concat(['A matching handle does not show the account belongs to the same person.']) });
  }

  var STRENGTH = { weak: 1, medium: 2, strong: 3 };
  var STRENGTH_NAME = ['', 'weak', 'medium', 'strong'];
  /* Profile fingerprint / backlink match (server/profile-fingerprint.cjs and
     server/profile-backlinks.cjs). labelOf(profileId) names a profile. */
  function fromFingerprintMatch(m, opts) {
    if (!m) return null;
    opts = opts || {};
    var lab = typeof opts.labelOf === 'function' ? opts.labelOf : function (id) { return id; };
    var sigs = Array.isArray(m.signals) ? m.signals : [];
    var counted = sigs.filter(function (s) { return !s.subsumed && !s.context; });
    var top = counted.reduce(function (a, s) { return (STRENGTH[s.strength] || 0) > (STRENGTH[a] || 0) ? s.strength : a; }, 'weak');
    var raised = [], lowered = [], notes = [];
    var topSig = counted.filter(function (s) { return s.strength === top; })[0];
    counted.forEach(function (s) {
      var t = (s.label || s.type) + ' (' + (s.strength || 'weak') + ')' + (s.type === 'avatar' && s.distance != null ? ': ' + s.distance + ' of 64 bits differ' : s.detail ? ': ' + s.detail : '');
      raised.push({ text: t, delta: s === topSig ? STRENGTH[top] || 1 : null });
    });
    var nonWeak = counted.filter(function (s) { return s.strength !== 'weak'; }).length;
    if (top === 'medium' && nonWeak >= 2) raised.push({ text: nonWeak + ' independent medium signals together', delta: 1 });
    var weakKinds = {}; counted.forEach(function (s, i) { weakKinds[s.type || '#' + i] = 1; });
    if (top === 'weak' && m.strength === 'medium' && Object.keys(weakKinds).length >= 2) raised.push({ text: Object.keys(weakKinds).length + ' independent weak signals corroborate each other', delta: 1 });
    sigs.filter(function (s) { return s.context && !s.subsumed; }).forEach(function (s) { notes.push((s.label || s.type) + ': a shared site such as an employer or project, shown as context and not counted.'); });
    sigs.filter(function (s) { return s.subsumed; }).forEach(function (s) { notes.push((s.label || s.type) + ': counted once, in the backlink (the same owner declared these links).'); });
    if (!counted.length) lowered.push({ text: 'No counted signal', delta: null });
    else if (top === 'weak' && m.strength !== 'medium') lowered.push({ text: 'Only weak signals (such as a shared display name): a name alone never links two accounts', delta: null });
    var cc = conflictCautions(opts.conflicts);
    if (cc.length) { lowered = lowered.concat(cc); notes.push(CONFLICT_NOTE); }
    var level = STRENGTH[m.strength] || 1;
    var urls = [m.urlA, m.urlB].filter(Boolean);
    return make({ kind: 'fingerprint', title: 'Profile match ' + lab(m.a) + ' and ' + lab(m.b), score: level, scoreText: STRENGTH_NAME[level] + ' match', basis: 'steps', raised: raised, lowered: lowered,
      unknown: opts.unknown || [],
      sources: [{ label: 'Profile fingerprint comparison', counted: true, items: urls.map(function (u) { return { name: u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), url: u }; }) }].concat(sigs.some(function (s) { return /backlink|claimed_link/.test(s.type); }) ? [{ label: 'Self-asserted profile links', counted: true, items: urls.map(function (u) { return { name: u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), url: u }; }) }] : []),
      notes: notes.concat(['A match is evidence to review, never proof that the accounts belong to one person.']) });
  }

  /* Case-link confidence (shared/correlation/relationships.js confidence()). */
  function fromRelationship(conf, rel, opts) {
    if (!conf) return null;
    var raised = [], lowered = [], unknown = [], notes = [];
    (conf.factors || []).forEach(function (f) {
      var d = num(f.delta), e = { text: f.detail + (f.id === 'classification' ? ' (base ' + d + ')' : ''), delta: d };
      if (d < 0) lowered.push(e); else raised.push(e);
    });
    var sum = 0; raised.concat(lowered).forEach(function (e) { sum += e.delta || 0; });
    sum = Math.round(sum * 100) / 100;
    if (Math.abs(sum - conf.score) >= 0.011) (conf.score > sum ? raised : lowered).push({ text: 'Kept within 0 to 1', delta: Math.round((conf.score - sum) * 100) / 100 });
    var ind = conf.independence;
    if (ind && ind.usernameRarity && ind.usernameRarity.weight < 1) notes.push((ind.usernameRarity.label || 'Handle') + ' \u00d7' + ind.usernameRarity.weight + ' applied to corroboration.');
    if (ind && ind.count === 1) notes.push('Single source family: nothing independent corroborates it yet.');
    if (ind && !ind.count) unknown.push({ text: 'No external source family recorded for this link' });
    var cc = conflictCautions(opts && opts.conflicts);
    if (cc.length) { lowered = lowered.concat(cc); notes.push(CONFLICT_NOTE); }
    var sources = [];
    (ind && ind.families || []).forEach(function (f) { sources.push({ label: f.label, counted: true, items: f.sources || [] }); });
    (ind && ind.excluded || []).forEach(function (f) { sources.push({ label: f.label, counted: false, items: f.sources || [] }); });
    var ev = rel && Array.isArray(rel.evidence) ? rel.evidence.filter(function (e) { return e && e.kind !== 'analyst-note'; }) : [];
    if (ev.length) sources.push({ label: 'Evidence attached', counted: true, items: ev.slice(0, 12).map(function (e) { return { name: e.summary || e.kind, url: e.ref }; }) });
    return make({ kind: 'case-link', title: 'Link confidence', score: conf.score, scoreText: conf.label + ' (' + conf.score + ')', basis: 'sum', raised: raised, lowered: lowered, unknown: unknown, sources: sources, notes: notes.concat(['Machine links never become identity until an analyst confirms them.']) });
  }

  /* Review-priority risk score (frontend/insights/risk-model.js scoreRaw()). */
  function fromRisk(s, opts) {
    if (!s) return null;
    opts = opts || {};
    var raised = [], lowered = [], unknown = [], sources = [];
    (s.hits || []).forEach(function (h) {
      raised.push({ text: h.title + (h.observation ? ': ' + h.observation : ''), delta: Number(h.points) || 0 });
      if (h.source) sources.push({ label: h.source, counted: true, items: [h.title] });
    });
    var raw = 0; (s.hits || []).forEach(function (h) { raw += Number(h.points) || 0; });
    if (s.scored && raw > s.score) lowered.push({ text: 'Capped at 100 (raw total ' + raw + ')', delta: s.score - raw });
    (s.drivers || []).forEach(function (d) { if (!d.matchedRule) unknown.push({ text: d.label + ': ' + d.observation }); });
    if (!s.scored) unknown.push({ text: s.reason || 'Not scored' });
    var tiers = opts.tiers;
    var notes = [s.scored && tiers ? 'Tier ' + s.level + ': Moderate from ' + tiers.moderate + ', Elevated from ' + tiers.elevated + ', High from ' + tiers.high + ' points.' : '', opts.profile ? 'Scoring profile: ' + opts.profile + '.' : '', 'A review-priority indicator from configurable rules, not proof of identity or wrongdoing.'];
    return make({ kind: 'risk', title: 'Review priority', score: s.scored ? s.score : null, scoreText: s.scored ? s.score + ' / 100 \u00b7 ' + s.level : s.level, basis: s.scored ? 'sum' : 'label', raised: raised, lowered: lowered, unknown: unknown, sources: sources, notes: notes });
  }

  /* Cross-provider phone agreement (shared/phone-agreement.js forRun()).
     Agreement and conflicts are support and caution lines only: no delta,
     no score, and providers that did not answer stay unknown. */
  var PHONE_NOTE = 'Agreement lines are support or caution to review; they do not change any score. Region is the numbering-plan allocation area, not the subscriber\u2019s live location.';
  function fromPhoneAgreement(a, opts) {
    if (!a || !Array.isArray(a.fields)) return null;
    var PA = (opts && opts.phoneAgreement) || (typeof globalThis === 'object' ? globalThis.LatticePhoneAgreement : null);
    var lines = PA && typeof PA.explainLines === 'function' ? PA.explainLines(a) : { support: [], caution: [], unknown: [] };
    var c = a.counts || {};
    var text = [c.agree ? c.agree + ' agree' : '', c.conflict ? c.conflict + ' conflict' + (a.severity === 'minor' ? ' (minor)' : '') : '', c.single ? c.single + ' single source' : '', c.unclear ? c.unclear + ' not comparable' : '', c.unknown ? c.unknown + ' unknown' : ''].filter(Boolean).join(' \u00b7 ');
    var srcs = (a.providers || []).map(function (p) { return { label: p.source, counted: !!p.answered, items: [p.status] }; });
    return make({ kind: 'phone-agreement', title: 'Phone provider agreement', score: null, scoreText: text || 'No provider data', basis: 'label', raised: lines.support, lowered: lines.caution, unknown: lines.unknown, sources: srcs, notes: [PHONE_NOTE] });
  }

  /* Timeline sanity checks (shared/timeline.js forRun()): flags are caution
     lines, an ordered timeline is support; no delta, no score. */
  var TIMELINE_NOTE = 'Timeline lines are support or caution to review; they do not change any score. Dates are what sources reported (UTC).';
  function fromTimeline(t, opts) {
    if (!t || !Array.isArray(t.events) || !t.events.length) return null;
    var TL = (opts && opts.timeline) || (typeof globalThis === 'object' ? globalThis.LatticeTimeline : null);
    var lines = TL && typeof TL.explainLines === 'function' ? TL.explainLines(t) : { support: [], caution: [], unknown: [] };
    var srcs = [], seen = Object.create(null);
    t.events.forEach(function (e) { var k = e.source || e.subject; if (k && !seen[k] && srcs.length < 12) { seen[k] = 1; srcs.push({ label: k, counted: true, items: [e.label + ' ' + e.date] }); } });
    var c = t.counts || {};
    var text = c.events + ' dated event' + (c.events === 1 ? '' : 's') + (t.items.length ? ' \u00b7 ' + t.items.length + ' flag' + (t.items.length === 1 ? '' : 's') + (c.major ? ' (' + c.major + ' major)' : '') : ' \u00b7 no flags');
    return make({ kind: 'timeline', title: 'Timeline sanity checks', score: null, scoreText: text, basis: 'label', raised: lines.support, lowered: lines.caution, unknown: lines.unknown, sources: srcs, notes: [TIMELINE_NOTE] });
  }

  var DEEP_WORD = { seed: 'Starting point', reported: 'Provider-reported', candidate: 'Candidate, verify' };
  /* Deep Dive finding status (frontend/modules/deep-dive.js). */
  function fromDeepFinding(f) {
    if (!f) return null;
    var c = DEEP_WORD[f.confidence] ? f.confidence : 'candidate';
    var via = Array.isArray(f.via) ? f.via : [];
    var raised = [], lowered = [], unknown = [];
    var names = via.map(function (v) { return v && (v.source || v.module); }).filter(Boolean);
    if (c === 'seed') raised.push({ text: 'You supplied it as the starting point', delta: null });
    if (c === 'reported') raised.push({ text: 'An exact match was reported' + (names.length ? ' by ' + names.slice(0, 4).join(', ') : ''), delta: null });
    if (c === 'candidate') lowered.push({ text: 'No exact match: a catalog hit, guess or related value to verify', delta: null });
    if (f.round > 1) lowered.push({ text: 'Found in round ' + f.round + ', ' + (f.round - 1) + ' pivot' + (f.round === 2 ? '' : 's') + ' from your input', delta: null });
    via.forEach(function (v) { if (v && v.status && /unavailable|blocked|rate|not_checked|error/.test(String(v.status))) unknown.push({ text: (v.source || v.module || 'source') + ': ' + String(v.status).replace(/_/g, ' ') }); });
    return make({ kind: 'deep-finding', title: 'Finding status', score: null, scoreText: DEEP_WORD[c], basis: 'label', raised: raised, lowered: lowered, unknown: unknown,
      sources: names.length ? [{ label: 'Discovered via', counted: c !== 'seed', items: names.slice(0, 12) }] : [], notes: ['Candidates never become identity on their own.'] });
  }

  // ---------------------------------------------------------------- render

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function itemsHtml(ex) {
    var out = '';
    function sect(cls, head, arr, withDelta) {
      if (!arr.length) return;
      out += '<div class="lt-why-sect lt-why-' + cls + '"><h5>' + head + '</h5><ul>';
      arr.forEach(function (e) { out += '<li>' + (withDelta && e.delta != null ? '<span class="lt-why-d">' + esc(signed(e.delta)) + '</span>' : '') + '<span>' + esc(e.text) + '</span></li>'; });
      out += '</ul></div>';
    }
    sect('raised', 'Raised it', ex.raised, true);
    sect('lowered', 'Lowered it', ex.lowered, true);
    sect('unknown', 'Unknown, not counted against it', ex.unknown, false);
    if (ex.sources.length) {
      out += '<div class="lt-why-sect lt-why-sources"><h5>Sources</h5><ul>';
      ex.sources.forEach(function (s) {
        out += '<li><b>' + esc(s.label) + '</b>' + (s.counted ? '' : ' <small>not counted</small>') +
          (s.items.length ? '<small class="lt-why-items">' + s.items.map(function (it) { return it.url ? '<a href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' + esc(it.name) + '</a>' : esc(it.name); }).join(' \u00b7 ') + '</small>' : '') + '</li>';
      });
      out += '</ul></div>';
    }
    ex.notes.forEach(function (n) { out += '<p class="lt-why-note">' + esc(n) + '</p>'; });
    return out;
  }
  /* Disclosure: a "Why?" button that opens the breakdown. <details> and
     <summary> give keyboard, touch and screen-reader support natively. */
  function popHtml(ex) {
    return '<div class="lt-why-pop"><p class="lt-why-head"><b>' + esc(ex.title) + '</b><span>' + esc(ex.scoreText) + '</span></p>' + itemsHtml(ex) + '</div>';
  }
  function shell(ex, opts, inner) {
    var btn = (opts && opts.button) || 'Why?';
    return '<details class="lt-why" data-why-kind="' + esc(ex.kind) + '"' + (ex.score != null ? ' data-why-score="' + esc(ex.score) + '"' : '') + '>' +
      '<summary class="lt-why-btn" aria-label="' + esc('Why ' + ex.title + ': ' + ex.scoreText) + '" title="' + esc('Why: ' + ex.title + ' \u00b7 ' + ex.scoreText) + '">' + esc(btn) + '</summary>' + inner + '</details>';
  }
  function html(ex, opts) {
    if (!ex || !valid(ex)) return '';
    return shell(ex, opts, popHtml(ex));
  }
  /* Static block for exported HTML (no disclosure). */
  function htmlBlock(ex) {
    if (!ex || !valid(ex)) return '';
    return '<section class="lt-why-block" data-why-kind="' + esc(ex.kind) + '"><p class="lt-why-head"><b>' + esc(ex.title) + '</b> <span>' + esc(ex.scoreText) + '</span></p>' + itemsHtml(ex) + '</section>';
  }
  /* DOM disclosure. The breakdown is built on first open, so long account
     lists (hundreds of rows, rebuilt on every filter keystroke) only create
     the small Why? button per row. */
  function element(ex, opts, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !ex || !valid(ex)) return null;
    var t = d.createElement('template');
    t.innerHTML = shell(ex, opts, '');
    var det = t.content.firstElementChild;
    if (!det) return null;
    var filled = false;
    var fill = function () {
      if (filled) return;
      filled = true;
      var p = d.createElement('template');
      p.innerHTML = popHtml(ex);
      if (p.content.firstElementChild) det.appendChild(p.content.firstElementChild);
    };
    det.addEventListener('toggle', function () { if (det.open) fill(); });
    return det;
  }
  function mdEsc(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\n+/g, ' '); }
  /* Markdown lines for exports. */
  function markdown(ex) {
    if (!ex || !valid(ex)) return '';
    var out = ['**' + mdEsc(ex.title) + '**: ' + mdEsc(ex.scoreText)];
    ex.raised.forEach(function (e) { out.push('- Raised' + (e.delta != null ? ' (' + signed(e.delta) + ')' : '') + ': ' + mdEsc(e.text)); });
    ex.lowered.forEach(function (e) { out.push('- Lowered' + (e.delta != null ? ' (' + signed(e.delta) + ')' : '') + ': ' + mdEsc(e.text)); });
    ex.unknown.forEach(function (e) { out.push('- Unknown (not counted against it): ' + mdEsc(e.text)); });
    ex.sources.forEach(function (s) {
      out.push('- Source: ' + mdEsc(s.label) + (s.counted ? '' : ' (not counted)') + (s.items.length ? ' \u2014 ' + s.items.map(function (it) { return it.url ? '[' + mdEsc(it.name) + '](' + it.url.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')' : mdEsc(it.name); }).join(', ') : ''));
    });
    ex.notes.forEach(function (n) { out.push('- Note: ' + mdEsc(n)); });
    return out.join('\n');
  }

  // ---------------------------------------------------------------- per run

  /* Every explanation for one lookup result, for JSON/HTML/Markdown exports.
     deps: { sourceFamilies, usernameRarity, usernameIntel, risk, riskTiers, riskProfile }. */
  function forRun(r, deps) {
    deps = deps || {};
    var out = [];
    if (!r || typeof r !== 'object' || !r.data) return out;
    var local = r.data.local || {};
    if (deps.risk) { var rx = fromRisk(deps.risk, { tiers: deps.riskTiers, profile: deps.riskProfile }); if (rx) out.push(rx); }
    var RU = deps.usernameRarity, SF = deps.sourceFamilies;
    var rar = null;
    if (r.source === 'phone' && deps.phoneAgreement) { var pa = null; try { pa = fromPhoneAgreement(deps.phoneAgreement.forRun(r), { phoneAgreement: deps.phoneAgreement }); } catch (_) { pa = null; } if (pa) out.push(pa); }
    if (deps.timeline && /^(username|email|ip|deep)$/.test(r.source)) { var tx = null; try { tx = fromTimeline(deps.timeline.forRun(r), { timeline: deps.timeline }); } catch (_) { tx = null; } if (tx) out.push(tx); }
    if (r.source === 'username') {
      var sum = local.siteSummary;
      if (!sum && deps.usernameIntel) { try { sum = deps.usernameIntel.mergeSites({ query: r.query, sources: r.data.sources, local: local }); } catch (_) { sum = null; } }
      try { rar = RU && r.query ? RU.score(r.query, { scan: sum && sum.rarity ? sum.rarity.scan : sum || undefined }) : null; } catch (_) { rar = null; }
      if (rar) out.push(fromRarity(rar));
      var rows = sum && Array.isArray(sum.sites) ? sum.sites : [];
      rows.filter(function (x) { return x && x.status === 'found'; }).slice(0, 60).forEach(function (x) { out.push(fromAccountRow(x, { rarity: rar })); });
      rows.filter(function (x) { return x && x.catchAll; }).slice(0, 20).forEach(function (x) { out.push(fromAccountRow(x)); });
    }
    var fp = local.profileFingerprints;
    if (fp && Array.isArray(fp.matches) && Array.isArray(fp.profiles)) {
      var byId = Object.create(null); fp.profiles.forEach(function (p) { if (p) byId[p.id] = p; });
      var labelOf = function (id) { var p = byId[id]; return p ? (p.kind === 'email' ? 'Gravatar' : p.site || id) : id; };
      var CX = deps.contradictions, crun = null;
      try { crun = CX ? CX.forRun(r) : null; } catch (_) { crun = null; }
      fp.matches.slice(0, 40).forEach(function (m) { out.push(fromFingerprintMatch(m, { labelOf: labelOf, conflicts: crun ? CX.forMatch(crun, m) : null })); });
    }
    var inv = local.investigation;
    if (inv && Array.isArray(inv.findings)) {
      inv.findings.filter(function (f) { return f && !f.excluded; }).slice(0, 60).forEach(function (f) {
        var fx = fromDeepFinding(f); if (fx) { fx.title = 'Finding status: ' + str(f.value, 80); out.push(fx); }
        var ind = f.independence || (SF ? SF.score(f.via || []) : null);
        if (ind) out.push(fromIndependence(ind, { title: 'Evidence strength: ' + str(f.value, 80) }));
      });
    }
    return out.filter(Boolean);
  }

  /* forRun() with the page's own scorers (browser exports). */
  function forRunWithGlobals(r) {
    var g = typeof globalThis === 'object' ? globalThis : {};
    var risk = null;
    try { risk = g.LatticeInsights && typeof g.LatticeInsights.scoreRaw === 'function' ? g.LatticeInsights.scoreRaw(r) : null; } catch (_) { risk = null; }
    return forRun(r, { sourceFamilies: g.LatticeSourceFamilies, usernameRarity: g.LatticeUsernameRarity, usernameIntel: g.LatticeUsernameIntel, risk: risk, contradictions: g.LatticeContradictions, phoneAgreement: g.LatticePhoneAgreement, timeline: g.LatticeTimeline });
  }
  /* A copy of a result with its explanations, for the JSON export. */
  function withExplanations(r, list) {
    if (!r || typeof r !== 'object') return r;
    var out = {};
    Object.keys(r).forEach(function (k) { out[k] = r[k]; });
    out.scoreExplanations = { schema: SCHEMA, note: NOTE, items: Array.isArray(list) ? list : forRunWithGlobals(r) };
    // Contradiction flags (shared/contradictions.js) travel with the export.
    var CX = typeof globalThis === 'object' ? globalThis.LatticeContradictions : null;
    if (CX && !out.conflicts) { try { var cr = CX.forRun(r); if (cr.compared >= 2) out.conflicts = { schema: cr.schema, note: cr.note, compared: cr.compared, items: cr.items, links: cr.matches }; } catch (_) {} }
    // Cross-provider phone agreement (shared/phone-agreement.js) travels with the export.
    var PA = typeof globalThis === 'object' ? globalThis.LatticePhoneAgreement : null;
    if (PA && !out.phoneAgreement) { try { var pg = PA.forRun(r); if (pg) out.phoneAgreement = pg; } catch (_) {} }
    // Timeline sanity checks (shared/timeline.js) travel with the export.
    var TL = typeof globalThis === 'object' ? globalThis.LatticeTimeline : null;
    if (TL && !out.timeline && r.data && /^(username|email|ip|deep)$/.test(r.source)) { try { var tl = TL.forRun(r); if (tl.events.length) out.timeline = tl; } catch (_) {} }
    // Key and ORCID IDs (shared/key-uids.js) travel with the export.
    var KU = typeof globalThis === 'object' ? globalThis.LatticeKeyUids : null;
    if (KU && !out.keyUids && r.source === 'email') { try { var ku = KU.forRun(r); if (ku.evidence.length) out.keyUids = ku; } catch (_) {} }
    return out;
  }
  /* Markdown section for the Markdown export ('' when nothing is scored). */
  function markdownSection(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return ['## Why these scores', '', NOTE, ''].concat(list.map(function (ex) { return markdown(ex) + '\n'; })).join('\n');
  }
  /* HTML section for the HTML report ('' when nothing is scored). */
  function htmlSection(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return '<h2>Why these scores</h2><p class="note">' + esc(NOTE) + '</p>' + list.map(htmlBlock).join('');
  }

  return {
    SCHEMA: SCHEMA, NOTE: NOTE, forRunWithGlobals: forRunWithGlobals, withExplanations: withExplanations, markdownSection: markdownSection, htmlSection: htmlSection,
    conflictCautions: conflictCautions, make: make, valid: valid, total: total, consistent: consistent,
    fromIndependence: fromIndependence, fromRarity: fromRarity, fromAccountRow: fromAccountRow,
    fromFingerprintMatch: fromFingerprintMatch, fromPhoneAgreement: fromPhoneAgreement, fromTimeline: fromTimeline, fromRelationship: fromRelationship, fromRisk: fromRisk, fromDeepFinding: fromDeepFinding,
    forRun: forRun, html: html, htmlBlock: htmlBlock, element: element, markdown: markdown, esc: esc,
  };
});
