'use strict';
/*
 * Lattice investigations: the workspace inside Cases, and "Add to case".
 *
 * window.LatticeWorkspace.mount(container, caseRecord, opts) renders the
 * investigation for a case: overview, graph exploration (paths, neighbours,
 * shared neighbours, clusters, centrality), entities and links with
 * classification and confidence, evidence, timeline, notes, comparison with
 * other cases and dossier export. Every change is saved as it is made.
 * window.LatticeWorkspace.addResultToCase(raw) imports any lookup or Deep
 * Dive result into a case through the ingest pipeline.
 * DOM is built with createElement/textContent only.
 */
(function (root) {
  var NS = root.LatticeInvestigations || {}, C = root.LatticeCorrelation || {};
  var M = NS.model, I = NS.ingest, CMP = NS.compare, D = NS.dossier, ST = NS.store, R = C.relationships, A = C.algorithms, G = C.graph, Eng = C.engine;
  if (!M || !I || !ST || !R) return;
  var CASE_KEY = 'lattice.cases.v1';
  var CLASS_KIND = { observed: 'observed', 'provider-reported': 'provider', 'analyst-confirmed': 'observed', inferred: 'candidate', candidate: 'candidate', disputed: 'candidate' };
  var TABS = [['overview', 'Overview'], ['graph', 'Graph'], ['entities', 'Entities'], ['links', 'Links'], ['evidence', 'Evidence'], ['timeline', 'Timeline'], ['notes', 'Notes'], ['compare', 'Compare'], ['export', 'Export']];
  var GRAPH_RENDER_CAP = 400;

  function storage() { return root.LatticeStore || root.localStorage; }
  function canWrite() { var a = root.LatticeInsights && root.LatticeInsights.getHistoryAccess ? root.LatticeInsights.getHistoryAccess() : 'held'; return a === 'held'; }
  var store = ST.create({ storage: { getItem: function (k) { return storage().getItem(k); }, setItem: function (k, v) { return storage().setItem(k, v); }, removeItem: function (k) { return storage().removeItem(k); } }, canWrite: canWrite, onStatus: function (s) { statusListeners.forEach(function (fn) { try { fn(s); } catch (_) {} }); } });
  var statusListeners = [];

  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  function btn(label, cls, onclick, title) { var b = el('button', cls || 'secondary', label); b.type = 'button'; if (title) b.title = title; if (onclick) b.addEventListener('click', onclick); return b; }
  function toast(msg, warn) { if (root.LatticeUI && root.LatticeUI.toast) root.LatticeUI.toast(msg, warn); }
  function fmtTime(iso) { var d = new Date(iso); return isNaN(d) ? String(iso || '') : d.toLocaleString(); }
  function knownSecrets() { return []; }
  function pill(cls) { var p = el('span', 'ws-pill ws-c-' + cls, R.LABELS[cls] || cls); p.title = { observed: 'Seen directly in a result or by syntax', 'provider-reported': 'Reported by a provider', 'analyst-confirmed': 'Confirmed by an analyst', inferred: 'Derived from a pattern; not established', candidate: 'A possibility to review; not established', disputed: 'Marked wrong by an analyst' }[cls] || ''; return p; }
  function entLabel(inv, key) { var e = inv.entities[key]; return e ? (e.display || e.value) : key; }

  function readCases() { try { var v = JSON.parse(storage().getItem(CASE_KEY) || '[]'); return Array.isArray(v) ? v : null; } catch (_) { return null; } }

  /* ---------- graph conversion for the shared renderer ---------- */
  function toLatticeGraph(inv, keys) {
    var LG = root.LatticeGraph, g = LG.create({ origin: 'investigation', name: inv.title }), map = {};
    var include = keys ? new Set(keys) : null;
    Object.keys(inv.entities).forEach(function (k) {
      if (include && !include.has(k)) return;
      var e = inv.entities[k], n = LG.addNode(g, e.type, e.display || e.value, { entityKey: k, sources: (e.sources || []).join('; ') || null, firstSeen: e.firstSeen, lastSeen: e.lastSeen });
      if (n) map[k] = n;
    });
    Object.keys(inv.relationships).forEach(function (id) {
      var r = inv.relationships[id], a = map[r.source], b = map[r.target];
      if (!a || !b) return;
      var c = R.confidence(r);
      var ed = LG.addEdge(g, a, b, r.type, { kind: CLASS_KIND[r.classification], source: (r.provenance[0] && (r.provenance[0].provider || r.provenance[0].method)) || null, classification: R.LABELS[r.classification], confidence: c.label + ' (' + c.score + ')' });
      // Every provenance source rides on the link so its independent-source score is complete.
      if (ed && Array.isArray(ed.sources)) r.provenance.slice(1).forEach(function (q) { var nm = q.provider || q.method; if (nm && ed.sources.indexOf(nm) < 0 && ed.sources.length < 12) ed.sources.push(String(nm)); });
    });
    return g;
  }

  /* ---------- mount ---------- */
  function mount(container, caseRecord, opts) {
    opts = opts || {};
    container.replaceChildren();
    var head = el('div', 'ws-head'), title = el('h3', null, 'Investigation workspace'), status = el('span', 'ws-save', 'Saved');
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    head.append(title, status); container.append(head);
    var opened = store.open(caseRecord, opts.savedRuns || []);
    if (!opened.ok) { container.append(el('p', 'case-note ws-error', opened.error)); return; }
    var state = { inv: opened.investigation, tab: container.dataset.wsTab || 'overview', caseRecord: caseRecord, opts: opts };
    var onStatus = function (s) { if (!container.isConnected) return; status.textContent = s.state === 'saved' ? 'Saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : s.error || s.state; status.classList.toggle('ws-save-error', s.state !== 'saved'); };
    statusListeners = statusListeners.filter(function (fn) { return fn.__c && fn.__c.isConnected; }); onStatus.__c = container; statusListeners.push(onStatus);
    if (!opts.editable || !canWrite()) status.textContent = 'Read-only in this window';
    else if (opened.created) status.textContent = 'Workspace created';
    var tabs = el('div', 'ws-tabs'); tabs.setAttribute('role', 'tablist');
    var panel = el('div', 'ws-panel'); panel.setAttribute('role', 'tabpanel');
    TABS.forEach(function (t) {
      var b = btn(t[1], 'ws-tab', function () { state.tab = t[0]; container.dataset.wsTab = t[0]; render(); });
      b.setAttribute('role', 'tab'); b.dataset.wsTab = t[0]; tabs.append(b);
    });
    container.append(tabs, panel);
    function update(fn, okMsg) {
      var r = store.update(state.inv.id, fn);
      if (!r.ok) { toast(r.error || 'The change was not saved', true); return null; }
      state.inv = r.investigation; render(); if (okMsg) toast(okMsg);
      return r.result;
    }
    state.update = update;
    function render() {
      Array.prototype.forEach.call(tabs.children, function (b) { var on = b.dataset.wsTab === state.tab; b.setAttribute('aria-selected', on ? 'true' : 'false'); b.classList.toggle('ws-tab-on', on); });
      panel.replaceChildren();
      try { (VIEWS[state.tab] || VIEWS.overview)(panel, state); }
      catch (e) { panel.append(el('p', 'case-note ws-error', 'This view could not be drawn: ' + String(e && e.message || e).slice(0, 160))); }
      // Only a tab switch animates (frontend/insights/surface-motion.js); saves re-draw in place.
      var changedTab = state.drawnTab !== state.tab; state.drawnTab = state.tab;
      try { if (root.LatticeInsightsMotion) root.LatticeInsightsMotion.workspaceTab(panel, changedTab && drawnOnce); } catch (_) {}
      drawnOnce = true;
    }
    var drawnOnce = false;
    render();
    return state;
  }

  function counts(inv) {
    var by = {}; R.CLASSIFICATIONS.forEach(function (c) { by[c] = 0; });
    Object.keys(inv.relationships).forEach(function (id) { by[inv.relationships[id].classification]++; });
    return by;
  }

  function allInvestigations() { return store.all() || {}; }

  var VIEWS = {
    overview: function (p, s) {
      var inv = s.inv, by = counts(inv);
      var stats = el('div', 'ws-stats');
      [['Entities', Object.keys(inv.entities).length], ['Links', Object.keys(inv.relationships).length], ['Evidence', inv.evidence.length], ['Lookups', inv.lookups.length], ['Notes', inv.notes.length], ['Events', inv.timeline.length]].forEach(function (x) { var d = el('div', 'ws-stat'); d.append(el('strong', null, String(x[1])), el('span', null, x[0])); stats.append(d); });
      p.append(stats);
      var cls = el('p', 'ws-classes'); R.CLASSIFICATIONS.forEach(function (c) { if (by[c]) { cls.append(pill(c), el('span', 'ws-count', ' ' + by[c] + ' ')); } });
      if (cls.childNodes.length) p.append(cls);
      if (!Object.keys(inv.entities).length) p.append(el('p', 'case-note ws-empty', 'Nothing imported yet. Run a lookup or Deep Dive and choose Add to case, or import the runs linked to this case below.'));
      // Import linked History runs (summaries) that are not in the workspace yet.
      var runs = (s.opts.savedRuns || []).filter(function (r) { return (s.caseRecord.runIds || []).indexOf(r.id) >= 0 && !inv.evidence.some(function (e) { return e.runId === r.id; }); });
      if (runs.length) {
        var box = el('div', 'ws-box'); box.append(el('h4', null, 'Linked runs not yet in the workspace'), el('p', 'case-note', 'History keeps summaries, not full results, so these import with fewer details than Add to case on a fresh result.'));
        box.append(btn('Import ' + runs.length + ' linked run' + (runs.length === 1 ? '' : 's'), 'secondary', function () {
          s.update(function (w) { var total = 0; runs.forEach(function (r) { total += I.ingest(w, summaryToRaw(r), { knownSecrets: knownSecrets() }).created; }); return total; }, 'Linked runs imported');
        }));
        p.append(box);
      }
      // Related cases and duplicates.
      var all = allInvestigations();
      var rel = CMP ? CMP.related(inv, all) : [];
      var rbox = el('div', 'ws-box'); rbox.append(el('h4', null, 'Related cases'));
      if (!rel.length) rbox.append(el('p', 'case-note', 'No other case shares identifiers, evidence or infrastructure with this one.'));
      else { var ul = el('ul', 'ws-list'); rel.slice(0, 8).forEach(function (x) { var li = el('li'); li.append(el('strong', null, x.title), el('span', 'ws-muted', ' · ' + x.verdict + ' · ' + x.shared + ' shared, ' + x.infrastructure + ' common infrastructure, ' + x.inferred + ' inferred')); li.append(btn('Compare', 'link-button', function () { s.compareWith = x.id; s.tab = 'compare'; p.closest('[data-investigation-root]').querySelector('[data-ws-tab="compare"]').click(); })); ul.append(li); }); rbox.append(ul); }
      p.append(rbox);
      var dups = Eng.duplicateCandidates(inv);
      if (dups.length) {
        var dbox = el('div', 'ws-box'); dbox.append(el('h4', null, 'Possible duplicates'), el('p', 'case-note', 'Lattice never merges these by itself. Merge only when you know they are the same thing.'));
        dups.slice(0, 10).forEach(function (d) {
          var row = el('div', 'ws-row'); row.append(el('span', null, d.keys.map(function (k) { return entLabel(inv, k); }).join('  ·  ')), el('small', 'ws-muted', ' ' + d.reason));
          row.append(btn('Merge into first', 'link-button', function () { if (!confirm('Merge ' + d.keys.slice(1).map(function (k) { return entLabel(inv, k); }).join(', ') + ' into ' + entLabel(inv, d.keys[0]) + '? Links and sources move to the first entity.')) return; s.update(function (w) { d.keys.slice(1).forEach(function (k) { if (w.entities[k]) M.mergeEntities(w, d.keys[0], k, d.reason); }); }, 'Merged'); }));
          dbox.append(row);
        });
        p.append(dbox);
      }
    },

    graph: function (p, s) {
      var inv = s.inv, keys = Object.keys(inv.entities);
      if (!keys.length) { p.append(el('p', 'case-note ws-empty', 'No entities yet.')); return; }
      if (!root.LatticeGraph) { p.append(el('p', 'case-note ws-error', 'The graph renderer is not loaded.')); return; }
      var tools = el('div', 'ws-explore');
      var from = entitySelect(inv, 'ws-from', 'From'), to = entitySelect(inv, 'ws-to', 'To');
      var out = el('div', 'ws-explore-out'); out.setAttribute('aria-live', 'polite');
      var plainData = { data: { entities: inv.entities, relationships: inv.relationships } };
      function focus(list, label) { s.focusKeys = list; s.focusLabel = label; s.update(function () {}, null); }
      tools.append(from.wrap, to.wrap,
        btn('Shortest path', 'secondary', function () {
          if (!from.sel.value || !to.sel.value) { out.textContent = 'Choose two entities.'; return; }
          out.textContent = 'Searching…';
          C.runInWorker('shortestPath', Object.assign({ from: from.sel.value, to: to.sel.value, maxDepth: 8 }, plainData)).then(function (path) {
            out.replaceChildren();
            if (!path) { out.append(el('p', 'case-note', 'No path within 8 links (disputed links are not followed).')); return; }
            var ol = el('ol', 'ws-path');
            path.nodes.forEach(function (k, i) { var li = el('li', null, entLabel(inv, k)); if (i < path.edges.length) { var r = inv.relationships[path.edges[i]]; if (r) { li.append(el('span', 'ws-muted', '  —' + r.type + '→ '), pill(r.classification)); } } ol.append(li); });
            out.append(el('p', 'case-note', path.edges.length + ' link' + (path.edges.length === 1 ? '' : 's') + '. A path shows how records connect, not that the endpoints are related in the real world.'), ol, btn('Show only this path', 'link-button', function () { focus(path.nodes, 'Path'); }));
          }, function (e) { out.textContent = 'Path search failed: ' + e.message; });
        }),
        btn('Neighbours (2 hops)', 'secondary', function () {
          if (!from.sel.value) { out.textContent = 'Choose an entity in From.'; return; }
          C.runInWorker('neighborhood', Object.assign({ key: from.sel.value, hops: 2 }, plainData)).then(function (n) {
            out.replaceChildren(el('p', 'case-note', n.nodes.length - 1 + ' entities within two links of ' + entLabel(inv, from.sel.value) + '.'), btn('Show only these', 'link-button', function () { focus(n.nodes.map(function (x) { return x.key; }), 'Neighbourhood'); }));
          });
        }),
        btn('Shared neighbours', 'secondary', function () {
          if (!from.sel.value || !to.sel.value) { out.textContent = 'Choose two entities.'; return; }
          C.runInWorker('sharedNeighbors', Object.assign({ a: from.sel.value, b: to.sel.value }, plainData)).then(function (list) {
            out.replaceChildren(el('p', 'case-note', list.length ? 'Both connect to: ' + list.map(function (k) { return entLabel(inv, k); }).join(', ') : 'They share no direct neighbours.'));
          });
        }),
        btn('Structure', 'secondary', function () {
          out.textContent = 'Analysing…';
          C.runInWorker('analyze', Object.assign({ options: { top: 8 } }, plainData)).then(function (a) {
            out.replaceChildren();
            out.append(el('p', 'case-note', a.componentCount + ' connected part' + (a.componentCount === 1 ? '' : 's') + ', largest ' + a.largestComponent + ' entities, ' + a.clusters.length + ' cluster' + (a.clusters.length === 1 ? '' : 's') + (a.betweennessSampled ? ' (centrality estimated from a sample)' : '') + '. Centrality describes graph structure, not importance.'));
            var ul = el('ul', 'ws-list');
            a.top.forEach(function (t) { ul.append(el('li', null, entLabel(inv, t.key) + ' · ' + t.degree + ' links' + (t.betweenness != null ? ' · betweenness ' + t.betweenness : ''))); });
            out.append(el('h4', null, 'Most central'), ul);
            a.clusters.slice(0, 6).forEach(function (cl, i) { var row = el('div', 'ws-row'); row.append(el('span', null, 'Cluster ' + (i + 1) + ': ' + cl.length + ' entities — ' + cl.slice(0, 4).map(function (k) { return entLabel(inv, k); }).join(', ') + (cl.length > 4 ? '…' : ''))); row.append(btn('Show', 'link-button', function () { focus(cl, 'Cluster ' + (i + 1)); })); out.append(row); });
          }, function (e) { out.textContent = 'Analysis failed: ' + e.message; });
        }));
      p.append(tools, out);
      var showKeys = s.focusKeys && s.focusKeys.length ? s.focusKeys.filter(function (k) { return inv.entities[k]; }) : null;
      if (showKeys) { var bar = el('p', 'case-note ws-focus'); bar.append(el('span', null, s.focusLabel + ': showing ' + showKeys.length + ' of ' + keys.length + ' entities. '), btn('Show all', 'link-button', function () { s.focusKeys = null; s.update(function () {}); })); p.append(bar); }
      var g = toLatticeGraph(inv, showKeys);
      var dropped = 0;
      if (g.nodes.length > GRAPH_RENDER_CAP) { var lim = root.LatticeGraph.limit(g, GRAPH_RENDER_CAP); g = lim.graph; dropped = lim.dropped; }
      if (dropped) p.append(el('p', 'case-note', 'Drawing the ' + GRAPH_RENDER_CAP + ' most connected entities; ' + dropped + ' more are in the Entities tab and in exports. Use the tools above to focus.'));
      var host = el('div', 'ws-graph'); p.append(host);
      root.LatticeGraph.mount(host, g, { extraActions: function (n) {
        var key = n.props && n.props.entityKey; if (!key) return [];
        return [['Use as From', function () { from.sel.value = key; }], ['Use as To', function () { to.sel.value = key; }], ['Annotate', function () { var t = prompt('Annotation for ' + n.label); if (t) s.update(function (w) { M.annotate(w, { kind: 'entity', ref: key }, t); }, 'Annotation saved'); }]];
      } });
    },

    entities: function (p, s) {
      var inv = s.inv, xr = M.crossReferences(inv, allInvestigations());
      var form = el('form', 'ws-inline-form'); var tsel = el('select'); tsel.setAttribute('aria-label', 'Entity type');
      ['email', 'alias', 'phone', 'domain', 'url', 'ip', 'wallet', 'person', 'organization', 'location', 'hash'].forEach(function (t) { var o = el('option', null, (root.LatticeGraph ? root.LatticeGraph.typeMeta(t).label : t)); o.value = t; tsel.append(o); });
      var val = el('input'); val.placeholder = 'Value'; val.maxLength = 300; val.setAttribute('aria-label', 'Entity value');
      form.append(tsel, val, (function () { var b = el('button', 'secondary', 'Add entity'); b.type = 'submit'; return b; })());
      form.addEventListener('submit', function (e) { e.preventDefault(); if (!val.value.trim()) return; s.update(function (w) { M.addManualEntity(w, tsel.value, val.value); }, 'Entity added'); });
      p.append(form);
      var keys = Object.keys(inv.entities).sort(function (a, b) { var x = inv.entities[a], y = inv.entities[b]; return x.type < y.type ? -1 : x.type > y.type ? 1 : x.value < y.value ? -1 : 1; });
      if (!keys.length) { p.append(el('p', 'case-note ws-empty', 'No entities yet.')); return; }
      var filter = el('input', 'ws-filter'); filter.type = 'search'; filter.placeholder = 'Filter ' + keys.length + ' entities'; filter.setAttribute('aria-label', 'Filter entities');
      p.append(filter);
      var wrap = el('div', 'ws-table-wrap'), table = el('table', 'ws-table'), thead = el('thead'), tr = el('tr');
      ['Type', 'Value', 'Sources', 'Seen', 'Other cases', ''].forEach(function (h) { tr.append(el('th', null, h)); }); thead.append(tr); table.append(thead);
      var tbody = el('tbody'); table.append(tbody); wrap.append(table); p.append(wrap);
      function draw() {
        tbody.replaceChildren(); var q = filter.value.trim().toLowerCase(), shown = 0;
        keys.forEach(function (k) {
          var e = inv.entities[k]; if (q && (e.value + ' ' + e.type).toLowerCase().indexOf(q) < 0) return;
          if (++shown > 500) return;
          var row = el('tr');
          row.append(el('td', null, root.LatticeGraph ? root.LatticeGraph.typeMeta(e.type).label : e.type));
          var v = el('td'); v.append(el('span', 'ws-val', e.display || e.value)); if (!e.valid) v.append(el('small', 'ws-muted', ' fails format check')); if (e.mergedFrom && e.mergedFrom.length) v.append(el('small', 'ws-muted', ' merged ' + e.mergedFrom.length));
          var notes = inv.annotations.filter(function (a) { return a.target.ref === k; }); notes.forEach(function (a) { v.append(el('small', 'ws-note', a.text)); });
          row.append(v, el('td', 'ws-muted', (e.sources || []).join(', ')), el('td', 'ws-muted', fmtTime(e.firstSeen).split(',')[0] + (e.lastSeen !== e.firstSeen ? ' – ' + fmtTime(e.lastSeen).split(',')[0] : '')));
          row.append(el('td', null, xr[k] ? xr[k].map(function (x) { return x.title; }).join(', ') : ''));
          var act = el('td', 'ws-actions');
          act.append(btn('Annotate', 'link-button', function () { var t = prompt('Annotation for ' + (e.display || e.value)); if (t) s.update(function (w) { M.annotate(w, { kind: 'entity', ref: k }, t); }, 'Annotation saved'); }),
            btn('Remove', 'link-button', function () { if (confirm('Remove ' + (e.display || e.value) + ' and its links from this workspace? Evidence snapshots stay.')) s.update(function (w) { M.removeEntity(w, k); }, 'Removed'); }));
          row.append(act); tbody.append(row);
        });
        if (shown > 500) { var more = el('tr'); var td = el('td', 'ws-muted', (shown - 500) + ' more match; refine the filter.'); td.colSpan = 6; more.append(td); tbody.append(more); }
      }
      filter.addEventListener('input', draw); draw();
    },

    links: function (p, s) {
      var inv = s.inv;
      var f = el('form', 'ws-inline-form'), a = entitySelect(inv, 'ws-link-a', 'From'), b = entitySelect(inv, 'ws-link-b', 'To');
      var type = el('input'); type.placeholder = 'Link, e.g. uses'; type.maxLength = 80; type.setAttribute('aria-label', 'Link type');
      var cls = el('select'); cls.setAttribute('aria-label', 'Classification'); ['candidate', 'inferred', 'observed'].forEach(function (c) { var o = el('option', null, R.LABELS[c]); o.value = c; cls.append(o); });
      var note = el('input'); note.placeholder = 'Why (evidence)'; note.maxLength = 300; note.setAttribute('aria-label', 'Evidence note');
      var sb = el('button', 'secondary', 'Add link'); sb.type = 'submit';
      f.append(a.wrap, type, b.wrap, cls, note, sb);
      f.addEventListener('submit', function (e) { e.preventDefault(); if (!a.sel.value || !b.sel.value || a.sel.value === b.sel.value) { toast('Choose two different entities', true); return; } s.update(function (w) { M.addManualRelationship(w, a.sel.value, b.sel.value, type.value.trim() || 'linked', cls.value, note.value); }, 'Link added'); });
      p.append(f);
      var ids = Object.keys(inv.relationships);
      if (!ids.length) { p.append(el('p', 'case-note ws-empty', 'No links yet.')); return; }
      var legend = el('p', 'case-note', 'Confidence summarises the recorded evidence (classification, independent source families, evidence count, age). Sources that share upstream data count once. It is not a probability. Inferred and candidate links are possibilities until you confirm them.');
      p.append(legend);
      var wrap = el('div', 'ws-table-wrap'), table = el('table', 'ws-table'), hr = el('tr');
      ['From', 'Link', 'To', 'Classification', 'Confidence', 'Provenance', ''].forEach(function (h) { hr.append(el('th', null, h)); });
      var th = el('thead'); th.append(hr); table.append(th); var tb = el('tbody'); table.append(tb);
      ids.slice(0, 800).forEach(function (id) {
        var r = inv.relationships[id], c = R.confidence(r), row = el('tr');
        // Contradiction flags (shared/contradictions.js): identity-type links
        // between two people whose names disagree get a Conflict badge.
        var CX = root.LatticeContradictions, lc = CX ? CX.forCaseLink(r, inv.entities[r.source], inv.entities[r.target], R.isIdentityType) : [];
        var lt = el('td', null, r.type), lb = lc.length ? CX.element(lc) : null; if (lb) { lt.append(lb); row.dataset.conflict = 'true'; }
        row.append(el('td', null, entLabel(inv, r.source)), lt, el('td', null, entLabel(inv, r.target)));
        var ct = el('td'); ct.append(pill(r.classification)); if (r.analyst) ct.append(el('small', 'ws-muted', ' ' + r.analyst.by)); row.append(ct);
        var cf = el('td'); var lab = el('span', 'ws-conf ws-conf-' + c.label, c.label + ' · ' + c.score); lab.title = c.factors.map(function (x) { return (x.delta >= 0 ? '+' : '') + x.delta.toFixed(2) + ' ' + x.detail; }).join('\n'); cf.append(lab);
        var SF = root.LatticeSourceFamilies, ip = SF && c.independence ? SF.element(c.independence) : null; if (ip) cf.append(ip);
        // Why? breakdown (shared/score-explain.js): factors, sources, unknowns.
        var SX = root.LatticeScoreExplain, det = SX ? SX.element(SX.fromRelationship(c, r, { conflicts: lc })) : null;
        if (!det) { det = el('details', 'ws-why'); det.append(el('summary', null, 'Why'), el('p', null, c.factors.map(function (x) { return (x.delta >= 0 ? '+' : '') + x.delta.toFixed(2) + ' ' + x.detail; }).join('; '))); }
        cf.append(det);
        row.append(cf);
        var pv = el('td', 'ws-muted', r.provenance.map(function (q) { return (q.provider || q.method) + ' · ' + fmtTime(q.observedAt).split(',')[0]; }).join('; ')); pv.title = r.evidence.map(function (e) { return e.summary; }).join('\n'); row.append(pv);
        var act = el('td', 'ws-actions');
        if (r.classification !== 'analyst-confirmed') act.append(btn('Confirm', 'link-button', function () { var why = prompt('Confirm this link. What evidence did you check?'); if (why != null) s.update(function (w) { M.setClassification(w, id, 'confirm', { by: 'analyst', note: why }); }, 'Link confirmed'); }));
        if (r.classification !== 'disputed') act.append(btn('Dispute', 'link-button', function () { var why = prompt('Why is this link wrong?'); if (why != null) s.update(function (w) { M.setClassification(w, id, 'dispute', { by: 'analyst', note: why }); }, 'Link disputed'); }));
        row.append(act); tb.append(row);
      });
      wrap.append(table); p.append(wrap);
      if (ids.length > 800) p.append(el('p', 'case-note', 'Showing 800 of ' + ids.length + ' links; exports include all.'));
    },

    evidence: function (p, s) {
      var inv = s.inv;
      if (!inv.evidence.length) { p.append(el('p', 'case-note ws-empty', 'No evidence snapshots yet. Add a lookup or Deep Dive result to this case.')); return; }
      inv.evidence.slice().reverse().forEach(function (e) {
        var d = el('details', 'ws-evidence'), sum = el('summary');
        sum.append(el('strong', null, e.module + ': ' + e.query), el('span', 'ws-muted', '  ' + fmtTime(e.capturedAt) + ' · ' + e.status));
        d.append(sum, el('p', 'case-note', e.summary));
        var ul = el('ul', 'ws-providers');
        (e.providers || []).forEach(function (pr) { var li = el('li', 'ws-pg-' + pr.group); li.append(el('span', null, pr.name), el('small', null, ' ' + (pr.group === 'unavailable' ? 'unknown (unavailable)' : pr.group === 'not_checked' ? 'not checked' : pr.group))); ul.append(li); });
        d.append(ul, el('p', 'ws-muted ws-digest', 'Run ' + e.runId + ' · digest ' + e.digest));
        var raw = el('details', 'ws-snap'); raw.append(el('summary', null, 'Sanitized snapshot'));
        var pre = el('pre'); pre.textContent = JSON.stringify(e.snapshot, null, 2).slice(0, 60000); raw.append(pre); d.append(raw);
        p.append(d);
      });
    },

    timeline: function (p, s) {
      var inv = s.inv, sel = el('select', 'ws-tl-filter'); sel.setAttribute('aria-label', 'Event type');
      [['', 'All events']].concat(M.EVENT_TYPES.map(function (t) { return [t, t[0].toUpperCase() + t.slice(1)]; })).forEach(function (t) { var o = el('option', null, t[1]); o.value = t[0]; sel.append(o); });
      sel.value = s.tlFilter || '';
      sel.addEventListener('change', function () { s.tlFilter = sel.value; draw(); });
      var list = el('ol', 'ws-timeline'); p.append(sel, list);
      function draw() {
        list.replaceChildren();
        var evs = M.timeline(inv, s.tlFilter ? { types: [s.tlFilter] } : {});
        evs.slice(-400).reverse().forEach(function (e) { var li = el('li', 'ws-ev ws-ev-' + e.type); li.append(el('time', null, fmtTime(e.at)), el('span', 'ws-ev-type', e.type), el('span', null, e.summary), el('small', 'ws-muted', ' ' + e.provenance.actor + ' · ' + e.provenance.method)); list.append(li); });
        if (!evs.length) list.append(el('li', 'case-note', 'No events of this type.'));
      }
      draw();
    },

    notes: function (p, s) {
      var inv = s.inv, f = el('form', 'ws-note-form'), ta = el('textarea'); ta.rows = 3; ta.maxLength = 4000; ta.placeholder = 'Add a note'; ta.setAttribute('aria-label', 'New note');
      var sb = el('button', 'secondary', 'Save note'); sb.type = 'submit'; f.append(ta, sb);
      f.addEventListener('submit', function (e) { e.preventDefault(); if (ta.value.trim()) s.update(function (w) { M.addNote(w, ta.value); }, 'Note saved'); });
      p.append(f);
      inv.notes.slice().reverse().forEach(function (n) {
        var d = el('div', 'ws-note-item'); var body = el('p', null, n.text); body.style.whiteSpace = 'pre-wrap';
        d.append(el('small', 'ws-muted', fmtTime(n.at) + (n.updatedAt !== n.at ? ' · edited' : '') + (n.origin ? ' · ' + n.origin : '')), body,
          btn('Edit', 'link-button', function () { var t = prompt('Edit note', n.text); if (t != null && t.trim()) s.update(function (w) { M.editNote(w, n.id, t); }, 'Note updated'); }),
          btn('Delete', 'link-button', function () { if (confirm('Delete this note?')) s.update(function (w) { M.deleteNote(w, n.id); }, 'Note deleted'); }));
        p.append(d);
      });
      if (inv.annotations.length) { p.append(el('h4', null, 'Annotations')); var ul = el('ul', 'ws-list'); inv.annotations.forEach(function (a) { ul.append(el('li', null, (a.target.kind === 'entity' ? entLabel(inv, a.target.ref) : 'Link ' + a.target.ref) + ': ' + a.text)); }); p.append(ul); }
    },

    compare: function (p, s) {
      var inv = s.inv, all = allInvestigations(), cases = readCases() || [];
      var others = cases.filter(function (c) { return c.id !== inv.id; });
      if (!others.length) { p.append(el('p', 'case-note ws-empty', 'Create another case to compare investigations.')); return; }
      var sel = el('select'); sel.setAttribute('aria-label', 'Case to compare'); others.forEach(function (c) { var o = el('option', null, c.title); o.value = c.id; sel.append(o); });
      if (s.compareWith) sel.value = s.compareWith;
      var out = el('div', 'ws-compare');
      p.append(sel, btn('Compare', 'secondary', run), out);
      function section(title, items, fmt, basis) { var d = el('div', 'ws-box ws-basis-' + basis); d.append(el('h4', null, title + ' (' + items.length + ')'), el('p', 'case-note', basis === 'shared' ? 'Present in both investigations.' : 'Inferred: a pattern, not shared evidence.')); var ul = el('ul', 'ws-list'); items.slice(0, 60).forEach(function (x) { ul.append(el('li', null, fmt(x))); }); if (!items.length) ul.append(el('li', 'ws-muted', 'None')); d.append(ul); out.append(d); }
      function run() {
        s.compareWith = sel.value;
        var other = all[sel.value];
        out.replaceChildren();
        if (!other) { var c = others.find(function (x) { return x.id === sel.value; }); if (c) { var o = store.open(c, s.opts.savedRuns || []); other = o.ok ? o.investigation : null; } }
        if (!other) { out.append(el('p', 'case-note ws-error', 'That case could not be opened.')); return; }
        var r = CMP.compare(inv, other);
        out.append(el('p', 'ws-verdict', r.verdict));
        section('Shared entities', r.shared.entities, function (x) { return x.value + ' (' + x.type + ')'; }, 'shared');
        section('Shared evidence runs', r.shared.evidence, function (x) { return x.module + ': ' + x.query; }, 'shared');
        section('Same links in both', r.shared.relationships, function (x) { return entLabel(inv, x.source) + ' —' + x.type + '→ ' + entLabel(inv, x.target); }, 'shared');
        section('Common domains and infrastructure', r.commonInfrastructure, function (x) { return x.domain; }, 'shared');
        section('Inferred connections', r.inferred, function (x) { return x.summary; }, 'inferred');
        section('Related clusters', r.relatedClusters, function (x) { return x.members.length + ' entities: ' + x.members.slice(0, 5).map(function (k) { return entLabel(inv, k) || (other.entities[k] || {}).value || k; }).join(', '); }, 'inferred');
      }
      if (s.compareWith) run();
    },

    export: function (p, s) {
      var inv = s.inv;
      p.append(el('p', 'case-note', 'A dossier includes metadata, an executive summary, entities, the relationship graph, evidence references, the timeline, source attribution, confidence assessments, annotations and known limitations. Keys and credential contents are removed.'));
      var summary = el('textarea'); summary.rows = 3; summary.maxLength = 2000; summary.placeholder = 'Optional analyst summary for the dossier'; summary.setAttribute('aria-label', 'Analyst summary');
      p.append(summary);
      function build(kind) {
        var d = D.build(inv, { appVersion: root.LatticeEngine && root.LatticeEngine.version, analystSummary: summary.value, knownSecrets: knownSecrets() });
        s.update(function (w) { M.event(w, 'export', 'Exported dossier (' + kind + ')', {}, { actor: 'analyst', method: 'export:' + kind }); });
        return d;
      }
      function download(name, text, mime) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; document.body.append(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
      var base = 'lattice-dossier-' + String(inv.title || 'case').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
      p.append(btn('Download JSON', 'secondary', function () { download(base + '.json', D.toJSON(build('json')), 'application/json'); }),
        btn('Download HTML', 'secondary', function () { download(base + '.html', D.toHTML(build('html')), 'text/html'); }),
        btn('Print or save as PDF', 'secondary', function () {
          var html = D.toHTML(build('pdf')), f = document.createElement('iframe');
          f.className = 'ws-print-frame'; f.setAttribute('aria-hidden', 'true'); f.srcdoc = html; document.body.append(f);
          f.onload = function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (_) { download(base + '.html', html, 'text/html'); } setTimeout(function () { f.remove(); }, 60000); };
        }));
    }
  };

  function entitySelect(inv, id, label) {
    var wrap = el('label', 'ws-sel'), sel = el('select'); wrap.append(el('span', null, label), sel);
    var o = el('option', null, 'Choose…'); o.value = ''; sel.append(o);
    Object.keys(inv.entities).sort().slice(0, 2000).forEach(function (k) { var e = inv.entities[k], op = el('option', null, (e.display || e.value) + ' (' + e.type + ')'); op.value = k; sel.append(op); });
    return { wrap: wrap, sel: sel };
  }

  /* History summaries hold findings text, not raw provider data. */
  function summaryToRaw(run) {
    var blob = ''; try { blob = String(run.query || '') + ' ' + JSON.stringify(run.findings || {}); } catch (_) { blob = String(run.query || ''); }
    var ents = root.LatticeEngine && root.LatticeEngine.extractEntities ? root.LatticeEngine.extractEntities(blob.slice(0, 60000)) : {};
    if (ents && ents.urls) ents.urls = [];
    return { id: run.id, source: run.module, query: run.query, status: run.status, completedAt: run.at ? new Date(run.at).toISOString() : null, data: { sources: [], local: { entities: ents || {} } } };
  }

  /* ---------- Add to case ---------- */
  function addResultToCase(raw, anchor) {
    if (!raw || typeof raw !== 'object') return;
    var dlg = document.getElementById('ws-add-dialog');
    if (dlg) dlg.remove();
    dlg = el('dialog', 'ws-add-dialog'); dlg.id = 'ws-add-dialog'; dlg.setAttribute('aria-labelledby', 'ws-add-title');
    var form = el('form'); form.method = 'dialog';
    form.append(el('h2', null, 'Add to case')); form.lastChild.id = 'ws-add-title';
    form.append(el('p', 'case-note', 'Lattice imports the entities, links and sources from this ' + (raw.source || 'lookup') + ' result with an evidence snapshot. Candidate links stay candidates.'));
    var cases = readCases();
    if (cases === null) { form.append(el('p', 'case-note ws-error', 'Saved cases could not be read; nothing was changed.')); }
    var list = el('div', 'ws-add-list');
    (cases || []).forEach(function (c, i) { var l = el('label', 'ws-add-option'), r = el('input'); r.type = 'radio'; r.name = 'ws-case'; r.value = c.id; if (i === (cases.length - 1)) r.checked = true; l.append(r, el('span', null, c.title)); list.append(l); });
    var nl = el('label', 'ws-add-option'), nr = el('input'), ni = el('input'); nr.type = 'radio'; nr.name = 'ws-case'; nr.value = '__new'; if (!cases || !cases.length) nr.checked = true; ni.placeholder = 'New case name'; ni.maxLength = 120; ni.setAttribute('aria-label', 'New case name');
    ni.addEventListener('focus', function () { nr.checked = true; }); nl.append(nr, ni); list.append(nl);
    form.append(list);
    var msg = el('p', 'case-note'); msg.setAttribute('aria-live', 'polite');
    var actions = el('div', 'ws-add-actions'), cancel = btn('Cancel', 'secondary', function () { dlg.close(); }), ok = el('button', 'primary', 'Add'); ok.type = 'submit';
    actions.append(cancel, ok); form.append(msg, actions); dlg.append(form); document.body.append(dlg);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var picked = form.querySelector('input[name="ws-case"]:checked'); if (!picked) { msg.textContent = 'Choose a case.'; return; }
      if (!canWrite()) { msg.textContent = 'Another Lattice window holds the editing lock. Close it or use that window.'; return; }
      var all = readCases(); if (all === null) { msg.textContent = 'Saved cases could not be read; nothing was changed.'; return; }
      var caseRec;
      if (picked.value === '__new') {
        var t = ni.value.trim(); if (!t) { msg.textContent = 'Name the new case.'; ni.focus(); return; }
        caseRec = { id: (root.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'case-' + Date.now(), title: t.slice(0, 120), runIds: [] };
        all.push(caseRec);
      } else caseRec = all.find(function (c) { return c.id === picked.value; });
      if (!caseRec) { msg.textContent = 'That case no longer exists.'; return; }
      var saved = root.LatticeInsights && root.LatticeInsights.getRuns ? root.LatticeInsights.getRuns() : [];
      if (raw.id && saved.some(function (r) { return r.id === raw.id; }) && caseRec.runIds.indexOf(String(raw.id)) < 0) caseRec.runIds.push(String(raw.id));
      try { var v = JSON.stringify(all); storage().setItem(CASE_KEY, v); if (storage().getItem(CASE_KEY) !== v) throw new Error('not verified'); }
      catch (_) { msg.textContent = 'The case could not be saved; nothing was imported.'; return; }
      var opened = store.open(caseRec, saved);
      if (!opened.ok) { msg.textContent = opened.error; return; }
      var r = store.update(caseRec.id, function (w) { return I.ingest(w, raw, { knownSecrets: knownSecrets() }); });
      if (!r.ok) { msg.textContent = r.error || 'The import was not saved.'; return; }
      var rep = r.result;
      dlg.close();
      toast((rep.alreadyImported ? 'Updated ' : 'Added to ') + caseRec.title + ': ' + rep.created + ' new, ' + rep.existing + ' already known, ' + rep.relationshipsAdded + ' links' + (rep.candidates ? ' (' + rep.candidates + (rep.candidates === 1 ? ' candidate)' : ' candidates)') : '') + (rep.unavailableSources ? '; ' + rep.unavailableSources + (rep.unavailableSources === 1 ? ' source unknown' : ' sources unknown') : ''));
      if (anchor) { anchor.textContent = 'Added to case'; anchor.setAttribute('aria-pressed', 'true'); }
      if (root.LatticeInsights && root.LatticeInsights.refresh) root.LatticeInsights.refresh();
    });
    dlg.addEventListener('close', function () { setTimeout(function () { dlg.remove(); }, 0); if (anchor && anchor.focus) anchor.focus(); });
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    var first = form.querySelector('input[name="ws-case"]:checked'); if (first) first.focus();
  }

  function removeCase(id) { store.remove(id); }

  root.LatticeWorkspace = Object.freeze({ mount: mount, addResultToCase: addResultToCase, removeCase: removeCase, toLatticeGraph: toLatticeGraph, summaryToRaw: summaryToRaw, store: store });
})(typeof globalThis === 'object' ? globalThis : this);
