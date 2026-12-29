/* Lattice entity graph.
 *
 * A typed entity/link model in the style of link-analysis tools such as
 * Maltego: every node is an entity with a type (Email Address, Alias, Domain,
 * IP Address, Breach, ...), every edge is a labelled link that records where
 * it came from, and each entity type carries "transforms" (pivots into the
 * matching Lattice lookup module). The same model and renderer are used by
 * Deep Dive, per-result entity maps, Cases and Analytics.
 *
 * Nothing here performs a lookup by itself. Building a graph only reorganizes
 * data a run already returned; transforms hand a value to the Workbench form
 * and the user still starts the lookup. Breach entities carry exposure
 * metadata only (name, date, data categories) — never credential contents.
 *
 * Exposes window.LatticeGraph. No dependencies; DOM is built with
 * createElement/createElementNS and textContent only.
 */
(function () {
  'use strict';
  var SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------------- Entity types ---------------- */
  // category drives shape and colour; glyph is a short monogram drawn inside
  // the node (no emoji, so it renders the same everywhere).
  var TYPES = {
    person:       { label: 'Person',          glyph: 'Pe', category: 'identity' },
    alias:        { label: 'Alias',           glyph: '@',  category: 'identity' },
    email:        { label: 'Email Address',   glyph: 'Em', category: 'contact' },
    phone:        { label: 'Phone Number',    glyph: 'Ph', category: 'contact' },
    location:     { label: 'Location',        glyph: 'Lo', category: 'contact' },
    organization: { label: 'Organization',    glyph: 'Or', category: 'identity' },
    domain:       { label: 'Domain',          glyph: 'Dn', category: 'infra' },
    url:          { label: 'URL',             glyph: 'Ur', category: 'infra' },
    ip:           { label: 'IP Address',      glyph: 'IP', category: 'infra' },
    mac:          { label: 'MAC Address',     glyph: 'Mc', category: 'infra' },
    wallet:       { label: 'Crypto Wallet',   glyph: 'Wa', category: 'financial' },
    iban:         { label: 'Bank Account',    glyph: 'Ib', category: 'financial' },
    hash:         { label: 'Hash',            glyph: '#',  category: 'artifact' },
    uuid:         { label: 'Identifier',      glyph: 'Id', category: 'artifact' },
    image:        { label: 'Image',           glyph: 'Im', category: 'artifact' },
    document:     { label: 'Document',        glyph: 'Dc', category: 'artifact' },
    breach:       { label: 'Breach',          glyph: 'Br', category: 'exposure' },
    run:          { label: 'Lookup Run',      glyph: 'Rn', category: 'run' },
    asn:          { label: 'AS Number',       glyph: 'AS', category: 'infra' },
    chain:        { label: 'Blockchain',      glyph: 'Ch', category: 'financial' },
    ens:          { label: 'ENS Name',        glyph: 'En', category: 'identity' },
    device:       { label: 'Device',          glyph: 'Dv', category: 'artifact' },
    software:     { label: 'Software',        glyph: 'Sw', category: 'artifact' },
    date:         { label: 'Date',            glyph: 'Dt', category: 'artifact' },
    platform:     { label: 'Platform',        glyph: 'Pf', category: 'identity' },
    phrase:       { label: 'Phrase',          glyph: 'Tx', category: 'artifact' }
  };
  var CATEGORIES = {
    identity:  { label: 'Identity',       shape: 'circle' },
    contact:   { label: 'Contact',        shape: 'round' },
    infra:     { label: 'Infrastructure', shape: 'hex' },
    financial: { label: 'Financial',      shape: 'diamond' },
    artifact:  { label: 'Artifact',       shape: 'square' },
    exposure:  { label: 'Exposure',       shape: 'octagon' },
    run:       { label: 'Run',            shape: 'pill' }
  };

  // Transforms: the lookup module a value of this type can be loaded into.
  var TRANSFORMS = {
    email:  [['email', 'To Email lookup'], ['deep', 'To Deep Dive']],
    alias:  [['username', 'To Username lookup'], ['deep', 'To Deep Dive']],
    person: [['deep', 'To Deep Dive (name)']],
    phone:  [['phone', 'To Phone lookup'], ['deep', 'To Deep Dive']],
    domain: [['ip', 'To IP / Domain lookup'], ['deep', 'To Deep Dive']],
    url:    [['ip', 'To IP / Domain lookup (host)']],
    ip:     [['ip', 'To IP / Domain lookup'], ['deep', 'To Deep Dive']],
    wallet: [['crypto', 'To Crypto lookup'], ['deep', 'To Deep Dive']],
    location: [['deep', 'To Deep Dive (address)']],
    ens:    [['deep', 'To Deep Dive']]
  };

  // Map from the different kind vocabularies used across Lattice.
  var KIND_MAP = {
    emails: 'email', email: 'email',
    phones: 'phone', phone: 'phone',
    handles: 'alias', handle: 'alias', username: 'alias', alias: 'alias',
    domains: 'domain', domain: 'domain',
    urls: 'url', url: 'url',
    ipv4: 'ip', ipv6: 'ip', ip: 'ip',
    bitcoin: 'wallet', ethereum: 'wallet', litecoin: 'wallet', dogecoin: 'wallet', crypto: 'wallet', wallet: 'wallet',
    monero: 'wallet', nano: 'wallet', solana: 'wallet', tron: 'wallet', ripple: 'wallet', chain: 'chain', ens: 'ens',
    device: 'device', software: 'software', dates: 'date', date: 'date', platforms: 'platform', platform: 'platform',
    md5: 'hash', sha1: 'hash', sha256: 'hash', hash: 'hash',
    uuids: 'uuid', uuid: 'uuid', macs: 'mac', mac: 'mac', ibans: 'iban', iban: 'iban',
    coordinates: 'location', address: 'location', location: 'location',
    name: 'person', person: 'person', organization: 'organization',
    image: 'image', text: 'document', document: 'document', breach: 'breach', run: 'run',
    base64: 'phrase', phrase: 'phrase', asn: 'asn'
  };
  var MODULE_ROOT_TYPE = { username: 'alias', email: 'email', phone: 'phone', crypto: 'wallet', image: 'image', text: 'document', deep: 'document' };

  function typeFor(kind) { return KIND_MAP[String(kind || '').toLowerCase()] || (TYPES[kind] ? kind : 'phrase'); }
  function typeMeta(t) { return TYPES[t] || TYPES.phrase; }
  function transformsFor(t) { return (TRANSFORMS[t] || []).slice(); }

  function norm(type, value) {
    var v = String(value == null ? '' : value).trim();
    if (type === 'email' || type === 'domain' || type === 'alias' || type === 'url' || type === 'mac' || type === 'hash') v = v.toLowerCase();
    if (type === 'domain') v = v.replace(/^www\./, '').replace(/\.$/, '');
    if (type === 'alias') v = v.replace(/^@/, '');
    if (type === 'phone') v = v.replace(/[^\d+]/g, '');
    return v;
  }
  function moduleRootType(moduleId, query) {
    if (moduleId === 'ip') return /^[\d.]+$|:/.test(String(query || '')) ? 'ip' : 'domain';
    return MODULE_ROOT_TYPE[moduleId] || 'phrase';
  }

  /* ---------------- Model ---------------- */
  function create(meta) { return { nodes: [], edges: [], meta: meta || {}, _n: Object.create(null), _e: Object.create(null) }; }

  function addNode(g, type, value, props) {
    type = TYPES[type] ? type : typeFor(type);
    var label = String(value == null ? '' : value).trim();
    if (!label) return null;
    var key = type + ':' + norm(type, label);
    var n = g._n[key];
    if (n) {
      if (props) for (var k in props) if (props[k] != null && n.props[k] == null) n.props[k] = props[k];
      if (props && props.root) n.root = true;
      return n;
    }
    n = { id: 'g' + (g.nodes.length + 1), key: key, type: type, label: label.slice(0, 400), props: {}, root: !!(props && props.root) };
    if (props) for (var p in props) if (p !== 'root' && props[p] != null) n.props[p] = props[p];
    g._n[key] = n; g.nodes.push(n);
    return n;
  }

  function addEdge(g, from, to, label, props) {
    if (!from || !to || from === to) return null;
    var a = from.id || from, b = to.id || to, l = String(label || 'linked');
    var key = a + '|' + b + '|' + l;
    var e = g._e[key];
    if (e) { e.weight += 1; if (props && props.source && e.sources.indexOf(props.source) < 0 && e.sources.length < 12) e.sources.push(props.source); return e; }
    e = { id: 'l' + (g.edges.length + 1), from: a, to: b, label: l, kind: (props && props.kind) || 'observed', weight: 1, sources: props && props.source ? [String(props.source)] : [], props: {} };
    if (props) for (var p in props) if (p !== 'source' && p !== 'kind' && props[p] != null) e.props[p] = props[p];
    g._e[key] = e; g.edges.push(e);
    return e;
  }

  function nodeById(g, id) { for (var i = 0; i < g.nodes.length; i++) if (g.nodes[i].id === id) return g.nodes[i]; return null; }

  function degrees(g) {
    var d = Object.create(null);
    g.nodes.forEach(function (n) { d[n.id] = 0; });
    g.edges.forEach(function (e) { d[e.from] = (d[e.from] || 0) + 1; d[e.to] = (d[e.to] || 0) + 1; });
    return d;
  }

  function stats(g) {
    var byType = Object.create(null), d = degrees(g), top = null;
    g.nodes.forEach(function (n) { byType[n.type] = (byType[n.type] || 0) + 1; if (!top || d[n.id] > d[top.id]) top = n; });
    return { nodes: g.nodes.length, links: g.edges.length, byType: byType, mostConnected: top ? { label: top.label, type: top.type, degree: d[top.id] } : null };
  }

  /* Keep the most connected nodes (roots always kept) when a graph is big. */
  function limit(g, max) {
    if (g.nodes.length <= max) return { graph: g, dropped: 0 };
    var d = degrees(g);
    var keep = g.nodes.slice().sort(function (a, b) { return (b.root - a.root) || (d[b.id] - d[a.id]); }).slice(0, max);
    var ids = Object.create(null); keep.forEach(function (n) { ids[n.id] = true; });
    var out = create(g.meta);
    out.nodes = g.nodes.filter(function (n) { return ids[n.id]; });
    out.edges = g.edges.filter(function (e) { return ids[e.from] && ids[e.to]; });
    out.nodes.forEach(function (n) { out._n[n.key] = n; });
    return { graph: out, dropped: g.nodes.length - out.nodes.length };
  }

  // Independent-source score of a link (shared/source-families.js): distinct
  // source families among its sources. Descriptive; never changes the kind.
  // A link that ends on a URL names the site, so catalog, Holehe and Digital
  // Footprint sources narrow to that site's family (a catalog probe of
  // github.com and the GitHub API are one family).
  function independence(e, g) {
    var SF = (typeof window !== 'undefined' && window.LatticeSourceFamilies) || null;
    if (!SF || !e) return null;
    var url = null, ix = urlIndex(g), al = ix ? ix.alias : null;
    if (ix) url = ix.url[e.to] || ix.url[e.from] || null;
    var sc = SF.score((e.sources || []).map(function (s) { return url ? { name: s, url: url } : s; }));
    // Username-only link (a handle to a profile URL or another handle):
    // weigh by handle rarity (shared/username-rarity.js). Descriptive; the
    // kind never changes and an unknown rarity weighs 1.
    var UR = typeof window !== 'undefined' ? window.LatticeUsernameRarity : null, h = null;
    if (UR && al) {
      if (al[e.from] != null && (url || al[e.to] != null)) h = al[e.from];
      else if (al[e.to] != null && url) h = al[e.to];
    }
    return h != null ? UR.weigh(sc, UR.score(h)) : sc;
  }
  // url-node id -> URL, cached per node array so scoring every link of a
  // large graph stays linear (rebuilt when the node count changes).
  var urlIndexCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function urlIndex(g) {
    if (!g || !Array.isArray(g.nodes)) return null;
    var hit = urlIndexCache && urlIndexCache.get(g.nodes);
    if (hit && hit.n === g.nodes.length) return hit.ix;
    var ix = { url: Object.create(null), alias: Object.create(null) };
    g.nodes.forEach(function (n) { if (n && (n.type === 'url' || n.type === 'alias')) ix[n.type][n.id] = n.label; });
    if (urlIndexCache) urlIndexCache.set(g.nodes, { n: g.nodes.length, ix: ix });
    return ix;
  }
  // Profile backlink links (frontend/modules/profile-fingerprints.js):
  // 'mutual' (self-asserted), 'claims' (one way) or 'lead' (a declared link to
  // a site the lookup did not find). Never identity.
  function backlinkKind(e) {
    if (!e || !Array.isArray(e.sources) || e.sources.indexOf('profile backlink') < 0) return null;
    return e.label === 'Mutual backlink' ? 'mutual' : e.label === 'Claims link' ? 'claims' : e.label === 'declares link (lead)' ? 'lead' : null;
  }
  function indepBrief(sc) { return sc ? { count: sc.count, strength: sc.strength, label: sc.label, families: sc.families.map(function (f) { return f.label; }), usernameRarity: sc.usernameRarity ? sc.usernameRarity.short : undefined, weighted: sc.weighted } : null; }

  function toJSON(g) {
    return {
      format: 'lattice.entity-graph.v1', meta: g.meta || {},
      entities: g.nodes.map(function (n) { return { id: n.id, type: n.type, typeLabel: typeMeta(n.type).label, value: n.label, root: n.root, properties: n.props }; }),
      links: g.edges.map(function (e) { return { id: e.id, from: e.from, to: e.to, label: e.label, kind: e.kind, weight: e.weight, sources: e.sources, independence: indepBrief(independence(e, g)), properties: e.props }; })
    };
  }

  function xmlEsc(s) { return String(s).replace(/[<>&"']/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]; }); }
  // GraphML opens in Gephi, yEd and Cytoscape, and Maltego's graph import.
  function toGraphML(g) {
    var out = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
      '<key id="type" for="node" attr.name="type" attr.type="string"/>',
      '<key id="label" for="node" attr.name="label" attr.type="string"/>',
      '<key id="elabel" for="edge" attr.name="label" attr.type="string"/>',
      '<key id="kind" for="edge" attr.name="kind" attr.type="string"/>',
      '<key id="weight" for="edge" attr.name="weight" attr.type="int"/>',
      '<graph id="lattice" edgedefault="directed">'];
    g.nodes.forEach(function (n) { out.push('<node id="' + xmlEsc(n.id) + '"><data key="type">' + xmlEsc(typeMeta(n.type).label) + '</data><data key="label">' + xmlEsc(n.label) + '</data></node>'); });
    g.edges.forEach(function (e) { out.push('<edge id="' + xmlEsc(e.id) + '" source="' + xmlEsc(e.from) + '" target="' + xmlEsc(e.to) + '"><data key="elabel">' + xmlEsc(e.label) + '</data><data key="kind">' + xmlEsc(e.kind) + '</data><data key="weight">' + e.weight + '</data></edge>'); });
    out.push('</graph></graphml>');
    return out.join('\n');
  }

  function toCSV(g) {
    var q = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var rows = [['from_type', 'from_value', 'link', 'to_type', 'to_value', 'kind', 'weight'].join(',')];
    g.edges.forEach(function (e) {
      var a = nodeById(g, e.from), b = nodeById(g, e.to);
      if (a && b) rows.push([q(typeMeta(a.type).label), q(a.label), q(e.label), q(typeMeta(b.type).label), q(b.label), q(e.kind), e.weight].join(','));
    });
    return rows.join('\r\n');
  }

  /* ---------------- Builders ---------------- */
  var ENTITY_KEYS = ['emails', 'phones', 'handles', 'domains', 'urls', 'ipv4', 'ipv6', 'bitcoin', 'ethereum', 'litecoin', 'dogecoin', 'monero', 'nano', 'solana', 'tron', 'ripple', 'coordinates', 'ibans', 'macs', 'uuids', 'md5', 'sha1', 'sha256'];

  // merge a module's emitted graph ({entities, links}) with its sources.
  function mergeEmitted(g, emitted, root) {
    if (!emitted || !Array.isArray(emitted.entities)) return;
    var ref = function (x) { return x ? addNode(g, x.type, x.value) : null; };
    emitted.entities.slice(0, 400).forEach(function (e) {
      var props = {}; for (var k in (e.props || {})) props[k] = e.props[k];
      if (e.sources && e.sources.length) props.sources = e.sources.slice(0, 12).join('; ');
      addNode(g, e.type, e.value, props);
    });
    (emitted.links || []).slice(0, 600).forEach(function (l) {
      var a = ref(l.from), b = ref(l.to);
      (l.sources && l.sources.length ? l.sources : [null]).forEach(function (s) { addEdge(g, a, b, l.label, { source: s, kind: l.kind || 'candidate' }); });
    });
  }

  function addEntities(g, root, ents, linkLabel, source, cap) {
    if (!ents || typeof ents !== 'object') return 0;
    var added = 0; cap = cap || 120;
    for (var k = 0; k < ENTITY_KEYS.length; k++) {
      var kind = ENTITY_KEYS[k], list = Array.isArray(ents[kind]) ? ents[kind] : [];
      for (var i = 0; i < list.length && added < cap; i++) {
        var n = addNode(g, typeFor(kind), list[i], { kind: kind });
        if (!n || n === root) continue;
        if (root) addEdge(g, root, n, linkLabel || 'mentions', { source: source, kind: 'candidate' });
        added++;
        // URL -> host domain link keeps infrastructure connected.
        if (kind === 'urls') { try { var h = new URL(list[i]).hostname; var dn = addNode(g, 'domain', h); if (dn) addEdge(g, n, dn, 'hosted on', { source: 'URL parse', kind: 'observed' }); } catch (_) {} }
        if (kind === 'emails') { var at = String(list[i]).split('@')[1]; if (at) { var ed = addNode(g, 'domain', at); if (ed) addEdge(g, n, ed, 'mail domain', { source: 'address syntax', kind: 'observed' }); } }
      }
    }
    return added;
  }

  function addBreaches(g, sources) {
    (sources || []).forEach(function (s) {
      var recs = s && s.data && Array.isArray(s.data.records) ? s.data.records : [];
      recs.slice(0, 60).forEach(function (r) {
        if (!r || !r.breachName) return;
        var who = r.queriedIdentifier ? addNode(g, 'email', r.queriedIdentifier) : null;
        var b = addNode(g, 'breach', r.breachName, {
          breachDate: r.breachDate || null,
          dataCategories: Array.isArray(r.exposedDataCategories) ? r.exposedDataCategories.slice(0, 20).join(', ') : null,
          provider: r.provider || s.name || null
        });
        if (who && b) addEdge(g, who, b, 'exposed in', { source: r.provider || s.name, kind: 'provider' });
      });
    });
  }

  var DEEP_KIND = { email: 'email', handle: 'alias', phone: 'phone', domain: 'domain', ip: 'ip', crypto: 'wallet', name: 'person', address: 'location', url: 'url', hash: 'hash', ens: 'ens' };

  function fromDeep(inv, query) {
    var g = create({ origin: 'deep', query: String(query || '').slice(0, 200) });
    if (!inv || !Array.isArray(inv.findings)) return g;
    var byId = Object.create(null);
    var seeds = Object.create(null); (inv.seeds || []).forEach(function (id) { seeds[id] = true; });
    inv.findings.forEach(function (f) {
      var t = DEEP_KIND[f.kind] || typeFor(f.kind);
      var n = addNode(g, t, f.value, { confidence: f.confidence, round: f.round, root: !!seeds[f.id] || f.confidence === 'seed' });
      if (n) { byId[f.id] = n; if (seeds[f.id] || f.confidence === 'seed') n.root = true; }
    });
    (inv.edges || []).forEach(function (e) {
      var a = byId[e.from], b = byId[e.to];
      if (a && b) addEdge(g, a, b, e.relation || e.type || 'discovered', { source: e.via || e.module, kind: e.exactMatch ? 'observed' : (e.confidence === 'candidate' ? 'candidate' : 'provider'), round: e.round });
    });
    (inv.attributes || []).forEach(function (a) {
      var n = byId[a.seedId]; if (!n) return;
      var list = n.props.attributes || (n.props.attributes = []);
      if (list.length < 24) list.push(String(a.label || '') + ': ' + String(a.value || '').slice(0, 160) + (a.source ? ' (' + a.source + ')' : ''));
    });
    return g;
  }

  function sourcesOf(r) { return (r && r.data && Array.isArray(r.data.sources)) ? r.data.sources : []; }

  function fromRun(r, ents) {
    if (r && r.source === 'deep' && r.data && r.data.local && r.data.local.investigation) {
      var dg = fromDeep(r.data.local.investigation, r.query);
      addBreaches(dg, sourcesOf(r));
      mergeEmitted(dg, r.data.local.investigation.graph);
      return dg;
    }
    var g = create({ origin: 'run', module: r && r.source, query: String(r && r.query || '').slice(0, 200) });
    if (!r) return g;
    var rootType = moduleRootType(r.source, r.query);
    var q = String(r.query || '');
    var root = (r.source === 'text' || r.source === 'image' || q.length > 120) ? addNode(g, rootType, r.source === 'image' ? (q || 'Image') : (q.slice(0, 60) + (q.length > 60 ? '…' : '')), { root: true, module: r.source }) : addNode(g, rootType, q, { root: true, module: r.source });
    var gl = (r.data && r.data.local && Array.isArray(r.data.local.graphLinks)) ? r.data.local.graphLinks : [];
    // Typed links from the Email/Username modules replace the generic
    // "mentions" edges for the same entities.
    if (!gl.length) addEntities(g, root, ents || (r.data && r.data.local && r.data.local.entities), r.source === 'text' ? 'extracted' : 'mentions', r.source, 120);
    gl.slice(0, 250).forEach(function (l) {
      if (!l || !l.from || !l.to) return;
      var a = addNode(g, l.from.type, l.from.value, l.from.props || null), b = addNode(g, l.to.type, l.to.value, l.to.props || null);
      if (a && b && a !== b) addEdge(g, a, b, String(l.label || 'linked').slice(0, 60), { source: l.source ? String(l.source).slice(0, 80) : null, kind: l.kind === 'observed' || l.kind === 'provider' ? l.kind : 'candidate', relation: l.relation === 'self-asserted' || l.relation === 'claims' ? l.relation : null });
    });
    addBreaches(g, sourcesOf(r));
    mergeEmitted(g, r.data && r.data.local && r.data.local.graph, root);
    // typed links a module reports in data.local.entityLinks
    // ({from: null|{type,value}, to: {type,value,props}, label, kind, source});
    // from null is the run's root entity.
    var mlinks = r.data && r.data.local && Array.isArray(r.data.local.entityLinks) ? r.data.local.entityLinks : [];
    mlinks.slice(0, 200).forEach(function (l) {
      if (!l || !l.to || l.to.value == null || l.to.value === '') return;
      var fromNode = l.from && l.from.value ? addNode(g, l.from.type, l.from.value) : root;
      var toNode = addNode(g, l.to.type, l.to.value, l.to.props || null);
      if (fromNode && toNode) addEdge(g, fromNode, toNode, String(l.label || 'linked').slice(0, 60), { source: l.source ? String(l.source).slice(0, 80) : null, kind: l.kind === 'provider' || l.kind === 'candidate' ? l.kind : 'observed' });
    });
    // Profiles reported by providers become Alias/URL entities on the root.
    sourcesOf(r).forEach(function (s) {
      if (!s || s.status !== 'ok') return;
      var url = s.profileUrl || (s.data && (s.data.profileUrl || s.data.url));
      if (typeof url === 'string' && /^https:\/\//i.test(url)) { var u = addNode(g, 'url', url, { provider: s.name }); if (u && root) addEdge(g, root, u, 'profile on ' + String(s.name || 'provider').slice(0, 40), { source: s.name, kind: 'provider' }); }
    });
    return g;
  }

  /* Cross-run graph for Analytics: each saved run is a Run entity linked to
     what it searched for and to identifiers its saved findings mention.
     Identifiers shared by two runs become the bridges between them. */
  function fromRuns(runs, extract) {
    var g = create({ origin: 'runs' });
    (runs || []).slice(-60).forEach(function (r) {
      if (!r) return;
      var when = r.at ? new Date(r.at) : null;
      var rn = addNode(g, 'run', (r.module || 'run') + ' · ' + (when && !isNaN(when) ? when.toISOString().slice(0, 16).replace('T', ' ') : String(r.id || '').slice(0, 8)), { runId: r.id, module: r.module, status: r.status });
      if (!rn) return;
      rn.props.runId = r.id;
      var q = String(r.query || '');
      if (q && !/…$/.test(q) && r.module !== 'text' && r.module !== 'image' && r.module !== 'deep') {
        var qn = addNode(g, moduleRootType(r.module, q), q);
        if (qn) addEdge(g, rn, qn, 'searched', { source: r.module, kind: 'observed' });
      }
      if (typeof extract === 'function') {
        var blob = '';
        try { blob = q + ' ' + JSON.stringify(r.findings || {}); } catch (_) { blob = q; }
        var ents = extract(blob.slice(0, 60000)) || {};
        // Provider infrastructure (API hosts) is not about the subject.
        if (ents.domains) ents.domains = ents.domains.filter(function (d) { return !/(^|\.)(xposedornot\.com|haveibeenpwned\.com|github\.com|gravatar\.com|google\.com|cloudflare-dns\.com|rdap\.org|archive\.org|blockchair\.com|intelbase\.is)$/.test(d); });
        ents.urls = [];
        addEntities(g, rn, ents, 'mentions', 'saved findings', 30);
      }
    });
    return g;
  }

  /* Cases store their own manual graph (nodes/edges). Typed nodes render
     with their entity type; legacy untyped nodes render as Phrase. */
  function fromCase(c) {
    var g = create({ origin: 'case', name: c && c.name });
    var graph = (c && c.graph) || { nodes: [], edges: [] };
    var map = Object.create(null);
    (graph.nodes || []).forEach(function (n) {
      var t = TYPES[n.type] ? n.type : 'phrase';
      var gn = addNode(g, t, n.label, { caseNodeId: n.id });
      if (gn) map[n.id] = gn;
    });
    (graph.edges || []).forEach(function (e) {
      var a = map[e.from], b = map[e.to];
      if (a && b) addEdge(g, a, b, e.label || e.kind, { kind: e.kind, source: e.note ? 'analyst note' : (e.runId ? 'linked run' : 'analyst'), note: e.note || null, runId: e.runId || null });
    });
    return g;
  }

  /* ---------------- Sanitizing ---------------- */
  // Graphs reach the renderer from runs, cases, saved history and imports.
  // Before drawing, nodes with a repeated id or key are merged into the first
  // one, links to missing nodes and self-links are dropped, and labels are
  // made strings. The counts are returned so callers can disclose them.
  function sanitize(graph) {
    var out = create(graph && graph.meta), issues = { duplicateIds: 0, duplicateKeys: 0, danglingEdges: 0, selfLoops: 0, invalidNodes: 0 };
    var byId = Object.create(null), alias = Object.create(null);
    var nodes = graph && Array.isArray(graph.nodes) ? graph.nodes : [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var label = n && n.label != null ? String(n.label).trim() : '';
      if (!n || n.id == null || n.id === '' || !label) { issues.invalidNodes++; continue; }
      var id = String(n.id), type = TYPES[n.type] ? n.type : 'phrase';
      var key = n.key ? String(n.key) : type + ':' + norm(type, label);
      if (byId[id]) { issues.duplicateIds++; continue; }
      if (out._n[key]) { issues.duplicateKeys++; alias[id] = out._n[key].id; continue; }
      var props = {}; if (n.props && typeof n.props === 'object') for (var p in n.props) if (n.props[p] != null) props[p] = n.props[p];
      var c = { id: id, key: key, type: type, label: label.slice(0, 400), props: props, root: !!n.root };
      byId[id] = c; out._n[key] = c; out.nodes.push(c);
    }
    var edges = graph && Array.isArray(graph.edges) ? graph.edges : [];
    for (var j = 0; j < edges.length; j++) {
      var e = edges[j];
      if (!e) { issues.danglingEdges++; continue; }
      var a = alias[e.from] || (e.from != null ? String(e.from) : ''), b = alias[e.to] || (e.to != null ? String(e.to) : '');
      if (!byId[a] || !byId[b]) { issues.danglingEdges++; continue; }
      if (a === b) { issues.selfLoops++; continue; }
      var l = String(e.label == null || e.label === '' ? 'linked' : e.label), ek = a + '|' + b + '|' + l;
      var w = Number(e.weight); w = Number.isFinite(w) && w > 0 ? w : 1;
      var ex = out._e[ek];
      if (ex) { ex.weight += w; continue; }
      var ep = {}; if (e.props && typeof e.props === 'object') for (var q in e.props) if (e.props[q] != null) ep[q] = e.props[q];
      var ce = { id: e.id != null ? String(e.id) : 'l' + (out.edges.length + 1), from: a, to: b, label: l, kind: typeof e.kind === 'string' ? e.kind : 'observed', weight: w, sources: Array.isArray(e.sources) ? e.sources.slice(0, 12).map(String) : [], props: ep };
      out._e[ek] = ce; out.edges.push(ce);
    }
    return { graph: out, issues: issues };
  }

  /* ---------------- Layout ---------------- */
  // Every layout is deterministic: positions depend only on node keys and
  // links, never on insertion order, randomness or the container's width.
  function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
  function byKey(a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; }
  function labelText(n) { return n.label.length > 30 ? n.label.slice(0, 29) + '…' : n.label; }
  // Approximate drawn footprint of a node with its label underneath.
  function footprint(n) { var lw = Math.min(30, labelText(n).length) * 6.9 + 8; return { hw: Math.max(22, lw / 2), up: 22, down: 40 }; }

  // Connected components, root-bearing and larger ones first.
  function components(g) {
    var parent = Object.create(null);
    g.nodes.forEach(function (n) { parent[n.id] = n.id; });
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    g.edges.forEach(function (e) { if (parent[e.from] != null && parent[e.to] != null) { var a = find(e.from), b = find(e.to); if (a !== b) parent[a < b ? b : a] = a < b ? a : b; } });
    var groups = Object.create(null);
    g.nodes.slice().sort(byKey).forEach(function (n) { var r = find(n.id); (groups[r] = groups[r] || []).push(n); });
    return Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) {
      var ra = a.some(function (n) { return n.root; }), rb = b.some(function (n) { return n.root; });
      return (rb - ra) || (b.length - a.length) || byKey(a[0], b[0]);
    });
  }

  // Force-directed placement of one component inside a w × h box.
  function force(nodes, edges, w, h) {
    var n = nodes.length, pos = Object.create(null), idx = Object.create(null);
    if (n === 1) { pos[nodes[0].id] = { x: w / 2, y: h / 2 }; return pos; }
    nodes.forEach(function (nd, i) { idx[nd.id] = i; var a = hash(nd.key) * Math.PI * 2, r = 0.22 + hash(nd.key + 'r') * 0.22; pos[nd.id] = { x: w / 2 + Math.cos(a) * r * w, y: h / 2 + Math.sin(a) * r * h }; });
    var roots = nodes.filter(function (x) { return x.root; });
    roots.forEach(function (rt, i) { pos[rt.id] = { x: w / 2 + (i - (roots.length - 1) / 2) * Math.min(90, w / (roots.length + 1)), y: h / 2 }; });
    // Edge order follows the endpoints' keys, not insertion order, so the
    // floating-point sums (and the final picture) are always the same.
    var keyOf = Object.create(null); nodes.forEach(function (nd) { keyOf[nd.id] = nd.key; });
    var es = edges.filter(function (e) { return idx[e.from] != null && idx[e.to] != null; }).map(function (e) { return { e: e, k: keyOf[e.from] + '\u0000' + keyOf[e.to] + '\u0000' + e.label }; })
      .sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : 0; }).map(function (x) { return x.e; });
    var k = Math.sqrt((w * h) / n) * (n < 12 ? 0.95 : 0.85), soften = Math.max(1, Math.sqrt(es.length / n)), iters = n > 120 ? 120 : n > 60 ? 180 : 260, temp = w / 8;
    var ids = nodes.map(function (x) { return x.id; }), P = ids.map(function (id) { return pos[id]; }), mx = Math.min(60, w / 6), my = Math.min(50, h / 6);
    for (var it = 0; it < iters; it++) {
      var disp = ids.map(function () { return { x: 0, y: 0 }; });
      for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) {
        var pi = P[i], pj = P[j], dx = pi.x - pj.x, dy = pi.y - pj.y;
        if (!dx && !dy) { dx = (hash(nodes[i].key + nodes[j].key) - 0.5) || 0.1; dy = (hash(nodes[j].key + nodes[i].key) - 0.5) || 0.1; }
        var d = Math.sqrt(dx * dx + dy * dy) || 0.01, f = (k * k) / d;
        disp[i].x += dx / d * f; disp[i].y += dy / d * f; disp[j].x -= dx / d * f; disp[j].y -= dy / d * f;
      }
      for (var e = 0; e < es.length; e++) {
        var a = idx[es[e].from], b = idx[es[e].to], pa = pos[es[e].from], pb = pos[es[e].to], ex = pa.x - pb.x, ey = pa.y - pb.y, el = Math.sqrt(ex * ex + ey * ey) || 0.01, fa = (el * el) / k / soften;
        disp[a].x -= ex / el * fa; disp[a].y -= ey / el * fa; disp[b].x += ex / el * fa; disp[b].y += ey / el * fa;
      }
      for (var m = 0; m < n; m++) {
        var p = pos[ids[m]], dd = disp[m], dl = Math.sqrt(dd.x * dd.x + dd.y * dd.y) || 0.01, step = Math.min(dl, temp);
        p.x += dd.x / dl * step; p.y += dd.y / dl * step;
        p.x += (w / 2 - p.x) * 0.006; p.y += (h / 2 - p.y) * 0.006;
        p.x = Math.max(mx, Math.min(w - mx, p.x)); p.y = Math.max(my, Math.min(h - my, p.y));
      }
      temp *= 0.975;
    }
    return pos;
  }

  // Push apart nodes whose circle-plus-label boxes overlap. Deterministic
  // (fixed order, fixed passes), so the same graph always settles the same.
  function separate(nodes, pos, passes, bounds) {
    var list = nodes.slice().sort(byKey), fp = list.map(footprint), pts = list.map(function (n) { return pos[n.id]; });
    // With bounds, a push never leaves the frame; the other node of the pair
    // takes the movement on the next pass instead.
    var keep = bounds ? function (p) { p.x = Math.max(bounds.x0, Math.min(bounds.x1, p.x)); p.y = Math.max(bounds.y0, Math.min(bounds.y1, p.y)); } : function () {};
    for (var pass = 0; pass < (passes || 80); pass++) {
      var moved = false;
      for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
        var a = pts[i], b = pts[j]; if (!a || !b) continue;
        var fa = fp[i], fb = fp[j];
        var ox = Math.min(a.x + fa.hw, b.x + fb.hw) - Math.max(a.x - fa.hw, b.x - fb.hw);
        var oy = Math.min(a.y + fa.down, b.y + fb.down) - Math.max(a.y - fa.up, b.y - fb.up);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) { var sx = (a.x < b.x || (a.x === b.x && i < j) ? -1 : 1) * (ox / 2 + 0.5); a.x += sx; b.x -= sx; }
        else { var sy = (a.y < b.y || (a.y === b.y && i < j) ? -1 : 1) * (oy / 2 + 0.5); a.y += sy; b.y -= sy; }
        keep(a); keep(b);
      }
      if (!moved) break;
    }
    return pos;
  }

  // Scale positions uniformly into [margin, size - margin] when they spill.
  function clampTo(nodes, pos, w, h) {
    var mx = Math.min(60, w / 6), my = Math.min(50, h / 6);
    nodes.forEach(function (n) { var p = pos[n.id]; if (p) { p.x = Math.max(mx, Math.min(w - mx, p.x)); p.y = Math.max(my, Math.min(h - my, p.y)); } });
    return pos;
  }
  // Separate, fit into the frame, then separate again: scaling a spilled
  // layout down can re-introduce overlaps, which the second pass removes.
  function settle(nodes, pos, w, h, passes) {
    // Above 60 entities most names are hidden until hover or selection
    // (lg-quiet-labels), so fewer passes keep big graphs quick.
    var dense = nodes.length > 60, late = dense ? 30 : 120;
    separate(nodes, pos, dense ? Math.min(30, passes) : passes);
    contain(nodes, pos, w, h);
    var mx = Math.min(60, w / 6), my = Math.min(50, h / 6);
    clampTo(nodes, pos, w, h);
    separate(nodes, pos, late, { x0: mx, x1: w - mx, y0: my, y1: h - my });
    return pos;
  }
  function contain(nodes, pos, w, h) {
    var xs = [], ys = [];
    nodes.forEach(function (n) { var p = pos[n.id]; if (p) { xs.push(p.x); ys.push(p.y); } });
    if (!xs.length) return pos;
    var mx = Math.min(60, w / 6), my = Math.min(50, h / 6);
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    if (minX >= mx && maxX <= w - mx && minY >= my && maxY <= h - my) return pos;
    var s = Math.min(1, (w - 2 * mx) / Math.max(1, maxX - minX), (h - 2 * my) / Math.max(1, maxY - minY));
    var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    nodes.forEach(function (n) { var p = pos[n.id]; if (p) { p.x = w / 2 + (p.x - cx) * s; p.y = h / 2 + (p.y - cy) * s; } });
    return pos;
  }

  function layoutOrganic(g, w, h) {
    var pos = Object.create(null);
    if (!g.nodes.length) return pos;
    var comps = components(g);
    if (comps.length === 1) {
      var one = force(comps[0], g.edges, w, h);
      for (var id in one) pos[id] = one[id];
    } else {
      // Lay out each connected part in its own box, then pack the boxes in
      // rows: separate parts never sit on top of each other.
      var boxes = comps.map(function (c) { var s = Math.sqrt(c.length); return { nodes: c, w: Math.max(150, 150 * s), h: Math.max(110, 110 * s) }; });
      var rowW = Math.max(w, boxes[0].w), x = 0, y = 0, rowH = 0;
      boxes.forEach(function (b) {
        if (x > 0 && x + b.w > rowW) { x = 0; y += rowH; rowH = 0; }
        var p = force(b.nodes, g.edges, b.w, b.h);
        for (var id2 in p) pos[id2] = { x: p[id2].x + x, y: p[id2].y + y };
        x += b.w; rowH = Math.max(rowH, b.h);
      });
    }
    return settle(g.nodes, pos, w, h, 160);
  }

  function layoutHierarchy(g, w, h) {
    var pos = Object.create(null), adj = Object.create(null), level = Object.create(null);
    g.nodes.forEach(function (n) { adj[n.id] = []; });
    g.edges.forEach(function (e) { if (adj[e.from] && adj[e.to]) { adj[e.from].push(e.to); adj[e.to].push(e.from); } });
    var d = degrees(g);
    var starts = g.nodes.filter(function (n) { return n.root; }).sort(byKey);
    if (!starts.length && g.nodes.length) starts = [g.nodes.slice().sort(function (a, b) { return (d[b.id] - d[a.id]) || byKey(a, b); })[0]];
    var queue = [];
    starts.forEach(function (s) { level[s.id] = 0; queue.push(s.id); });
    var keyOf = Object.create(null); g.nodes.forEach(function (n) { keyOf[n.id] = n.key; });
    while (queue.length) { var cur = queue.shift(); adj[cur].slice().sort(function (a, b) { return keyOf[a] < keyOf[b] ? -1 : keyOf[a] > keyOf[b] ? 1 : 0; }).forEach(function (nb) { if (level[nb] == null) { level[nb] = level[cur] + 1; queue.push(nb); } }); }
    var maxL = 0; g.nodes.forEach(function (n) { if (level[n.id] == null) level[n.id] = -1; maxL = Math.max(maxL, level[n.id]); });
    var rows = Object.create(null);
    g.nodes.forEach(function (n) { var l = level[n.id] < 0 ? maxL + 1 : level[n.id]; (rows[l] = rows[l] || []).push(n); });
    // Long levels wrap onto extra lines so labels keep their room.
    var perLine = Math.max(2, Math.floor((w - 40) / 120)), lines = [];
    Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }).forEach(function (l) {
      var row = rows[l].sort(function (a, b) { return (a.type < b.type ? -1 : a.type > b.type ? 1 : 0) || byKey(a, b); });
      for (var i = 0; i < row.length; i += perLine) lines.push(row.slice(i, i + perLine));
    });
    var gap = Math.max(70, Math.min(110, (h - 100) / Math.max(lines.length - 1, 1)));
    lines.forEach(function (line, ri) { line.forEach(function (n, i) { pos[n.id] = { x: (i + 1) * w / (line.length + 1), y: 50 + ri * gap }; }); });
    return settle(g.nodes, pos, w, h, 20);
  }

  function layoutCircular(g, w, h) {
    var pos = Object.create(null), list = g.nodes.slice().sort(function (a, b) { return (b.root - a.root) || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0) || byKey(a, b); });
    var roots = list.filter(function (n) { return n.root; }), rest = list.filter(function (n) { return !n.root; });
    roots.forEach(function (n, i) { pos[n.id] = { x: w / 2 + (i - (roots.length - 1) / 2) * 80, y: h / 2 }; });
    var rx = w / 2 - 70, ry = h / 2 - 60;
    rest.forEach(function (n, i) { var a = -Math.PI / 2 + i * 2 * Math.PI / Math.max(rest.length, 1); pos[n.id] = { x: w / 2 + Math.cos(a) * rx, y: h / 2 + Math.sin(a) * ry }; });
    return contain(g.nodes, pos, w, h);
  }

  // Logical drawing space for a graph of n nodes. Layout runs here once; the
  // view then fits this space to whatever width the container has, so
  // resizing or switching theme never moves a node.
  // With the graph given, the frame also grows with the room its labels need
  // (about twice their combined area), so long names are not squeezed.
  function frameFor(n, g) {
    var s = Math.sqrt(Math.max(1, n)), w = Math.max(520, 190 * s), h = Math.max(340, 130 * s);
    if (g && g.nodes && g.nodes.length) {
      var area = 0; g.nodes.forEach(function (nd) { var f = footprint(nd); area += (2 * f.hw + 18) * (f.up + f.down + 14); });
      area *= 2.4;
      if (area > w * h) { w = Math.max(w, Math.sqrt(area * 1.5)); h = Math.max(h, area / w); }
    }
    return { w: Math.round(w), h: Math.round(h) };
  }

  /* ---------------- Renderer ---------------- */
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  function svg(tag, attrs) { var x = document.createElementNS(SVGNS, tag); for (var k in attrs) x.setAttribute(k, attrs[k]); return x; }

  function shapePath(shape, r) {
    var pts, i, a;
    if (shape === 'hex') { pts = []; for (i = 0; i < 6; i++) { a = Math.PI / 6 + i * Math.PI / 3; pts.push((Math.cos(a) * r).toFixed(1) + ',' + (Math.sin(a) * r).toFixed(1)); } return 'M' + pts.join('L') + 'Z'; }
    if (shape === 'octagon') { pts = []; for (i = 0; i < 8; i++) { a = Math.PI / 8 + i * Math.PI / 4; pts.push((Math.cos(a) * r).toFixed(1) + ',' + (Math.sin(a) * r).toFixed(1)); } return 'M' + pts.join('L') + 'Z'; }
    if (shape === 'diamond') return 'M0,' + (-r) + 'L' + r + ',0L0,' + r + 'L' + (-r) + ',0Z';
    if (shape === 'square') return 'M' + (-r * .82) + ',' + (-r * .82) + 'H' + (r * .82) + 'V' + (r * .82) + 'H' + (-r * .82) + 'Z';
    if (shape === 'round') { var q = r * .86, c = r * .32; return 'M' + (-q + c) + ',' + (-q) + 'H' + (q - c) + 'Q' + q + ',' + (-q) + ' ' + q + ',' + (-q + c) + 'V' + (q - c) + 'Q' + q + ',' + q + ' ' + (q - c) + ',' + q + 'H' + (-q + c) + 'Q' + (-q) + ',' + q + ' ' + (-q) + ',' + (q - c) + 'V' + (-q + c) + 'Q' + (-q) + ',' + (-q) + ' ' + (-q + c) + ',' + (-q) + 'Z'; }
    if (shape === 'pill') return 'M' + (-r * 1.3) + ',' + (-r * .7) + 'H' + (r * 1.3) + 'A' + (r * .7) + ',' + (r * .7) + ' 0 0 1 ' + (r * 1.3) + ',' + (r * .7) + 'H' + (-r * 1.3) + 'A' + (r * .7) + ',' + (r * .7) + ' 0 0 1 ' + (-r * 1.3) + ',' + (-r * .7) + 'Z';
    return 'M' + (-r) + ',0A' + r + ',' + r + ' 0 1 0 ' + r + ',0A' + r + ',' + r + ' 0 1 0 ' + (-r) + ',0Z';
  }

  function download(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'application/octet-stream' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    } catch (_) {}
  }

  // Display names for link classes. Labels only: the kind a link carries is
  // never changed here, and a candidate never reads as an identity.
  var KIND_ORDER = ['observed', 'provider', 'asserted', 'inferred', 'candidate', 'disputed'];
  var KIND_LABELS = { observed: 'Observed', provider: 'Provider-reported', asserted: 'Manually asserted', inferred: 'Inferred', candidate: 'Candidate', disputed: 'Disputed' };

  var pivotHook = null;
  function setPivot(fn) { pivotHook = typeof fn === 'function' ? fn : null; }

  /**
   * mount(container, graph, opts)
   * opts: { title, note, height, maxNodes, layout, onTransform(moduleId,value,node), onSelect(node), emptyText, idPrefix }
   */
  var mountCount = 0;
  function mount(container, graph, opts) {
    if (!container) return null;
    var holder = { root: null };
    try { return mountGraph(container, graph, opts || {}, holder); }
    catch (err) {
      // A graph that cannot be drawn must not take the rest of the result
      // view down with it: show why, keep everything else.
      if (holder.root && holder.root.parentNode) holder.root.parentNode.removeChild(holder.root);
      var box = el('div', 'lg lg-failed'); box.setAttribute('data-lattice-graph', 'error'); box.setAttribute('role', 'status');
      box.append(el('p', 'lg-empty', 'The graph could not be drawn (' + String(err && err.message || err).slice(0, 160) + '). Its entities and links are still in the result and its exports.'));
      container.append(box);
      return { root: box, graph: graph, error: err };
    }
  }

  function mountGraph(container, graph, opts, holder) {
    var san = sanitize(graph), issues = san.issues;
    var lim = limit(san.graph, opts.maxNodes || 150), g = lim.graph;
    var byId = Object.create(null); g.nodes.forEach(function (n) { byId[n.id] = n; });
    var skipped = issues.danglingEdges + issues.selfLoops, merged = issues.duplicateIds + issues.duplicateKeys;
    var root = el('div', 'lg');
    root.setAttribute('data-lattice-graph', g.meta && g.meta.origin || 'graph');
    if (opts.title) { var head = el('div', 'lg-head'); head.append(el('h4', 'lg-title', opts.title)); var st = stats(g); head.append(el('span', 'lg-count', st.nodes + ' entities · ' + st.links + ' links' + (lim.dropped ? ' · ' + lim.dropped + ' less-connected hidden' : '') + (merged ? ' · ' + merged + ' duplicate' + (merged === 1 ? '' : 's') + ' merged' : '') + (skipped ? ' · ' + skipped + ' broken link' + (skipped === 1 ? '' : 's') + ' skipped' : ''))); root.append(head); }
    if (opts.note) root.append(el('p', 'lg-note', opts.note));
    if (!g.nodes.length) { root.append(el('p', 'lg-empty', opts.emptyText || 'No entities to draw yet.')); container.append(root); holder.root = root; return { root: root, graph: g, issues: issues }; }

    var bar = el('div', 'lg-bar');
    var layoutSel = el('select', 'lg-layout'); layoutSel.setAttribute('aria-label', 'Graph layout');
    [['organic', 'Organic'], ['hierarchy', 'Hierarchy'], ['circular', 'Circular']].forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; layoutSel.append(op); });
    layoutSel.value = opts.layout || (g.nodes.length > 60 ? 'organic' : 'organic');
    var search = el('input', 'lg-search'); search.type = 'search'; search.placeholder = 'Find entity'; search.setAttribute('aria-label', 'Find entity in graph');
    var bZoomIn = el('button', 'lg-btn', '+'), bZoomOut = el('button', 'lg-btn', '−'), bFit = el('button', 'lg-btn', 'Fit'), bLabels = el('button', 'lg-btn', 'Labels');
    [bZoomIn, bZoomOut, bFit, bLabels].forEach(function (b) { b.type = 'button'; });
    bZoomIn.setAttribute('aria-label', 'Zoom in'); bZoomOut.setAttribute('aria-label', 'Zoom out'); bLabels.setAttribute('aria-pressed', 'true');
    var exp = el('select', 'lg-export'); exp.setAttribute('aria-label', 'Export graph');
    [['', 'Export…'], ['json', 'Graph JSON'], ['graphml', 'GraphML (Gephi, yEd, Maltego import)'], ['csv', 'Link table CSV']].forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; exp.append(op); });
    bar.append(layoutSel, search, bZoomIn, bZoomOut, bFit, bLabels, exp);
    root.append(bar);

    // Legend doubles as a type filter.
    var legend = el('div', 'lg-legend'), hidden = Object.create(null), st2 = stats(g);
    Object.keys(st2.byType).sort().forEach(function (t) {
      var b = el('button', 'lg-chip lg-cat-' + typeMeta(t).category); b.type = 'button'; b.setAttribute('aria-pressed', 'true');
      b.append(el('i', 'lg-swatch'), document.createTextNode(typeMeta(t).label + ' ' + st2.byType[t]));
      b.title = 'Show or hide ' + typeMeta(t).label + ' entities';
      b.onclick = function () { hidden[t] = !hidden[t]; b.setAttribute('aria-pressed', hidden[t] ? 'false' : 'true'); applyVisibility(); };
      legend.append(b);
    });
    // Link classes present in this graph, drawn as the line style each uses,
    // so a dashed or dotted link reads without hovering it.
    var kinds = Object.create(null); g.edges.forEach(function (e) { kinds[e.kind] = (kinds[e.kind] || 0) + 1; });
    var kindKeys = KIND_ORDER.filter(function (k) { return kinds[k]; }).concat(Object.keys(kinds).filter(function (k) { return KIND_ORDER.indexOf(k) < 0; }).sort());
    if (kindKeys.length) {
      var key = el('p', 'lg-kinds'); key.setAttribute('role', 'note');
      key.append(el('span', 'lg-kinds-label', 'Links'));
      kindKeys.forEach(function (k) {
        var item = el('span', 'lg-kind lg-edge-' + k), sw = svg('svg', { class: 'lg-kind-line', viewBox: '0 0 22 6', width: '22', height: '6', 'aria-hidden': 'true', focusable: 'false' });
        sw.append(svg('path', { d: 'M1,3H21' })); item.append(sw, document.createTextNode((KIND_LABELS[k] || k) + ' ' + kinds[k]));
        key.append(item);
      });
      legend.append(key);
    }
    root.append(legend);

    var body = el('div', 'lg-body');
    // The view box takes the container's real width (W) and a height that
    // suits the graph (H); the layout itself lives in a fixed logical frame
    // (F) and is fitted into the view with a transform.
    var n0 = g.nodes.length, F = frameFor(n0, g);
    var W = 960, H = Math.max(260, Math.min(opts.height || (n0 <= 3 ? 280 : n0 <= 8 ? 340 : n0 <= 20 ? 420 : 520), 760));
    var stage = svg('svg', { class: 'lg-stage', viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': (opts.title || 'Entity graph') + ': ' + g.nodes.length + ' entities' });
    stage.style.height = H + 'px';
    var defs = svg('defs', {});
    var marker = svg('marker', { id: (opts.idPrefix || 'lg') + '-arrow-' + (++mountCount), viewBox: '0 0 10 10', refX: '10', refY: '5', markerWidth: '5', markerHeight: '5', orient: 'auto-start-reverse' });
    marker.append(svg('path', { d: 'M0,0L10,5L0,10z', class: 'lg-arrowhead' }));
    defs.append(marker); stage.append(defs);
    var view = svg('g', { class: 'lg-view' }); stage.append(view);
    var gEdges = svg('g', { class: 'lg-edges' }), gNodes = svg('g', { class: 'lg-nodes' });
    view.append(gEdges, gNodes);
    var side = el('aside', 'lg-detail'); side.setAttribute('aria-live', 'polite');
    side.append(el('p', 'lg-hint', 'Select an entity to see its properties, links and transforms. Drag an entity to move it, drag the background to pan, Ctrl+scroll or the buttons to zoom.'));
    body.append(stage, side); root.append(body);

    var pos = {}, nodeEls = Object.create(null), edgeEls = [], selected = null, tx = { x: 0, y: 0, k: 1 }, fitK = 1, userMoved = false;
    var d = degrees(g);
    function byIdOf(id) { return byId[id] || null; }
    function radius(n) { return Math.min(26, 13 + Math.sqrt(d[n.id] || 0) * 2.6) + (n.root ? 4 : 0); }

    // A label that repeats on several links ("co-occurs with") says nothing
    // new each time, so it shows only on hover or selection.
    var labelCount = Object.create(null); g.edges.forEach(function (e) { labelCount[e.label] = (labelCount[e.label] || 0) + 1; });
    g.edges.forEach(function (e) {
      var fromN = byIdOf(e.from), fromCat = fromN ? typeMeta(fromN.type).category : 'artifact';
      var bk = backlinkKind(e);
      var grp = svg('g', { class: 'lg-edge lg-edge-' + e.kind + ' lg-from-' + fromCat + (labelCount[e.label] > 2 ? ' lg-edge-repeat' : '') + (bk ? ' lg-edge-backlink lg-edge-backlink-' + bk : '') });
      var line = svg('path', { 'marker-end': 'url(#' + marker.id + ')', fill: 'none' });
      line.setAttribute('stroke-width', String(Math.min(4, 1 + Math.log2(e.weight))));
      var lab = svg('text', { class: 'lg-edge-label' }); lab.textContent = e.label.length > 28 ? e.label.slice(0, 27) + '…' : e.label;
      var ind = independence(e, g), SFx = window.LatticeSourceFamilies;
      if (ind) grp.setAttribute('data-independent', String(ind.count));
      var title = svg('title', {}); title.textContent = e.label + (e.sources.length ? ' · source: ' + e.sources.join(', ') : '') + ' · ' + e.kind + (ind ? ' · ' + SFx.summary(ind) : '');
      grp.append(line, lab, title); gEdges.append(grp); edgeEls.push({ e: e, g: grp, line: line, lab: lab });
    });
    g.nodes.forEach(function (n) {
      var meta = typeMeta(n.type), cat = CATEGORIES[meta.category] || CATEGORIES.artifact, r = radius(n);
      var grp = svg('g', { class: 'lg-node lg-cat-' + meta.category + (n.root ? ' lg-root' : ''), tabindex: '0', role: 'button', 'data-entity-type': n.type });
      grp.setAttribute('aria-label', meta.label + ': ' + n.label + ', ' + (d[n.id] || 0) + ' links');
      grp.append(svg('circle', { r: String(r + 7), class: 'lg-halo' }));
      grp.append(svg('path', { d: shapePath(meta.category === 'run' ? 'pill' : 'circle', r), class: 'lg-shape' }));
      var gl = svg('text', { class: 'lg-glyph', 'text-anchor': 'middle', dy: '0.35em' }); gl.textContent = meta.glyph; grp.append(gl);
      var lb = svg('text', { class: 'lg-label', 'text-anchor': 'middle', y: String(r + 14) }); lb.textContent = labelText(n); grp.append(lb);
      var tt = svg('title', {}); tt.textContent = meta.label + ': ' + n.label; grp.append(tt);
      gNodes.append(grp); nodeEls[n.id] = grp;
      grp.addEventListener('click', function (ev) { ev.stopPropagation(); if (!dragMoved && selected !== n.id) select(n.id); });
      grp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(n.id); } if (ev.key === 'Escape') select(null); });
      grp.addEventListener('pointerdown', function (ev) { startDrag(ev, n.id); });
      grp.addEventListener('pointerenter', function () { hover(n.id); });
      grp.addEventListener('pointerleave', function () { hover(null); });
    });

    function place(P) {
      // P: positions to draw (a layout change draws in-between frames);
      // the layout itself (pos) is always the final one.
      P = P || pos;
      // Label nudging is pairwise, so very large graphs (whose edge labels are
      // hover-only anyway) skip it to keep dragging smooth.
      var nudge = edgeEls.length <= 300, boxes = [];
      g.nodes.forEach(function (n) { var p = P[n.id]; if (p) nodeEls[n.id].setAttribute('transform', 'translate(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ')'); });
      // Link labels also keep clear of every entity and its name.
      if (nudge) g.nodes.forEach(function (n) {
        var p = P[n.id]; if (!p) return;
        var r = radius(n), lw = Math.min(30, labelText(n).length) * 3.3 + 4;
        boxes.push({ x: p.x, y: p.y, hw: r + 2, hh: r + 2 }, { x: p.x, y: p.y + r + 10, hw: lw, hh: 8 });
      });
      edgeEls.forEach(function (x) {
        var a = P[x.e.from], b = P[x.e.to]; if (!a || !b) return;
        var na = byIdOf(x.e.to), rb = na ? radius(na) + 3 : 16, dx = b.x - a.x, dy = b.y - a.y, L = Math.sqrt(dx * dx + dy * dy) || 1;
        // a gentle curve keeps parallel links apart and reads less mechanical
        var bend = Math.min(40, L * 0.12), cx = (a.x + b.x) / 2 - dy / L * bend, cy = (a.y + b.y) / 2 + dx / L * bend;
        var ex = b.x - cx, ey = b.y - cy, EL = Math.sqrt(ex * ex + ey * ey) || 1, endX = b.x - ex / EL * rb, endY = b.y - ey / EL * rb;
        x.line.setAttribute('d', 'M' + a.x.toFixed(1) + ',' + a.y.toFixed(1) + 'Q' + cx.toFixed(1) + ',' + cy.toFixed(1) + ' ' + endX.toFixed(1) + ',' + endY.toFixed(1));
        // label anchor: the curve's midpoint, then nudged along the edge's
        // normal (alternating sides) until its box clears earlier labels
        var lx = (a.x + 2 * cx + b.x) / 4, ly = (a.y + 2 * cy + b.y) / 4 - 4, nx = -dy / L, ny = dx / L;
        if (nudge) {
          var hw = Math.min(28, x.e.label.length) * 2.8 + 3, bx = lx, by = ly;
          for (var t = 0; t < 11; t++) {
            var off = t ? (t % 2 ? 1 : -1) * Math.ceil(t / 2) * 11 : 0, px = bx + nx * off, py = by + ny * off, hit = false;
            for (var k = 0; k < boxes.length; k++) { var o = boxes[k]; if (Math.abs(o.x - px) < o.hw + hw && Math.abs(o.y - py) < (o.hh || 5.5) + 5.5) { hit = true; break; } }
            if (!hit) { lx = px; ly = py; break; }
          }
          boxes.push({ x: lx, y: ly, hw: hw, hh: 5.5 });
        }
        x.lab.setAttribute('x', lx.toFixed(1)); x.lab.setAttribute('y', ly.toFixed(1));
      });
    }
    function applyTransform() { view.setAttribute('transform', 'translate(' + tx.x.toFixed(1) + ',' + tx.y.toFixed(1) + ') scale(' + tx.k.toFixed(3) + ')'); }
    function fit() {
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      g.nodes.forEach(function (n) {
        var p = pos[n.id]; if (!p || hidden[n.type]) return;
        var f = footprint(n);
        minX = Math.min(minX, p.x - f.hw); maxX = Math.max(maxX, p.x + f.hw); minY = Math.min(minY, p.y - f.up); maxY = Math.max(maxY, p.y + f.down);
      });
      if (!isFinite(minX)) return;
      minX -= 14; maxX += 14; minY -= 10; maxY += 10;
      var k = Math.min(W / Math.max(1, maxX - minX), H / Math.max(1, maxY - minY), 1.6);
      fitK = k; tx.k = k; tx.x = (W - (maxX + minX) * k) / 2; tx.y = (H - (maxY + minY) * k) / 2; userMoved = false; applyTransform();
    }
    function minZoom() { return Math.min(0.25, fitK * 0.8); }
    function runLayout(animate) {
      var kind = layoutSel.value, from = pos;
      stopTween();
      pos = kind === 'hierarchy' ? layoutHierarchy(g, F.w, F.h) : kind === 'circular' ? layoutCircular(g, F.w, F.h) : layoutOrganic(g, F.w, F.h);
      var fromK = { x: tx.x, y: tx.y, k: tx.k };
      fit();
      if (animate === true && motionOn() && g.nodes.length <= 200 && Object.keys(from).length) tweenTo(from, fromK);
      else place();
    }
    // A layout change glides every entity from where it was to its new
    // place (and the view to its new fit) instead of jumping. The layout
    // (pos) and the fitted view are already final; only drawing is eased.
    var tween = null;
    function motionOn() { var LM = window.LatticeMotion; return !!(LM && !LM.reduced() && window.requestAnimationFrame); }
    function stopTween() { if (tween) { window.cancelAnimationFrame(tween.raf); tween = null; } }
    function tweenTo(from, fromK) {
      var LM = window.LatticeMotion, dur = (LM.tokens().durations.slower || 560), t0 = window.performance.now(), toK = { x: tx.x, y: tx.y, k: tx.k }, P = {};
      tween = { raf: 0 };
      (function frame(now) {
        if (!tween) return;
        var p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4);
        g.nodes.forEach(function (n) { var a = from[n.id] || pos[n.id], b = pos[n.id]; if (b) P[n.id] = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }; });
        place(p < 1 ? P : pos);
        view.setAttribute('transform', 'translate(' + (fromK.x + (toK.x - fromK.x) * e).toFixed(1) + ',' + (fromK.y + (toK.y - fromK.y) * e).toFixed(1) + ') scale(' + (fromK.k + (toK.k - fromK.k) * e).toFixed(3) + ')');
        if (p < 1) tween.raf = window.requestAnimationFrame(frame); else { tween = null; applyTransform(); }
      })(t0);
    }
    // First appearance: entities settle in from the centre in turn, then
    // the links draw from source to target. Skipped for reduced motion and
    // for very large graphs, and it never moves the layout itself.
    function drawIn() {
      var LM = window.LatticeMotion;
      if (!motionOn() || !Element.prototype.animate || g.nodes.length > 120) return;
      var T = LM.tokens(), ease = T.easings.expensive, d = degrees(g);
      var order = g.nodes.slice().sort(function (a, b) { return (b.root - a.root) || (d[b.id] - d[a.id]) || byKey(a, b); });
      var step = Math.max(8, Math.min(32, 520 / Math.max(1, order.length)));
      order.forEach(function (n, i) {
        var grp = nodeEls[n.id], body = grp && grp.querySelector('.lg-shape');
        if (!grp) return;
        LM.animate(grp, [{ opacity: 0 }, { opacity: 1 }], { duration: T.durations.slow, delay: i * step, easing: ease, fill: 'backwards' });
        if (body) LM.animate(body, [{ transform: 'scale(.4)' }, { transform: 'scale(1)' }], { duration: T.durations.slower, delay: i * step, easing: T.easings.press || ease, fill: 'backwards' });
      });
      var base = Math.min(order.length * step, 520) * 0.5;
      edgeEls.forEach(function (x, i) {
        var len = 0; try { len = x.line.getTotalLength(); } catch (_) {}
        var delay = base + Math.min(i, 40) * 12;
        var solid = (getComputedStyle(x.line).strokeDasharray || 'none') === 'none';
        if (len > 0 && solid) LM.animate(x.line, [{ strokeDasharray: len + ' ' + len, strokeDashoffset: len }, { strokeDasharray: len + ' ' + len, strokeDashoffset: 0 }], { duration: T.durations.slower, delay: delay, easing: ease, fill: 'backwards' });
        else LM.animate(x.line, [{ opacity: 0 }, { opacity: 1 }], { duration: T.durations.slow, delay: delay, easing: ease, fill: 'backwards' });
        LM.animate(x.lab, [{ opacity: 0 }, { opacity: 1 }], { duration: T.durations.base, delay: delay + T.durations.slow, fill: 'backwards' });
      });
    }
    function applyVisibility() {
      g.nodes.forEach(function (n) { nodeEls[n.id].style.display = hidden[n.type] ? 'none' : ''; });
      edgeEls.forEach(function (x) { var a = byIdOf(x.e.from), b = byIdOf(x.e.to); x.g.style.display = (a && hidden[a.type]) || (b && hidden[b.type]) ? 'none' : ''; });
    }

    function neighbors(id) {
      var out = [];
      g.edges.forEach(function (e) { if (e.from === id) out.push({ dir: 'out', e: e, n: byIdOf(e.to) }); else if (e.to === id) out.push({ dir: 'in', e: e, n: byIdOf(e.from) }); });
      return out;
    }

    function hover(id) {
      if (selected) return;
      var near = Object.create(null);
      if (id) { near[id] = true; neighbors(id).forEach(function (x) { if (x.n) near[x.n.id] = true; }); }
      root.classList.toggle('lg-hovering', !!id);
      g.nodes.forEach(function (n) { nodeEls[n.id].classList.toggle('lg-hov', !!near[n.id]); });
      edgeEls.forEach(function (x) { x.g.classList.toggle('lg-near', !!id && (x.e.from === id || x.e.to === id)); });
    }

    function select(id) {
      selected = id;
      root.classList.remove('lg-hovering'); g.nodes.forEach(function (n) { nodeEls[n.id].classList.remove('lg-hov'); });
      var near = Object.create(null);
      if (id) { near[id] = true; neighbors(id).forEach(function (x) { if (x.n) near[x.n.id] = true; }); }
      root.classList.toggle('lg-has-selection', !!id);
      g.nodes.forEach(function (n) { var c = nodeEls[n.id].classList; c.toggle('lg-sel', n.id === id); c.toggle('lg-near', !!near[n.id] && n.id !== id); });
      edgeEls.forEach(function (x) { x.g.classList.toggle('lg-near', !!id && (x.e.from === id || x.e.to === id)); });
      renderDetail(id ? byIdOf(id) : null);
      if (id && typeof opts.onSelect === 'function') opts.onSelect(byIdOf(id));
    }

    function renderDetail(n) {
      side.replaceChildren();
      if (!n) { side.append(el('p', 'lg-hint', 'Select an entity to see its properties, links and transforms.')); return; }
      var meta = typeMeta(n.type);
      var h = el('div', 'lg-d-head'); h.append(el('span', 'lg-d-type lg-cat-' + meta.category, meta.label)); if (n.root) h.append(el('span', 'lg-d-root', 'starting point'));
      side.append(h);
      var v = el('code', 'lg-d-value', n.label); side.append(v);
      var props = Object.keys(n.props).filter(function (k) { return k !== 'attributes' && k !== 'caseNodeId' && n.props[k] !== '' && n.props[k] != null; });
      if (props.length) {
        var dl = el('dl', 'lg-d-props');
        props.forEach(function (k) { dl.append(el('dt', null, k.replace(/([A-Z])/g, ' $1').toLowerCase()), el('dd', null, String(n.props[k]).slice(0, 300))); });
        side.append(dl);
      }
      if (Array.isArray(n.props.attributes) && n.props.attributes.length) {
        var at = el('ul', 'lg-d-attrs'); n.props.attributes.forEach(function (a) { at.append(el('li', null, a)); });
        var det = el('details', 'lg-d-sect'); det.append(el('summary', null, 'Reported attributes (' + n.props.attributes.length + ')'), at); side.append(det);
      }
      var nb = neighbors(n.id);
      if (nb.length) {
        var ls = el('div', 'lg-d-sect'); ls.append(el('h5', null, 'Links (' + nb.length + ')'));
        var ul = el('ul', 'lg-d-links');
        nb.slice(0, 40).forEach(function (x) {
          if (!x.n) return;
          var li = el('li'), b = el('button', 'lg-d-link'); b.type = 'button';
          var bk2 = backlinkKind(x.e);
          if (bk2) b.append(el('span', 'lg-d-rel', x.dir === 'out' ? '→' : '←'), el('span', 'lg-d-to', x.n.label), el('span', 'lg-d-chip lg-d-chip-' + bk2, bk2 === 'mutual' ? 'Mutual backlink' : bk2 === 'claims' ? 'Claims link' : 'Candidate lead'));
          else b.append(el('span', 'lg-d-rel', (x.dir === 'out' ? '→ ' : '← ') + x.e.label), el('span', 'lg-d-to', x.n.label));
          if (bk2) b.classList.add('lg-d-link-chip');
          var li2 = independence(x.e, g);
          b.title = typeMeta(x.n.type).label + (x.e.sources.length ? ' · source: ' + x.e.sources.join(', ') : '') + ' · ' + x.e.kind + (li2 ? ' · ' + window.LatticeSourceFamilies.summary(li2) : '');
          b.onclick = function () { select(x.n.id); var ne = nodeEls[x.n.id]; if (ne && ne.focus) ne.focus(); };
          li.append(b);
          var pop = li2 ? window.LatticeSourceFamilies.element(li2) : null;
          if (pop) li.append(pop);
          // Why? breakdown of the link strength (shared/score-explain.js).
          var SX = window.LatticeScoreExplain, why = li2 && SX ? SX.element(SX.fromIndependence(li2, { title: 'Link strength: ' + String(x.e.label || x.e.kind).slice(0, 60), url: x.n.type === 'url' ? x.n.label : null, notes: x.e.kind === 'candidate' ? ['Candidate link: shown for review, never promoted to identity.'] : [] })) : null;
          if (why) li.append(why);
          ul.append(li);
        });
        ls.append(ul); side.append(ls);
      }
      var tr = transformsFor(n.type), handler = opts.onTransform || pivotHook;
      var acts = el('div', 'lg-d-actions');
      if (tr.length && handler) {
        tr.forEach(function (t) {
          var b = el('button', 'lg-transform', t[1]); b.type = 'button';
          b.title = 'Loads this value into the form; nothing is sent until you run the lookup.';
          b.onclick = function () { var val = n.label; if (n.type === 'url') { try { val = new URL(n.label).hostname; } catch (_) {} } handler(t[0], val, n); };
          acts.append(b);
        });
      }
      if (typeof opts.extraActions === 'function') {
        (opts.extraActions(n) || []).forEach(function (a) { var b = el('button', 'lg-transform', a[0]); b.type = 'button'; b.onclick = function () { a[1](n); }; acts.append(b); });
      }
      var copy = el('button', 'lg-transform lg-copy', 'Copy value'); copy.type = 'button'; copy.setAttribute('data-copy', n.label);
      copy.onclick = function () { try { navigator.clipboard.writeText(n.label); copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy value'; }, 1200); } catch (_) {} };
      acts.append(copy);
      side.append(acts);
      side.append(el('p', 'lg-d-foot', 'Links show where a value appeared, not that two identifiers belong to the same person.'));
    }

    // Pan, zoom and drag.
    var drag = null, dragMoved = false;
    function toGraph(ev) { var r = stage.getBoundingClientRect(); var sx = W / r.width, sy = H / r.height; return { x: ((ev.clientX - r.left) * sx - tx.x) / tx.k, y: ((ev.clientY - r.top) * sy - tx.y) / tx.k }; }
    function startDrag(ev, id) { ev.stopPropagation(); if (tween) { stopTween(); place(); applyTransform(); } dragMoved = false; drag = { id: id, start: toGraph(ev), orig: { x: pos[id].x, y: pos[id].y } }; try { stage.setPointerCapture(ev.pointerId); } catch (_) {} }
    stage.addEventListener('pointerdown', function (ev) { if (drag) return; dragMoved = false; var r = stage.getBoundingClientRect(); drag = { pan: true, sx: ev.clientX, sy: ev.clientY, ox: tx.x, oy: tx.y, scale: W / r.width }; try { stage.setPointerCapture(ev.pointerId); } catch (_) {} });
    stage.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      if (drag.pan) { var dx = (ev.clientX - drag.sx) * drag.scale, dy = (ev.clientY - drag.sy) * drag.scale; if (Math.abs(dx) + Math.abs(dy) > 3) { dragMoved = true; userMoved = true; } tx.x = drag.ox + dx; tx.y = drag.oy + dy; applyTransform(); return; }
      var p = toGraph(ev), mx = p.x - drag.start.x, my = p.y - drag.start.y;
      if (Math.abs(mx) + Math.abs(my) > 2) dragMoved = true;
      pos[drag.id] = { x: drag.orig.x + mx, y: drag.orig.y + my }; place();
    });
    // The stage captures the pointer, so the browser sends the click to the
    // stage rather than the node: a node press that did not move selects here.
    function endDrag(ev) { var d = drag, wasPan = d && d.pan; drag = null; if (wasPan && !dragMoved) select(null); else if (d && !d.pan && !dragMoved && ev && ev.type === 'pointerup' && nodeEls[d.id]) select(d.id); setTimeout(function () { dragMoved = false; }, 0); }
    stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', function (ev) {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      var r = stage.getBoundingClientRect(), mx = (ev.clientX - r.left) * W / r.width, my = (ev.clientY - r.top) * H / r.height;
      var k = Math.max(minZoom(), Math.min(3, tx.k * (ev.deltaY < 0 ? 1.12 : 1 / 1.12))); userMoved = true;
      tx.x = mx - (mx - tx.x) * k / tx.k; tx.y = my - (my - tx.y) * k / tx.k; tx.k = k; applyTransform();
    }, { passive: false });
    function zoom(f) { userMoved = true; var k = Math.max(minZoom(), Math.min(3, tx.k * f)); tx.x = W / 2 - (W / 2 - tx.x) * k / tx.k; tx.y = H / 2 - (H / 2 - tx.y) * k / tx.k; tx.k = k; applyTransform(); }
    bZoomIn.onclick = function () { zoom(1.2); }; bZoomOut.onclick = function () { zoom(1 / 1.2); }; bFit.onclick = fit;
    bLabels.onclick = function () { var on = bLabels.getAttribute('aria-pressed') !== 'true'; bLabels.setAttribute('aria-pressed', on ? 'true' : 'false'); root.classList.toggle('lg-no-labels', !on); };
    layoutSel.onchange = function () { runLayout(true); };
    search.addEventListener('input', function () {
      var q = search.value.trim().toLowerCase();
      g.nodes.forEach(function (n) { nodeEls[n.id].classList.toggle('lg-match', !!q && n.label.toLowerCase().indexOf(q) >= 0); });
    });
    search.addEventListener('keydown', function (ev) { if (ev.key !== 'Enter') return; ev.preventDefault(); var q = search.value.trim().toLowerCase(); var hit = q && g.nodes.filter(function (n) { return n.label.toLowerCase().indexOf(q) >= 0; })[0]; if (hit) select(hit.id); });
    exp.onchange = function () {
      var v = exp.value, base = 'lattice-graph-' + new Date().toISOString().slice(0, 10);
      if (v === 'json') download(base + '.json', JSON.stringify(toJSON(g), null, 2), 'application/json');
      if (v === 'graphml') download(base + '.graphml', toGraphML(g), 'application/xml');
      if (v === 'csv') download(base + '.csv', toCSV(g), 'text/csv');
      exp.value = '';
    };

    if (g.edges.length > 12) root.classList.add('lg-dense');
    // Many entities: names show for starting points, the selection and its
    // neighbours, matches and on hover, so labels never pile up.
    if (n0 > 60) root.classList.add('lg-quiet-labels');
    container.append(root); holder.root = root;
    // Size the drawing to the real width once the graph is on screen, so
    // nodes keep their size in narrow panes instead of being scaled down.
    var lastW = 0;
    function resize() {
      var avail = root.getBoundingClientRect().width;
      if (!avail) return false;
      root.classList.toggle('lg-narrow', avail < 820);
      var sw = stage.getBoundingClientRect().width;
      if (!sw) return false;
      if (Math.abs(sw - lastW) < 2) return true;
      lastW = sw; W = Math.max(280, Math.round(sw));
      stage.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      // Resizing only re-fits the view; positions (and the user's drags)
      // stay where they are.
      if (userMoved) applyTransform(); else fit();
      return true;
    }
    runLayout();
    drawIn();
    if (!resize()) {
      var tries = 0;
      (function wait() { if (!root.isConnected || resize() || ++tries > 120) return; setTimeout(wait, 250); })();
    }
    if (window.ResizeObserver) { var ro = new ResizeObserver(function () { if (root.isConnected) resize(); else ro.disconnect(); }); ro.observe(root); }
    return { root: root, graph: g, select: select, relayout: runLayout, fit: fit, issues: issues, positions: function () { var o = {}; for (var k in pos) o[k] = { x: pos[k].x, y: pos[k].y }; return o; }, view: function () { return { x: tx.x, y: tx.y, k: tx.k, width: W, height: H }; } };
  }

  window.LatticeGraph = Object.freeze({
    TYPES: TYPES, CATEGORIES: CATEGORIES, TRANSFORMS: TRANSFORMS,
    typeFor: typeFor, typeMeta: typeMeta, transformsFor: transformsFor, moduleRootType: moduleRootType,
    create: create, addNode: addNode, addEdge: addEdge, stats: stats, limit: limit, degrees: degrees,
    fromDeep: fromDeep, fromRun: fromRun, fromRuns: fromRuns, fromCase: fromCase, addEntities: addEntities, addBreaches: addBreaches,
    toJSON: toJSON, toGraphML: toGraphML, toCSV: toCSV, independence: independence,
    layout: { organic: layoutOrganic, hierarchy: layoutHierarchy, circular: layoutCircular }, sanitize: sanitize, components: components, frameFor: frameFor, labelBox: footprint,
    mount: mount, setPivot: setPivot
  });
})();
