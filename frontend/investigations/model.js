'use strict';
/*
 * Lattice investigations: the persistent workspace model behind Cases.
 *
 * A case (lattice.cases.v1) keeps its id, title and linked runs exactly as
 * before. Its investigation (lattice.investigations.v1, keyed by case id)
 * adds entities, evidence-backed relationships, notes, annotations, evidence
 * snapshots, historical lookup records and a chronological event timeline.
 * Pure functions over plain objects; persistence lives in store.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/correlation/graph.js'), require('../../shared/correlation/relationships.js'));
  else { var ns = root.LatticeInvestigations = root.LatticeInvestigations || {}; ns.model = factory(root.LatticeCorrelation.graph, root.LatticeCorrelation.relationships); }
})(typeof globalThis === 'object' ? globalThis : this, function (G, R) {
  var SCHEMA = 1;
  var LIMITS = { entities: 5000, relationships: 15000, notes: 500, annotations: 2000, evidence: 400, lookups: 1000, timeline: 5000, text: 4000 };
  var EVENT_TYPES = ['lookup', 'entity', 'relationship', 'evidence', 'annotation', 'note', 'edit', 'export', 'migration', 'merge'];

  function now(v) { return R.isoTime(v); }
  var counter = 0;
  function uid(prefix) {
    var rnd = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 12) + (++counter).toString(36);
    return (prefix || 'id') + '-' + rnd;
  }
  function text(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max || LIMITS.text); }

  function create(caseRecord, at) {
    var t = now(at);
    return { id: String(caseRecord.id), title: text(caseRecord.title || 'Untitled case', 120), schema: SCHEMA, status: 'open', createdAt: t, updatedAt: t,
      entities: {}, relationships: {}, notes: [], annotations: [], evidence: [], lookups: [], timeline: [] };
  }

  function event(inv, type, summary, refs, provenance, at) {
    if (EVENT_TYPES.indexOf(type) < 0) throw new Error('Unknown event type ' + type);
    var ev = { id: uid('ev'), at: now(at), type: type, summary: text(summary, 400), refs: refs || {}, provenance: { actor: (provenance && provenance.actor) || 'analyst', method: text((provenance && provenance.method) || 'workspace', 120) } };
    inv.timeline.push(ev);
    if (inv.timeline.length > LIMITS.timeline) inv.timeline.splice(0, inv.timeline.length - LIMITS.timeline);
    inv.updatedAt = ev.at > inv.updatedAt ? ev.at : inv.updatedAt;
    return ev;
  }

  /*
   * Bring an existing case into the workspace: its manual entities and
   * connections become entities and relationships (case "asserted" links are
   * candidates until confirmed), linked runs become lookup records.
   */
  function migrateCase(caseRecord, savedRuns, at) {
    var inv = create(caseRecord, at), g = G.create(inv), t = now(at);
    var map = Object.create(null);
    var graph = caseRecord.graph || { nodes: [], edges: [] };
    (graph.nodes || []).forEach(function (n) {
      var r = g.upsertEntity(n.type || 'phrase', n.label, { source: 'case graph', investigation: inv.id, at: t, props: { caseNodeId: n.id } });
      if (r) map[n.id] = r.entity.key;
    });
    (graph.edges || []).forEach(function (e) {
      var a = map[e.from], b = map[e.to];
      if (!a || !b || a === b) return;
      g.addRelationship({ source: a, target: b, type: e.label || 'linked', classification: R.fromLegacyKind(e.kind), method: 'case connection', runId: e.runId || null, observedAt: t, investigation: inv.id,
        evidence: [{ kind: 'analyst-note', summary: e.note ? 'Case note: ' + e.note : 'Connection recorded in the case (' + e.kind + ')', runId: e.runId || null }] });
    });
    (caseRecord.runIds || []).forEach(function (id) {
      var r = (savedRuns || []).find(function (x) { return x.id === id; });
      inv.lookups.push({ runId: id, module: r ? r.module : null, query: r ? text(r.query, 300) : null, at: r && r.at ? now(r.at) : null, status: r ? text(r.status, 40) : 'unavailable in History' });
    });
    (caseRecord.hypotheses || []).forEach(function (h) {
      inv.notes.push({ id: uid('note'), text: text('Hypothesis: ' + h.statement + (h.evidence || []).map(function (e) { return '\n- ' + (e.side === 'for' ? 'For: ' : 'Against: ') + e.text; }).join('')), at: t, updatedAt: t, origin: 'case hypothesis' });
    });
    event(inv, 'migration', 'Workspace created from case "' + inv.title + '": ' + Object.keys(inv.entities).length + ' entities, ' + Object.keys(inv.relationships).length + ' connections, ' + inv.lookups.length + ' linked runs', {}, { actor: 'system', method: 'case migration' }, t);
    return inv;
  }

  function addNote(inv, body, at) {
    var t = text(body).trim(); if (!t) return null;
    if (inv.notes.length >= LIMITS.notes) throw new Error('Note limit reached');
    var n = { id: uid('note'), text: t, at: now(at), updatedAt: now(at) };
    inv.notes.push(n);
    event(inv, 'note', 'Note added', { noteId: n.id }, { actor: 'analyst', method: 'note' }, at);
    return n;
  }
  function editNote(inv, id, body, at) {
    var n = inv.notes.find(function (x) { return x.id === id; }); if (!n) return null;
    n.text = text(body).trim(); n.updatedAt = now(at);
    event(inv, 'edit', 'Note edited', { noteId: id }, { actor: 'analyst', method: 'note' }, at);
    return n;
  }
  function deleteNote(inv, id, at) {
    var i = inv.notes.findIndex(function (x) { return x.id === id; }); if (i < 0) return false;
    inv.notes.splice(i, 1);
    event(inv, 'edit', 'Note deleted', { noteId: id }, { actor: 'analyst', method: 'note' }, at);
    return true;
  }

  function annotate(inv, target, body, at) {
    if (!target || (target.kind !== 'entity' && target.kind !== 'relationship')) throw new Error('Annotation target must be an entity or relationship');
    var exists = target.kind === 'entity' ? inv.entities[target.ref] : inv.relationships[target.ref];
    if (!exists) throw new Error('Annotation target not found');
    var t = text(body).trim(); if (!t) return null;
    if (inv.annotations.length >= LIMITS.annotations) throw new Error('Annotation limit reached');
    var a = { id: uid('ann'), target: { kind: target.kind, ref: String(target.ref) }, text: t, at: now(at) };
    inv.annotations.push(a);
    event(inv, 'annotation', 'Annotated ' + (target.kind === 'entity' ? exists.display || exists.value : exists.type), target.kind === 'entity' ? { entityKey: target.ref } : { relId: target.ref }, { actor: 'analyst', method: 'annotation' }, at);
    return a;
  }

  /* Analyst decisions on relationships. */
  function setClassification(inv, relId, decision, analyst, at) {
    var rel = inv.relationships[relId]; if (!rel) throw new Error('Relationship not found');
    var next = decision === 'confirm' ? R.confirm(rel, analyst) : decision === 'dispute' ? R.dispute(rel, analyst) : null;
    if (!next) throw new Error('Decision must be confirm or dispute');
    inv.relationships[relId] = next;
    event(inv, 'relationship', (decision === 'confirm' ? 'Confirmed ' : 'Disputed ') + rel.type + ' link', { relId: relId }, { actor: 'analyst', method: 'classification' }, at);
    return next;
  }

  function addManualEntity(inv, type, value, at) {
    var g = G.create(inv), r = g.upsertEntity(type, value, { source: 'analyst', investigation: inv.id, at: at });
    if (!r) return null;
    if (r.created) event(inv, 'entity', 'Analyst added ' + r.entity.type + ' ' + r.entity.display, { entityKey: r.entity.key }, { actor: 'analyst', method: 'manual' }, at);
    return r.entity;
  }

  function addManualRelationship(inv, source, target, type, classification, note, at) {
    var allowed = ['observed', 'inferred', 'candidate'];
    var g = G.create(inv);
    var r = g.addRelationship({ source: source, target: target, type: type || 'linked', classification: allowed.indexOf(classification) >= 0 ? classification : 'candidate', method: 'analyst', observedAt: at, investigation: inv.id,
      evidence: [{ kind: 'analyst-note', summary: note ? text(note, 500) : 'Recorded by the analyst' }] });
    event(inv, 'relationship', 'Analyst linked ' + source + ' → ' + target + ' (' + r.relationship.classification + ')', { relId: r.relationship.id }, { actor: 'analyst', method: 'manual' }, at);
    return r.relationship;
  }

  function mergeEntities(inv, keepKey, dropKey, reason, at) {
    var g = G.create(inv), undo = g.mergeEntities(keepKey, dropKey, { reason: reason, by: 'analyst', at: at });
    inv.annotations.forEach(function (a) { if (a.target.kind === 'entity' && a.target.ref === dropKey) a.target.ref = keepKey; });
    event(inv, 'merge', 'Merged ' + dropKey + ' into ' + keepKey + (reason ? ': ' + reason : ''), { entityKey: keepKey, mergedKey: dropKey }, { actor: 'analyst', method: 'merge' }, at);
    return undo;
  }

  function removeEntity(inv, key, at) {
    var e = inv.entities[key]; if (!e) return false;
    G.create(inv).removeEntity(key);
    inv.annotations = inv.annotations.filter(function (a) { return !(a.target.kind === 'entity' && a.target.ref === key); });
    event(inv, 'edit', 'Removed ' + e.type + ' ' + e.display + ' from the workspace', { entityKey: key }, { actor: 'analyst', method: 'manual' }, at);
    return true;
  }

  /* Chronological timeline, optionally filtered by type or by entity. */
  function timeline(inv, filter) {
    filter = filter || {};
    return inv.timeline.filter(function (e) {
      if (filter.types && filter.types.indexOf(e.type) < 0) return false;
      if (filter.entityKey && e.refs.entityKey !== filter.entityKey) return false;
      if (filter.from && e.at < filter.from) return false;
      if (filter.to && e.at > filter.to) return false;
      return true;
    }).slice().sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
  }

  /* Structural validation of a stored investigation; returns a list of problems (empty = valid). */
  function validate(inv) {
    var p = [];
    if (!inv || typeof inv !== 'object') return ['not an object'];
    if (typeof inv.id !== 'string' || !inv.id) p.push('id');
    ['entities', 'relationships'].forEach(function (k) { if (!inv[k] || typeof inv[k] !== 'object' || Array.isArray(inv[k])) p.push(k); });
    ['notes', 'annotations', 'evidence', 'lookups', 'timeline'].forEach(function (k) { if (!Array.isArray(inv[k])) p.push(k); });
    if (p.length) return p;
    if (Object.keys(inv.entities).length > LIMITS.entities) p.push('too many entities');
    if (Object.keys(inv.relationships).length > LIMITS.relationships) p.push('too many relationships');
    Object.keys(inv.entities).forEach(function (k) { var e = inv.entities[k]; if (!e || e.key !== k || typeof e.type !== 'string' || typeof e.value !== 'string') p.push('entity ' + k); });
    Object.keys(inv.relationships).forEach(function (id) {
      var r = inv.relationships[id];
      if (!r || r.id !== id || !inv.entities[r.source] || !inv.entities[r.target]) p.push('relationship ' + id);
      else if (R.CLASSIFICATIONS.indexOf(r.classification) < 0 || !Array.isArray(r.provenance) || !r.provenance.length) p.push('relationship provenance ' + id);
    });
    inv.timeline.forEach(function (e, i) { if (!e || typeof e.at !== 'string' || EVENT_TYPES.indexOf(e.type) < 0) p.push('event ' + i); });
    return p.slice(0, 20);
  }

  /*
   * Cross-case references: for every entity in inv, the other investigations
   * holding the same entity key.
   */
  function crossReferences(inv, all) {
    var out = {};
    Object.keys(inv.entities).forEach(function (k) {
      var others = [];
      Object.keys(all || {}).forEach(function (id) { if (id !== inv.id && all[id] && all[id].entities && all[id].entities[k]) others.push({ id: id, title: all[id].title }); });
      if (others.length) out[k] = others;
    });
    return out;
  }

  return { SCHEMA: SCHEMA, LIMITS: LIMITS, EVENT_TYPES: EVENT_TYPES, create: create, event: event, migrateCase: migrateCase, addNote: addNote, editNote: editNote, deleteNote: deleteNote,
    annotate: annotate, setClassification: setClassification, addManualEntity: addManualEntity, addManualRelationship: addManualRelationship, mergeEntities: mergeEntities,
    removeEntity: removeEntity, timeline: timeline, validate: validate, crossReferences: crossReferences, uid: uid, now: now, text: text };
});
