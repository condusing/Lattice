'use strict';
/*
 * Lattice correlation: configurable rules.
 *
 * Each rule looks at entities and relationships already in a graph and
 * proposes relationships with an explicit classification, a collection
 * method ("rule:<id>") and the evidence it used. Rules never confirm an
 * identity; identity-type proposals are inferred or candidate at most.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./entities.js'), require('./relationships.js'));
  else { var ns = root.LatticeCorrelation = root.LatticeCorrelation || {}; ns.rules = factory(ns.entities, ns.relationships); }
})(typeof globalThis === 'object' ? globalThis : this, function (E, R) {
  var DEFAULT_RULES = [
    { id: 'shared-identifier', label: 'Identifier recurs across investigations', enabled: true, classification: 'observed', params: { minInvestigations: 2 } },
    { id: 'email-domain', label: 'Email address belongs to its mail domain', enabled: true, classification: 'observed', params: {} },
    { id: 'url-host', label: 'URL is hosted on its domain', enabled: true, classification: 'observed', params: {} },
    { id: 'gmail-equivalence', label: 'Gmail addresses that differ only by dots or +tags', enabled: true, classification: 'inferred', params: {} },
    { id: 'handle-local-part', label: 'Handle matches an email local part', enabled: true, classification: 'candidate', params: { minLength: 4 } },
    { id: 'shared-infrastructure', label: 'Domains resolving to the same IP address', enabled: true, classification: 'inferred', params: { maxDomainsPerIp: 25 } },
    { id: 'wallet-reuse', label: 'Wallet recurs across investigations', enabled: true, classification: 'observed', params: { minInvestigations: 2 } }
  ];

  function config(overrides) {
    var byId = Object.create(null);
    (overrides || []).forEach(function (o) { if (o && o.id) byId[o.id] = o; });
    return DEFAULT_RULES.map(function (r) {
      var o = byId[r.id] || {}, params = {};
      for (var k in r.params) params[k] = r.params[k];
      for (var p in (o.params || {})) if (Object.prototype.hasOwnProperty.call(r.params, p) && typeof o.params[p] === typeof r.params[p]) params[p] = o.params[p];
      var cls = r.classification;
      // A rule may be made more cautious, never more assertive than its default.
      var order = ['candidate', 'inferred', 'provider-reported', 'observed'];
      if (o.classification && order.indexOf(o.classification) >= 0 && order.indexOf(o.classification) < order.indexOf(cls)) cls = o.classification;
      return { id: r.id, label: r.label, enabled: o.enabled === undefined ? r.enabled : !!o.enabled, classification: cls, params: params };
    });
  }

  function enabledMap(cfg) { var m = Object.create(null); cfg.forEach(function (r) { if (r.enabled) m[r.id] = r; }); return m; }

  /*
   * Within one graph: returns relationship inputs (R.create shape) and any
   * entities that must exist first ({type, value}).
   */
  function runOnGraph(graph, cfgList, ctx) {
    ctx = ctx || {};
    var on = enabledMap(cfgList || config());
    var ents = graph.entities, out = [], needs = [];
    var at = ctx.now || R.isoTime();
    function propose(rule, source, target, type, summary, extraEvidence) {
      out.push({ source: source, target: target, type: type, classification: rule.classification, method: 'rule:' + rule.id, observedAt: at,
        investigation: ctx.investigation || null, evidence: [{ kind: 'rule', summary: summary }].concat(extraEvidence || []) });
    }
    var keys = Object.keys(ents);
    var byType = Object.create(null);
    keys.forEach(function (k) { var e = ents[k]; (byType[e.type] = byType[e.type] || []).push(e); });

    if (on['email-domain']) (byType.email || []).forEach(function (e) {
      var d = E.emailDomain(e.value); if (!d) return;
      var n = E.normalize('domain', d); if (!n.valid) return;
      needs.push({ type: 'domain', value: d, source: 'address syntax' });
      propose(on['email-domain'], e.key, n.key, 'mail domain', e.value + ' uses the mail domain ' + n.value);
    });
    if (on['url-host']) (byType.url || []).forEach(function (e) {
      var h = E.urlHost(e.value); if (!h) return;
      var n = E.normalize('domain', h); if (!n.valid) return;
      needs.push({ type: 'domain', value: h, source: 'URL parse' });
      propose(on['url-host'], e.key, n.key, 'hosted on', e.value + ' is served from ' + n.value);
    });
    if (on['gmail-equivalence']) {
      var boxes = Object.create(null);
      (byType.email || []).forEach(function (e) { var m = E.providerMailbox(e.value); if (m) (boxes[m] = boxes[m] || []).push(e); });
      Object.keys(boxes).forEach(function (m) {
        var list = boxes[m]; if (list.length < 2) return;
        for (var i = 1; i < list.length; i++) propose(on['gmail-equivalence'], list[0].key, list[i].key, 'possible same mailbox', list[0].value + ' and ' + list[i].value + ' differ only by dots or a +tag; Gmail delivers both to ' + m + '. The mailbox owner is not established.');
      });
    }
    if (on['handle-local-part']) {
      var min = on['handle-local-part'].params.minLength, locals = Object.create(null);
      (byType.email || []).forEach(function (e) { var lp = e.value.split('@')[0].split('+')[0]; if (lp.length >= min) (locals[lp] = locals[lp] || []).push(e); });
      (byType.alias || []).forEach(function (a) {
        (locals[a.value] || []).forEach(function (e) { propose(on['handle-local-part'], a.key, e.key, 'handle matches local part', 'The handle ' + a.value + ' equals the local part of ' + e.value + '. A shared string, not proof of a shared owner.'); });
      });
    }
    if (on['shared-infrastructure']) {
      var byIp = Object.create(null);
      Object.keys(graph.relationships).forEach(function (id) {
        var r = graph.relationships[id];
        if (r.classification === 'disputed' || !/resolves to|a record|aaaa record|hosted at/i.test(r.type)) return;
        var a = ents[r.source], b = ents[r.target]; if (!a || !b) return;
        var dom = a.type === 'domain' ? a : b.type === 'domain' ? b : null, ip = a.type === 'ip' ? a : b.type === 'ip' ? b : null;
        if (!dom || !ip) return;
        // CDN, shared-hosting and private addresses front unrelated sites.
        if (E.isCommonIp && E.isCommonIp(ip.value)) return;
        (byIp[ip.key] = byIp[ip.key] || { ip: ip, doms: [], rels: [] });
        if (byIp[ip.key].doms.indexOf(dom) < 0) { byIp[ip.key].doms.push(dom); byIp[ip.key].rels.push(r); }
      });
      Object.keys(byIp).forEach(function (k) {
        var g = byIp[k]; if (g.doms.length < 2 || g.doms.length > on['shared-infrastructure'].params.maxDomainsPerIp) return;
        for (var i = 1; i < g.doms.length; i++) propose(on['shared-infrastructure'], g.doms[0].key, g.doms[i].key, 'shares infrastructure',
          g.doms[0].value + ' and ' + g.doms[i].value + ' both resolve to ' + g.ip.value + '. Shared hosting is common; this does not show common control.',
          [{ kind: 'rule', summary: 'Resolution records: ' + g.rels[0].id + ', ' + g.rels[i].id }]);
      });
    }
    return { relationships: out, entities: needs };
  }

  /*
   * Across investigations: identifiers (and wallets) present in two or more.
   * investigations: [{id, title, entities}]. Returns [{key, type, value, investigations:[id]}].
   */
  function recurring(investigations, cfgList) {
    var on = enabledMap(cfgList || config());
    if (!on['shared-identifier'] && !on['wallet-reuse']) return [];
    var seen = Object.create(null);
    (investigations || []).forEach(function (inv) {
      Object.keys(inv.entities || {}).forEach(function (k) {
        var e = inv.entities[k]; if (!E.isCorrelatable(e.type)) return;
        // Common infrastructure (free/disposable mail, big platforms, CDN and
        // private IPs) recurs across unrelated cases: not shared evidence.
        if (E.isCommonInfrastructure && E.isCommonInfrastructure(e.type, e.value)) return;
        if (e.type === 'wallet' ? !on['wallet-reuse'] : !on['shared-identifier']) return;
        var s = seen[k] || (seen[k] = { key: k, type: e.type, value: e.value, investigations: [] });
        if (s.investigations.indexOf(inv.id) < 0) s.investigations.push(inv.id);
      });
    });
    return Object.keys(seen).map(function (k) { return seen[k]; }).filter(function (s) {
      var rule = s.type === 'wallet' ? on['wallet-reuse'] : on['shared-identifier'];
      return s.investigations.length >= rule.params.minInvestigations;
    }).sort(function (a, b) { return b.investigations.length - a.investigations.length || (a.key < b.key ? -1 : 1); });
  }

  return { DEFAULT_RULES: DEFAULT_RULES, config: config, runOnGraph: runOnGraph, recurring: recurring };
});
