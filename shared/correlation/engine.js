'use strict';
/*
 * Lattice correlation engine: the facade the investigation workspace, the
 * worker and the tests use. It applies rules to a graph, finds identifiers
 * that recur across investigations, links investigations through what they
 * actually share (and, separately, through inferred links), and summarises
 * graph structure (components, centrality, clusters).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./entities.js'), require('./relationships.js'), require('./graph.js'), require('./algorithms.js'), require('./rules.js'));
  else { var ns = root.LatticeCorrelation = root.LatticeCorrelation || {}; ns.engine = factory(ns.entities, ns.relationships, ns.graph, ns.algorithms, ns.rules); }
})(typeof globalThis === 'object' ? globalThis : this, function (E, R, G, A, Rules) {
  /* Apply rules to a Graph in place. Returns {entitiesAdded, relationshipsAdded, relationshipsUpdated}. */
  function applyRules(graph, cfg, ctx) {
    var res = Rules.runOnGraph(graph, cfg, ctx), added = 0, relAdded = 0, relUpdated = 0;
    res.entities.forEach(function (n) { var r = graph.upsertEntity(n.type, n.value, { source: n.source, investigation: ctx && ctx.investigation, at: ctx && ctx.now }); if (r && r.created) added++; });
    res.relationships.forEach(function (input) {
      if (!graph.entities[input.source] || !graph.entities[input.target] || input.source === input.target) return;
      var r = graph.addRelationship(input); if (r.created) relAdded++; else relUpdated++;
    });
    return { entitiesAdded: added, relationshipsAdded: relAdded, relationshipsUpdated: relUpdated };
  }

  function infraDomains(inv) {
    var out = Object.create(null);
    Object.keys(inv.entities || {}).forEach(function (k) {
      var e = inv.entities[k];
      if (e.type === 'domain') out['domain:' + e.value] = e.value;
      else if (e.type === 'email') { var d = E.emailDomain(e.value); if (d) out['domain:' + d] = d; }
      else if (e.type === 'url') { var h = E.urlHost(e.value); if (h) out['domain:' + h.replace(/^www\./, '')] = h.replace(/^www\./, ''); }
    });
    return out;
  }

  // Common mail and hosting domains are infrastructure, not a meaningful overlap.
  var COMMON_DOMAINS = { 'gmail.com': 1, 'googlemail.com': 1, 'outlook.com': 1, 'hotmail.com': 1, 'yahoo.com': 1, 'icloud.com': 1, 'proton.me': 1, 'protonmail.com': 1, 'aol.com': 1, 'live.com': 1, 'github.com': 1, 'gmx.com': 1, 'mail.com': 1 };

  /*
   * correlate(investigations, cfg) where investigations = [{id, title, entities, relationships}]
   * -> {recurring, pairs, clusters, stats}
   * pairs[i] = {a, b, shared:[key] (actual shared identifiers), commonDomains:[domain], inferred:[{a,b,type,classification}], strength}
   */
  function correlate(investigations, cfg) {
    cfg = cfg || Rules.config();
    var invs = (investigations || []).filter(function (i) { return i && i.id; });
    var recurring = Rules.recurring(invs, cfg);
    var pairs = [];
    var domainsBy = invs.map(infraDomains);
    for (var i = 0; i < invs.length; i++) for (var j = i + 1; j < invs.length; j++) {
      var a = invs[i], b = invs[j];
      var shared = recurring.filter(function (r) { return r.investigations.indexOf(a.id) >= 0 && r.investigations.indexOf(b.id) >= 0; }).map(function (r) { return r.key; });
      var common = Object.keys(domainsBy[i]).filter(function (k) { return domainsBy[j][k] && !COMMON_DOMAINS[domainsBy[i][k]] && !(E.isCommonDomain && E.isCommonDomain(domainsBy[i][k])); }).map(function (k) { return domainsBy[i][k]; });
      var inferred = inferredBetween(a, b, cfg);
      if (!shared.length && !common.length && !inferred.length) continue;
      pairs.push({ a: a.id, b: b.id, shared: shared, commonDomains: common.sort(), inferred: inferred, strength: shared.length * 3 + common.length + inferred.length * 0.5 });
    }
    pairs.sort(function (x, y) { return y.strength - x.strength; });
    // Clusters over the union graph; keep those that span investigations.
    var union = G.create({ entities: {}, relationships: {} });
    invs.forEach(function (inv) {
      Object.keys(inv.entities || {}).forEach(function (k) { var e = inv.entities[k]; if (!union.entities[k]) union.entities[k] = { key: k, type: e.type, value: e.value, investigations: [] }; if (union.entities[k].investigations.indexOf(inv.id) < 0) union.entities[k].investigations.push(inv.id); });
      Object.keys(inv.relationships || {}).forEach(function (id) { var r = inv.relationships[id]; if (r.classification !== 'disputed' && union.entities[r.source] && union.entities[r.target]) union.relationships[id] = r; });
    });
    var plain = union.toPlain();
    var cl = A.clusters(plain, { minSize: 3 }).map(function (members) {
      var span = Object.create(null); members.forEach(function (k) { union.entities[k].investigations.forEach(function (id) { span[id] = true; }); });
      return { members: members, investigations: Object.keys(span) };
    }).filter(function (c) { return c.investigations.length > 1; });
    return { recurring: recurring, pairs: pairs, clusters: cl, stats: { investigations: invs.length, entities: plain.nodes.length, relationships: plain.edges.length } };
  }

  /* Rule-derived links between an entity of a and an entity of b (inferred or candidate only). */
  function inferredBetween(a, b, cfg) {
    var g = G.create({ entities: {}, relationships: {} }), origin = Object.create(null);
    [a, b].forEach(function (inv) { Object.keys(inv.entities || {}).forEach(function (k) { var e = inv.entities[k]; if (e.type === 'email' || e.type === 'alias') { g.entities[k] = { key: k, type: e.type, value: e.value }; origin[k] = (origin[k] || '') + inv.id + ' '; } }); });
    var proposals = Rules.runOnGraph(g, cfg.filter(function (r) { return r.id === 'gmail-equivalence' || r.id === 'handle-local-part'; }), {}).relationships;
    return proposals.filter(function (p) {
      var oa = origin[p.source] || '', ob = origin[p.target] || '';
      return (oa.indexOf(a.id + ' ') >= 0 && ob.indexOf(b.id + ' ') >= 0) || (oa.indexOf(b.id + ' ') >= 0 && ob.indexOf(a.id + ' ') >= 0);
    }).map(function (p) { return { source: p.source, target: p.target, type: p.type, classification: p.classification, summary: p.evidence[0].summary }; });
  }

  /* Structural summary of one graph's data ({entities, relationships}). */
  function analyze(data, opts) {
    opts = opts || {};
    var g = G.create(data);
    var plain = g.toPlain(function (r) { return r.classification !== 'disputed' || opts.includeDisputed; });
    var comps = A.connectedComponents(plain);
    var deg = A.degreeCentrality(plain);
    var bc = plain.nodes.length <= (opts.maxBetweennessNodes || 5000) ? A.betweennessCentrality(plain, { sampleAbove: opts.sampleAbove }) : null;
    var top = plain.nodes.map(function (k) { return { key: k, degree: deg[k].degree, betweenness: bc ? bc.scores[k].normalized : null }; })
      .sort(function (x, y) { return (y.betweenness || 0) - (x.betweenness || 0) || y.degree - x.degree || (x.key < y.key ? -1 : 1); }).slice(0, opts.top || 15);
    return { components: comps, componentCount: comps.length, largestComponent: comps[0] ? comps[0].length : 0, top: top,
      betweennessSampled: bc ? bc.sampled : null, clusters: A.clusters(plain, { minSize: 3 }), nodes: plain.nodes.length, edges: plain.edges.length };
  }

  /* Duplicate candidates the analyst may merge (never merged automatically). */
  function duplicateCandidates(data) {
    var ents = data.entities || {}, groups = Object.create(null);
    Object.keys(ents).forEach(function (k) {
      var e = ents[k], sig = null;
      if (e.type === 'email') { var m = E.providerMailbox(e.value); if (m) sig = 'email:' + m; }
      else if (e.type === 'alias') sig = 'alias:' + e.value.replace(/[._-]/g, '');
      else if (e.type === 'person' || e.type === 'organization') sig = e.type + ':' + e.value.toLowerCase().replace(/[^a-z0-9]/g, '');
      else if (e.type === 'url') sig = 'url:' + e.value.replace(/^http:/, 'https:').replace(/\/$/, '').replace('://www.', '://');
      if (sig) (groups[sig] = groups[sig] || []).push(k);
    });
    return Object.keys(groups).filter(function (s) { return groups[s].length > 1; }).map(function (s) {
      return { signature: s, keys: groups[s].sort(), reason: s.indexOf('email:') === 0 ? 'Same Gmail mailbox after removing dots and +tags' : s.indexOf('alias:') === 0 ? 'Same handle apart from separators' : s.indexOf('url:') === 0 ? 'Same page apart from scheme, www or trailing slash' : 'Same name apart from punctuation and case' };
    });
  }

  return { applyRules: applyRules, correlate: correlate, analyze: analyze, duplicateCandidates: duplicateCandidates, COMMON_DOMAINS: COMMON_DOMAINS };
});
