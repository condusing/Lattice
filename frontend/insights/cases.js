// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  __lattice_env.readCases = function readCases() {
    try {
      const raw = (window.LatticeStore || window.localStorage).getItem(__lattice_env.CASE_STORE);
      const rows = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(rows) || rows.some(c => !c || typeof c !== "object" ||
          typeof c.id !== "string" || !c.id || typeof c.title !== "string" ||
          !Array.isArray(c.runIds) || c.runIds.some(id => typeof id !== "string" || !id) || !__lattice_env.validCaseExtras(c)) ||
          new Set(rows.map(c => c.id)).size !== rows.length) return null;
      return rows;
    } catch (_) { return null; }
  };

  __lattice_env.writeCases = function writeCases(transform) {
    if (__lattice_env.historyLockState !== "held") return false;
    let original;
    try {
      original = (window.LatticeStore || window.localStorage).getItem(__lattice_env.CASE_STORE);
      const rows = __lattice_env.readCases();
      if (!rows) return false;
      const next = transform(rows);
      if (!next) return false;
      const value = JSON.stringify(next);
      (window.LatticeStore || window.localStorage).setItem(__lattice_env.CASE_STORE, value);
      if ((window.LatticeStore || window.localStorage).getItem(__lattice_env.CASE_STORE) !== value) throw Error("Case write was not verified");
      return true;
    } catch (_) {
      if (original !== undefined) __lattice_env.restoreStorage(__lattice_env.CASE_STORE, original);
      return false;
    }
  };

  __lattice_env.savedCaseRuns = function savedCaseRuns() {
    try {
      const p = __lattice_env.prefs();
      if (p.unverified || !p.saveHistory || __lattice_env.historyLockState !== "held") return [];
      return __lattice_env.purge(__lattice_env.readStoreStrict(__lattice_env.activeStore()), p).filter(r => typeof r.id === "string" && r.id);
    } catch (_) { return []; }
  };

  __lattice_env.caseRunText = function caseRunText(r) {
    const label = __lattice_env.modulesById[r.module]?.label || __lattice_env.nice(r.module || "Lookup");
    const time = Number(r.at);
    const stamp = Number.isFinite(time) && time > 0 ? new Date(time).toLocaleString() : "Date unavailable";
    return '<strong>' + __lattice_env.esc(r.query || label) + '</strong><small>' + __lattice_env.esc(label) + ' · ' + __lattice_env.esc(stamp) + ' · ' + __lattice_env.esc(r.status || "unknown") + '</small>';
  };

  __lattice_env.casesView = function casesView() {
    const items = __lattice_env.readCases(), editable = items !== null && __lattice_env.historyLockState === "held";
    const rows = items || [], current = rows.find(c => c.id === __lattice_env.selectedCaseId), saved = __lattice_env.savedCaseRuns();
    const disabled = editable ? '' : ' disabled';
    const list = rows.length ? rows.map((c, i) => '<button type="button" class="secondary" data-case-open="' + i + '" aria-pressed="' + String(c.id === __lattice_env.selectedCaseId) + '">' + __lattice_env.esc(c.title) + ' <small>(' + c.runIds.length + ')</small></button>').join('') : '<p class="case-note">No cases available in this view.</p>';
    let detail = '<p class="case-note">Select a case to organize saved runs.</p>';
    if (current) {
      const refs = current.runIds.map((id, i) => {
        const r = saved.find(x => x.id === id);
        return '<div class="case-row"><div>' + (r ? __lattice_env.caseRunText(r) : '<strong>Run unavailable in current History</strong><small>The saved run is not available in this History view.</small>') + '</div>' + (r ? '<button type="button" class="secondary" data-select-run="' + __lattice_env.esc(id) + '">Review findings</button>' : '') + '<button type="button" class="secondary" data-case-remove="' + __lattice_env.esc(id) + '" aria-label="Remove run ' + (i+1) + ' from case"' + disabled + '>Remove</button></div>';
      }).join('') || '<p class="case-note">No runs added to this case.</p>';
      const choices = saved.filter(r => !current.runIds.includes(r.id));
      const picks = choices.map((r,i) => '<div class="case-row"><label><input type="checkbox" data-case-pick="' + __lattice_env.esc(r.id) + '"><span>' + __lattice_env.caseRunText(r) + '</span></label></div>').join('') || '<p class="case-note">No other saved runs in this History view.</p>';
      const linked = current.runIds.map(id => saved.find(r => r.id === id)).filter(Boolean);
      const missing = current.runIds.length - linked.length;
      const findingsRecorded = linked.reduce((n,r) => n + __lattice_env.findingCount(r), 0);
      const unknownDetails = linked.filter(r => r.findingDetailsSaved !== true).length;
      const caseSummary = '<p class="case-note" data-case-evidence-summary>' + __lattice_env.fmt(linked.length) + ' of ' + __lattice_env.fmt(current.runIds.length) + ' linked summaries available · ' + (unknownDetails || missing ? 'at least ' : '') + __lattice_env.fmt(findingsRecorded) + ' saved finding entries' + (missing ? ' · ' + __lattice_env.fmt(missing) + ' unavailable run(s)' : '') + (unknownDetails ? ' · finding details omitted or unknown for ' + __lattice_env.fmt(unknownDetails) + ' run(s)' : '') + '. Entries may overlap across runs or providers; this does not establish identity or count unique incidents.</p>';
      detail = '<div class="insight-panel-head"><h2>' + __lattice_env.esc(current.title) + '</h2><span>' + current.runIds.length + ' selected</span></div><div class="insight-panel-body">' +
        '<form class="case-form" data-case-rename><label for="case-title-edit">Case name</label><input id="case-title-edit" maxlength="120" required value="' + __lattice_env.esc(current.title) + '"' + disabled + '><button type="submit" class="secondary"' + disabled + '>Rename</button><button type="button" class="secondary" data-case-delete' + disabled + '>Delete case</button></form>' +
        '<section class="case-section case-report-section"><h3>Case report</h3><p class="case-note">One self-contained HTML report of every run in this case: a summary, each subject\u2019s findings with sources and class labels, breach metadata only, the case graph\u2019s links, and the sources checked. It loads nothing from the internet and prints cleanly.</p><div class="case-report-actions"><button type="button" class="secondary" data-case-report="export"' + (window.LatticeCaseReport ? '' : ' disabled') + '>Export case report</button><button type="button" class="secondary" data-case-report="print"' + (window.LatticeCaseReport ? '' : ' disabled') + '>Print / Save as PDF</button></div></section>' +
        '<section class="case-section lai-case" data-lai-case><h3>AI summary</h3><p class="case-note">Local AI is not available in this window.</p></section>' +
        '<section class="case-section case-workspace-section" data-investigation-root data-case-id="' + __lattice_env.esc(current.id) + '"><h3>Investigation workspace</h3><p class="case-note">Loading the workspace…</p></section>' +
        '<section class="case-section"><h3>Selected runs</h3>' + caseSummary + refs + '</section>' +
        '<section class="case-section"><h3>Add saved runs</h3><p class="case-note">Select only the runs you want in this case, then choose Add selected.</p><form data-case-add>' + picks + '<button type="submit" class="secondary"' + (editable && choices.length ? '' : ' disabled') + '>Add selected</button></form></section>' + __lattice_env.caseExtrasView(current, saved, disabled) + '</div>';
    } else detail = '<div class="insight-panel-body">' + detail + '</div>';
    return __lattice_env.header("Cases", "Organize explicitly selected History runs into local case folders.") +
      '<p class="case-note">Cases reference saved History summaries, not full results. Case names, selected run IDs, graph entities and connections, hypotheses, and evidence notes are stored separately on this device, even when History is session-only. Case notes can contain sensitive data and are not automatically coordinate-redacted. Clearing History does not clear cases. Removed or inaccessible runs are not restored by a case; delete cases separately. Other tabs, browser backups and secure erasure are not guaranteed.</p>' +
      '<div class="case-layout"><div class="insight-panel"><div class="insight-panel-head"><h2>Cases</h2><span>' + rows.length + '</span></div><div class="insight-panel-body"><form class="case-form" data-case-create><label for="case-title-new">New case name</label><input id="case-title-new" maxlength="120" required' + disabled + '><button type="submit" class="primary"' + disabled + '>Create case</button></form><div class="case-list case-section">' + list + '</div></div></div><div class="insight-panel">' + detail + '</div></div>';
  };

  __lattice_env.bindCaseControls = function bindCaseControls() {
    __lattice_env.bindCaseExtras();
    const wsRoot = __lattice_env.$('[data-investigation-root]');
    if (wsRoot && window.LatticeWorkspace) {
      const rows = __lattice_env.readCases() || [], current = rows.find(c => c.id === wsRoot.dataset.caseId);
      if (current) window.LatticeWorkspace.mount(wsRoot, current, { savedRuns: __lattice_env.savedCaseRuns(), allCases: rows, editable: __lattice_env.historyLockState === 'held', rerender: () => __lattice_env.render() });
    } else if (wsRoot) wsRoot.querySelector('.case-note').textContent = 'The investigation workspace is not available in this window.';
    const laiRoot = __lattice_env.$('[data-lai-case]');
    if (laiRoot && window.LatticeLocalAI && __lattice_env.selectedCaseId) window.LatticeLocalAI.mountCase(laiRoot, __lattice_env.selectedCaseId);
    __lattice_env.$$('[data-case-report]').forEach(b => b.addEventListener('click', () => {
      const CR = window.LatticeCaseReport, id = __lattice_env.selectedCaseId;
      if (!CR || !id) return;
      if (b.dataset.caseReport === 'print') CR.printCase(id); else CR.exportCase(id);
    }));
    const create = __lattice_env.$('[data-case-create]');
    create?.addEventListener('submit', e => {
      e.preventDefault(); const title = __lattice_env.$('#case-title-new').value.trim();
      if (!title) return;
      const id = globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'case-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      if (__lattice_env.writeCases(rows => rows.some(c => c.id === id) ? null : [...rows, {id, title, runIds: []}])) __lattice_env.selectedCaseId = id;
      __lattice_env.render();
    });
    __lattice_env.$$('[data-case-open]').forEach(b => b.addEventListener('click', () => {
      const rows = __lattice_env.readCases(); __lattice_env.selectedCaseId = rows?.[Number(b.dataset.caseOpen)]?.id || null; __lattice_env.render();
    }));
    __lattice_env.$('[data-case-rename]')?.addEventListener('submit', e => {
      e.preventDefault(); const title = __lattice_env.$('#case-title-edit').value.trim(); if (!title) return;
      __lattice_env.writeCases(rows => rows.some(c => c.id === __lattice_env.selectedCaseId) ? rows.map(c => c.id === __lattice_env.selectedCaseId ? {...c, title} : c) : null); __lattice_env.render();
    });
    __lattice_env.$('[data-case-delete]')?.addEventListener('click', () => {
      if (!confirm('Delete this case? Saved History runs will not be deleted.')) return;
      const deletedId = __lattice_env.selectedCaseId;
      if (__lattice_env.writeCases(rows => rows.filter(c => c.id !== deletedId))) { __lattice_env.selectedCaseId = null; window.LatticeWorkspace?.removeCase?.(deletedId); }
      __lattice_env.render();
    });
    __lattice_env.$$('[data-case-remove]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.caseRemove;
      __lattice_env.writeCases(rows => rows.map(c => c.id === __lattice_env.selectedCaseId ? {...c, runIds: c.runIds.filter(existing => existing !== id)} : c)); __lattice_env.render();
    }));
    __lattice_env.$('[data-case-add]')?.addEventListener('submit', e => {
      e.preventDefault();
      const rows = __lattice_env.readCases(), current = rows?.find(c => c.id === __lattice_env.selectedCaseId);
      if (!current) return;
      const choices = __lattice_env.savedCaseRuns().filter(r => !current.runIds.includes(r.id));
      const available = new Set(choices.map(r => r.id));
      const ids = __lattice_env.$$('[data-case-pick]:checked').map(b => b.dataset.casePick).filter(id => available.has(id));
      if (ids.length) __lattice_env.writeCases(all => all.map(c => c.id === __lattice_env.selectedCaseId ? {...c, runIds: [...new Set([...c.runIds, ...ids])]} : c));
      __lattice_env.render();
    });
  };
    return function initializeSection() {


  __lattice_env.CASE_STORE = "lattice.cases.v1";

  __lattice_env.selectedCaseId = null;
    };
  });
})(window.__LatticeFrontend);
