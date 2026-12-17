'use strict';
/*
 * Lattice correlation: graph algorithms.
 *
 * Inputs are plain {nodes: [key], edges: [{id, source, target, classification}]}
 * (Graph.toPlain()). Edges are traversed in both directions. Everything is
 * iterative and linear or near-linear except betweenness, which samples
 * source nodes on large graphs and says so in its result.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.LatticeCorrelation = root.LatticeCorrelation || {}).algorithms = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  function adjacency(g, filter) {
    var adj = new Map();
    g.nodes.forEach(function (n) { adj.set(n, []); });
    g.edges.forEach(function (e) {
      if (filter && !filter(e)) return;
      if (!adj.has(e.source)) adj.set(e.source, []);
      if (!adj.has(e.target)) adj.set(e.target, []);
      adj.get(e.source).push({ n: e.target, e: e.id });
      adj.get(e.target).push({ n: e.source, e: e.id });
    });
    return adj;
  }

  function connectedComponents(g, filter) {
    var adj = adjacency(g, filter), seen = new Set(), comps = [];
    adj.forEach(function (_, start) {
      if (seen.has(start)) return;
      var comp = [], stack = [start]; seen.add(start);
      while (stack.length) { var cur = stack.pop(); comp.push(cur); adj.get(cur).forEach(function (x) { if (!seen.has(x.n)) { seen.add(x.n); stack.push(x.n); } }); }
      comps.push(comp.sort());
    });
    return comps.sort(function (a, b) { return b.length - a.length || (a[0] < b[0] ? -1 : 1); });
  }

  /* BFS shortest path (fewest hops). Returns {nodes:[...], edges:[...]} or null. */
  function shortestPath(g, from, to, opts) {
    opts = opts || {};
    var adj = opts.adj || adjacency(g, opts.filter), maxDepth = opts.maxDepth || Infinity;
    if (!adj.has(from) || !adj.has(to)) return null;
    if (from === to) return { nodes: [from], edges: [] };
    var prev = new Map([[from, null]]), depth = new Map([[from, 0]]), queue = [from], head = 0;
    while (head < queue.length) {
      var cur = queue[head++];
      if (depth.get(cur) >= maxDepth) continue;
      var list = adj.get(cur);
      for (var i = 0; i < list.length; i++) {
        var x = list[i];
        if (prev.has(x.n)) continue;
        prev.set(x.n, { n: cur, e: x.e }); depth.set(x.n, depth.get(cur) + 1);
        if (x.n === to) {
          var nodes = [to], edges = [], step = prev.get(to);
          while (step) { edges.unshift(step.e); nodes.unshift(step.n); step = prev.get(step.n); }
          return { nodes: nodes, edges: edges };
        }
        queue.push(x.n);
      }
    }
    return null;
  }

  /* Multi-hop neighbourhood: every node within k hops with its distance. */
  function neighborhood(g, start, k, filter) {
    var adj = adjacency(g, filter), dist = new Map([[start, 0]]), queue = [start], head = 0, edges = new Set();
    if (!adj.has(start)) return { nodes: [], edges: [] };
    while (head < queue.length) {
      var cur = queue[head++], d = dist.get(cur);
      if (d >= k) continue;
      adj.get(cur).forEach(function (x) { edges.add(x.e); if (!dist.has(x.n)) { dist.set(x.n, d + 1); queue.push(x.n); } });
    }
    var nodes = []; dist.forEach(function (v, key) { nodes.push({ key: key, distance: v }); });
    return { nodes: nodes.sort(function (a, b) { return a.distance - b.distance || (a.key < b.key ? -1 : 1); }), edges: Array.from(edges) };
  }

  function sharedNeighbors(g, a, b, filter) {
    var adj = adjacency(g, filter);
    if (!adj.has(a) || !adj.has(b)) return [];
    var na = new Set(adj.get(a).map(function (x) { return x.n; }));
    var out = new Set();
    adj.get(b).forEach(function (x) { if (na.has(x.n) && x.n !== a && x.n !== b) out.add(x.n); });
    return Array.from(out).sort();
  }

  function degreeCentrality(g, filter) {
    var adj = adjacency(g, filter), n = adj.size, out = {};
    adj.forEach(function (list, key) {
      var uniq = new Set(list.map(function (x) { return x.n; })).size;
      out[key] = { degree: uniq, normalized: n > 1 ? Math.round(uniq / (n - 1) * 1000) / 1000 : 0 };
    });
    return out;
  }

  /*
   * Brandes betweenness on the unweighted, undirected graph. Above
   * opts.sampleAbove nodes (default 600) it uses opts.samples evenly spaced
   * pivots (default 200) and scales the result; {sampled:true} says so.
   */
  function betweennessCentrality(g, opts) {
    opts = opts || {};
    var adj = adjacency(g, opts.filter), keys = Array.from(adj.keys()), n = keys.length;
    var idx = new Map(); keys.forEach(function (k, i) { idx.set(k, i); });
    var nb = keys.map(function (k) { var s = new Set(); adj.get(k).forEach(function (x) { s.add(idx.get(x.n)); }); return Array.from(s); });
    var cb = new Float64Array(n);
    var sampleAbove = opts.sampleAbove || 600, samples = Math.min(n, opts.samples || 200);
    var pivots = [];
    if (n > sampleAbove) { var stepSize = n / samples; for (var p = 0; p < samples; p++) pivots.push(Math.floor(p * stepSize)); }
    else for (var q = 0; q < n; q++) pivots.push(q);
    var sigma = new Float64Array(n), dist = new Int32Array(n), delta = new Float64Array(n), stack = new Int32Array(n), queue = new Int32Array(n);
    var preds = nb.map(function () { return []; });
    pivots.forEach(function (s) {
      for (var i = 0; i < n; i++) { sigma[i] = 0; dist[i] = -1; delta[i] = 0; preds[i].length = 0; }
      sigma[s] = 1; dist[s] = 0;
      var qh = 0, qt = 0, sp = 0; queue[qt++] = s;
      while (qh < qt) {
        var v = queue[qh++]; stack[sp++] = v;
        var list = nb[v];
        for (var j = 0; j < list.length; j++) {
          var w = list[j];
          if (dist[w] < 0) { dist[w] = dist[v] + 1; queue[qt++] = w; }
          if (dist[w] === dist[v] + 1) { sigma[w] += sigma[v]; preds[w].push(v); }
        }
      }
      while (sp > 0) {
        var x = stack[--sp];
        var pl = preds[x];
        for (var k = 0; k < pl.length; k++) { var vv = pl[k]; delta[vv] += sigma[vv] / sigma[x] * (1 + delta[x]); }
        if (x !== s) cb[x] += delta[x];
      }
    });
    var scale = (n > sampleAbove ? n / pivots.length : 1) / 2; // undirected: each pair counted twice
    var norm = n > 2 ? 2 / ((n - 1) * (n - 2)) : 0;
    var out = {};
    keys.forEach(function (k, i) { var raw = cb[i] * scale; out[k] = { betweenness: Math.round(raw * 1000) / 1000, normalized: Math.round(raw * norm * 10000) / 10000 }; });
    return { scores: out, sampled: n > sampleAbove, pivots: pivots.length, nodes: n };
  }

  /*
   * Relationship clusters: deterministic, edge-weighted label propagation.
   * An edge weighs 1 + the number of neighbours its endpoints share, so links
   * inside a dense group outvote a lone bridge between groups. Nodes are
   * visited in sorted order and ties go to the smallest label, so the same
   * graph always gives the same clusters. Returns clusters of size >= minSize.
   */
  function clusters(g, opts) {
    opts = opts || {};
    var adj = adjacency(g, opts.filter), keys = Array.from(adj.keys()).sort(), label = new Map(), sets = new Map();
    keys.forEach(function (k) { label.set(k, k); var s = new Set(); adj.get(k).forEach(function (x) { if (x.n !== k) s.add(x.n); }); sets.set(k, s); });
    var weight = new Map();
    function w(a, b) {
      var id = a < b ? a + '\u0000' + b : b + '\u0000' + a;
      if (weight.has(id)) return weight.get(id);
      var sa = sets.get(a), sb = sets.get(b), common = 0;
      if (sa.size <= 500 && sb.size <= 500) { var small = sa.size < sb.size ? sa : sb, big = small === sa ? sb : sa; small.forEach(function (n) { if (big.has(n)) common++; }); }
      weight.set(id, 1 + common); return 1 + common;
    }
    var maxIter = opts.maxIterations || 30;
    for (var it = 0; it < maxIter; it++) {
      var changed = false;
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], nbrs = sets.get(k);
        if (!nbrs.size) continue;
        var votes = new Map();
        nbrs.forEach(function (n) { var l = label.get(n); votes.set(l, (votes.get(l) || 0) + w(k, n)); });
        var best = null, bestV = -1;
        votes.forEach(function (v, l) { if (v > bestV || (v === bestV && l < best)) { best = l; bestV = v; } });
        if (best !== label.get(k)) { label.set(k, best); changed = true; }
      }
      if (!changed) break;
    }
    var groups = new Map();
    label.forEach(function (l, k) { if (!groups.has(l)) groups.set(l, []); groups.get(l).push(k); });
    var min = opts.minSize || 2, out = [];
    groups.forEach(function (members) { if (members.length >= min) out.push(members.sort()); });
    return out.sort(function (a, b) { return b.length - a.length || (a[0] < b[0] ? -1 : 1); });
  }

  return { adjacency: adjacency, connectedComponents: connectedComponents, shortestPath: shortestPath, neighborhood: neighborhood,
    sharedNeighbors: sharedNeighbors, degreeCentrality: degreeCentrality, betweennessCentrality: betweennessCentrality, clusters: clusters };
});
