'use strict';
/*
 * Lattice investigations: evidence ingestion.
 *
 * Imports a lookup or Deep Dive result into an investigation in eight steps:
 *  1. identify entities  (the entity graph's own parser: LatticeGraph.fromRun)
 *  2. normalize identifiers (LatticeCorrelation.entities)
 *  3. check for existing entities in the investigation
 *  4. deduplicate (same canonical key = one entity)
 *  5. preserve original source information (providers, module, run)
 *  6. generate only supported relationships (classification from the link;
 *     candidate links stay candidate; correlation rules add syntax facts)
 *  7. attach a sanitized evidence snapshot and timestamps
 *  8. update the investigation graph and timeline
 * Unavailable sources are recorded as unknown, never as negative results.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/correlation/entities.js'), require('../../shared/correlation/graph.js'), require('../../shared/correlation/relationships.js'), require('../../shared/correlation/engine.js'), require('../../shared/correlation/rules.js'), require('../../shared/sanitize.js'), require('./model.js'));
  else { var C = root.LatticeCorrelation, ns = root.LatticeInvestigations = root.LatticeInvestigations || {}; ns.ingest = factory(C.entities, C.graph, C.relationships, C.engine, C.rules, root.LatticeSanitize, ns.model); }
})(typeof globalThis === 'object' ? globalThis : this, function (E, G, R, Eng, Rules, S, M) {
  var root = typeof globalThis === 'object' ? globalThis : {};
  // Values that describe the lookup itself rather than an identifier.
  var NON_ENTITY_TYPES = { run: 1, document: 1, image: 1, phrase: 1, date: 1 };
  var EDGE_KIND = { observed: 'observed', provider: 'provider-reported', candidate: 'candidate' };

  function sourceGroup(s) {
    if (typeof root === 'object' && root && typeof root.LatticeSourceGroup === 'function') return root.LatticeSourceGroup(s);
    var st = String((s && s.status) || '').toLowerCase();
    if (['ok', 'data', 'complete'].indexOf(st) >= 0) return 'data';
    if (['not_found', 'empty'].indexOf(st) >= 0) return 'empty';
    if (['', 'not_checked', 'skipped'].indexOf(st) >= 0) return 'not_checked';
    return 'unavailable';
  }

  function digest(s) {
    var h1 = 0x811c9dc5, h2 = 0x27d4eb2d;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
    return 'fnv-' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  /* Step 7 helper: a bounded, sanitized evidence snapshot of a raw result. */
  function snapshot(raw, knownSecrets) {
    var sources = (raw.data && Array.isArray(raw.data.sources)) ? raw.data.sources : [];
    var coverage = { data: 0, empty: 0, unavailable: 0, not_checked: 0 };
    var providers = sources.slice(0, 300).map(function (s) {
      var g = sourceGroup(s); coverage[g] = (coverage[g] || 0) + 1;
      return { name: M.text(s && s.name || 'source', 120), status: M.text(s && s.status || 'unknown', 40), group: g,
        note: g === 'unavailable' ? 'Unknown: the source did not answer usably. This is not a negative result.' : g === 'not_checked' ? 'Not checked.' : null,
        data: g === 'data' ? S.sanitize(s.data, { knownSecrets: knownSecrets, maxDepth: 5, maxArray: 40, maxString: 600, maxKeys: 60 }) : null };
    });
    var snap = { module: M.text(raw.source || 'lookup', 40), query: M.text(raw.query, 300), status: M.text(raw.status || 'unknown', 40),
      completedAt: raw.completedAt ? M.now(Date.parse(raw.completedAt) || undefined) : null, appVersion: M.text(raw.appVersion || '', 20), coverage: coverage, providers: providers };
    var json = JSON.stringify(snap);
    if (json.length > 120000) { snap.providers = providers.map(function (p) { return { name: p.name, status: p.status, group: p.group, note: p.note, data: p.data ? '[detail not kept: snapshot size limit]' : null }; }); json = JSON.stringify(snap); }
    return { snap: snap, digest: digest(json) };
  }

  function providerNames(edge, node) {
    var out = [];
    (edge && edge.sources || []).forEach(function (s) { if (s) out.push(String(s)); });
    if (node && node.props && node.props.provider) out.push(String(node.props.provider));
    if (node && node.props && node.props.sources) String(node.props.sources).split(/;\s*/).forEach(function (s) { if (s) out.push(s); });
    return out.filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 12);
  }

  /*
   * ingest(inv, raw, opts) -> report
   * opts: {graphLib (LatticeGraph), now, knownSecrets, rules (config overrides)}
   */
  function ingest(inv, raw, opts) {
    opts = opts || {};
    if (!raw || typeof raw !== 'object') throw new Error('Nothing to import');
    var lib = opts.graphLib || (root && root.LatticeGraph);
    if (!lib || typeof lib.fromRun !== 'function') throw new Error('Entity graph library is not loaded');
    var at = M.now(opts.now), runId = M.text(raw.id || ('import-' + at), 120), module = M.text(raw.source || 'lookup', 40);
    var report = { runId: runId, module: module, identified: 0, normalized: 0, existing: 0, created: 0, duplicates: 0, invalid: 0,
      relationshipsAdded: 0, relationshipsUpdated: 0, candidates: 0, ruleRelationships: 0, evidenceId: null, alreadyImported: false, unavailableSources: 0, skipped: [] };
    var g = G.create(inv);

    // Step 7a: evidence snapshot first, so every link can reference it.
    var snap = snapshot(raw, opts.knownSecrets);
    var existingEv = inv.evidence.find(function (e) { return e.runId === runId; });
    var evidence;
    if (existingEv) { evidence = existingEv; report.alreadyImported = true; evidence.digest = snap.digest; evidence.snapshot = snap.snap; evidence.updatedAt = at; }
    else {
      if (inv.evidence.length >= M.LIMITS.evidence) throw new Error('Evidence limit reached for this investigation');
      evidence = { id: M.uid('evd'), runId: runId, module: module, query: snap.snap.query, capturedAt: at, status: snap.snap.status, providers: snap.snap.providers.map(function (p) { return { name: p.name, status: p.status, group: p.group }; }),
        summary: summaryLine(snap.snap), digest: snap.digest, snapshot: snap.snap };
      inv.evidence.push(evidence);
    }
    report.evidenceId = evidence.id;
    report.unavailableSources = snap.snap.coverage.unavailable;

    // Step 1: identify entities with the entity graph's own parser.
    var lg = lib.fromRun(raw);
    var keyOf = Object.create(null), seenInRun = Object.create(null);
    lg.nodes.forEach(function (n) {
      if (NON_ENTITY_TYPES[n.type]) { report.skipped.push(n.type); return; }
      report.identified++;
      // Step 2: normalize.
      var norm = E.normalize(n.type, n.label);
      if (!norm.value) return;
      report.normalized++;
      if (!norm.valid) report.invalid++;
      // Step 4: duplicates within this result collapse onto one key.
      if (seenInRun[norm.key]) { report.duplicates++; keyOf[n.id] = norm.key; return; }
      seenInRun[norm.key] = true;
      // Step 3: existing entity?
      var existed = !!inv.entities[norm.key];
      // Step 5: keep where it came from.
      var srcs = providerNames(null, n);
      var r = g.upsertEntity(n.type, n.label, { source: srcs[0] || module + ' module', investigation: inv.id, at: at,
        props: { firstRun: runId, provider: n.props && n.props.provider, confidence: n.props && n.props.confidence, breachDate: n.props && n.props.breachDate, dataCategories: n.props && n.props.dataCategories, root: n.root ? true : null } });
      if (!r) return;
      srcs.slice(1).forEach(function (s) { g.upsertEntity(n.type, n.label, { source: s, at: at }); });
      if (r.entity.valid === false && norm.valid) r.entity.valid = true;
      keyOf[n.id] = r.entity.key;
      if (existed) report.existing++; else { report.created++; if (report.created <= 25) M.event(inv, 'entity', 'Discovered ' + r.entity.type + ' ' + r.entity.display + ' in ' + module + ' result', { entityKey: r.entity.key, runId: runId, evidenceId: evidence.id }, { actor: 'system', method: 'ingest:' + module }, at); }
    });
    // Step 6: only links the result supports, with their own classification.
    lg.edges.forEach(function (e) {
      var a = keyOf[e.from], b = keyOf[e.to];
      if (!a || !b || a === b) return;
      var cls = EDGE_KIND[e.kind] || 'candidate';
      var provs = e.sources && e.sources.length ? e.sources.slice(0, 6) : [null];
      provs.forEach(function (p) {
        var res = g.addRelationship({ source: a, target: b, type: e.label, classification: cls, provider: p || null, method: p ? null : 'module:' + module, runId: runId, observedAt: at, investigation: inv.id,
          evidence: [{ kind: 'provider-record', summary: (p ? p + ' reported ' : module + ' result shows ') + e.label + ' (' + R.LABELS[cls].toLowerCase() + ')', runId: runId, ref: evidence.id }] });
        if (res.created) { report.relationshipsAdded++; if (res.relationship.classification === 'candidate') report.candidates++; if (report.relationshipsAdded <= 25) M.event(inv, 'relationship', 'Found ' + e.label + ' link (' + R.LABELS[res.relationship.classification] + ')', { relId: res.relationship.id, runId: runId, evidenceId: evidence.id }, { actor: 'system', method: 'ingest:' + module }, at); }
        else report.relationshipsUpdated++;
      });
    });
    // Correlation rules add syntax-level facts (mail domain, URL host) and inferred links.
    var rr = Eng.applyRules(g, Rules.config(opts.rules), { investigation: inv.id, now: at });
    report.ruleRelationships = rr.relationshipsAdded;
    // Step 8: lookup record and timeline.
    if (!inv.lookups.some(function (l) { return l.runId === runId; })) {
      inv.lookups.push({ runId: runId, module: module, query: snap.snap.query, at: snap.snap.completedAt || at, status: snap.snap.status });
      if (inv.lookups.length > M.LIMITS.lookups) inv.lookups.splice(0, inv.lookups.length - M.LIMITS.lookups);
    }
    M.event(inv, 'lookup', (report.alreadyImported ? 'Re-imported ' : 'Imported ') + module + ' lookup "' + snap.snap.query.slice(0, 80) + '"', { runId: runId, evidenceId: evidence.id }, { actor: 'analyst', method: 'add to case' }, at);
    M.event(inv, 'evidence', 'Evidence snapshot: ' + evidence.summary, { evidenceId: evidence.id, runId: runId }, { actor: 'system', method: 'snapshot' }, at);
    if (report.created > 25) M.event(inv, 'entity', (report.created - 25) + ' more entities discovered in this result', { runId: runId, evidenceId: evidence.id }, { actor: 'system', method: 'ingest:' + module }, at);
    if (report.relationshipsAdded > 25) M.event(inv, 'relationship', (report.relationshipsAdded - 25) + ' more links found in this result', { runId: runId, evidenceId: evidence.id }, { actor: 'system', method: 'ingest:' + module }, at);
    if (Object.keys(inv.entities).length > M.LIMITS.entities || Object.keys(inv.relationships).length > M.LIMITS.relationships) throw new Error('This investigation is at its size limit; split it into another case');
    inv.updatedAt = at;
    return report;
  }

  function summaryLine(s) {
    var c = s.coverage;
    return s.module + ' "' + s.query.slice(0, 60) + '" · ' + c.data + ' with data, ' + c.empty + ' empty, ' + c.unavailable + ' unknown (unavailable), ' + c.not_checked + ' not checked';
  }

  return { ingest: ingest, snapshot: snapshot, sourceGroup: sourceGroup, digest: digest };
});
