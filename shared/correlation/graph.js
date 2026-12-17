'use strict';
/*
 * Lattice correlation: entity/relationship graph with a bidirectional index.
 *
 * The graph wraps plain data ({entities: {key: Entity}, relationships: {id:
 * Relationship}}) so the same object can be persisted by investigations and
 * analysed here without conversion. Adding an entity that normalizes to an
 * existing key merges into it (deduplication by construction); merging two
 * different keys is an explicit, provenance-recording operation.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./entities.js'), require('./relationships.js'));
  else { var ns = root.LatticeCorrelation = root.LatticeCorrelation || {}; ns.graph = factory(ns.entities, ns.relationships); }
})(typeof globalThis === 'object' ? globalThis : this, function (E, R) {
  var MAX_SOURCES = 24, MAX_INV = 200, MAX_PROPS = 40;

  function iso(v) { return R.isoTime(v); }

  function cleanProps(props) {
    var out = {};
    if (!props || typeof props !== 'object') return out;
    var n = 0;
    for (var k in props) {
      if (n >= MAX_PROPS) break;
      if (!Object.prototype.hasOwnProperty.call(props, k) || /^(__proto__|constructor|prototype)$/.test(k)) continue;
      var v = props[k];
      if (v == null || v === '') continue;
      if (typeof v === 'string') v = v.slice(0, 500);
      else if (typeof v !== 'number' && typeof v !== 'boolean') { try { v = JSON.stringify(v).slice(0, 500); } catch (_) { continue; } }
      out[String(k).slice(0, 60)] = v; n++;
    }
    return out;
  }

  function Graph(data) {
    data = data || {};
    this.entities = data.entities && typeof data.entities === 'object' ? data.entities : {};
    this.relationships = data.relationships && typeof data.relationships === 'object' ? data.relationships : {};
    this._adj = null;
  }

  Graph.prototype.data = function () { return { entities: this.entities, relationships: this.relationships }; };

  Graph.prototype.index = function () {
    if (this._adj) return this._adj;
    var adj = Object.create(null);
    for (var k in this.entities) adj[k] = [];
    for (var id in this.relationships) {
      var r = this.relationships[id];
      if (!adj[r.source]) adj[r.source] = [];
      if (!adj[r.target]) adj[r.target] = [];
      adj[r.source].push(id); adj[r.target].push(id);
    }
    this._adj = adj;
    return adj;
  };

  /* upsertEntity(type, value, {source, investigation, props, at}) -> {entity, created} */
  Graph.prototype.upsertEntity = function (type, value, opts) {
    opts = opts || {};
    var n = E.normalize(type, value);
    if (!n.value) return null;
    var at = iso(opts.at);
    var e = this.entities[n.key], created = false;
    if (!e) {
      e = { key: n.key, type: n.type, value: n.value, display: n.display, valid: n.valid, firstSeen: at, lastSeen: at, sources: [], investigations: [], props: {} };
      if (n.notes.length) e.props.normalization = n.notes.join('; ');
      this.entities[n.key] = e; created = true;
      if (this._adj) this._adj[n.key] = [];
    } else {
      if (at < e.firstSeen) e.firstSeen = at;
      if (at > e.lastSeen) e.lastSeen = at;
    }
    if (opts.source && e.sources.indexOf(String(opts.source)) < 0 && e.sources.length < MAX_SOURCES) e.sources.push(String(opts.source).slice(0, 120));
    if (opts.investigation && e.investigations.indexOf(String(opts.investigation)) < 0 && e.investigations.length < MAX_INV) e.investigations.push(String(opts.investigation));
    var p = cleanProps(opts.props);
    for (var k in p) if (e.props[k] == null && Object.keys(e.props).length < MAX_PROPS) e.props[k] = p[k];
    return { entity: e, created: created };
  };

  /* addRelationship(relInput) -> {relationship, created}; relInput as R.create */
  Graph.prototype.addRelationship = function (input) {
    var rel = input && input.id && input.provenance ? input : R.create(input);
    if (!this.entities[rel.source] || !this.entities[rel.target]) throw new Error('Both endpoints must exist before linking');
    var existing = this.relationships[rel.id];
    if (existing) { this.relationships[rel.id] = R.merge(existing, rel); return { relationship: this.relationships[rel.id], created: false }; }
    this.relationships[rel.id] = rel;
    if (this._adj) { this._adj[rel.source].push(rel.id); this._adj[rel.target].push(rel.id); }
    return { relationship: rel, created: true };
  };

  /* Bidirectional traversal: every relationship touching key, with the neighbour and direction. */
  Graph.prototype.neighbors = function (key, filter) {
    var adj = this.index(), out = [], seen = Object.create(null);
    (adj[key] || []).forEach(function (id) {
      if (seen[id]) return; seen[id] = true;
      var r = this.relationships[id]; if (!r) return;
      if (filter && !filter(r)) return;
      out.push({ relationship: r, neighbor: r.source === key ? r.target : r.source, direction: r.source === key ? 'out' : 'in' });
    }, this);
    return out;
  };

  /*
   * Safe merge of two entities of the same type: the loser's relationships
   * are re-pointed to the survivor, self-links dropped, sources and
   * investigations unioned, and the merge recorded in survivor.mergedFrom.
   * Returns an undo record.
   */
  Graph.prototype.mergeEntities = function (keepKey, dropKey, info) {
    var keep = this.entities[keepKey], drop = this.entities[dropKey];
    if (!keep || !drop) throw new Error('Both entities must exist');
    if (keepKey === dropKey) throw new Error('Cannot merge an entity into itself');
    if (keep.type !== drop.type) throw new Error('Only entities of the same type can be merged');
    var undo = { keep: JSON.parse(JSON.stringify(keep)), drop: JSON.parse(JSON.stringify(drop)), relationships: {} };
    var self = this;
    Object.keys(this.relationships).forEach(function (id) {
      var r = self.relationships[id];
      if (r.source !== dropKey && r.target !== dropKey) return;
      undo.relationships[id] = JSON.parse(JSON.stringify(r));
      delete self.relationships[id];
      var src = r.source === dropKey ? keepKey : r.source, tgt = r.target === dropKey ? keepKey : r.target;
      if (src === tgt) return;
      var moved = JSON.parse(JSON.stringify(r));
      moved.source = src; moved.target = tgt;
      if (R.isSymmetric(moved.type) && moved.source > moved.target) { var t = moved.source; moved.source = moved.target; moved.target = t; }
      moved.id = R.relationshipId(moved.source, moved.type, moved.target);
      if (!(moved.id in undo.relationships)) undo.relationships[moved.id] = self.relationships[moved.id] ? JSON.parse(JSON.stringify(self.relationships[moved.id])) : null;
      self.relationships[moved.id] = self.relationships[moved.id] ? R.merge(self.relationships[moved.id], moved) : moved;
    });
    drop.sources.forEach(function (s) { if (keep.sources.indexOf(s) < 0 && keep.sources.length < MAX_SOURCES) keep.sources.push(s); });
    drop.investigations.forEach(function (s) { if (keep.investigations.indexOf(s) < 0) keep.investigations.push(s); });
    if (drop.firstSeen < keep.firstSeen) keep.firstSeen = drop.firstSeen;
    if (drop.lastSeen > keep.lastSeen) keep.lastSeen = drop.lastSeen;
    keep.mergedFrom = (keep.mergedFrom || []).concat([{ key: dropKey, display: drop.display, at: iso(info && info.at), reason: String((info && info.reason) || 'analyst merge').slice(0, 300), by: String((info && info.by) || 'analyst').slice(0, 80) }]).slice(-50);
    delete this.entities[dropKey];
    this._adj = null;
    return undo;
  };

  Graph.prototype.undoMerge = function (undo) {
    var self = this;
    Object.keys(undo.relationships).forEach(function (id) { delete self.relationships[id]; });
    Object.keys(undo.relationships).forEach(function (id) { if (undo.relationships[id]) self.relationships[id] = undo.relationships[id]; });
    this.entities[undo.keep.key] = undo.keep;
    this.entities[undo.drop.key] = undo.drop;
    this._adj = null;
  };

  Graph.prototype.removeEntity = function (key) {
    if (!this.entities[key]) return false;
    var self = this;
    Object.keys(this.relationships).forEach(function (id) { var r = self.relationships[id]; if (r.source === key || r.target === key) delete self.relationships[id]; });
    delete this.entities[key];
    this._adj = null;
    return true;
  };

  /* Plain {nodes, edges} view for algorithms and the renderer. */
  Graph.prototype.toPlain = function (filter) {
    var nodes = Object.keys(this.entities), edges = [];
    for (var id in this.relationships) { var r = this.relationships[id]; if (!filter || filter(r)) edges.push({ id: id, source: r.source, target: r.target, classification: r.classification, type: r.type }); }
    return { nodes: nodes, edges: edges };
  };

  function create(data) { return new Graph(data); }
  return { Graph: Graph, create: create, cleanProps: cleanProps };
});
