// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";


  __lattice_env.prefPanel = function prefPanel() {
    const p = __lattice_env.prefs();
    return (
      '<div class="insight-panel"><div class="insight-panel-head"><h2>History storage</h2><span>Local device</span></div><div class="insight-panel-body"><p class="insight-footnote">History stores the query, counts, status, timestamps and (when enabled) contextual finding details on this device. The local server defaults to until-deleted; the browser-only version defaults to session-only. Moving history between stores requires confirmation and merges both stores. Other tabs, browser restoration, backups and other origins are outside this tab’s control. Turning off history removes this tab’s saved history. Enable history before changing retention. There is no record-count cap. Switching to 30-day retention removes expired records after confirmation; thereafter cleanup runs on app activity, not while the app is closed; this is not secure erasure. Changes between session and persistent storage require confirmation when records exist. Older inactive records are merged and moved after confirmation; cancel leaves them unchanged.</p><label class="history-pref"><input type="checkbox" data-history-save ' +
      (p.saveHistory ? "checked" : "") +
      '> Save completed searches</label><label class="history-pref"><input type="checkbox" data-history-details ' +
      (p.saveDetails ? "checked" : "") +
      '> Save contextual finding details</label><label class="history-pref"><input type="checkbox" data-history-coordinates ' +
      (p.saveCoordinates ? "checked" : "") +
      '> Save image coordinates in history</label><label class="history-pref">Retention <select data-history-retention ' + (p.saveHistory ? '' : 'disabled') + '><option value="session-only" ' +
      (p.retention === "session-only" ? "selected" : "") +
      '>Session only</option><option value="30-days" ' +
      (p.retention === "30-days" ? "selected" : "") +
      '>30 days (cleanup on next activity)</option><option value="until-deleted" ' +
      (p.retention === "until-deleted" ? "selected" : "") +
      '>Until deleted</option></select></label><button type="button" class="secondary" data-history-clear>Clear all history</button></div></div>'
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
