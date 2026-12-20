'use strict';
/*
 * Lattice key and ORCID IDs as evidence: the user IDs on OpenPGP keys and the
 * public ORCID records an email lookup found, read as identifiers their
 * holder bound together.
 *
 * Sources (email results only, read from what the run already fetched):
 *   keys.openpgp.org  - publishes only user IDs whose address the key holder
 *                       verified, so another address on the same key was
 *                       verified by the same holder ("Verified on key");
 *   Ubuntu keyserver  - anyone can upload a key with any user ID, so every
 *                       user ID there is a claim ("Claimed on key");
 *   ORCID             - the iD, names and public emails of a record whose
 *                       owner made the queried address public ("Public record").
 * Names in user IDs are never verified by any keyserver: always claims.
 * A revoked key is history: its user IDs are kept, marked "Revoked key".
 * Names across keys and ORCID records are compared: the same name is support;
 * different names are "Not comparable" (people use other names), never a
 * conflict. No key or record is unknown, never a negative. Nothing here
 * changes a score or makes a candidate an identity.
 *
 * Node and browser (window.LatticeKeyUids). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeKeyUids = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var SCHEMA = 'lattice-key-uids/1';
  var NOTE = 'Names, addresses and IDs bound to the same OpenPGP key or ORCID record. keys.openpgp.org publishes only addresses the key holder verified; other keyservers and every name are claims. A key shows what someone published, not that they still control it. Leads to review: none changes a score or decides identity, and no key or record is not a negative.';
  var SOURCES = {
    'keys.openpgp.org verified key': { id: 'openpgp', label: 'keys.openpgp.org', verifies: true },
    'Ubuntu keyserver OpenPGP key': { id: 'ubuntu', label: 'Ubuntu keyserver', verifies: false },
    'ORCID public researcher record': { id: 'orcid', label: 'ORCID', verifies: false },
  };
  var STRENGTH = { verified: 'Verified on key', claimed: 'Claimed on key', record: 'Public record', revoked: 'Revoked key' };
  var KIND = { email: 'Email', name: 'Name', orcid: 'ORCID iD', key: 'OpenPGP key' };
  var MAX = 40, SHOW = 10;
  var EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  var ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

  function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 160); }
  /* "Name (comment) <addr>" -> { name, comment, email } (each may be null). */
  function parseUid(uid) {
    var s = str(uid), m = /^(.*?)\s*<([^<>]*)>\s*$/.exec(s), name = s, email = null, comment = null, c;
    if (m) { name = m[1]; email = m[2].trim().toLowerCase(); }
    else if (EMAIL_RE.test(s)) { name = ''; email = s.toLowerCase(); }
    if ((c = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(name))) { name = c[1]; comment = c[2].trim() || null; }
    name = name.replace(/^["']|["']$/g, '').trim();
    if (email && !EMAIL_RE.test(email)) email = null;
    if (!/\p{L}/u.test(name) || EMAIL_RE.test(name)) name = '';
    return { name: name || null, comment: comment, email: email };
  }
  /* Name tokens, lower case, accents removed; single letters (initials) dropped. */
  function nameKey(n) {
    var s = str(n).toLowerCase();
    try { s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (_) {}
    return s.split(/[^\p{L}\p{N}]+/u).filter(function (t) { return t.length > 1; }).sort().join(' ');
  }
  function sameName(a, b) {
    var x = nameKey(a).split(' '), y = nameKey(b).split(' ');
    if (!x[0] || !y[0]) return null;
    var small = x.length <= y.length ? x : y, big = small === x ? y : x;
    var hit = small.filter(function (t) { return big.indexOf(t) >= 0; }).length;
    if (small.length >= 2 && hit === small.length) return true;
    if (small.length === 1 && big.length === 1) return hit === 1;
    return small.length >= 2 ? false : null;
  }

  function forRun(r) {
    var out = { schema: SCHEMA, note: NOTE, query: null, keys: [], records: [], evidence: [], names: { state: 'unknown', text: '' }, sources: [], counts: { keys: 0, records: 0, evidence: 0 } };
    if (!r || typeof r !== 'object' || r.source !== 'email' || !r.data || !Array.isArray(r.data.sources)) return out;
    var q = str(r.query).toLowerCase();
    out.query = q || null;
    var ev = Object.create(null);
    function add(kind, value, strength, via, from) {
      value = str(value, 160);
      if (!value || (kind === 'email' && value === q)) return;
      var k = kind + '|' + (kind === 'name' ? nameKey(value) : value.toLowerCase());
      if (k === kind + '|') return;
      var rank = { verified: 3, record: 2, claimed: 1, revoked: 0 };
      var e = ev[k];
      if (!e) { if (out.evidence.length >= MAX) return; e = ev[k] = { kind: kind, label: KIND[kind], value: value, strength: strength, strengthLabel: STRENGTH[strength], via: [], from: [] }; out.evidence.push(e); }
      else if (rank[strength] > rank[e.strength]) { e.strength = strength; e.strengthLabel = STRENGTH[strength]; }
      if (e.via.indexOf(via) < 0) e.via.push(via);
      if (from && e.from.indexOf(from) < 0 && e.from.length < 5) e.from.push(from);
    }
    r.data.sources.forEach(function (s) {
      var meta = s && SOURCES[s.name];
      if (!meta) return;
      var st = s.status === 'ok' && s.data ? 'found' : (s.status === 'empty' || s.status === 'not_found' ? 'none' : 'unknown');
      out.sources.push({ name: meta.label, state: st });
      if (st !== 'found') return;
      if (meta.id === 'orcid') {
        (Array.isArray(s.data.records) ? s.data.records : []).slice(0, 10).forEach(function (x) {
          if (!x || !ORCID_RE.test(String(x.orcid || ''))) return;
          var rec = { orcid: x.orcid, name: str(x.name, 120) || null, otherNames: (Array.isArray(x.otherNames) ? x.otherNames : []).map(function (v) { return str(v, 120); }).filter(Boolean).slice(0, 5), emails: (Array.isArray(x.emails) ? x.emails : []).map(function (v) { return str(v).toLowerCase(); }).filter(function (v) { return EMAIL_RE.test(v); }).slice(0, 5), url: 'https://orcid.org/' + x.orcid };
          out.records.push(rec);
          add('orcid', rec.orcid, 'record', meta.label, rec.orcid);
          if (rec.name) add('name', rec.name, 'record', meta.label, rec.orcid);
          rec.otherNames.forEach(function (n) { add('name', n, 'record', meta.label, rec.orcid); });
          rec.emails.forEach(function (m) { add('email', m, 'record', meta.label, rec.orcid); });
        });
        return;
      }
      (Array.isArray(s.data.keys) ? s.data.keys : []).slice(0, 10).forEach(function (k) {
        if (!k || !Array.isArray(k.uids) || !k.uids.length) return;
        var fp = /^[0-9A-F]{16,64}$/.test(String(k.fingerprint || '')) ? k.fingerprint : null;
        var uids = k.uids.concat(Array.isArray(k.otherUids) ? k.otherUids : []).slice(0, 12).map(function (u) { var p = parseUid(u); p.uid = str(u); p.matches = !!(p.email && p.email === q); return p; });
        var key = { fingerprint: fp, server: meta.label, verified: meta.verifies, revoked: !!k.revoked, created: typeof k.created === 'string' ? k.created.slice(0, 10) : null, uids: uids };
        out.keys.push(key);
        var from = fp ? fp.slice(-16) : null;
        if (fp) add('key', fp, k.revoked ? 'revoked' : (meta.verifies ? 'verified' : 'claimed'), meta.label, from);
        uids.forEach(function (u) {
          if (u.email) add('email', u.email, k.revoked ? 'revoked' : (meta.verifies ? 'verified' : 'claimed'), meta.label, from);
          if (u.name) add('name', u.name, k.revoked ? 'revoked' : 'claimed', meta.label, from);
        });
      });
    });
    // Names across keys and records: the same person is expected to reuse a
    // name; different names are not comparable, never a conflict.
    var names = out.evidence.filter(function (e) { return e.kind === 'name'; });
    if (names.length >= 2) {
      var differ = [], agree = 0;
      for (var i = 0; i < names.length; i++) for (var j = i + 1; j < names.length; j++) {
        var sn = sameName(names[i].value, names[j].value);
        if (sn === true) agree++; else if (sn === false) differ.push(names[i].value + ' / ' + names[j].value);
      }
      if (!differ.length && agree) out.names = { state: 'agree', text: 'The names on these keys and records match.' };
      else if (differ.length) out.names = { state: 'not-comparable', text: 'Different names (' + differ.slice(0, 2).join('; ') + '). People use other names; this is not comparable, not a conflict.' };
      else out.names = { state: 'unclear', text: 'The names overlap only in part (an initial or a single name); not comparable.' };
    } else if (names.length === 1) out.names = { state: 'single', text: 'One name reported.' };
    out.counts = { keys: out.keys.length, records: out.records.length, evidence: out.evidence.length };
    return out;
  }

  /* Lines for the score explanation and exports. */
  function explainLines(run) {
    var support = [], unknown = [];
    if (run && run.evidence) run.evidence.forEach(function (e) {
      if (e.kind === 'email' || e.kind === 'orcid') support.push(e.label + ' ' + e.value + ': ' + e.strengthLabel + ' (' + e.via.join(', ') + ')');
    });
    if (run && run.sources) run.sources.forEach(function (s) { if (s.state === 'unknown') unknown.push(s.name + ' did not answer: unknown, not a negative.'); });
    return { support: support, unknown: unknown };
  }

  // -------------------------------------------------------------- render

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function summary(run) {
    var c = run.counts, parts = [];
    if (c.keys) parts.push(c.keys + ' key' + (c.keys === 1 ? '' : 's'));
    if (c.records) parts.push(c.records + ' ORCID record' + (c.records === 1 ? '' : 's'));
    var linked = run.evidence.filter(function (e) { return e.kind === 'email' || e.kind === 'name'; }).length;
    parts.push(linked ? linked + ' linked name' + (linked === 1 ? '' : 's') + ' or address' + (linked === 1 ? '' : 'es') : 'no other names or addresses');
    return parts.join(' \u00b7 ');
  }
  function has(run) { return !!(run && run.evidence && run.evidence.length); }
  function rowHtml(e) {
    return '<li data-kind="' + esc(e.kind) + '" data-strength="' + esc(e.strength) + '"><span class="lt-keyuid-kind">' + esc(e.label) + '</span><span class="lt-keyuid-val">' + esc(e.value) + '</span><span class="lt-keyuid-str">' + esc(e.strengthLabel) + ' \u00b7 ' + esc(e.via.join(', ')) + '</span></li>';
  }
  function sectionHtml(run) {
    if (!has(run)) return '';
    var shown = run.evidence.slice(0, SHOW);
    return '<section class="result-section lt-keyuids" data-evidence="' + run.evidence.length + '"><h3>Key and ORCID IDs <span class="lt-agree-badge" data-state="' + (run.names.state === 'agree' ? 'agree' : 'single') + '">' + esc(run.names.state === 'agree' ? 'Names match' : run.names.state === 'not-comparable' ? 'Not comparable' : run.evidence.length + ' ID' + (run.evidence.length === 1 ? '' : 's')) + '</span></h3>' +
      '<p class="lt-keyuids-sum">' + esc(summary(run)) + '</p>' +
      '<ul class="lt-keyuids-list">' + shown.map(rowHtml).join('') + '</ul>' +
      (run.evidence.length > SHOW ? '<p class="lt-keyuids-more">+' + (run.evidence.length - SHOW) + ' more in exports</p>' : '') +
      (run.names.text && run.names.state !== 'single' ? '<p class="lt-keyuids-names">' + esc(run.names.text) + '</p>' : '') +
      '<p class="result-note lt-keyuids-note">' + esc(NOTE) + '</p></section>';
  }
  function sectionElement(run, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    var h = sectionHtml(run);
    if (!d || !h) return null;
    var t = d.createElement('template'); t.innerHTML = h;
    return t.content.firstElementChild;
  }
  function mdEsc(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\n+/g, ' '); }
  function markdownSection(run) {
    if (!has(run)) return '';
    var out = ['## Key and ORCID IDs', '', NOTE, '', summary(run), ''];
    run.evidence.forEach(function (e) { out.push('- ' + e.label + ': ' + mdEsc(e.value) + ' (' + mdEsc(e.strengthLabel) + ', ' + mdEsc(e.via.join(', ')) + ')'); });
    if (run.names.text && run.names.state !== 'single') out.push('', mdEsc(run.names.text));
    return out.join('\n');
  }
  function htmlSection(run) {
    if (!has(run)) return '';
    return '<h2>Key and ORCID IDs</h2><p class="note">' + esc(NOTE) + '</p><p>' + esc(summary(run)) + '</p><ul class="lt-keyuids-list">' + run.evidence.map(rowHtml).join('') + '</ul>' + (run.names.text && run.names.state !== 'single' ? '<p>' + esc(run.names.text) + '</p>' : '');
  }
  var EXPORT_CSS = '.lt-keyuids-list{list-style:none;padding:0;margin:8px 0;font-size:12.5px}.lt-keyuids-list li{display:flex;flex-wrap:wrap;gap:4px 10px;padding:4px 0;border-top:1px solid #eef2ec}.lt-keyuid-kind{color:#6e6e73;min-width:80px}.lt-keyuid-val{overflow-wrap:anywhere;font-weight:600}.lt-keyuid-str{color:#8d8d90;font-size:11.5px}';

  return {
    SCHEMA: SCHEMA, NOTE: NOTE, STRENGTH: STRENGTH, EXPORT_CSS: EXPORT_CSS,
    parseUid: parseUid, sameName: sameName, forRun: forRun, explainLines: explainLines,
    sectionHtml: sectionHtml, sectionElement: sectionElement, markdownSection: markdownSection, htmlSection: htmlSection, esc: esc,
  };
});
