'use strict';
/*
 * Lattice correlation: evidence-backed relationships.
 *
 * Every relationship keeps its source, target, type, provenance (provider or
 * collection method, run, observation time), supporting evidence, the
 * investigations it belongs to and an explicit classification. Confidence is
 * derived from that record and returned with the factors that produced it;
 * it is never stored as an independent fact.
 *
 * A possible association is never promoted to an established identity by
 * the machine: identity-type relationships stay inferred or candidate until
 * an analyst confirms them.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.LatticeCorrelation = root.LatticeCorrelation || {}).relationships = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var CLASSIFICATIONS = ['observed', 'provider-reported', 'inferred', 'candidate', 'disputed', 'analyst-confirmed'];
  var LABELS = { observed: 'Observed', 'provider-reported': 'Provider-reported', inferred: 'Inferred', candidate: 'Candidate', disputed: 'Disputed', 'analyst-confirmed': 'Analyst-confirmed' };
  // Strength of machine evidence; analyst states are handled separately.
  var MACHINE_RANK = { candidate: 1, inferred: 2, 'provider-reported': 3, observed: 4 };
  var BASE = { observed: 0.7, 'provider-reported': 0.55, inferred: 0.35, candidate: 0.2, disputed: 0.05, 'analyst-confirmed': 0.9 };
  // Relationships that would assert two identifiers belong to one person or mailbox.
  var IDENTITY_TYPES = { 'possible same person': 1, 'same person': 1, 'same mailbox': 1, 'alias of': 1, 'same identity': 1, 'possible same mailbox': 1 };
  // Relationship types that read the same in both directions.
  var SYMMETRIC = { 'co-occurs': 1, 'shared identifier': 1, 'same mailbox': 1, 'possible same mailbox': 1, 'possible same person': 1, 'same person': 1, 'co-hosted': 1, 'shares infrastructure': 1, 'related case': 1 };
  var STALE_DAYS = 365;
  var MAX_PROVENANCE = 40, MAX_EVIDENCE = 40;

  function fromLegacyKind(kind) {
    var k = String(kind || '').toLowerCase();
    if (k === 'observed') return 'observed';
    if (k === 'provider' || k === 'provider-reported') return 'provider-reported';
    if (k === 'inferred') return 'inferred';
    if (k === 'disputed') return 'disputed';
    if (k === 'analyst-confirmed' || k === 'confirmed') return 'analyst-confirmed';
    return 'candidate'; // 'candidate', 'asserted' and anything unknown
  }

  function hashId(s) {
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13); }
    return 'r' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }

  function isSymmetric(type) { return !!SYMMETRIC[String(type || '').toLowerCase()]; }
  function isIdentityType(type) { return !!IDENTITY_TYPES[String(type || '').toLowerCase()]; }

  function relationshipId(source, type, target) {
    var t = String(type || 'linked').toLowerCase();
    var a = source, b = target;
    if (isSymmetric(t) && a > b) { var x = a; a = b; b = x; }
    return hashId(a + '|' + t + '|' + b);
  }

  // RFC 3339 UTC timestamp built from UTC fields, so ordering by string works
  // regardless of how the host formats Date.prototype.toISOString.
  function isoTime(v) {
    var d = v instanceof Date ? v : new Date(v == null ? Date.now() : (typeof v === 'string' && !isNaN(Date.parse(v)) ? Date.parse(v) : v));
    if (isNaN(d)) d = new Date();
    var p = function (n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; };
    var y = d.getUTCFullYear();
    return (y < 0 ? '-' + p(-y, 6) : y > 9999 ? '+' + p(y, 6) : p(y, 4)) + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + 'T' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()) + '.' + p(d.getUTCMilliseconds(), 3) + 'Z';
  }
  function iso(v) { return isoTime(v); }

  function capMachineClassification(type, classification) {
    if (isIdentityType(type) && (classification === 'observed' || classification === 'provider-reported')) return 'inferred';
    return classification;
  }

  /*
   * create({source, target, type, classification|kind, provider, method, runId, observedAt, evidence, investigation})
   * source/target are entity keys. Throws when provenance is missing: a
   * relationship without a provider or collection method is not accepted.
   */
  function create(o) {
    if (!o || !o.source || !o.target) throw new Error('Relationship needs a source and a target entity');
    if (o.source === o.target) throw new Error('Relationship endpoints must differ');
    var provider = o.provider ? String(o.provider).slice(0, 120) : null, method = o.method ? String(o.method).slice(0, 120) : null;
    if (!provider && !method) throw new Error('Relationship needs provenance (provider or collection method)');
    var type = String(o.type || 'linked').slice(0, 80);
    var cls = o.classification && CLASSIFICATIONS.indexOf(o.classification) >= 0 ? o.classification : fromLegacyKind(o.kind);
    if (cls === 'analyst-confirmed' && !o.analyst) cls = 'candidate'; // only confirm() may confirm
    cls = capMachineClassification(type, cls);
    var at = iso(o.observedAt);
    var source = o.source, target = o.target;
    if (isSymmetric(type) && source > target) { var s = source; source = target; target = s; }
    var ev = (o.evidence || []).filter(Boolean).slice(0, MAX_EVIDENCE).map(normEvidence);
    var rel = {
      id: relationshipId(source, type, target), source: source, target: target, type: type, classification: cls,
      provenance: [{ provider: provider, method: method, runId: o.runId || null, observedAt: at, evidenceId: ev[0] ? ev[0].id : null }],
      evidence: ev, observedAt: at, firstObservedAt: at,
      investigations: o.investigation ? [String(o.investigation)] : (o.investigations || []).slice(0, 50).map(String)
    };
    if (o.analyst) rel.analyst = { by: String(o.analyst.by || 'analyst').slice(0, 80), at: iso(o.analyst.at), note: String(o.analyst.note || '').slice(0, 1000) };
    return rel;
  }

  function normEvidence(e) {
    var kind = ['provider-record', 'syntax', 'rule', 'analyst-note', 'snapshot'].indexOf(e.kind) >= 0 ? e.kind : 'provider-record';
    var summary = String(e.summary || '').slice(0, 500);
    return { id: e.id ? String(e.id).slice(0, 80) : hashId(kind + '|' + summary + '|' + (e.runId || '') + '|' + (e.ref || '')), kind: kind, summary: summary, runId: e.runId || null, ref: e.ref ? String(e.ref).slice(0, 300) : null };
  }

  /* Merge observation b into a (same id). Keeps all provenance and evidence. */
  function merge(a, b) {
    if (a.id !== b.id) throw new Error('Only the same relationship can be merged');
    var out = JSON.parse(JSON.stringify(a));
    var seenP = Object.create(null);
    out.provenance.forEach(function (p) { seenP[(p.provider || '') + '|' + (p.method || '') + '|' + (p.runId || '')] = true; });
    (b.provenance || []).forEach(function (p) { var k = (p.provider || '') + '|' + (p.method || '') + '|' + (p.runId || ''); if (!seenP[k] && out.provenance.length < MAX_PROVENANCE) { seenP[k] = true; out.provenance.push(p); } });
    var seenE = Object.create(null); out.evidence.forEach(function (e) { seenE[e.id] = true; });
    (b.evidence || []).forEach(function (e) { if (!seenE[e.id] && out.evidence.length < MAX_EVIDENCE) { seenE[e.id] = true; out.evidence.push(e); } });
    (b.investigations || []).forEach(function (i) { if (out.investigations.indexOf(i) < 0 && out.investigations.length < 50) out.investigations.push(i); });
    if (b.observedAt > out.observedAt) out.observedAt = b.observedAt;
    if (b.firstObservedAt < out.firstObservedAt) out.firstObservedAt = b.firstObservedAt;
    // Analyst decisions stick; otherwise take the strongest machine classification that has evidence.
    if (out.classification !== 'analyst-confirmed' && out.classification !== 'disputed') {
      if (b.classification === 'analyst-confirmed' || b.classification === 'disputed') { out.classification = b.classification; if (b.analyst) out.analyst = b.analyst; }
      else if ((MACHINE_RANK[b.classification] || 0) > (MACHINE_RANK[out.classification] || 0)) out.classification = capMachineClassification(out.type, b.classification);
    }
    return out;
  }

  function confirm(rel, analyst) {
    var out = JSON.parse(JSON.stringify(rel));
    out.classification = 'analyst-confirmed';
    out.analyst = { by: String((analyst && analyst.by) || 'analyst').slice(0, 80), at: iso(analyst && analyst.at), note: String((analyst && analyst.note) || '').slice(0, 1000) };
    out.evidence.push(normEvidence({ kind: 'analyst-note', summary: 'Confirmed by ' + out.analyst.by + (out.analyst.note ? ': ' + out.analyst.note : '') }));
    return out;
  }

  function dispute(rel, analyst) {
    var out = JSON.parse(JSON.stringify(rel));
    out.classification = 'disputed';
    out.analyst = { by: String((analyst && analyst.by) || 'analyst').slice(0, 80), at: iso(analyst && analyst.at), note: String((analyst && analyst.note) || '').slice(0, 1000) };
    out.evidence.push(normEvidence({ kind: 'analyst-note', summary: 'Disputed by ' + out.analyst.by + (out.analyst.note ? ': ' + out.analyst.note : '') }));
    return out;
  }

  /* Explainable confidence. now is injectable for tests. */
  function confidence(rel, now) {
    var factors = [];
    var base = BASE[rel.classification] == null ? 0.2 : BASE[rel.classification];
    factors.push({ id: 'classification', delta: base, detail: LABELS[rel.classification] + ' relationship' });
    var score = base, indep = independenceOf(rel);
    if (rel.classification !== 'disputed') {
      // Corroboration counts source families, not provider names: sources
      // that share upstream data (catalogs probing one site, breach indexes
      // carrying one dump) count once. See shared/source-families.js.
      var n = indep.count;
      if (n > 1) {
        // Username-only links (a handle matched on a site or to another
        // handle) weigh corroboration by handle rarity: many sources agreeing
        // on a common handle mean little. The weight is at most 1, and an
        // unknown rarity weighs 1, so this never raises a link.
        var c = Math.min(0.2, (n - 1) * 0.08), ur = indep.usernameRarity, wt = ur && ur.weight < 1 ? ur.weight : 1;
        c = Math.round(c * wt * 100) / 100;
        score += c; factors.push({ id: 'corroboration', delta: c, detail: n + ' independent sources reported it' + (wt < 1 ? ' (weighed ' + wt + ': ' + ur.label.toLowerCase() + ')' : '') });
      }
      var evidenceCount = (rel.evidence || []).filter(function (e) { return e.kind !== 'analyst-note'; }).length;
      if (evidenceCount >= 2) { var e2 = Math.min(0.06, (evidenceCount - 1) * 0.02); score += e2; factors.push({ id: 'evidence', delta: e2, detail: evidenceCount + ' supporting evidence items' }); }
      else if (evidenceCount === 0 && rel.classification !== 'analyst-confirmed') { score -= 0.1; factors.push({ id: 'no-evidence', delta: -0.1, detail: 'No supporting evidence attached' }); }
      var t = now == null ? Date.now() : (now instanceof Date ? now.getTime() : Number(now));
      var age = (t - Date.parse(rel.observedAt)) / 86400000;
      if (age > STALE_DAYS && rel.classification !== 'analyst-confirmed') { score -= 0.1; factors.push({ id: 'stale', delta: -0.1, detail: 'Last observed ' + Math.floor(age) + ' days ago' }); }
    }
    if (isIdentityType(rel.type) && rel.classification !== 'analyst-confirmed' && score > 0.45) {
      factors.push({ id: 'identity-cap', delta: 0.45 - score, detail: 'Identity links stay below high confidence until an analyst confirms them' });
      score = 0.45;
    }
    score = Math.max(0, Math.min(1, Math.round(score * 100) / 100));
    return { score: score, label: score >= 0.7 ? 'high' : score >= 0.4 ? 'moderate' : 'low', factors: factors, independence: indep };
  }

  function sourceFamilies() {
    if (typeof module === 'object' && module.exports) { try { return require('../source-families.js'); } catch (_) { return null; } }
    var g = typeof globalThis === 'object' ? globalThis : typeof self === 'object' ? self : null;
    return g && g.LatticeSourceFamilies || null;
  }
  function usernameRarity() {
    if (typeof module === 'object' && module.exports) { try { return require('../username-rarity.js'); } catch (_) { return null; } }
    var g = typeof globalThis === 'object' ? globalThis : typeof self === 'object' ? self : null;
    return g && g.LatticeUsernameRarity || null;
  }
  /* The handle of a username-only link: an alias joined to a URL (a profile
     on a site) or to another alias. Other links carry other evidence. */
  function usernameOnlyHandle(rel) {
    var a = String(rel.source || ''), b = String(rel.target || '');
    var ta = a.split(':')[0], tb = b.split(':')[0];
    if (ta === 'alias' && (tb === 'url' || tb === 'alias')) return a.slice(6);
    if (tb === 'alias' && ta === 'url') return b.slice(6);
    return null;
  }
  /* Independent-source score of a relationship: distinct source families in
     its provenance. Descriptive only; it never changes the classification. */
  function independenceOf(rel) {
    var names = (rel.provenance || []).map(function (p) { return p.provider || p.method || null; }).filter(Boolean);
    var SF = sourceFamilies();
    if (SF) {
      // A link that ends on a URL names the site, so catalog, Holehe and
      // Digital Footprint sources narrow to that site's family, exactly as
      // the entity graph does for the same link.
      var url = null;
      [rel.target, rel.source].forEach(function (id) { if (!url && typeof id === 'string' && id.indexOf('url:') === 0) url = id.slice(4); });
      var sc = SF.score(url ? names.map(function (nm) { return { name: nm, url: url }; }) : names);
      var UR = usernameRarity(), h = usernameOnlyHandle(rel);
      return UR && h ? UR.weigh(sc, UR.score(h)) : sc;
    }
    var seen = Object.create(null);
    names.forEach(function (x) { seen[String(x).toLowerCase()] = true; });
    var k = Object.keys(seen).length;
    return { count: k, strength: k >= 3 ? 'three-plus' : k === 2 ? 'two' : k ? 'single' : 'none', label: k >= 2 ? k + ' independent sources' : k ? 'Single source' : 'No independent source', families: [], excluded: [], descriptive: true };
  }

  return { CLASSIFICATIONS: CLASSIFICATIONS, LABELS: LABELS, create: create, merge: merge, confirm: confirm, dispute: dispute,
    confidence: confidence, independence: independenceOf, fromLegacyKind: fromLegacyKind, relationshipId: relationshipId, isSymmetric: isSymmetric,
    isIdentityType: isIdentityType, hashId: hashId, normEvidence: normEvidence, isoTime: isoTime };
});
