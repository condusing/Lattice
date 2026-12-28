// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";


  __lattice_env.prefs = function prefs() {
    try {
      const raw = (window.LatticeStore || window.localStorage).getItem(__lattice_env.PREFS);
      const p = raw === null ? {} : JSON.parse(raw);
      if (!p || typeof p !== "object" || Array.isArray(p) ||
          (p.saveHistory !== undefined && typeof p.saveHistory !== "boolean") ||
          (p.saveDetails !== undefined && typeof p.saveDetails !== "boolean") ||
          (p.saveCoordinates !== undefined && typeof p.saveCoordinates !== "boolean") ||
          (p.retention !== undefined && !["session-only", "30-days", "until-deleted"].includes(p.retention)))
        throw new Error("History preferences are invalid");
      return {
        saveHistory: p.saveHistory !== false,
        retention: p.retention || (window.LatticeStore?.backend ? "until-deleted" : "session-only"),
        saveDetails: p.saveDetails !== false,
        // New profiles exclude image coordinates from persisted history.  A
        // stored boolean remains authoritative for existing users.
        saveCoordinates: p.saveCoordinates === true,
      };
    } catch (_) {
      __lattice_env.storageNotice("History preferences cannot be read or verified. New lookups stay in memory only and existing history will not be changed. Restore storage access before retrying; export needed results before closing this tab.");
      return {
        saveHistory: false,
        retention: "session-only",
        saveDetails: false,
        saveCoordinates: false,
        unverified: true,
      };
    }
  };

  __lattice_env.activeStore = function activeStore() {
    return __lattice_env.prefs().retention === "session-only" ? __lattice_env.SESSION_STORE : __lattice_env.STORE;
  };

  __lattice_env.purge = function purge(list, p = __lattice_env.prefs()) {
    const cut = p.retention === "30-days" ? Date.now() - 30 * 86400000 : 0;
    return p.saveHistory ? list.filter((x) => {
      if (!x || !cut) return !!x;
      const at = x.at;
      const numeric = typeof at === "number" || (typeof at === "string" && /^\d+(?:\.\d+)?$/.test(at));
      const value = numeric ? Number(at) : NaN;
      // Missing, invalid and nonpositive timestamps are retained rather than silently guessed.
      return !Number.isFinite(value) || value <= 0 || value >= cut;
    }) : [];
  };

  __lattice_env.storageFor = function storageFor(key) { return key === __lattice_env.SESSION_STORE ? sessionStorage : (window.LatticeStore || window.localStorage); };

  __lattice_env.readStoreStrict = function readStoreStrict(key) {
    const raw = __lattice_env.storageFor(key).getItem(key);
    const rows = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(rows) || rows.some(x => !x || typeof x !== "object" || Array.isArray(x)))
      throw Error("Invalid history format");
    return rows;
  };

  __lattice_env.readStore = function readStore(key) {
    try { return __lattice_env.readStoreStrict(key); }
    catch (_) { __lattice_env.storageNotice("Could not read history in this browser store. Nothing was deleted; check storage and retry."); return []; }
  };

  // History/storage notices are intentionally not displayed. Safeguards and
  // return values remain in place, but callers must not assume a visual alert.
  __lattice_env.storageNotice = function storageNotice() {};

  __lattice_env.storageWarning = function storageWarning() { __lattice_env.storageNotice("Storage is unavailable or full. Changes may not be saved; keep this tab open and export any needed results."); };

  __lattice_env.canChangeHistory = function canChangeHistory() {
    if (__lattice_env.historyLockState === "held") return true;
    __lattice_env.storageNotice(__lattice_env.historyLockState === "unsupported"
      ? "History is read-only because this browser cannot safely coordinate tabs. Current results stay in memory; export them before closing."
      : "Another Lattice tab may be using history. This tab cannot save or change history yet; current results stay in memory. Export needed results or close the other tab and wait.");
    return false;
  };

  __lattice_env.persistHistory = function persistHistory(key, list) {
    if (!__lattice_env.canChangeHistory()) return false;
    try {
      const store=__lattice_env.storageFor(key), value=JSON.stringify(list);
      store.setItem(key,value);
      if (store.getItem(key)!==value) throw Error("History write could not be verified");
      return true;
    } catch (_) { __lattice_env.storageWarning(); return false; }
  };

  __lattice_env.removeOne = function removeOne(key) {
    if (!__lattice_env.canChangeHistory()) throw Error("History is not writable in this tab");
    const store=__lattice_env.storageFor(key);
    store.removeItem(key);
    if (store.getItem(key)!==null) throw Error("Removal could not be verified");
  };

  __lattice_env.removeStores = function removeStores() {
    const failed=[];
    for (const [key,label] of [[__lattice_env.STORE,"persistent"],[__lattice_env.SESSION_STORE,"session"]]) {
      try { __lattice_env.removeOne(key); } catch (_) { failed.push(label); }
    }
    if (failed.length) { __lattice_env.storageNotice("History was not fully cleared. Could not verify deletion from " + failed.join(" and ") + " storage. Retry; this tab retains the displayed history."); return false; }
    return true;
  };

  __lattice_env.addStableIds = function addStableIds(rows) {
    return rows.map(r => r.id ? r : {...r, id: "legacy-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+"-"+Math.random().toString(36).slice(2))});
  };

  __lattice_env.sameLogicalRecord = function sameLogicalRecord(a,b) {
    return String(a?.id||"") === String(b?.id||"") && String(a?.module||"") === String(b?.module||"") && String(a?.query||"") === String(b?.query||"") && String(a?.at||"") === String(b?.at||"");
  };

  __lattice_env.mergeRecords = function mergeRecords(first, second) {
    const out=[], byId=new Map();
    for (const row of [...__lattice_env.addStableIds(first), ...__lattice_env.addStableIds(second)]) {
      const id=String(row.id);
      if (byId.has(id)) { if (!__lattice_env.sameLogicalRecord(byId.get(id),row)) throw Error("Conflicting duplicate IDs"); continue; }
      byId.set(id,row); out.push(row);
    }
    return out;
  };

  __lattice_env.clearHistory = function clearHistory() {
    if (!__lattice_env.canChangeHistory() || __lattice_env.prefs().unverified) return false;
    if (!__lattice_env.removeStores()) return false;
    __lattice_env.runs=[]; __lattice_env.currentRun=null; __lattice_env.currentRawResult=null; __lattice_env.lastResultId="";
    __lattice_env.storageNotice("History cleared from persistent and session storage in this tab. Other tabs, backups and browser restoration are not verified.",true);
    if (__lattice_env.activeView !== "workbench") __lattice_env.render();
    return true;
  };

  __lattice_env.deleteHistoryEntry = function deleteHistoryEntry(target) {
    if (!__lattice_env.canChangeHistory() || __lattice_env.prefs().unverified) return false;
    const id=String(target?.id||"");
    if (!id) { __lattice_env.storageNotice("Cannot safely delete this legacy record without an ID. Clear all history or migrate it first."); return false; }
    const failures=[];
    for (const [key,label] of [[__lattice_env.STORE,"persistent"],[__lattice_env.SESSION_STORE,"session"]]) {
      try {
        const rows=__lattice_env.readStoreStrict(key);
        if (rows.some(x=>!x.id)) throw Error("Legacy record cannot be matched safely");
        const matches=rows.filter(x=>String(x.id)===id);
        if (matches.some(x=>!__lattice_env.sameLogicalRecord(x,target))) throw Error("Conflicting duplicate IDs");
        if (matches.length && !__lattice_env.persistHistory(key,rows.filter(x=>String(x.id)!==id))) throw Error("Write failed");
      } catch (_) { failures.push(label); }
    }
    if (failures.length) { __lattice_env.storageNotice("History entry was not fully deleted. Could not verify " + failures.join(" and ") + " storage (including possible legacy or conflicting IDs). Retry or use Clear all history; displayed history is retained."); return false; }
    __lattice_env.runs=__lattice_env.runs.filter(x=>String(x.id)!==id);
    if (__lattice_env.currentRun?.id===id) { __lattice_env.currentRun=null; __lattice_env.currentRawResult=null; }
    __lattice_env.storageNotice("History entry deleted from both stores in this tab. Other tabs, backups and browser restoration are not verified.",true);
    if (__lattice_env.activeView !== "workbench") __lattice_env.render();
    return true;
  };

  __lattice_env.redactCoordinateText = function redactCoordinateText(value) {
    return String(value ?? "")
      .replace(
        /(?<![\d.])-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+(?!\d|\.\d)/g,
        "[coordinates omitted]",
      )
      .replace(
        /(["']?(?:gpslatitude|gpslongitude|latitude|longitude|lat|lon|lng|coordinates?)["']?\s*[=:]\s*)(?:\[[^\]]*\]|["'][^"']*["']|-?\d+(?:\.\d+)?)/gi,
        "$1[coordinates omitted]",
      )
      .replace(
        /\b\d{1,3}\s*°\s*\d{1,2}(?:\s*['′]\s*\d{1,2}(?:\.\d+)?\s*["″]?)?\s*[NSEW]\b/gi,
        "[coordinates omitted]",
      );
  };

  __lattice_env.redactCoordinateData = function redactCoordinateData(value, key = "") {
    const keyText = String(key);
    if (__lattice_env.coordinateKey.test(keyText)) return undefined;
    if (Array.isArray(value)) {
      return value.map((x) => __lattice_env.redactCoordinateData(x)).filter((x) => x !== undefined);
    }
    if (typeof value === "string") return __lattice_env.redactCoordinateText(value);
    if (value && typeof value === "object") {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        const clean = __lattice_env.redactCoordinateData(v, k);
        if (clean !== undefined) out[k] = clean;
      }
      return out;
    }
    return value;
  };

  __lattice_env.redactFinding = function redactFinding(f, p) {
    if (!p.saveDetails) return null;
    const out = { ...f };
    if (!p.saveCoordinates) {
      for (const key of ["observation", "reason", "limitations"]) {
        if (typeof out[key] === "string")
          out[key] = __lattice_env.redactCoordinateText(out[key]);
      }
      if (out.rawData !== undefined)
        out.rawData = __lattice_env.redactCoordinateData(out.rawData);
      if (Array.isArray(out.links))
        out.links = out.links.map((l) =>
          l && typeof l === "object"
            ? { ...l, url: __lattice_env.redactCoordinateText(String(l.url || "")) }
            : l,
        );
    }
    return out;
  };

  __lattice_env.redactFindings = function redactFindings(f, p) {
    if (!f) return null;
    const out = { coverage: f.coverage || null };
    for (const key of ["observed", "exposure", "candidates"])
      out[key] = p.saveDetails
        ? (f[key] || []).map((x) => __lattice_env.redactFinding(x, p)).filter(Boolean)
        : [];
    return out;
  };

  __lattice_env.sanitizeRun = function sanitizeRun(r, p) {
    // Apply coordinate filtering to the complete persisted record, not only
    // finding.rawData. This covers filenames, query strings, labels, URLs,
    // observations, score details, summaries, and nested provider values.
    const base = p.saveCoordinates ? r : __lattice_env.redactCoordinateData(r);
    return {
      ...(base || {}),
      findingDetailsSaved: p.saveDetails ? (base?.findingDetailsSaved === true ? true : base?.findingDetailsSaved === false ? false : null) : false,
      findings: __lattice_env.redactFindings(base?.findings, p),
      // Breach names are finding details: kept only when details are saved.
      ...(Array.isArray(base?.breaches) ? { breaches: p.saveDetails ? base.breaches : [] } : {}),
    };
  };

  __lattice_env.load = function load() {
    try {
      const p=__lattice_env.prefs();
      if (p.unverified || __lattice_env.historyLockState !== "held") return [];
      const key=__lattice_env.activeStore(), raw=__lattice_env.readStoreStrict(key);
      if (!p.saveHistory) {
        try {
          const hiddenLocal=__lattice_env.readStoreStrict(__lattice_env.STORE), hiddenSession=__lattice_env.readStoreStrict(__lattice_env.SESSION_STORE);
          if (hiddenLocal.length || hiddenSession.length)
            __lattice_env.storageNotice("History saving is disabled, but saved records remain in this tab's storage. Enable history to review current-store records, or use Clear all history. An inactive store may require a confirmed retention change to review. Other tabs and backups are not verified.");
        } catch (_) { __lattice_env.storageNotice("History saving is disabled, but saved records in both stores could not be checked. Restore storage access and retry or clear history."); }
        return [];
      }
      const clean=__lattice_env.addStableIds(__lattice_env.purge(raw)).map(x=>__lattice_env.sanitizeRun(x,p));
      if (p.saveHistory && JSON.stringify(clean)!==JSON.stringify(raw) && !__lattice_env.persistHistory(key,clean))
        __lattice_env.storageNotice("History could not be saved or updated; existing stored records were not intentionally removed.");
      if (key === __lattice_env.SESSION_STORE) {
        try { __lattice_env.readStoreStrict(__lattice_env.STORE); }
        catch (_) { __lattice_env.storageNotice("Persistent history could not be checked. Session history remains available; deletion across both stores cannot be verified until access is restored."); }
      }
      return p.saveHistory ? clean : [];
    } catch (_) { __lattice_env.storageWarning(); return null; }
  };

  __lattice_env.acquireHistoryLock = function acquireHistoryLock() {
    if (!__lattice_env.historyLockPageActive) return;
    const generation=++__lattice_env.historyLockGeneration;
    if (!navigator.locks || typeof navigator.locks.request !== "function") {
      __lattice_env.historyLockState="unsupported"; __lattice_env.canChangeHistory(); return;
    }
    __lattice_env.historyLockState="pending";
    const timer=setTimeout(()=>{ if (__lattice_env.historyLockState === "pending" && __lattice_env.historyLockPageActive && generation===__lattice_env.historyLockGeneration) __lattice_env.canChangeHistory(); }, 500);
    navigator.locks.request("lattice-history-exclusive", {mode:"exclusive"}, async () => {
      clearTimeout(timer);
      if (!__lattice_env.historyLockPageActive || generation!==__lattice_env.historyLockGeneration) return;
      __lattice_env.historyLockState="held";
      const loaded=__lattice_env.load(); if (loaded) __lattice_env.runs=loaded;
      if (__lattice_env.activeView !== "workbench") __lattice_env.render();
      await new Promise(resolve => { __lattice_env.releaseHistoryLock=resolve; });
      __lattice_env.releaseHistoryLock=null;
    }).catch(()=>{clearTimeout(timer); if(generation===__lattice_env.historyLockGeneration){__lattice_env.historyLockState="unsupported"; __lattice_env.canChangeHistory();}});
  };

  __lattice_env.relinquishHistoryLock = function relinquishHistoryLock() {
    if (!__lattice_env.historyLockPageActive && !__lattice_env.releaseHistoryLock) return;
    __lattice_env.historyLockPageActive=false;
    ++__lattice_env.historyLockGeneration;
    __lattice_env.historyLockState="pending";
    const release=__lattice_env.releaseHistoryLock;
    __lattice_env.releaseHistoryLock=null;
    if (release) release();
  };

  __lattice_env.save = function save() {
    try {
      const p=__lattice_env.prefs();
      if (p.unverified) return false;
      if (!p.saveHistory) return true;
      if (!__lattice_env.canChangeHistory()) return false;
      const clean=__lattice_env.purge(__lattice_env.runs).map(x=>__lattice_env.sanitizeRun(x,p));
      if (!__lattice_env.persistHistory(__lattice_env.activeStore(),clean)) return false;
      __lattice_env.runs=clean; return true;
    } catch (_) { __lattice_env.storageWarning(); return false; }
  };

  __lattice_env.restoreStorage = function restoreStorage(key, original) {
    try {
      const store = __lattice_env.storageFor(key);
      if (store.getItem(key) === original) return true;
      if (original === null) store.removeItem(key); else store.setItem(key, original);
      return store.getItem(key) === original;
    } catch (_) { return false; }
  };

  __lattice_env.restorePreference = function restorePreference(original) {
    try {
      if (original === null) (window.LatticeStore || window.localStorage).removeItem(__lattice_env.PREFS); else (window.LatticeStore || window.localStorage).setItem(__lattice_env.PREFS,original);
      return (window.LatticeStore || window.localStorage).getItem(__lattice_env.PREFS) === original;
    } catch (_) { return false; }
  };

  __lattice_env.savePrefs = function savePrefs(p, options = {}) {
    const rerender=()=>{ if (__lattice_env.activeView !== "workbench") __lattice_env.render(); };
    // Refused changes must restore the control to the actual saved value at
    // once: a waiting tab or unreadable preferences returns here, before the
    // try block, so re-render instead of leaving the checkbox or select
    // showing a state that was never stored (fix spec §4).
    if (!__lattice_env.canChangeHistory()) { rerender(); return false; }
    const verified=__lattice_env.prefs(); if (verified.unverified) { rerender(); return false; }
    const previous=verified, oldKey=previous.retention === "session-only" ? __lattice_env.SESSION_STORE : __lattice_env.STORE,
      newKey=p.retention === "session-only" ? __lattice_env.SESSION_STORE : __lattice_env.STORE;
    try {
      if (!previous.saveHistory && !p.saveHistory && p.retention !== previous.retention) {
        __lattice_env.storageNotice("Enable history before changing retention so any saved records can be reviewed and the selected policy applied."); rerender(); return false;
      }
      if (p.saveHistory === false && previous.saveHistory) {
        // Stage exact originals in memory before changing either preferences or stores.
        __lattice_env.readStoreStrict(__lattice_env.STORE); __lattice_env.readStoreStrict(__lattice_env.SESSION_STORE);
        const oldLocal=(window.LatticeStore || window.localStorage).getItem(__lattice_env.STORE), oldSession=sessionStorage.getItem(__lattice_env.SESSION_STORE), oldPrefs=(window.LatticeStore || window.localStorage).getItem(__lattice_env.PREFS);
        const prefValue=JSON.stringify(p);
        try {
          (window.LatticeStore || window.localStorage).setItem(__lattice_env.PREFS,prefValue);
          if ((window.LatticeStore || window.localStorage).getItem(__lattice_env.PREFS)!==prefValue) throw Error("Preference write not verified");
        } catch (_) {
          const restored=__lattice_env.restorePreference(oldPrefs);
          __lattice_env.storageNotice("History was not deleted. Saving the setting failed" + (restored ? "; previous settings were verified." : "; previous settings could not be restored or verified. Check settings before retrying."));
          rerender(); return false;
        }
        const failed=[];
        for (const [key,label] of [[__lattice_env.STORE,"persistent"],[__lattice_env.SESSION_STORE,"session"]]) {
          try { __lattice_env.removeOne(key); } catch (_) { failed.push(label); }
        }
        if (failed.length) {
          const a=__lattice_env.restoreStorage(__lattice_env.STORE,oldLocal), b=__lattice_env.restoreStorage(__lattice_env.SESSION_STORE,oldSession), c=__lattice_env.restorePreference(oldPrefs);
          __lattice_env.storageNotice("Disabling history did not complete: deletion from " + failed.join(" and ") + " storage failed or could not be verified. " +
            (a && b && c ? "Previous stores and setting were restored and verified in this tab; retry." :
              "Restoration could not be verified for " + [!a && "persistent history",!b && "session history",!c && "settings"].filter(Boolean).join(", ") + ". Displayed history may be memory-only; export needed results and retry."));
          rerender(); return false;
        }
        __lattice_env.runs=[];
        __lattice_env.storageNotice("History saving disabled; this tab's persistent and session history were removed. Other tabs, backups and browser restoration are not verified.",true);
      } else if (p.saveHistory && (!previous.saveHistory || oldKey !== newKey || (p.retention === "30-days" && previous.retention !== "30-days"))) {
        const rawSource=__lattice_env.readStoreStrict(oldKey), source=__lattice_env.addStableIds(rawSource), destination=oldKey===newKey ? [] : __lattice_env.readStoreStrict(newKey);
        const destinationBefore=__lattice_env.storageFor(newKey).getItem(newKey), prefsBefore=(window.LatticeStore || window.localStorage).getItem(__lattice_env.PREFS);
        const merged=__lattice_env.mergeRecords([...source,...__lattice_env.runs],destination);
        const expired=merged.length-__lattice_env.purge(merged,p).length;
        if ((merged.length || expired) && !options.confirmed && !confirm("Apply the history change to " + merged.length + " records? " + (expired ? expired + " records older than 30 days will be removed. " : "") + "Current privacy settings will be applied before writing. Cancel leaves both stores unchanged. Other tabs and backups are not verified.")) { rerender(); return false; }
        // Stabilize legacy source IDs before copying so retries preserve identity.
        if (JSON.stringify(source)!==JSON.stringify(rawSource) && !__lattice_env.persistHistory(oldKey,source)) throw Error("legacy ID update failed");
        // Apply destination privacy and retention BEFORE any destination write.
        const clean=__lattice_env.purge(merged,p).map(x=>__lattice_env.sanitizeRun(x,p));
        if (!__lattice_env.persistHistory(newKey,clean)) {
          const restored=__lattice_env.restoreStorage(newKey,destinationBefore);
          __lattice_env.storageNotice("Retention was not changed: the destination write failed or could not be verified; storage may be unavailable or full. " + (restored ? "The original destination was verified; retry." : "The destination could not be restored or verified; a sanitized copy may remain. Export and retry.")); rerender(); return false;
        }
        if (oldKey !== newKey) {
          try { __lattice_env.removeOne(oldKey); }
          catch (_) {
            const sourceRestored=__lattice_env.restoreStorage(oldKey,JSON.stringify(source)), restored=sourceRestored && __lattice_env.restoreStorage(newKey,destinationBefore);
            __lattice_env.storageNotice("Retention was not changed: the previous store could not be removed or verified. " + (restored && sourceRestored ? "Both stores were restored or verified; old data may remain. Retry." : "One or both stores could not be restored or verified; records or sanitized copies may remain. Export and retry.")); rerender(); return false;
          }
        }
        try {
          const value=JSON.stringify(p); (window.LatticeStore || window.localStorage).setItem(__lattice_env.PREFS,value);
          if ((window.LatticeStore || window.localStorage).getItem(__lattice_env.PREFS)!==value) throw Error("preference not verified");
        } catch (_) {
          const restored=__lattice_env.persistHistory(oldKey,source), destinationRestored=oldKey===newKey || (restored && __lattice_env.restoreStorage(newKey,destinationBefore)), prefRestored=__lattice_env.restorePreference(prefsBefore);
          __lattice_env.storageNotice("Retention could not be saved or verified. " + (restored && destinationRestored && prefRestored ? "The previous stores and settings were restored or verified; retry." : "Restoration of one or more stores or settings could not be verified; copies may remain. Export and retry.") + " Other tabs and backups are not verified.");
          rerender(); return false;
        }
        __lattice_env.runs=clean;
        const inactiveKey=newKey===__lattice_env.SESSION_STORE ? __lattice_env.STORE : __lattice_env.SESSION_STORE;
        try {
          if (__lattice_env.readStoreStrict(inactiveKey).length) __lattice_env.storageNotice("History was updated, but records remain in the inactive store. To review them, switch retention and confirm the merge, or use Clear all history. Other tabs and backups are not verified.");
          else __lattice_env.storageNotice("History updated in this tab using the selected privacy and retention settings. Other tabs, backups and browser restoration are not verified.",true);
        } catch (_) { __lattice_env.storageNotice("History was updated, but the inactive store could not be checked. Other saved copies may remain; check storage and retry."); }
      } else {
        (window.LatticeStore || window.localStorage).setItem(__lattice_env.PREFS,JSON.stringify(p));
        if (p.saveHistory && !__lattice_env.save()) { try { (window.LatticeStore || window.localStorage).setItem(__lattice_env.PREFS,JSON.stringify(previous)); } catch (_) {} rerender(); return false; }
      }
      rerender(); return true;
    } catch (_) { __lattice_env.storageNotice("History settings were not changed or could not be verified. Storage may be unavailable or full; retry. No secure-erasure guarantee is available."); rerender(); return false; }
  };
    return function initializeSection() {

  window.LatticeStorageWarning = __lattice_env.storageWarning;

  // A single compatible tab owns history for this origin until it closes or leaves.
  // No advisory-only localStorage mutex: unsupported browsers fail closed.
  __lattice_env.historyLockState = "pending";
  __lattice_env.releaseHistoryLock = null;

  __lattice_env.historyLockPageActive = true;
  __lattice_env.historyLockGeneration = 0;

  __lattice_env.coordinateKey = /(?:latitude|longitude|gps|coordinate|coordinates|\blat(?:deg)?\b|\blon(?:g|deg)?\b|\blng(?:deg)?\b|position|location)/i;

  __lattice_env.runs = [];
  __lattice_env.currentRun = null;
  __lattice_env.currentRawResult = null;
  __lattice_env.activeView = "workbench";
  __lattice_env.lastResultId = "";

  window.addEventListener("pagehide", __lattice_env.relinquishHistoryLock);

  window.addEventListener("beforeunload", __lattice_env.relinquishHistoryLock);

  window.addEventListener("pageshow",e=>{if(e.persisted){__lattice_env.historyLockPageActive=true; __lattice_env.acquireHistoryLock();}});
    };
  });
})(window.__LatticeFrontend);
