// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  __lattice_env.render = function render() {
    __lattice_env.dash.hidden = false;
    __lattice_env.dash.innerHTML =
      __lattice_env.activeView === "analytics"
        ? __lattice_env.analytics() + __lattice_env.prefPanel()
        : __lattice_env.activeView === "findings"
          ? __lattice_env.contextual() + __lattice_env.prefPanel()
          : __lattice_env.activeView === "leads"
            ? __lattice_env.leadsView()
          : __lattice_env.activeView === "changes"
            ? __lattice_env.changesView()
          : __lattice_env.activeView === "cases"
            ? __lattice_env.casesView()
          : __lattice_env.activeView === "watchlist"
            ? __lattice_env.watchlistView()
          : __lattice_env.activeView === "health"
            ? __lattice_env.healthView()
            : __lattice_env.risk() + __lattice_env.prefPanel();
    __lattice_env.$$("[data-insight-tab]").forEach((b) =>
      b.addEventListener("click", () => {
        const v = b.dataset.insightTab;
        if (v === "workbench") {
          __lattice_env.setView("workbench");
          return;
        }
        __lattice_env.setView(v);
      }),
    );
    const runPicker = __lattice_env.$("#insights-run-select");
    if (runPicker) runPicker.addEventListener("change", () => __lattice_env.selectSavedRun(runPicker.value));
    __lattice_env.dash.onclick = e => { const button = e.target.closest('[data-select-run]'); if (button && __lattice_env.dash.contains(button)) __lattice_env.selectSavedRun(button.dataset.selectRun, ["cases", "leads", "changes", "watchlist"].includes(__lattice_env.activeView) ? "findings" : undefined); };
    __lattice_env.$$('[data-activity-label]').forEach(mark=>{const show=()=>{const out=__lattice_env.$('[data-activity-detail]');if(out)out.textContent=mark.dataset.activityLabel;__lattice_env.$$('[data-activity-label]').forEach(x=>x.classList.toggle('is-selected',x===mark));const start=Number(mark.dataset.activityDay), end=new Date(start);end.setDate(end.getDate()+1);const panel=__lattice_env.$('[data-analytics-runs]');if(panel)panel.innerHTML=__lattice_env.analyticsRunList(__lattice_env.runs.filter(r=>Number(r.at)>=start&&Number(r.at)<end.getTime()),mark.dataset.activityLabel);};mark.addEventListener('click',show);mark.addEventListener('focus',show);mark.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();show();}});});
    __lattice_env.$$('[data-module-chart]').forEach(mark=>mark.addEventListener('click',()=>{const out=__lattice_env.$('[data-module-chart-detail]');if(out)out.textContent=mark.dataset.moduleChart+' in local history.';const panel=__lattice_env.$('[data-analytics-runs]');if(panel)panel.innerHTML=__lattice_env.analyticsRunList(__lattice_env.runs.filter(r=>r.module===mark.dataset.moduleId),mark.dataset.moduleChart);}));
    const clear = __lattice_env.$("[data-history-clear]");
    if (clear)
      clear.addEventListener("click", () => {
        if (
          confirm(
            "Clear all saved search history? This does not clear API keys or separately stored pins.",
          )
        ) {
          __lattice_env.clearHistory();
          __lattice_env.render();
        }
      });
    const saveBox = __lattice_env.$("[data-history-save]");
    if (saveBox)
      saveBox.addEventListener("change", () =>
        __lattice_env.savePrefs({ ...__lattice_env.prefs(), saveHistory: saveBox.checked }),
      );
    const ret = __lattice_env.$("[data-history-retention]");
    if (ret) ret.addEventListener("change", () => {
      const previous=__lattice_env.prefs(), next={...previous,retention:ret.value};
      // Check the lock and readable preferences BEFORE offering a retention
      // migration dialog or applying a quick change: a waiting tab must not
      // be offered a dialog it cannot complete, and the select restores the
      // saved value immediately (fix spec §4).
      if (previous.unverified || !__lattice_env.canChangeHistory()) { __lattice_env.render(); return; }
      if ((previous.retention === "session-only") === (next.retention === "session-only") && next.retention !== "30-days") { __lattice_env.savePrefs(next); return; }
      let counts;
      try { counts=[__lattice_env.readStoreStrict(__lattice_env.STORE).length,__lattice_env.readStoreStrict(__lattice_env.SESSION_STORE).length]; }
      catch (_) { __lattice_env.storageNotice("Cannot review both history stores. Retention was not changed; check storage access and retry."); __lattice_env.render(); return; }
      const dialog=document.createElement("dialog"); dialog.setAttribute("aria-labelledby","migration-title");
      const h=document.createElement("h2"); h.id="migration-title"; h.textContent="Move saved history?";
      const text=document.createElement("p"); text.textContent=`This tab has ${counts[0]} persistent and ${counts[1]} session records. Confirm to apply your privacy settings and ${next.retention === "session-only" ? "move history to session-only storage" : "use persistent storage"}. ${next.retention === "30-days" ? "Records older than 30 days will be removed immediately; records with missing or invalid dates are retained. " : ""}When moving between stores, the old store is removed after the copy is verified. Cancel leaves the stores unchanged. Other tabs, browser restoration and backups are not verified.`;
      const cancel=document.createElement("button");cancel.type="button";cancel.className="secondary";cancel.textContent="Cancel";
      const accept=document.createElement("button");accept.type="button";accept.className="primary";accept.textContent="Move history";
      const done=()=>{dialog.close();dialog.remove();}; cancel.addEventListener("click",()=>{done();__lattice_env.render();});
      accept.addEventListener("click",()=>{done();__lattice_env.savePrefs(next,{confirmed:true});});
      dialog.addEventListener("cancel",e=>{e.preventDefault();done();__lattice_env.render();});
      dialog.append(h,text,cancel,accept);document.body.append(dialog);dialog.showModal();cancel.focus();
    });
    const detailsBox = __lattice_env.$("[data-history-details]");
    if (detailsBox)
      detailsBox.addEventListener("change", () =>
        __lattice_env.savePrefs({ ...__lattice_env.prefs(), saveDetails: detailsBox.checked }),
      );
    const coordinatesBox = __lattice_env.$("[data-history-coordinates]");
    if (coordinatesBox)
      coordinatesBox.addEventListener("change", () =>
        __lattice_env.savePrefs({ ...__lattice_env.prefs(), saveCoordinates: coordinatesBox.checked }),
      );
    if (__lattice_env.activeView === "risk") __lattice_env.bindRiskRuleControls();
    if (__lattice_env.activeView === "cases") __lattice_env.bindCaseControls();
    if (__lattice_env.activeView === "health") __lattice_env.bindHealth();
    if (__lattice_env.activeView === "leads") __lattice_env.bindLeads();
    if (__lattice_env.activeView === "changes") __lattice_env.bindChanges();
    if (__lattice_env.activeView === "watchlist") __lattice_env.bindWatchlist();
    if (__lattice_env.activeView === "analytics") __lattice_env.mountAnalyticsGraph?.();
    if (__lattice_env.activeView === "findings") __lattice_env.mountFindingsGraph?.();
    // Entrance choreography (frontend/insights/surface-motion.js): only a
    // view change or the first paint animates; re-renders stay still.
    const changed = __lattice_env.motionView !== __lattice_env.activeView;
    try { window.LatticeInsightsMotion?.afterRender(__lattice_env.dash, { changed, prevView: __lattice_env.motionView }); } catch (_) {}
    __lattice_env.motionView = __lattice_env.activeView;
  };

  // Breach metadata a result carries: name, dates, data categories and the
  // providers that reported it. Never credential contents.
  __lattice_env.breachMetadata = function breachMetadata(raw) {
    const out = [];
    (Array.isArray(raw?.data?.breachRecords) ? raw.data.breachRecords : []).slice(0, 200).forEach((g) => {
      const name = typeof g?.breachName === "string" ? g.breachName.trim().slice(0, 200) : "";
      if (!name) return;
      const reports = Array.isArray(g.reports) ? g.reports : [];
      const pick = (k) => reports.map((x) => (typeof x?.[k] === "string" ? x[k].slice(0, 40) : "")).filter(Boolean).sort()[0] || null;
      const categories = [...new Set(reports.flatMap((x) => (Array.isArray(x?.exposedDataCategories) ? x.exposedDataCategories : [])).filter((x) => typeof x === "string").map((x) => x.slice(0, 100)))].slice(0, 30);
      const sources = (raw.data.sources || []).filter((s) => (s?.data?.records || []).some((x) => x && String(x.breachName || "").toLowerCase() === name.toLowerCase())).map((s) => String(s.name || "").slice(0, 160)).filter(Boolean);
      out.push({ name, date: pick("breachDate"), added: pick("addedDate"), categories, providers: [...new Set(reports.map((x) => String(x?.provider || "").slice(0, 120)).filter(Boolean))].slice(0, 10), sources: [...new Set(sources)].slice(0, 10) });
    });
    return out;
  };

  // The History summary of a completed result, without changing the view.
  __lattice_env.runFromRaw = function runFromRaw(raw) {
    if (!raw || typeof raw !== "object") return null;
    const resultId = String(raw.id || "");
    const sources = raw.data?.sources || [];
    const count = code => sources.filter(x => window.LatticeSourceGroup(x) === code).length;
    const findings = __lattice_env.buildFindings(raw), score = __lattice_env.scoreRaw(raw);
    return { id:resultId, at:Date.parse(raw.completedAt) || Date.now(),
      module:raw.source || "username", query:raw.query || __lattice_env.modulesById[raw.source]?.label || "Lookup",
      status:String(raw.status || "unknown").toUpperCase(), data:count("data"), empty:count("empty"),
      unavailable:count("unavailable"), notChecked:count("not_checked"), coverage:findings.coverage, findingDetailsSaved:true, findings, score,
      // Which sources were checked and how each answered (names and status
      // groups only), and breach metadata, for Watchlist and case reports.
      sourceStatus: sources.slice(0, 600).filter((x) => x && x.name).map((x) => ({ name: String(x.name).slice(0, 160), group: window.LatticeSourceGroup(x) })),
      breaches: __lattice_env.breachMetadata(raw) };
  };

  __lattice_env.setViewedResult = function setViewedResult(raw) {
    __lattice_env.viewOnlyResult = true;
    if (!raw || typeof raw !== "object") return null;
    const r = __lattice_env.runFromRaw(raw);
    __lattice_env.currentRawResult = raw;
    __lattice_env.currentRun = r;
    if (__lattice_env.activeView !== "workbench") __lattice_env.render();
    return r;
  };

  __lattice_env.selectSavedRun = function selectSavedRun(id, destination) {
    const selected = __lattice_env.runs.find(r => String(r.id) === String(id));
    if (!selected) return false;
    __lattice_env.currentRun = selected;
    __lattice_env.currentRawResult = null;
    __lattice_env.viewOnlyResult = false;
    if (destination) __lattice_env.setView(destination);
    else if (__lattice_env.activeView !== "workbench" && __lattice_env.activeView !== "history") __lattice_env.render();
    return true;
  };

  __lattice_env.recordCompleted = function recordCompleted(raw) {
    if (!raw || typeof raw !== "object") return;
    const resultId = String(raw.id || "");
    if (!resultId || resultId === __lattice_env.lastResultId || __lattice_env.runs.some(x => x.id === resultId)) return;
    __lattice_env.lastResultId = resultId;
    const r = __lattice_env.setViewedResult(raw);
    __lattice_env.viewOnlyResult = false;
    const settings=__lattice_env.prefs();
    // Settings > Search can leave chosen modules out of automatic History saving.
    let skipModule = false;
    try { const SP = window.LatticeSearchPrefs; skipModule = !!SP && !SP.shouldSaveHistory(SP.load(window.LatticeStore || window.localStorage), raw.source); } catch (_) {}
    if (settings.saveHistory && !skipModule && __lattice_env.canChangeHistory()) { __lattice_env.runs.push(__lattice_env.sanitizeRun(r, settings)); __lattice_env.save(); }
    if (__lattice_env.activeView !== "workbench") __lattice_env.render();
  };
  // A Watchlist check: saved to History like any lookup, but the result on
  // screen and the selected run stay as they were. Returns the saved run (or
  // the unsaved summary when History saving is off).
  __lattice_env.recordBackground = function recordBackground(raw) {
    if (!raw || typeof raw !== "object" || !raw.id) return null;
    const resultId = String(raw.id);
    const existing = __lattice_env.runs.find(x => String(x.id) === resultId);
    if (existing) return { run: existing, saved: true };
    const r = __lattice_env.runFromRaw(raw), settings = __lattice_env.prefs();
    let skipModule = false;
    try { const SP = window.LatticeSearchPrefs; skipModule = !!SP && !SP.shouldSaveHistory(SP.load(window.LatticeStore || window.localStorage), raw.source); } catch (_) {}
    if (settings.saveHistory && !skipModule && __lattice_env.canChangeHistory()) {
      const clean = __lattice_env.sanitizeRun(r, settings);
      __lattice_env.runs.push(clean);
      if (__lattice_env.save()) return { run: __lattice_env.runs.find(x => String(x.id) === resultId) || clean, saved: true };
    }
    return { run: r, saved: false };
  };

  // A lookup whose username deep scan finished after it was recorded:
  // replace its saved run, and its view when it is the one on screen.
  __lattice_env.updateCompleted = function updateCompleted(raw) {
    if (!raw || typeof raw !== "object") return;
    const resultId = String(raw.id || "");
    if (!resultId) return;
    const viewing = String(__lattice_env.currentRun?.id || "") === resultId;
    const keep = { run: __lattice_env.currentRun, raw: __lattice_env.currentRawResult, viewOnly: __lattice_env.viewOnlyResult };
    const r = __lattice_env.setViewedResult(raw);
    __lattice_env.viewOnlyResult = keep.viewOnly;
    if (!viewing) { __lattice_env.currentRun = keep.run; __lattice_env.currentRawResult = keep.raw; }
    const i = __lattice_env.runs.findIndex(x => String(x.id) === resultId);
    const settings = __lattice_env.prefs();
    if (r && i >= 0 && settings.saveHistory && __lattice_env.canChangeHistory()) { __lattice_env.runs[i] = __lattice_env.sanitizeRun(r, settings); __lattice_env.save(); }
    if (__lattice_env.activeView !== "workbench") __lattice_env.render();
  };
    return function initializeSection() {

  __lattice_env.viewOnlyResult = false;

  window.LatticeInsights = {
    getPrefs: __lattice_env.prefs,
    getStoreKey: __lattice_env.activeStore,
    recordCompleted: __lattice_env.recordCompleted,
    updateCompleted: __lattice_env.updateCompleted,
    setViewedResult: __lattice_env.setViewedResult,
    selectSavedRun: __lattice_env.selectSavedRun,
    deleteHistoryEntry: __lattice_env.deleteHistoryEntry,
    clearHistory: __lattice_env.clearHistory,
    savePrefs: __lattice_env.savePrefs,
    refresh: () => {
      const loaded = __lattice_env.load();
      if (loaded) __lattice_env.runs = loaded;
      if (__lattice_env.prefs().saveHistory && !__lattice_env.currentRun) __lattice_env.currentRun = __lattice_env.runs[__lattice_env.runs.length - 1] || null;
      if (__lattice_env.activeView !== "workbench") __lattice_env.render();
    },
    scoreRaw: __lattice_env.scoreRaw,
    buildFindings: __lattice_env.buildFindings,
    sanitizeRun: (run) => __lattice_env.sanitizeRun(run, __lattice_env.prefs()),
    getRuns: () => __lattice_env.runs.slice(),
    setView: __lattice_env.setView,
    getHistoryAccess: () => __lattice_env.historyLockState,
    getCases: () => { const rows = __lattice_env.readCases(); return rows ? rows.map(c => ({ ...c, runIds: c.runIds.slice() })) : null; },
  };

  __lattice_env.acquireHistoryLock();

  __lattice_env.ensureInsightsNav();
    };
  });
})(window.__LatticeFrontend);
