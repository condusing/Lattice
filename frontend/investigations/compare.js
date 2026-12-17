'use strict';
/*
 * Lattice investigations: cross-investigation comparison.
 *
 * Separates what two investigations actually share (the same normalized
 * identifier, the same evidence run, the same observed link) from what is
 * only inferred (rule-based possible links, shared clusters through common
 * infrastructure). The result labels every item with its basis.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/correlation/engine.js'), require('../../shared/correlation/rules.js'), require('../../shared/correlation/entities.js'));
  else { var C = root.LatticeCorrelation, ns = root.LatticeInvestigations = root.LatticeInvestigations || {}; ns.compare = factory(C.engine, C.rules, C.entities); }
})(typeof globalThis === 'object' ? globalThis : this, function (Eng, Rules, E) {
  function compare(a, b, rulesConfig) {
    var cfg = Rules.config(rulesConfig);
    var corr = Eng.correlate([a, b], cfg);
    var pair = corr.pairs[0] || { shared: [], commonDomains: [], inferred: [] };
    var sharedEntities = pair.shared.map(function (k) { var e = a.entities[k] || b.entities[k]; return { key: k, type: e.type, value: e.value, basis: 'shared', aSources: (a.entities[k] || {}).sources || [], bSources: (b.entities[k] || {}).sources || [] }; });
    var byType = {};
    sharedEntities.forEach(function (e) { (byType[e.type] = byType[e.type] || []).push(e.value); });
    var sharedRuns = a.evidence.filter(function (x) { return b.evidence.some(function (y) { return y.runId === x.runId || y.digest === x.digest; }); }).map(function (x) { return { runId: x.runId, module: x.module, query: x.query, basis: 'shared' }; });
    var sharedLinks = Object.keys(a.relationships).filter(function (id) { return b.relationships[id] && a.relationships[id].classification !== 'disputed' && b.relationships[id].classification !== 'disputed'; }).map(function (id) {
      var r = a.relationships[id]; return { id: id, source: r.source, target: r.target, type: r.type, aClass: r.classification, bClass: b.relationships[id].classification, basis: 'shared' };
    });
    var providersA = providerSet(a), providersB = providerSet(b);
    var commonProviders = Object.keys(providersA).filter(function (p) { return providersB[p]; }).sort();
    return {
      a: { id: a.id, title: a.title, entities: Object.keys(a.entities).length },
      b: { id: b.id, title: b.title, entities: Object.keys(b.entities).length },
      shared: { entities: sharedEntities, identifiersByType: byType, evidence: sharedRuns, relationships: sharedLinks },
      commonInfrastructure: pair.commonDomains.map(function (d) { return { domain: d, basis: 'shared' }; }),
      inferred: pair.inferred.map(function (x) { return { source: x.source, target: x.target, type: x.type, classification: x.classification, summary: x.summary, basis: 'inferred' }; }),
      relatedClusters: corr.clusters.map(function (c) { return { members: c.members, basis: 'inferred', note: 'Members are connected through relationships in both investigations; a cluster is a structural pattern, not a finding.' }; }),
      commonProviders: commonProviders,
      verdict: sharedEntities.length || sharedRuns.length ? 'Shared evidence found' : (pair.commonDomains.length ? 'Common infrastructure only' : (pair.inferred.length || corr.clusters.length ? 'Only inferred connections' : 'No overlap found in recorded data'))
    };
  }

  function providerSet(inv) {
    var out = {};
    (inv.evidence || []).forEach(function (e) { (e.providers || []).forEach(function (p) { if (p.group === 'data') out[p.name] = true; }); });
    return out;
  }

  /* Rank every other investigation by its overlap with inv. */
  function related(inv, all, rulesConfig) {
    var out = [];
    Object.keys(all || {}).forEach(function (id) {
      if (id === inv.id || !all[id]) return;
      var c = compare(inv, all[id], rulesConfig);
      var score = c.shared.entities.length * 3 + c.shared.evidence.length * 2 + c.commonInfrastructure.length + c.inferred.length * 0.5;
      if (score > 0) out.push({ id: id, title: all[id].title, score: score, shared: c.shared.entities.length, infrastructure: c.commonInfrastructure.length, inferred: c.inferred.length, verdict: c.verdict });
    });
    return out.sort(function (x, y) { return y.score - x.score; });
  }

  return { compare: compare, related: related };
});
