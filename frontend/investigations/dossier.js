'use strict';
/*
 * Lattice investigations: intelligence dossiers.
 *
 * Builds a dossier from an investigation (metadata, executive summary,
 * entities, relationship graph, evidence references, timeline, source
 * attribution, confidence assessments, annotations, limitations) and renders
 * it as JSON or as a self-contained HTML document that prints to PDF. Every
 * statement keeps its classification and provenance; nothing unverified is
 * stated as fact. Exports pass through LatticeSanitize.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/correlation/relationships.js'), require('../../shared/correlation/engine.js'), require('../../shared/sanitize.js'), require('./model.js'), require('../../shared/score-explain.js'), require('../../shared/contradictions.js'));
  else { var C = root.LatticeCorrelation, ns = root.LatticeInvestigations = root.LatticeInvestigations || {}; ns.dossier = factory(C.relationships, C.engine, root.LatticeSanitize, ns.model, root.LatticeScoreExplain || null, root.LatticeContradictions || null); }
})(typeof globalThis === 'object' ? globalThis : this, function (R, Eng, S, M, SX, CX) {
  var FORMAT = 'lattice.dossier.v1';
  var STANDARD_LIMITATIONS = [
    'Provider results are reports from third parties, not verified facts. A match is a lead, not proof of identity or ownership.',
    'Unavailable, blocked, rate-limited and unchecked sources are unknown. Their absence of results is not a negative finding.',
    'Inferred and candidate relationships are possibilities generated from patterns or partial evidence. They are not established links until an analyst confirms them.',
    'Confidence scores summarise the recorded evidence (classification, independent sources, evidence count, age). They are not probabilities.',
    'Breach entries contain exposure metadata only (breach name, date, data categories). No credential contents are collected or included.',
    'Phone locations are numbering-plan or registration areas and carrier data, not the live location of a subscriber.'
  ];

  function build(inv, opts) {
    opts = opts || {};
    var at = M.now(opts.now);
    var ents = Object.keys(inv.entities).map(function (k) { return inv.entities[k]; });
    var rels = Object.keys(inv.relationships).map(function (id) { var r = inv.relationships[id]; return { r: r, c: R.confidence(r, opts.now ? Date.parse(at) : undefined) }; });
    var byClass = {}; R.CLASSIFICATIONS.forEach(function (c) { byClass[c] = 0; });
    rels.forEach(function (x) { byClass[x.r.classification]++; });
    var byType = {}; ents.forEach(function (e) { byType[e.type] = (byType[e.type] || 0) + 1; });
    var analysis = Eng.analyze(inv, { top: 8 });
    var annotationsBy = {};
    inv.annotations.forEach(function (a) { (annotationsBy[a.target.ref] = annotationsBy[a.target.ref] || []).push({ text: a.text, at: a.at }); });
    var providers = {};
    inv.evidence.forEach(function (e) { (e.providers || []).forEach(function (p) { var s = providers[p.name] || (providers[p.name] = { name: p.name, data: 0, empty: 0, unavailable: 0, not_checked: 0, runs: 0 }); s[p.group] = (s[p.group] || 0) + 1; s.runs++; }); });
    var unavailable = Object.keys(providers).reduce(function (n, k) { return n + providers[k].unavailable; }, 0);
    var limitations = STANDARD_LIMITATIONS.slice();
    if (unavailable) limitations.push(unavailable + ' source responses in this investigation were unavailable; their results are unknown.');
    if (byClass.candidate + byClass.inferred) limitations.push((byClass.candidate + byClass.inferred) + ' relationships are inferred or candidate only.');
    var stale = rels.filter(function (x) { return x.c.factors.some(function (f) { return f.id === 'stale'; }); }).length;
    if (stale) limitations.push(stale + ' relationships were last observed more than a year before this export.');
    if (inv.lookups.some(function (l) { return /unavailable/.test(String(l.status)); })) limitations.push('Some linked History runs are no longer available; only their references remain.');
    var topLine = analysis.top.slice(0, 3).map(function (t) { var e = inv.entities[t.key]; return e ? e.display || e.value : t.key; });
    var summary = [
      'This investigation holds ' + ents.length + ' entities and ' + rels.length + ' relationships drawn from ' + inv.evidence.length + ' evidence snapshots and ' + inv.lookups.length + ' lookup records.',
      byClass.observed + ' relationships are observed, ' + byClass['provider-reported'] + ' provider-reported, ' + byClass['analyst-confirmed'] + ' analyst-confirmed, ' + byClass.inferred + ' inferred, ' + byClass.candidate + ' candidate and ' + byClass.disputed + ' disputed.',
      analysis.componentCount ? 'The graph has ' + analysis.componentCount + ' connected part' + (analysis.componentCount === 1 ? '' : 's') + '; the largest has ' + analysis.largestComponent + ' entities.' : 'The graph has no relationships yet.',
      topLine.length ? 'Most central entities (structure only, not significance' + (analysis.betweennessSampled ? '; betweenness estimated from a sample of the graph' : '') + '): ' + topLine.join(', ') + '.' : null,
      opts.analystSummary ? 'Analyst summary: ' + M.text(opts.analystSummary, 2000) : null
    ].filter(Boolean);
    var d = {
      format: FORMAT, generatedAt: at, generator: 'Lattice ' + (opts.appVersion || ''),
      metadata: { id: inv.id, title: inv.title, status: inv.status, createdAt: inv.createdAt, updatedAt: inv.updatedAt, counts: { entities: ents.length, relationships: rels.length, evidence: inv.evidence.length, lookups: inv.lookups.length, notes: inv.notes.length, annotations: inv.annotations.length, events: inv.timeline.length } },
      executiveSummary: summary,
      entities: ents.sort(function (a, b) { return a.type < b.type ? -1 : a.type > b.type ? 1 : a.value < b.value ? -1 : 1; }).map(function (e) {
        return { key: e.key, type: e.type, value: e.value, display: e.display, valid: e.valid, firstSeen: e.firstSeen, lastSeen: e.lastSeen, sources: e.sources, mergedFrom: e.mergedFrom || [], annotations: annotationsBy[e.key] || [], otherInvestigations: (e.investigations || []).filter(function (i) { return i !== inv.id; }) };
      }),
      relationships: rels.map(function (x) {
        var r = x.r, lc = CX ? CX.forCaseLink(r, inv.entities[r.source], inv.entities[r.target], R.isIdentityType) : [];
        return { id: r.id, source: r.source, target: r.target, type: r.type, classification: r.classification, classificationLabel: R.LABELS[r.classification],
          confidence: x.c, explanation: SX ? SX.fromRelationship(x.c, r, { conflicts: lc }) : null, conflicts: lc, provenance: r.provenance, evidence: r.evidence, firstObservedAt: r.firstObservedAt, observedAt: r.observedAt, analyst: r.analyst || null, annotations: annotationsBy[r.id] || [] };
      }),
      graph: { nodes: ents.map(function (e) { return { id: e.key, type: e.type, label: e.display || e.value }; }), edges: rels.map(function (x) { return { id: x.r.id, source: x.r.source, target: x.r.target, type: x.r.type, classification: x.r.classification }; }), structure: { components: analysis.componentCount, largest: analysis.largestComponent, clusters: analysis.clusters.length, central: analysis.top } },
      evidence: inv.evidence.map(function (e) { return { id: e.id, runId: e.runId, module: e.module, query: e.query, capturedAt: e.capturedAt, status: e.status, digest: e.digest, summary: e.summary, providers: e.providers }; }),
      timeline: M.timeline(inv).map(function (e) { return { at: e.at, type: e.type, summary: e.summary, actor: e.provenance.actor, method: e.provenance.method, refs: e.refs }; }),
      sources: Object.keys(providers).sort().map(function (k) { return providers[k]; }),
      notes: inv.notes.map(function (n) { return { text: n.text, at: n.at, updatedAt: n.updatedAt }; }),
      annotations: inv.annotations.map(function (a) { return { target: a.target, text: a.text, at: a.at }; }),
      limitations: limitations
    };
    return S.sanitize(d, { knownSecrets: opts.knownSecrets, maxDepth: 12, maxArray: 20000, maxString: 6000, maxKeys: 200 });
  }

  function toJSON(dossier) { return JSON.stringify(dossier, null, 2); }

  var CLASS_STYLE = { observed: '#248a3d', 'provider-reported': '#2b63b8', 'analyst-confirmed': '#5b3fa6', inferred: '#a3661a', candidate: '#7a7a80', disputed: '#b3261e' };

  function graphSvg(d) {
    var nodes = d.graph.nodes.slice(0, 150), idx = {}, W = 760, H = 520, cx = W / 2, cy = H / 2, r = Math.min(W, H) / 2 - 60;
    nodes.forEach(function (n, i) { var a = -Math.PI / 2 + i * 2 * Math.PI / Math.max(nodes.length, 1); idx[n.id] = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }; });
    var lines = d.graph.edges.filter(function (e) { return idx[e.source] && idx[e.target]; }).map(function (e) {
      var a = idx[e.source], b = idx[e.target];
      return '<line x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) + '" x2="' + b.x.toFixed(1) + '" y2="' + b.y.toFixed(1) + '" stroke="' + (CLASS_STYLE[e.classification] || '#888') + '" stroke-width="1.2"' + (e.classification === 'candidate' || e.classification === 'inferred' ? ' stroke-dasharray="4 3"' : '') + '/>';
    }).join('');
    var dots = nodes.map(function (n) { var p = idx[n.id]; return '<g><circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="5" fill="#fff" stroke="#333"/><text x="' + (p.x + 8).toFixed(1) + '" y="' + (p.y + 3).toFixed(1) + '" font-size="9">' + S.escapeHtml(String(n.label).slice(0, 28)) + '</text></g>'; }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Relationship graph">' + lines + dots + '</svg>' + (d.graph.nodes.length > 150 ? '<p class="muted">Graph drawing shows the first 150 of ' + d.graph.nodes.length + ' entities; the tables list all.</p>' : '');
  }

  function toHTML(d) {
    var e = S.escapeHtml;
    var labels = {}; d.graph.nodes.forEach(function (n) { labels[n.id] = n.label; });
    var label = function (key) { return Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : key; };
    var rows = function (list, cols) { return list.map(function (x) { return '<tr>' + cols.map(function (c) { return '<td>' + c(x) + '</td>'; }).join('') + '</tr>'; }).join(''); };
    var html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><title>' + e(d.metadata.title) + ' — Lattice dossier</title><style>' +
      'body{font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1d1d1f;margin:32px auto;max-width:960px;padding:0 20px}h1{font-size:26px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px;border-bottom:1px solid #d2d2d7;padding-bottom:4px}' +
      'table{width:100%;border-collapse:collapse;font-size:12px}th,td{text-align:left;vertical-align:top;padding:5px 6px;border-bottom:1px solid #ececf0;word-break:break-word}th{color:#6e6e73;font-weight:600}.muted{color:#6e6e73}.pill{display:inline-block;padding:1px 7px;border-radius:9px;font-size:11px;color:#fff}' +
      (CX ? CX.EXPORT_CSS : '') + '.warn{background:#fff8e6;border:1px solid #f0d58a;padding:10px 12px;border-radius:8px}svg{width:100%;height:auto;border:1px solid #ececf0;border-radius:8px;background:#fafafa}.lt-why-block{margin-top:6px;font-size:11.5px}.lt-why-block h5{margin:4px 0 2px;font-size:10.5px;text-transform:uppercase;color:#6e6e73}.lt-why-block ul{margin:0;padding-left:16px}.lt-why-d{font-weight:600;margin-right:4px}.lt-why-note,.lt-why-head{margin:2px 0}.lt-why-items{display:block;color:#6e6e73}@media print{body{margin:0}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body>' +
      '<h1>' + e(d.metadata.title) + '</h1><p class="muted">Lattice investigation dossier · generated ' + e(d.generatedAt) + ' · case ' + e(d.metadata.id) + ' · created ' + e(d.metadata.createdAt) + ' · last change ' + e(d.metadata.updatedAt) + '</p>' +
      '<p class="warn">This dossier records what sources reported and how. Relationships marked inferred or candidate are possibilities, not findings. Unavailable sources are unknown, not negative.</p>' +
      '<h2>Executive summary</h2>' + d.executiveSummary.map(function (s) { return '<p>' + e(s) + '</p>'; }).join('') +
      '<h2>Relationship graph</h2>' + graphSvg(d) +
      '<p class="muted">' + Object.keys(CLASS_STYLE).map(function (c) { return '<span class="pill" style="background:' + CLASS_STYLE[c] + '">' + e(R.LABELS[c]) + '</span>'; }).join(' ') + '</p>' +
      '<h2>Entities (' + d.entities.length + ')</h2><table><tr><th>Type</th><th>Value</th><th>Sources</th><th>First / last seen</th><th>Notes</th></tr>' +
      rows(d.entities, [function (x) { return e(x.type); }, function (x) { return e(x.display || x.value) + (x.valid === false ? ' <span class="muted">(fails format check)</span>' : ''); }, function (x) { return e(x.sources.join(', ')); }, function (x) { return e(String(x.firstSeen).slice(0, 10) + ' / ' + String(x.lastSeen).slice(0, 10)); },
        function (x) { return e(x.annotations.map(function (a) { return a.text; }).join(' · ')) + (x.mergedFrom.length ? '<br><span class="muted">Merged: ' + e(x.mergedFrom.map(function (m) { return m.display + ' (' + m.reason + ')'; }).join('; ')) + '</span>' : '') + (x.otherInvestigations.length ? '<br><span class="muted">Also in ' + x.otherInvestigations.length + ' other case(s)</span>' : ''); }]) + '</table>' +
      '<h2>Relationships and confidence (' + d.relationships.length + ')</h2><table><tr><th>From</th><th>Link</th><th>To</th><th>Classification</th><th>Confidence</th><th>Provenance and evidence</th></tr>' +
      rows(d.relationships, [function (x) { return e(label(x.source)); }, function (x) { return e(x.type) + (CX && x.conflicts && x.conflicts.length ? '<br>' + x.conflicts.map(CX.cardHtml).join('') : ''); }, function (x) { return e(label(x.target)); },
        function (x) { return '<span class="pill" style="background:' + (CLASS_STYLE[x.classification] || '#888') + '">' + e(x.classificationLabel) + '</span>' + (x.analyst ? '<br><span class="muted">' + e(x.analyst.by + ', ' + String(x.analyst.at).slice(0, 10)) + '</span>' : ''); },
        function (x) { return e(x.confidence.label + ' (' + x.confidence.score + ')') + '<br><span class="muted">' + e(x.confidence.factors.map(function (f) { return f.detail; }).join('; ')) + '</span>' + (SX && x.explanation ? SX.htmlBlock(x.explanation) : ''); },
        function (x) { return e(x.provenance.map(function (p) { return (p.provider || p.method) + (p.runId ? ' · run ' + p.runId : '') + ' · ' + String(p.observedAt).slice(0, 10); }).join('; ')) + '<br><span class="muted">' + e(x.evidence.map(function (v) { return v.summary; }).join('; ')) + '</span>'; }]) + '</table>' +
      '<h2>Evidence (' + d.evidence.length + ')</h2><table><tr><th>Captured</th><th>Lookup</th><th>Sources</th><th>Digest</th></tr>' +
      rows(d.evidence, [function (x) { return e(x.capturedAt); }, function (x) { return e(x.module + ': ' + x.query) + '<br><span class="muted">run ' + e(x.runId) + ' · ' + e(x.status) + '</span>'; }, function (x) { return e(x.summary); }, function (x) { return '<code>' + e(x.digest) + '</code>'; }]) + '</table>' +
      '<h2>Source attribution</h2><table><tr><th>Source</th><th>With data</th><th>Empty</th><th>Unknown (unavailable)</th><th>Not checked</th></tr>' +
      rows(d.sources, [function (x) { return e(x.name); }, function (x) { return x.data; }, function (x) { return x.empty; }, function (x) { return x.unavailable; }, function (x) { return x.not_checked; }]) + '</table>' +
      '<h2>Timeline (' + d.timeline.length + ')</h2><table><tr><th>When</th><th>Event</th><th>By</th></tr>' +
      rows(d.timeline, [function (x) { return e(x.at.replace('T', ' ').slice(0, 19)); }, function (x) { return '<strong>' + e(x.type) + '</strong> ' + e(x.summary); }, function (x) { return e(x.actor + ' · ' + x.method); }]) + '</table>' +
      '<h2>Analyst notes and annotations</h2>' + (d.notes.length || d.annotations.length ? d.notes.map(function (n) { return '<p><span class="muted">' + e(n.at.slice(0, 16).replace('T', ' ')) + '</span><br>' + e(n.text).replace(/\n/g, '<br>') + '</p>'; }).join('') + (d.annotations.length ? '<table><tr><th>On</th><th>Annotation</th></tr>' + rows(d.annotations, [function (x) { return e(x.target.kind + ' ' + (x.target.kind === 'entity' ? label(x.target.ref) : x.target.ref)); }, function (x) { return e(x.text); }]) + '</table>' : '') : '<p class="muted">None recorded.</p>') +
      '<h2>Known limitations</h2><ul>' + d.limitations.map(function (l) { return '<li>' + e(l) + '</li>'; }).join('') + '</ul>' +
      '</body></html>';
    return html;
  }

  return { FORMAT: FORMAT, STANDARD_LIMITATIONS: STANDARD_LIMITATIONS, build: build, toJSON: toJSON, toHTML: toHTML };
});
