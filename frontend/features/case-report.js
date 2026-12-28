'use strict';
/*
 * Lattice case report: a whole case as one self-contained HTML document.
 *
 * build(input, kit) returns the HTML for a case: cover, summary, one section
 * per subject (its saved runs and findings with source, class label,
 * timestamps and source links), breach metadata, the case graph's
 * relationships when the case has a workspace, the standard disclaimer, and
 * an appendix of the sources checked with their status. kit is the per-run
 * report's helpers (esc, valueBlock; window.LatticeReportKit), so both
 * reports escape and lay out values the same way.
 *
 * The report has no scripts and loads nothing: no images, fonts, styles or
 * frames from anywhere (CSP default-src 'none'). Breach entries carry
 * metadata only (name, dates, data categories, provider); credential
 * contents, hashes and stealer data are never included, and credential-like
 * text in finding summaries is removed. Unavailable sources are unknown, not
 * negative; candidates and inferred links stay labelled as such.
 *
 * In the app, window.LatticeCaseReport.exportCase(caseId) downloads the
 * report and printCase(caseId) opens it and calls print (Save as PDF).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeCaseReport = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var MODULE_LABELS = { username: 'Username', email: 'Email', phone: 'Phone', ip: 'IP / Domain', image: 'Image', text: 'Text', crypto: 'Crypto', deep: 'Deep Dive' };
  var GROUP_LABEL = { data: 'Data returned', empty: 'No result', unavailable: 'Unavailable (unknown)', not_checked: 'Not checked' };
  var CLASS_LABEL = { observed: 'Observed', 'provider-reported': 'Provider-reported', inferred: 'Inferred', candidate: 'Candidate', disputed: 'Disputed', 'analyst-confirmed': 'Analyst-confirmed' };
  var DISCLAIMER = [
    'Source results are leads, not identity verification. A match is a lead, not proof of identity, ownership or wrongdoing.',
    'Blocked, limited or unavailable checks do not prove a record is absent or private: unavailable sources are unknown, not negative.',
    'Candidate and inferred items are possibilities generated from patterns or partial evidence. They are not established links or identities until an analyst confirms them.',
    'Breach entries contain exposure metadata only (breach name, dates, data categories, provider). No credential contents are collected or included.',
    'This report reflects public-source responses at the time of each lookup only, as saved in History on this device.'
  ];
  // Field names that may carry credential contents; never reported.
  var CREDENTIAL_KEY = /pass(?:word|wd)?|pwd|hash|salt|cookie|session|token|secret|api[_-]?key|private[_-]?key|stealer|credential/i;
  var CREDENTIAL_TEXT = /\b(pass(?:word|wd)?|pwd|hash(?:ed)?|salt|cookies?|session(?:id)?|token|secret|api[_-]?key|private[_-]?key)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s;,]+)/gi;
  var CRYPT_HASH = /\$(?:2[abxy]|1|5|6|argon2(?:id|i|d)?|pbkdf2[-_a-z0-9]*)\$[^\s;,]{8,}/gi;

  function fallbackEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function scrubText(s) { return String(s == null ? '' : s).replace(CREDENTIAL_TEXT, function (m, k, sep) { return k + sep + '[removed]'; }).replace(CRYPT_HASH, '[removed]'); }
  function safeUrl(raw) {
    try { var u = new URL(String(raw)); return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href : null; } catch (_) { return null; }
  }
  function iso(t) {
    var n = typeof t === 'number' ? t : Date.parse(t);
    if (!Number.isFinite(n) || n <= 0) return 'Time not recorded';
    return new Date(n).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
  function subjectKey(r) { return (r.module || 'run') + '|' + String(r.query || '').trim().toLowerCase(); }
  function findingClass(cat, f) {
    if (cat === 'candidates') return 'candidate';
    if (cat === 'exposure') return /^local /i.test(String(f && f.source || '')) ? 'observed' : 'provider-reported';
    return 'observed';
  }

  /* Breach metadata for a run: the saved list, or, for runs saved before it
     existed, the allowlisted fields of breach records in exposure findings. */
  function breachesOf(r) {
    var out = [], seen = {};
    var push = function (b) {
      var name = String(b && b.name || '').trim().slice(0, 200);
      if (!name || seen[name.toLowerCase()]) return;
      seen[name.toLowerCase()] = true;
      out.push({ name: name, date: b.date ? String(b.date).slice(0, 40) : null, added: b.added ? String(b.added).slice(0, 40) : null, categories: (Array.isArray(b.categories) ? b.categories : []).filter(function (c) { return typeof c === 'string'; }).map(function (c) { return c.slice(0, 100); }).slice(0, 30), providers: (Array.isArray(b.providers) ? b.providers : []).map(function (p) { return String(p).slice(0, 120); }).slice(0, 10) });
    };
    (Array.isArray(r.breaches) ? r.breaches : []).forEach(push);
    if (!Array.isArray(r.breaches)) (Array.isArray(r.findings && r.findings.exposure) ? r.findings.exposure : []).forEach(function (f) {
      var rows = f && f.rawData && Array.isArray(f.rawData.records) ? f.rawData.records : [];
      rows.forEach(function (x) { if (x && typeof x === 'object') push({ name: x.breachName, date: x.breachDate, added: x.addedDate, categories: x.exposedDataCategories, providers: x.provider ? [x.provider] : [] }); });
    });
    return out;
  }

  function model(input) {
    var runs = (Array.isArray(input.runs) ? input.runs : []).filter(function (r) { return r && typeof r === 'object'; });
    var subjects = [], byKey = {};
    runs.slice().sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); }).forEach(function (r) {
      var k = subjectKey(r);
      if (!byKey[k]) { byKey[k] = { key: k, module: r.module, query: String(r.query || 'Lookup'), runs: [] }; subjects.push(byKey[k]); }
      byKey[k].runs.push(r);
    });
    var counts = { observed: 0, 'provider-reported': 0, inferred: 0, candidate: 0 }, exposure = 0, breaches = {}, sources = {}, unnamed = 0, unnamedCounts = { data: 0, empty: 0, unavailable: 0, not_checked: 0 };
    runs.forEach(function (r) {
      var f = r.findings || {};
      ['observed', 'exposure', 'candidates'].forEach(function (cat) { (Array.isArray(f[cat]) ? f[cat] : []).forEach(function (x) { counts[findingClass(cat, x)]++; if (cat === 'exposure') exposure++; }); });
      breachesOf(r).forEach(function (b) { var k = b.name.toLowerCase(); if (!breaches[k]) breaches[k] = { b: b, subjects: {} }; breaches[k].subjects[subjectKey(r)] = String(r.query || ''); });
      if (Array.isArray(r.sourceStatus)) r.sourceStatus.forEach(function (s) {
        if (!s || !s.name) return;
        var row = sources[s.name] || (sources[s.name] = { name: String(s.name), data: 0, empty: 0, unavailable: 0, not_checked: 0 });
        var g = GROUP_LABEL[s.group] ? s.group : 'not_checked'; row[g]++;
      });
      else { unnamed++; unnamedCounts.data += Number(r.data) || 0; unnamedCounts.empty += Number(r.empty) || 0; unnamedCounts.unavailable += Number(r.unavailable) || 0; unnamedCounts.not_checked += Number(r.notChecked) || 0; }
    });
    var rels = input.dossier && Array.isArray(input.dossier.relationships) ? input.dossier.relationships : [];
    rels.forEach(function (x) { if (x && x.classification === 'inferred') counts.inferred++; });
    return { subjects: subjects, counts: counts, exposure: exposure, breaches: Object.keys(breaches).sort().map(function (k) { return breaches[k]; }), sources: Object.keys(sources).sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; }).map(function (k) { return sources[k]; }), unnamed: unnamed, unnamedCounts: unnamedCounts, relationships: rels, runs: runs };
  }

  var CSS =
    ':root{color-scheme:light dark}' +
    'body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1d1d1f;background:#f5f5f7;margin:0;padding:32px}' +
    '.wrap{max-width:900px;margin:auto;background:#fff;border:1px solid #e5e5ea;border-radius:14px;padding:34px 38px}' +
    '.cover{border-bottom:1px solid #e8e8ed;padding-bottom:20px;margin-bottom:6px}.cover+section>h2{border-top:0;padding-top:0;margin-top:22px}.kicker{font-size:10px;font-weight:750;letter-spacing:.12em;text-transform:uppercase;color:#86868b;margin:0 0 6px}' +
    'h1{font-size:26px;letter-spacing:-.03em;margin:0 0 8px;overflow-wrap:anywhere}.sub{color:#6e6e73;font-size:12px;margin:0}.sub span{white-space:nowrap}' +
    'h2{font-size:17px;letter-spacing:-.02em;margin:28px 0 10px;border-top:1px solid #ececf0;padding-top:18px}h3{font-size:15px;margin:18px 0 6px;overflow-wrap:anywhere}h4{font-size:12px;margin:14px 0 6px;color:#6e6e73;font-weight:650}' +
    '.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:#e8e8ed;border:1px solid #e8e8ed;border-radius:10px;overflow:hidden;margin:14px 0}' +
    '.stat{background:#fbfbfd;padding:12px}.stat b{font-size:19px;display:block}.stat span{font-size:10px;color:#86868b;text-transform:uppercase;letter-spacing:.06em}' +
    '.note{background:#f5f5f7;border:1px solid #e8e8ed;color:#515154;padding:11px 13px;border-radius:9px;font-size:12px}.note ul{margin:0;padding-left:18px}.muted{color:#6e6e73;font-size:12px}' +
    '.subject{border:1px solid #e8e8ed;border-radius:12px;padding:4px 16px 14px;margin:0 0 14px}.subject-head{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline;justify-content:space-between}' +
    '.mod{font-size:10px;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:#6e6e73}' +
    '.run{border-top:1px solid #ececf0;margin-top:10px;padding-top:8px}.run-head{font-size:12px;color:#6e6e73;margin:0 0 6px}' +
    '.finding{border:1px solid #ececf0;border-radius:10px;padding:9px 12px;margin:0 0 8px;break-inside:avoid}.f-head{display:flex;flex-wrap:wrap;gap:6px 10px;justify-content:space-between;align-items:baseline}.f-head b{overflow-wrap:anywhere}' +
    '.f-meta{font-size:11.5px;color:#6e6e73;margin:2px 0 0}.f-obs{margin:4px 0 0;font-size:12.5px;overflow-wrap:anywhere}.links{margin:4px 0 0;font-size:12px;overflow-wrap:anywhere}.links a{color:#0066cc;margin-right:10px}' +
    '.pill{display:inline-block;font-size:10px;font-weight:750;border-radius:20px;padding:3px 8px;white-space:nowrap;border:1px solid transparent}' +
    '.c-observed{color:#1d6b33;background:#e6f4ea}.c-provider-reported{color:#24548f;background:#e7eef9}.c-inferred{color:#8a5a12;background:#faf0dc}.c-candidate{color:#6e6e73;background:#f0f0f3;border-color:#d2d2d7;border-style:dashed}.c-disputed{color:#a0281c;background:#fbe9e7}.c-analyst-confirmed{color:#4b3593;background:#efeaf9}' +
    '.g-data{color:#1d6b33}.g-empty{color:#6e6e73}.g-unavailable{color:#8a5a12}.g-not_checked{color:#86868b}' +
    'table{width:100%;border-collapse:collapse;font-size:12.5px}th{text-align:left;color:#86868b;font-weight:650;vertical-align:top;padding:7px 8px 7px 0}td{padding:7px 8px 7px 0;vertical-align:top;border-top:1px solid #ececf0;overflow-wrap:anywhere}' +
    '.kv th,.breach th{width:34%}.v{overflow-wrap:anywhere}.breach{border:1px solid #ececf0;border-radius:10px;padding:8px 12px;margin:0 0 8px;break-inside:avoid}' +
    '.foot{margin-top:26px;color:#86868b;font-size:11px;border-top:1px solid #ececf0;padding-top:14px}' +
    // Presentation polish: class rail on each finding (solid for observed and
    // provider-reported, dashed for inferred and candidate), quieter cards.
    'h1{font-size:30px;letter-spacing:-.035em;line-height:1.1}.stat b{font-size:22px;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.stat{padding:14px}' +
    '.subject{box-shadow:0 1px 2px rgba(0,0,0,.04),0 6px 18px rgba(0,0,0,.04)}.finding{position:relative;border-left:3px solid #d2d2d7;background:#fff}' +
    '.finding:has(.c-observed){border-left-color:#248a3d}.finding:has(.c-provider-reported){border-left-color:#0066cc}.finding:has(.c-inferred){border-left-color:#b25000;border-left-style:dashed}.finding:has(.c-candidate){border-left-style:dashed;background:#fbfbfd}.finding:has(.c-disputed){border-left-color:#d70015}' +
    'td,th{font-variant-numeric:tabular-nums}' +
    '@media (max-width:600px){body{padding:10px}.wrap{padding:18px 16px;border-radius:12px}h1{font-size:22px}.stats{grid-template-columns:repeat(2,1fr)}.subject{padding:2px 12px 10px}' +
      '.rt thead{display:none}.rt tr{display:block;border-top:1px solid #ececf0;padding:6px 0}.rt td{display:block;border:0;padding:2px 0}.rt td[data-l]:before{content:attr(data-l) ": ";color:#86868b;font-weight:650}}' +
    '@media (prefers-color-scheme:dark){body{background:#0a0a0b;color:#ececef}.wrap{background:#141416;border-color:rgba(255,255,255,.08)}.cover,h2,.run,td,.rt tr,.foot{border-color:rgba(255,255,255,.08)}' +
      '.sub,.muted,.mod,.run-head,.f-meta,h4,th,.stat span,.kicker,.foot{color:#8b8b93}.stats{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.08)}.stat{background:#19191c}' +
      '.note{background:#19191c;border-color:rgba(255,255,255,.08);color:#b8b8bf}.subject,.finding,.breach{border-color:rgba(255,255,255,.09)}.links a{color:#c9cdd6}' +
      '.c-observed{color:#86b08f;background:rgba(134,176,143,.12)}.c-provider-reported{color:#8fa3c7;background:rgba(143,163,199,.12)}.c-inferred{color:#c8a66c;background:rgba(200,166,108,.12)}.c-candidate{color:#8b8b93;background:rgba(255,255,255,.05);border-color:#38383d}.c-disputed{color:#e0665b;background:rgba(224,102,91,.12)}.c-analyst-confirmed{color:#a79bc3;background:rgba(167,155,195,.12)}' +
      '.g-data{color:#86b08f}.g-unavailable{color:#c8a66c}.subject{box-shadow:none}.finding{background:#141416;border-left-color:rgba(255,255,255,.16)}.finding:has(.c-candidate){background:#19191c}' +
      '.finding:has(.c-observed){border-left-color:#86b08f}.finding:has(.c-provider-reported){border-left-color:#8fa3c7}.finding:has(.c-inferred){border-left-color:#c8a66c}.finding:has(.c-disputed){border-left-color:#e0665b}}' +
    '@media print{:root{color-scheme:light}@page{margin:14mm}body{background:#fff!important;color:#000!important;padding:0;font-size:11pt}.wrap{border:0;padding:0;max-width:none;background:#fff!important}' +
      '.cover{break-after:avoid}h2,h3,h4{break-after:avoid;color:#000!important}.subject{break-inside:auto}.subject-head,.run-head{break-after:avoid}.finding,.breach,tr{break-inside:avoid}.subject,.finding,.breach,td,.stats,.note{border-color:#ccc!important;background:#fff!important;color:#000!important}.stat{background:#fff!important}' +
      '.sub,.muted,.mod,.run-head,.f-meta,th,.stat span,.foot{color:#444!important}.links a{color:#000!important;text-decoration:none}.links a[href]:after{content:" (" attr(href) ")";font-size:9pt;color:#444}' +
      '.pill{border:1px solid #999!important;background:#fff!important;color:#000!important}.finding{box-shadow:none!important;border-left:3px solid #999!important}.finding:has(.c-candidate),.finding:has(.c-inferred){border-left-style:dashed!important}.subject{box-shadow:none!important}}';

  function build(input, kit) {
    input = input || {};
    kit = kit || {};
    var esc = typeof kit.esc === 'function' ? kit.esc : fallbackEsc;
    var valueBlock = typeof kit.valueBlock === 'function' ? kit.valueBlock : function (v) { return '<div class="v">' + esc(v) + '</div>'; };
    var t = function (s) { return esc(scrubText(s)); };
    var labels = input.moduleLabels || MODULE_LABELS;
    var modLabel = function (m) { return labels[m] || MODULE_LABELS[m] || m || 'Lookup'; };
    var caseRec = input.caseRecord || {};
    var m = model(input);
    var generated = iso(input.now != null ? input.now : Date.now());
    var version = String(input.version || '').slice(0, 40);
    var pill = function (cls) { return '<span class="pill c-' + esc(cls) + '">' + esc(CLASS_LABEL[cls] || cls) + '</span>'; };
    var title = String(caseRec.title || 'Untitled case').slice(0, 200);
    var html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">' +
      '<meta name="referrer" content="no-referrer"><title>' + t(title) + ' — Lattice case report</title><style>' + CSS + '</style></head><body><main class="wrap">';
    // Cover
    html += '<header class="cover"><p class="kicker">Lattice case report</p><h1>' + t(title) + '</h1><p class="sub"><span>Generated ' + esc(generated) + '</span> · <span>Lattice ' + esc(version || 'version unknown') + '</span> · <span>' + m.subjects.length + ' subject' + (m.subjects.length === 1 ? '' : 's') + '</span> · <span>' + m.runs.length + ' saved run' + (m.runs.length === 1 ? '' : 's') + '</span></p></header>';
    // Summary
    html += '<section><h2>Summary</h2>' +
      '<div class="stats"><div class="stat"><b>' + m.subjects.length + '</b><span>Subjects</span></div><div class="stat"><b>' + (m.counts.observed + m.counts['provider-reported'] + m.counts.inferred + m.counts.candidate) + '</b><span>Key findings</span></div><div class="stat"><b>' + m.exposure + '</b><span>Exposure entries</span></div><div class="stat"><b>' + m.breaches.length + '</b><span>Breaches (metadata)</span></div></div>' +
      '<table class="kv"><tr><th>Observed</th><td>' + m.counts.observed + '</td></tr><tr><th>Provider-reported</th><td>' + m.counts['provider-reported'] + '</td></tr><tr><th>Inferred</th><td>' + m.counts.inferred + (m.relationships.length ? ' <span class="muted">(case graph links)</span>' : '') + '</td></tr><tr><th>Candidate</th><td>' + m.counts.candidate + '</td></tr>' +
      '<tr><th>Subjects</th><td>' + (m.subjects.length ? m.subjects.map(function (s) { return esc(modLabel(s.module)) + ': ' + t(s.query); }).join('<br>') : 'None') + '</td></tr></table>' +
      (input.missingRunIds && input.missingRunIds.length ? '<p class="muted">' + input.missingRunIds.length + ' linked run' + (input.missingRunIds.length === 1 ? ' is' : 's are') + ' no longer in History on this device and could not be included.</p>' : '') +
      '<p class="muted">Counts are saved finding entries; entries may overlap across runs or providers and do not count unique incidents or establish identity.</p></section>';
    html += aiSection(input.aiSummary, esc, t);
    html += '<section><h2>Read this first</h2><div class="note"><ul>' + DISCLAIMER.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul></div></section>';
    // Subjects
    html += '<section><h2>Subjects · ' + m.subjects.length + '</h2>';
    if (!m.subjects.length) html += '<p class="muted">This case has no saved runs available in History.</p>';
    m.subjects.forEach(function (s) {
      html += '<article class="subject"><div class="subject-head"><h3><span class="mod">' + esc(modLabel(s.module)) + '</span><br>' + t(s.query) + '</h3><span class="muted">' + s.runs.length + ' run' + (s.runs.length === 1 ? '' : 's') + '</span></div>';
      s.runs.forEach(function (r) {
        var f = r.findings || {}, total = 0;
        html += '<div class="run"><p class="run-head">Run ' + t(r.id || '') + ' · ' + esc(iso(Number(r.at))) + ' · status ' + t(String(r.status || 'unknown').toLowerCase()) + ' · ' + (Number(r.data) || 0) + ' with data, ' + (Number(r.empty) || 0) + ' empty, ' + (Number(r.unavailable) || 0) + ' unavailable, ' + (Number(r.notChecked) || 0) + ' not checked</p>';
        ['observed', 'exposure', 'candidates'].forEach(function (cat) {
          (Array.isArray(f[cat]) ? f[cat] : []).slice(0, 200).forEach(function (x) {
            if (!x || typeof x !== 'object') return;
            total++;
            var links = (Array.isArray(x.links) ? x.links : []).map(function (l) { var u = safeUrl(l && l.url); return u ? '<a href="' + esc(u) + '" rel="noopener noreferrer">' + t(l.label || u) + '</a>' : ''; }).filter(Boolean);
            html += '<div class="finding"><div class="f-head"><b>' + t(x.title || 'Finding') + '</b>' + pill(findingClass(cat, x)) + '</div>' +
              '<p class="f-meta">Source: ' + t(x.source || 'not recorded') + ' · ' + esc(iso(x.observedAt)) + '</p>' +
              (x.observation ? '<p class="f-obs">' + t(String(x.observation).slice(0, 1200)) + '</p>' : '') +
              (links.length ? '<p class="links">' + links.slice(0, 12).join(' ') + '</p>' : '') + '</div>';
          });
        });
        if (!total) html += '<p class="muted">' + (r.findingDetailsSaved === true ? 'No findings were recorded for this run.' : 'Finding details were not saved for this run (History privacy setting), so they cannot be listed.') + '</p>';
        html += '</div>';
      });
      html += '</article>';
    });
    html += '</section>';
    // Breaches: metadata only.
    html += '<section><h2>Breaches · metadata only</h2>';
    if (m.breaches.length) {
      m.breaches.forEach(function (x) {
        var b = x.b;
        html += '<div class="breach"><b>' + t(b.name) + '</b>' + valueBlock({ 'Breach date': b.date || null, 'Added to provider': b.added || null, 'Data categories': b.categories.length ? b.categories.map(scrubText).join(', ') : null, 'Reported by': b.providers.length ? b.providers.join(', ') : null, 'Subject': Object.keys(x.subjects).map(function (k) { return x.subjects[k]; }).join(', ') }) + '</div>';
      });
      html += '<p class="muted">Provider-reported exposure metadata. It does not prove current compromise, attribution or ownership. Credential contents, hashes and stealer data are never collected or included.</p>';
    } else html += '<p class="muted">No breach metadata was saved for these runs. That is not evidence of no exposure: providers may have been unavailable, unconfigured or not checked.</p>';
    html += '</section>';
    // Case graph relationships (the investigation workspace), when present.
    if (m.relationships.length) {
      var ents = {};
      (input.dossier.entities || []).forEach(function (e) { if (e && e.key) ents[e.key] = e.display || e.value || e.key; });
      var lab = function (k) { return Object.prototype.hasOwnProperty.call(ents, k) ? ents[k] : k; };
      html += '<section><h2>Relationships · ' + m.relationships.length + '</h2><p class="muted">From the case\u2019s investigation workspace. Inferred and candidate links are possibilities, not findings.</p>' +
        '<table class="rt"><thead><tr><th>From</th><th>Link</th><th>To</th><th>Class</th><th>Confidence</th></tr></thead><tbody>' +
        m.relationships.slice(0, 500).map(function (x) {
          return '<tr><td data-l="From">' + t(lab(x.source)) + '</td><td data-l="Link">' + t(x.type) + '</td><td data-l="To">' + t(lab(x.target)) + '</td><td data-l="Class">' + pill(x.classification) + '</td><td data-l="Confidence">' + t(x.confidence ? (x.confidence.label || '') + (x.confidence.score != null ? ' (' + x.confidence.score + ')' : '') : '') + '</td></tr>';
        }).join('') + '</tbody></table>' + (m.relationships.length > 500 ? '<p class="muted">First 500 of ' + m.relationships.length + ' links shown.</p>' : '') + '</section>';
    }
    // Appendix: sources checked.
    html += '<section><h2>Appendix · sources checked</h2>';
    if (m.sources.length) {
      html += '<table class="rt"><thead><tr><th>Source</th><th>Status across runs</th></tr></thead><tbody>' + m.sources.map(function (s) {
        var parts = ['data', 'empty', 'unavailable', 'not_checked'].filter(function (g) { return s[g]; }).map(function (g) { return '<span class="g-' + g + '">' + esc(GROUP_LABEL[g]) + (s[g] > 1 ? ' ×' + s[g] : '') + '</span>'; });
        return '<tr><td data-l="Source">' + t(s.name) + '</td><td data-l="Status">' + parts.join(' · ') + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    if (m.unnamed) html += '<p class="muted">Source names were not saved for ' + m.unnamed + ' older run' + (m.unnamed === 1 ? '' : 's') + '. Their totals: ' + m.unnamedCounts.data + ' with data, ' + m.unnamedCounts.empty + ' empty, ' + m.unnamedCounts.unavailable + ' unavailable (unknown), ' + m.unnamedCounts.not_checked + ' not checked.</p>';
    if (!m.sources.length && !m.unnamed) html += '<p class="muted">No source checks were recorded.</p>';
    html += '<p class="muted">Unavailable and not-checked sources are unknown, not negative.</p></section>';
    html += '<footer class="foot">Generated locally by Lattice ' + esc(version) + ' from History saved on this device. Every value came from a public-source response or local parsing at the time of the lookup; verify before acting on it.</footer></main></body></html>';
    return html;
  }

  /* Optional "AI summary" section: a local AI summary the user chose to include. */
  var AI_LABEL = 'AI-generated from the findings below, may be wrong';
  function aiSection(ai, esc, t) {
    if (!ai || typeof ai !== 'object' || !Array.isArray(ai.blocks)) return '';
    var ids = {};
    (Array.isArray(ai.findings) ? ai.findings : []).forEach(function (f) { if (f && f.id) ids[f.id] = true; });
    var body = ai.blocks.slice(0, 80).map(function (b) {
      if (!b) return '';
      if (b.type === 'heading') return '<h4>' + t(String(b.text || '').slice(0, 80)) + '</h4>';
      return '<p>' + (Array.isArray(b.sentences) ? b.sentences : []).slice(0, 40).map(function (s) {
        var cites = (Array.isArray(s.cites) ? s.cites : []).filter(function (id) { return ids[id]; });
        return t(String(s.text || '').slice(0, 1200)) + (cites.length ? ' <span class="muted">[' + cites.map(function (id) { return '<a href="#ai-' + esc(id) + '">' + esc(id) + '</a>'; }).join(', ') + ']</span>' : ' <span class="muted">(no citation)</span>');
      }).join(' ') + '</p>';
    }).join('');
    var list = (Array.isArray(ai.findings) ? ai.findings : []).slice(0, 300).map(function (f) {
      return '<tr id="ai-' + esc(f.id) + '"><td data-l="ID">' + esc(f.id) + '</td><td data-l="Kind">' + t(f.kind) + '</td><td data-l="Source">' + t(f.source) + '</td><td data-l="Finding">' + t(f.detail) + '</td></tr>';
    }).join('');
    return '<section><h2>AI summary</h2><p class="note"><b>' + esc(AI_LABEL) + '.</b> Written by a local model (' + t(String(ai.model || 'unknown model').slice(0, 120)) + ') from the redacted findings listed under it' + (ai.generatedAt ? ', ' + esc(iso(ai.generatedAt)) : '') + '. Sentences that stated identity or ownership as fact were removed' + (Array.isArray(ai.removed) && ai.removed.length ? ' (' + ai.removed.length + ')' : '') + '. Verify every point against the findings.</p>' + body +
      '<h4>Findings given to the model</h4><table class="rt"><thead><tr><th>ID</th><th>Kind</th><th>Source</th><th>Finding</th></tr></thead><tbody>' + list + '</tbody></table></section>';
  }

  function fileName(title, now) {
    return 'lattice-case-report-' + (String(title || 'case').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'case') + '-' + new Date(now || Date.now()).toISOString().slice(0, 10) + '.html';
  }

  /* ----------------------------- in the app ----------------------------- */
  function gather(caseId) {
    var g = typeof window === 'object' ? window : {};
    var cases = g.LatticeInsights && g.LatticeInsights.getCases ? g.LatticeInsights.getCases() : null;
    var c = cases && cases.find(function (x) { return x.id === caseId; });
    if (!c) return null;
    var all = g.LatticeInsights.getRuns ? g.LatticeInsights.getRuns() : [];
    var runs = [], missing = [];
    c.runIds.forEach(function (id) { var r = all.find(function (x) { return String(x.id) === String(id); }); if (r) runs.push(r); else missing.push(id); });
    var dossier = null;
    try {
      var ws = g.LatticeWorkspace, D = g.LatticeInvestigations && g.LatticeInvestigations.dossier;
      var got = ws && ws.store && D ? ws.store.get(caseId) : null;
      if (got && got.ok && got.investigation) dossier = D.build(got.investigation, { appVersion: g.LatticeEngine && g.LatticeEngine.version });
    } catch (_) { dossier = null; }
    var labels = {};
    try { (g.LatticeWorkbench && g.LatticeWorkbench.mods || []).forEach(function (x) { labels[x.id] = x.label; }); } catch (_) {}
    var aiSummary = null;
    try { aiSummary = g.LatticeLocalAI && g.LatticeLocalAI.reportSummary ? g.LatticeLocalAI.reportSummary(caseId) : null; } catch (_) { aiSummary = null; }
    return { caseRecord: c, runs: runs, missingRunIds: missing, dossier: dossier, version: g.LatticeEngine && g.LatticeEngine.version, now: Date.now(), moduleLabels: labels, aiSummary: aiSummary };
  }
  function toast(msg, warn) { if (typeof window === 'object' && window.LatticeUI && window.LatticeUI.toast) window.LatticeUI.toast(msg, warn); }
  function exportCase(caseId) {
    var input = gather(caseId);
    if (!input) { toast('That case could not be read; nothing was exported.', true); return null; }
    var html = build(input, window.LatticeReportKit);
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    a.download = fileName(input.caseRecord.title, input.now);
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    toast('Case report downloaded');
    return html;
  }
  function printCase(caseId) {
    var input = gather(caseId);
    if (!input) { toast('That case could not be read; nothing was opened.', true); return null; }
    var html = build(input, window.LatticeReportKit);
    var w = window.open('', '_blank');
    if (!w) { toast('Pop-ups are blocked, so the report could not open for printing. Use Export case report instead.', true); return null; }
    w.document.open(); w.document.write(html); w.document.close();
    try { w.focus(); } catch (_) {}
    setTimeout(function () { try { w.print(); } catch (_) {} }, 120);
    return html;
  }

  return { build: build, aiSection: aiSection, scrubText: scrubText, breachesOf: breachesOf, fileName: fileName, DISCLAIMER: DISCLAIMER, CREDENTIAL_KEY: CREDENTIAL_KEY, exportCase: exportCase, printCase: printCase };
});
