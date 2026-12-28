// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";


  __lattice_env.safeFindingLink = function safeFindingLink(raw) {
    try {
      const u = new URL(raw);
      return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password
        ? u.href
        : null;
    } catch {
      return null;
    }
  };

  // Independent-source chip plus its Why? breakdown (shared/score-explain.js),
  // linking each source to the finding's first safe evidence link.
  __lattice_env.indepWithWhy = function indepWithWhy(sc, x) {
    const SF = window.LatticeSourceFamilies, SX = window.LatticeScoreExplain;
    const link = (Array.isArray(x?.links) ? x.links : []).map((l) => __lattice_env.safeFindingLink(l?.url)).find(Boolean) || null;
    return SF.html(sc) + (SX ? SX.html(SX.fromIndependence(sc, { url: link, title: "Evidence strength: " + String(x?.title || "finding").slice(0, 80) })) : "");
  };

  __lattice_env.escList = function escList(items) {
    return items
      .map(
        (x) =>
          '<article class="context-finding"><div class="context-finding-head"><b>' +
          __lattice_env.esc(x.title) +
          "</b><span>" +
          __lattice_env.esc(x.source) +
          "</span></div><dl><div><dt>Observed</dt><dd>" +
          __lattice_env.esc(x.observation || "Returned") +
          "</dd></div><div><dt>Why it appears</dt><dd>" +
          __lattice_env.esc(x.reason) +
          "</dd></div><div><dt>Checked</dt><dd>" +
          __lattice_env.esc(
            x.observedAt
              ? new Date(x.observedAt).toLocaleString()
              : "Time not provided",
          ) +
          "</dd></div><div><dt>Limitations</dt><dd>" +
          __lattice_env.esc(x.limitations) +
          "</dd></div>" +
          // Independent-source score: source families behind this finding.
          (window.LatticeSourceFamilies
            ? '<div class="finding-indep"><dt>Evidence strength</dt><dd>' +
              __lattice_env.indepWithWhy(window.LatticeSourceFamilies.score(Array.isArray(x.sources) && x.sources.length ? x.sources : [x.source]), x) +
              "</dd></div>"
            : "") +
          (Array.isArray(x.links) && x.links.length
            ? '<div><dt>Inspect</dt><dd class="finding-links">' +
              x.links
                .map((l) => {
                  const u = __lattice_env.safeFindingLink(l.url);
                  return u
                    ? '<a href="' + __lattice_env.esc(u) + '" target="_blank" rel="noopener noreferrer">' + __lattice_env.esc(l.label || u) + " ↗</a>"
                    : "";
                })
                .filter(Boolean)
                .join(" ") +
              "</dd></div>"
            : "") +
          "</dl>" +
          (x.rawData !== undefined
            ? '<details class="finding-raw"><summary>View raw data</summary><pre>' +
              __lattice_env.esc(JSON.stringify(x.rawData, null, 2)) +
              "</pre></details>"
            : "") +
          "</article>",
      )
      .join("");
  };

  __lattice_env.selectedScopeLabel = function selectedScopeLabel(r) {
    if (!r) return "No run selected";
    if (__lattice_env.currentRawResult && __lattice_env.currentRun?.id === r.id) return __lattice_env.viewOnlyResult ? "Restored pin · current memory" : "Current result · memory";
    return "Saved History summary · recorded score";
  };

  __lattice_env.findingCount = function findingCount(r) {
    return ["observed", "exposure", "candidates"].reduce((n,k) => n + (Array.isArray(r?.findings?.[k]) ? r.findings[k].length : 0), 0);
  };

  __lattice_env.detailCaveat = function detailCaveat(r) {
    if (r?.findingDetailsSaved === true) return "";
    if (r?.findingDetailsSaved === false) return "Finding details were not retained in this saved summary; no findings listed does not mean none existed.";
    return "Finding-detail availability is unknown for this older summary; a blank list does not mean none existed.";
  };

  __lattice_env.sharedRunSelector = function sharedRunSelector() {
    const r = __lattice_env.latest();
    const rows = __lattice_env.runs.slice().reverse();
    if (r?.id && !rows.some(x => x.id === r.id)) rows.unshift(r);
    const options = rows.map(x => '<option value="' + __lattice_env.esc(x.id) + '"' + (x.id === r?.id ? ' selected' : '') + '>' + __lattice_env.esc((__lattice_env.modulesById[x.module]?.label || x.module || "Lookup") + " · " + (x.query || "Lookup") + " · " + (__lattice_env.hasNumericValue(x.at) && Number(x.at) > 0 ? new Date(Number(x.at)).toLocaleString() : "Time unknown")) + '</option>').join("");
    return '<div class="insights-run-context"><label for="insights-run-select">Selected run</label><select id="insights-run-select"' + (rows.length ? '' : ' disabled') + '>' + (options || '<option>No saved or current run</option>') + '</select><small>' + __lattice_env.esc(__lattice_env.selectedScopeLabel(r)) + '. Findings and Risk Intelligence use this run; Analytics summarizes all saved History, and Cases summarize their explicitly linked runs. Saved findings and scores reflect the logic at the time of the lookup; run again to refresh. No new lookup is made by selecting a run.</small></div>';
  };

  __lattice_env.header = function header(title, subtitle) {
    return (
      '<div class="insights-head"><div><span class="section-kicker">INTELLIGENCE</span><h1>' +
      title +
      "</h1><p>" +
      subtitle +
      '</p></div><div class="insights-tabs" role="tablist"><button type="button" data-insight-tab="analytics" aria-selected="' +
      (__lattice_env.activeView === "analytics") +
      '">Analytics</button><button type="button" data-insight-tab="findings" aria-selected="' +
      (__lattice_env.activeView === "findings") +
      '">Findings</button><button type="button" data-insight-tab="leads" aria-selected="' +
      (__lattice_env.activeView === "leads") +
      '">Leads</button><button type="button" data-insight-tab="changes" aria-selected="' +
      (__lattice_env.activeView === "changes") +
      '">Changes</button><button type="button" data-insight-tab="watchlist" aria-selected="' +
      (__lattice_env.activeView === "watchlist") +
      '">Watchlist</button><button type="button" data-insight-tab="risk" aria-selected="' +
      (__lattice_env.activeView === "risk") +
      '">Risk Intelligence</button><button type="button" data-insight-tab="cases" aria-selected="' +
      (__lattice_env.activeView === "cases") +
      '">Cases</button><button type="button" data-insight-tab="workbench" aria-selected="false">Workbench</button></div></div>' + (__lattice_env.activeView === "leads" || __lattice_env.activeView === "changes" || __lattice_env.activeView === "watchlist" ? "" : __lattice_env.sharedRunSelector())
    );
  };

  __lattice_env.empty = function empty(title, body) {
    return (
      '<div class="insight-empty"><div><strong>' +
      title +
      "</strong>" +
      body +
      "</div></div>"
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
