'use strict';
/*
 * Lattice correlation operations: the message-level API shared by the worker
 * and the main-thread fallback, so both paths return identical results.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./graph.js'), require('./algorithms.js'), require('./engine.js'), require('./rules.js'));
  else { var ns = root.LatticeCorrelation = root.LatticeCorrelation || {}; ns.ops = factory(ns.graph, ns.algorithms, ns.engine, ns.rules); }
})(typeof globalThis === 'object' ? globalThis : this, function (G, A, Eng, Rules) {
  function plainOf(p) {
    var g = G.create(p.data || {});
    return g.toPlain(function (r) { return p.includeDisputed || r.classification !== 'disputed'; });
  }
  var OPS = {
    analyze: function (p) { return Eng.analyze(p.data || {}, p.options || {}); },
    correlate: function (p) { return Eng.correlate(p.investigations || [], Rules.config(p.rules)); },
    shortestPath: function (p) { return A.shortestPath(plainOf(p), p.from, p.to, { maxDepth: p.maxDepth || 8 }); },
    neighborhood: function (p) { return A.neighborhood(plainOf(p), p.key, Math.min(4, Math.max(1, p.hops || 2))); },
    sharedNeighbors: function (p) { return A.sharedNeighbors(plainOf(p), p.a, p.b); },
    duplicates: function (p) { return Eng.duplicateCandidates(p.data || {}); }
  };
  function run(op, payload) {
    if (!Object.prototype.hasOwnProperty.call(OPS, op)) throw new Error('Unknown correlation operation');
    return OPS[op](payload || {});
  }
  return { run: run, OPS: Object.keys(OPS) };
});
