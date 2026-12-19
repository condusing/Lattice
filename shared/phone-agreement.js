'use strict';
/*
 * Lattice cross-provider phone agreement: what the offline numbering plan and
 * each keyed phone provider (Abstract, NumVerify, Veriphone) say about one
 * number, normalized and compared field by field.
 *
 * Fields: validity, country, numbering-plan region (allocation area),
 * carrier, line type. Each field gets one state:
 *   agree   - two or more sources report compatible values;
 *   conflict- two or more sources report values that do not fit together;
 *   single  - only one source reports it;
 *   unknown - no source reports it.
 * A provider that is not configured, not selected, rate limited or erroring
 * is unknown, never negative, and never a conflict.
 *
 * Region is the numbering-plan allocation area of the number's prefix, never
 * the subscriber's live location. Carrier is the range holder a provider
 * reports; ported numbers can legitimately differ, so carrier and line type
 * conflicts are minor ("may be ported"). No HLR/SS7, no network lookups:
 * this module only reads what a finished lookup already holds.
 *
 * Descriptive only: agreement never changes a score or a classification.
 * Usable from Node and the browser (window.LatticePhoneAgreement). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticePhoneAgreement = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var SCHEMA = 'lattice-phone-agreement/1';
  var NOTE = 'Provider agreement compares what the offline numbering plan and each configured phone provider report for this number. Region is the numbering-plan allocation area, not the subscriber\u2019s live location. Carriers can differ after porting. A provider that was not configured or did not answer is unknown, not negative.';
  var LOCAL = 'Numbering plan (offline)';
  var PROVIDERS = [
    { id: 'abstract', name: 'Abstract phone validation', label: 'Abstract' },
    { id: 'numverify', name: 'NumVerify / APILayer number verification', label: 'NumVerify' },
    { id: 'veriphone', name: 'Veriphone validation (static)', label: 'Veriphone' },
  ];
  var FIELDS = [
    { key: 'validity', label: 'Valid number', severity: 'major', note: 'Sources disagree on whether this is a valid number range; numbering-plan data can lag new allocations.' },
    { key: 'country', label: 'Country', severity: 'major', note: 'Sources place the number range in different countries.' },
    { key: 'region', label: 'Numbering-plan region', severity: 'minor', note: 'Allocation areas are named differently by each source and are not the subscriber\u2019s location.' },
    { key: 'carrier', label: 'Carrier', severity: 'minor', note: 'May be ported: providers often report the original range holder, not the current carrier.' },
    { key: 'lineType', label: 'Line type', severity: 'minor', note: 'May be ported: a number can move between mobile, fixed and VoIP services.' },
  ];

  function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 120); }
  function fold(s) { return str(s, 200).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function pick(d, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = keys[i].split('.').reduce(function (o, x) { return o && typeof o === 'object' ? o[x] : undefined; }, d);
      if (v !== undefined && v !== null && typeof v !== 'object' && str(v) !== '') return v;
    }
    return null;
  }

  // -------------------------------------------------------------- line type

  function lineType(value) {
    if (value === null || value === undefined) return null;
    var v = String(value).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!v || /^(unknown|null|undefined|n\/a|none)$/.test(v)) return null;
    if (/^(mobile|cellular|cell|wireless|mobile_phone|cell_phone)$/.test(v)) return 'mobile';
    if (/^(landline|land_line|fixed_line|fixedline|fixed|line|wireline)$/.test(v)) return 'landline';
    if (/voip|virtual/.test(v)) return 'voip';
    if (/^(toll_free|tollfree|freephone)$/.test(v)) return 'toll_free';
    if (/^(premium_rate|premium|premiumrate)$/.test(v)) return 'premium_rate';
    if (/^(fixed_line_or_mobile|fixed_or_mobile|landline_or_mobile)$/.test(v)) return 'landline_or_mobile';
    return v.replace(/[^a-z0-9_]/g, '').slice(0, 40) || null;
  }
  function lineCompatible(a, b) {
    if (a === b) return true;
    if (a === 'landline_or_mobile' || b === 'landline_or_mobile') return /^(mobile|landline|landline_or_mobile)$/.test(a === 'landline_or_mobile' ? b : a);
    return false;
  }

  // ---------------------------------------------------------------- carrier

  var CARRIER_SUFFIX = /\b(inc|incorporated|llc|l\.l\.c|ltd|limited|plc|corp|corporation|co|company|sa|s\.a|ag|gmbh|bv|nv|lp|group|holdings|usa|us|uk|of america|communications|telecommunications|telecom|wireless|cellular|network|networks|services)\b\.?/g;
  // Brand aliases: legal entity names that operate under a common brand.
  var CARRIER_ALIAS = [
    [/^(cellco partnership|cellco|verizon|verizon wireless)$/, 'verizon'],
    [/^(new cingular|cingular|at ?& ?t|at and t|att|at ?& ?t mobility|at ?& ?t mobility)$/, 'at&t'],
    [/^(t ?mobile|tmobile|omnipoint|powertel|voicestream)$/, 't-mobile'],
    [/^(sprint|sprint spectrum)$/, 'sprint'],
    [/^(us cellular|u s cellular|united states cellular)$/, 'us cellular'],
    [/^(bandwidth|bandwidth com|bandwidth\.com)$/, 'bandwidth'],
    [/^(onvoy|inteliquent|sinch)$/, 'sinch'],
    [/^(level 3|level3|centurylink|lumen)$/, 'lumen'],
    [/^(ee|everything everywhere|orange|t mobile uk)$/, 'ee'],
    [/^(o2|telefonica|telefonica o2)$/, 'o2'],
    [/^(vodafone)$/, 'vodafone'],
    [/^(three|hutchison 3g|hutchison 3g uk|h3g)$/, 'three'],
    [/^(google|google voice)$/, 'google voice'],
  ];
  /* Comparison key for a carrier name ("T-Mobile USA, Inc." and "T-Mobile" -> "t-mobile"). */
  function carrierKey(name) {
    var t = fold(name);
    if (!t) return null;
    t = t.replace(/[,.()]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    var full = t;
    for (var i = 0; i < CARRIER_ALIAS.length; i++) if (CARRIER_ALIAS[i][0].test(full)) return CARRIER_ALIAS[i][1];
    t = t.replace(CARRIER_SUFFIX, ' ').replace(/\s+/g, ' ').trim() || full;
    for (var j = 0; j < CARRIER_ALIAS.length; j++) if (CARRIER_ALIAS[j][0].test(t)) return CARRIER_ALIAS[j][1];
    var first = t.split(' ').slice(0, 2).join(' ');
    for (var k = 0; k < CARRIER_ALIAS.length; k++) if (CARRIER_ALIAS[k][0].test(first) || CARRIER_ALIAS[k][0].test(t.split(' ')[0])) return CARRIER_ALIAS[k][1];
    return t;
  }
  function carrierCompatible(a, b) {
    var x = carrierKey(a), y = carrierKey(b);
    if (!x || !y) return true;
    if (x === y) return true;
    var s = x.length < y.length ? x : y, l = s === x ? y : x;
    return s.length >= 3 && (l + ' ').indexOf(s + ' ') === 0;
  }

  // ----------------------------------------------------------------- region

  /* Region parts of a free-text area ("New York, NY" -> ["new york", "ny"]), country names dropped. */
  function regionParts(text, countryNames) {
    var drop = (countryNames || []).map(fold);
    return fold(text).split(/\s*[,;\/|()]\s*|\s[-\u2013\u2014]\s/).map(function (p) { return p.replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim(); })
      .filter(function (p) { return p && drop.indexOf(p) < 0; });
  }
  function partsMatch(x, y) {
    if (x === y) return true;
    if (x.length < 3 || y.length < 3) return false;
    var s = x.length < y.length ? x : y, l = s === x ? y : x;
    return (' ' + l + ' ').indexOf(' ' + s + ' ') >= 0;
  }
  function regionCompatible(a, b) {
    var pa = a.parts || [], pb = b.parts || [];
    if (!pa.length || !pb.length) return true;
    return pa.some(function (x) { return pb.some(function (y) { return partsMatch(x, y); }); });
  }

  // ---------------------------------------------------------------- sources

  function providerReports(d, label) {
    var cc = pick(d, ['countryCode', 'country_code', 'country.code']);
    var cname = pick(d, ['country', 'country_name', 'country.name']);
    var loc = [pick(d, ['location', 'city']), pick(d, ['region', 'phone_region', 'state'])].filter(Boolean).map(String);
    var rawType = pick(d, ['lineType', 'line_type', 'phone_type', 'type']);
    var out = { source: label };
    if (typeof d.valid === 'boolean') out.validity = d.valid ? 'valid' : 'invalid';
    else if (typeof d.phone_valid === 'boolean') out.validity = d.phone_valid ? 'valid' : 'invalid';
    if (cc && /^[a-z]{2}$/i.test(String(cc))) out.country = { code: String(cc).toUpperCase(), name: cname ? str(cname, 60) : String(cc).toUpperCase() };
    if (loc.length) out.region = { text: str(loc.filter(function (x, i) { return loc.indexOf(x) === i; }).join(', '), 100), countryName: cname };
    var c = pick(d, ['carrier', 'carrier_name', 'network']);
    if (c) out.carrier = str(c, 80);
    var lt = lineType(rawType);
    if (lt) out.lineType = { value: lt, raw: str(rawType, 40) };
    return out;
  }
  function localReports(l) {
    var out = { source: LOCAL };
    if (!l || typeof l !== 'object') return out;
    if (typeof l.validNumberingPlanRange === 'boolean') out.validity = l.validNumberingPlanRange ? 'valid' : 'invalid';
    var g = l.numberingPlanLocation && typeof l.numberingPlanLocation === 'object' ? l.numberingPlanLocation : {};
    var cc = g.country || l.numberingPlanCountry;
    if (cc && /^[a-z]{2}$/i.test(String(cc))) out.country = { code: String(cc).toUpperCase(), name: str(g.countryName || l.numberingPlanCountryName || cc, 60) };
    var parts = [g.area, g.region, g.regionCode].filter(Boolean).map(String);
    if (parts.length) out.region = { text: str(parts.filter(function (x, i) { return parts.indexOf(x) === i; }).join(', '), 100), countryName: g.countryName };
    var lt = lineType(l.numberingPlanType);
    if (lt) out.lineType = { value: lt, raw: str(l.numberingPlanType, 40) };
    return out;
  }

  var STATUS_TEXT = { not_configured: 'API key not configured', not_checked: 'not selected for this run', skipped: 'turned off in Settings', rate_limited: 'rate limited', unavailable: 'unavailable', cancelled: 'cancelled', error: 'error', pending: 'no answer' };
  function providerStatus(s) {
    if (!s) return 'not run';
    if (s.status === 'ok') return 'answered';
    var m = str(s.message, 200);
    if (/not configured/i.test(m)) return STATUS_TEXT.not_configured;
    if (/not selected|not checked/i.test(m)) return STATUS_TEXT.not_checked;
    return STATUS_TEXT[s.status] || str(s.status, 30).replace(/_/g, ' ') || 'unknown';
  }

  // ---------------------------------------------------------------- compare

  function display(key, rep) {
    var v = rep[key];
    if (key === 'country') return v.name && v.name !== v.code ? v.name + ' (' + v.code + ')' : v.code;
    if (key === 'region') return v.text;
    if (key === 'lineType') return v.value.replace(/_/g, ' ');
    return String(v);
  }
  function compatible(key, a, b) {
    var x = a[key], y = b[key];
    if (key === 'validity') return x === y;
    if (key === 'country') return x.code === y.code;
    if (key === 'carrier') return carrierCompatible(x, y);
    if (key === 'lineType') return lineCompatible(x.value, y.value);
    if (key === 'region') return regionCompatible(x, y);
    return true;
  }
  /* compare(reports) -> per-field records with side-by-side groups. */
  function compare(reports) {
    var list = (Array.isArray(reports) ? reports : []).filter(function (r) { return r && r.source; });
    return FIELDS.map(function (f) {
      var have = list.filter(function (r) { return r[f.key] != null; });
      if (f.key === 'region') have.forEach(function (r) { r.region.parts = regionParts(r.region.text, [r.region.countryName].concat(list.map(function (x) { return x.country && x.country.name; }))); });
      if (f.key === 'region') have = have.filter(function (r) { return r.region.parts.length; });
      var groups = [];
      have.forEach(function (r) {
        // Region names are linked through any member (the offline area joins "New York" and "Manhattan, NY"); other fields need every member.
        for (var i = 0; i < groups.length; i++) if (groups[i][f.key === 'region' ? 'some' : 'every'](function (m) { return compatible(f.key, m, r); })) { groups[i].push(r); return; }
        groups.push([r]);
      });
      var state = !have.length ? 'unknown' : have.length === 1 ? 'single' : groups.length === 1 ? 'agree' : 'conflict';
      var values = [];
      groups.forEach(function (g, gi) { g.forEach(function (r) { var v = { source: r.source, value: display(f.key, r), group: gi }; if (f.key === 'lineType' && r.source !== LOCAL && r.lineType.raw && fold(r.lineType.raw).replace(/[\s-]+/g, '_') !== r.lineType.value) v.asReported = r.lineType.raw; values.push(v); }); });
      var rec = { field: f.key, label: f.label, state: state, sources: have.length, values: values };
      if (state === 'conflict') { rec.severity = f.severity; rec.note = f.note; }
      if (state === 'conflict' && f.key === 'carrier') rec.mayBePorted = true;
      return rec;
    });
  }

  /* forRun(r) -> agreement for a Phone result, or null for any other module. */
  var cache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function forRun(r) {
    if (!r || typeof r !== 'object' || r.source !== 'phone' || !r.data) return null;
    if (cache && cache.has(r)) return cache.get(r);
    var srcs = Array.isArray(r.data.sources) ? r.data.sources : [];
    var reports = [localReports(r.data.local)];
    var providers = [{ source: LOCAL, status: r.data.local ? 'answered' : 'not run', answered: !!r.data.local }];
    PROVIDERS.forEach(function (p) {
      var s = srcs.filter(function (x) { return x && x.name === p.name; })[0];
      var ok = s && s.status === 'ok' && s.data && typeof s.data === 'object';
      providers.push({ source: p.label, status: providerStatus(s), answered: !!ok });
      if (ok) reports.push(providerReports(s.data, p.label));
    });
    var fields = compare(reports);
    var count = { agree: 0, conflict: 0, single: 0, unknown: 0 };
    fields.forEach(function (f) { count[f.state]++; });
    var major = fields.some(function (f) { return f.severity === 'major'; });
    var out = {
      schema: SCHEMA, note: NOTE, number: str(r.query, 20),
      summary: count.conflict ? 'conflict' : count.agree ? 'agree' : count.single ? 'single' : 'unknown',
      severity: count.conflict ? (major ? 'major' : 'minor') : null,
      counts: count, providers: providers, answered: providers.filter(function (p) { return p.answered; }).length, fields: fields,
    };
    if (cache) cache.set(r, out);
    return out;
  }

  // ---------------------------------------------------------------- render

  var STATE_WORD = { agree: 'Agree', conflict: 'Conflict', single: 'Single source', unknown: 'Unknown' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function summaryText(a) {
    var c = a.counts, parts = [];
    if (c.agree) parts.push(c.agree + ' agree');
    if (c.conflict) parts.push(c.conflict + ' conflict' + (a.severity === 'minor' ? ' (minor)' : ''));
    if (c.single) parts.push(c.single + ' single source');
    if (c.unknown) parts.push(c.unknown + ' unknown');
    return parts.join(' \u00b7 ');
  }
  function chip(state, severity, extra) {
    return '<span class="lt-agree-chip" data-state="' + esc(state) + '"' + (severity ? ' data-severity="' + esc(severity) + '"' : '') + '>' + esc(STATE_WORD[state] + (extra || '')) + '</span>';
  }
  /* Compact badge for the result: one chip for the whole number. */
  function badgeHtml(a) {
    if (!a) return '';
    var what = a.fields.filter(function (f) { return f.state === 'conflict'; }).map(function (f) { return f.label.toLowerCase(); }).join(', ');
    var label = a.summary === 'conflict' ? 'Providers conflict on ' + what : a.summary === 'agree' ? 'Providers agree' : a.summary === 'single' ? 'Single source only' : 'No provider data';
    return '<span class="lt-agree-badge" data-state="' + esc(a.summary) + '"' + (a.severity ? ' data-severity="' + esc(a.severity) + '"' : '') + ' title="' + esc(label + ': ' + summaryText(a)) + '" aria-label="' + esc(label + ': ' + summaryText(a)) + '">' + esc(STATE_WORD[a.summary]) + '</span>';
  }
  function fieldHtml(f) {
    var groups = [];
    f.values.forEach(function (v) { (groups[v.group] = groups[v.group] || []).push(v); });
    var cols = groups.filter(Boolean).map(function (g) {
      return '<div class="lt-conflict-col">' + g.map(function (v) { return '<p class="lt-conflict-val"><b>' + esc(v.value) + '</b><small>' + esc(v.source + (v.asReported ? ' \u00b7 reported as \u201c' + v.asReported + '\u201d' : '')) + '</small></p>'; }).join('') + '</div>';
    });
    return '<div class="lt-conflict-card lt-agree-card" data-agree-field="' + esc(f.field) + '" data-state="' + esc(f.state) + '"' + (f.severity ? ' data-severity="' + esc(f.severity) + '"' : '') + '>' +
      '<p class="lt-conflict-head"><b>' + esc(f.label) + '</b>' + chip(f.state, f.severity, f.state === 'conflict' ? ' \u00b7 ' + f.severity + (f.mayBePorted ? ', may be ported' : '') : '') + '</p>' +
      (cols.length ? '<div class="lt-conflict-vals">' + cols.join('<span class="lt-conflict-vs" aria-hidden="true">vs</span>') + '</div>' : '<p class="lt-conflict-note">No source reported this field. Unknown, not negative.</p>') +
      (f.note ? '<p class="lt-conflict-note">' + esc(f.note) + '</p>' : '') + '</div>';
  }
  function providersHtml(a) {
    return '<p class="lt-agree-providers">' + a.providers.map(function (p) { return esc(p.source) + ': ' + esc(p.status); }).join(' \u00b7 ') + '</p>';
  }
  function sectionHtml(a) {
    if (!a) return '';
    return '<section class="result-section lt-agree" data-agree="' + esc(a.summary) + '"><h3>Provider agreement ' + badgeHtml(a) + '</h3>' +
      '<p class="lt-agree-sum">' + esc(summaryText(a)) + '</p>' +
      '<div class="lt-conflict-list lt-agree-list">' + a.fields.map(fieldHtml).join('') + '</div>' + providersHtml(a) +
      '<p class="result-note lt-conflicts-note">' + esc(NOTE) + '</p></section>';
  }
  function sectionElement(a, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    var h = sectionHtml(a);
    if (!d || !h) return null;
    var t = d.createElement('template'); t.innerHTML = h;
    return t.content.firstElementChild;
  }
  function mdEsc(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\n+/g, ' '); }
  function markdownSection(a) {
    if (!a) return '';
    var out = ['## Provider agreement', '', NOTE, '', 'Summary: ' + mdEsc(summaryText(a)), ''];
    a.fields.forEach(function (f) {
      var g = [];
      f.values.forEach(function (v) { (g[v.group] = g[v.group] || []).push(mdEsc(v.value) + ' (' + mdEsc(v.source) + ')'); });
      out.push('- **' + mdEsc(f.label) + '**: ' + STATE_WORD[f.state] + (f.severity ? ' (' + f.severity + (f.mayBePorted ? ', may be ported' : '') + ')' : '') + (g.length ? ': ' + g.filter(Boolean).map(function (x) { return x.join(', '); }).join(' **vs** ') : ''));
    });
    out.push('', 'Providers: ' + a.providers.map(function (p) { return mdEsc(p.source) + ': ' + mdEsc(p.status); }).join('; '));
    return out.join('\n');
  }
  function htmlSection(a) {
    if (!a) return '';
    return '<h2>Provider agreement</h2><p class="note">' + esc(NOTE) + '</p><p>' + esc(summaryText(a)) + '</p><div class="lt-conflict-list">' + a.fields.map(fieldHtml).join('') + '</div>' + providersHtml(a);
  }
  var EXPORT_CSS = '.lt-agree-chip,.lt-agree-badge{display:inline-block;font-size:11px;padding:1px 7px;border-radius:99px;background:#eef1f5;color:#3a3a3c}.lt-agree-chip[data-state=agree],.lt-agree-badge[data-state=agree]{background:#e6f4ea;color:#1e7b34}.lt-agree-chip[data-state=conflict],.lt-agree-badge[data-state=conflict]{background:#fff4e0;color:#b25000}.lt-agree-chip[data-severity=major],.lt-agree-badge[data-severity=major]{background:#fdecea;color:#c5221f}';

  /* Explanation lines (support / caution) for score-explain; never scored. */
  function explainLines(a) {
    var support = [], caution = [], unknown = [];
    if (!a) return { support: support, caution: caution, unknown: unknown };
    a.fields.forEach(function (f) {
      var srcs = f.values.map(function (v) { return v.source; }).join(', ');
      if (f.state === 'agree') support.push({ text: 'Support (not scored): ' + f.label + ' agrees across ' + f.sources + ' sources (' + srcs + ')', delta: null });
      else if (f.state === 'conflict') {
        var g = [];
        f.values.forEach(function (v) { (g[v.group] = g[v.group] || []).push('\u201c' + v.value + '\u201d (' + v.source + ')'); });
        caution.push({ text: 'Caution (not scored): ' + f.label + ' ' + g.filter(Boolean).map(function (x) { return x.join(', '); }).join(' vs ') + ', ' + f.severity + (f.mayBePorted ? ', may be ported' : ''), delta: null });
      } else if (f.state === 'single') support.push({ text: 'Single source (not scored): ' + f.label + ' from ' + srcs + ' only', delta: null });
      else unknown.push({ text: f.label + ': no source reported it' });
    });
    a.providers.forEach(function (p) { if (!p.answered) unknown.push({ text: p.source + ': ' + p.status + ' (unknown, not negative)' }); });
    return { support: support, caution: caution, unknown: unknown };
  }

  return {
    SCHEMA: SCHEMA, NOTE: NOTE, FIELDS: FIELDS, PROVIDERS: PROVIDERS, EXPORT_CSS: EXPORT_CSS,
    lineType: lineType, carrierKey: carrierKey, carrierCompatible: carrierCompatible, regionParts: regionParts,
    providerReports: providerReports, localReports: localReports, compare: compare, forRun: forRun, summaryText: summaryText,
    badgeHtml: badgeHtml, sectionHtml: sectionHtml, sectionElement: sectionElement, markdownSection: markdownSection, htmlSection: htmlSection, explainLines: explainLines, esc: esc,
  };
});
