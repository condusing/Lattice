// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  __lattice_env.coverage = function coverage(r) {
    const c = r?.coverage || {
      succeeded: r?.data,
      failed: r?.unavailable,
      notRun: r?.notChecked,
      empty: r?.empty,
      total: null,
    };
    const count = x => __lattice_env.hasNumericValue(x) && Number(x) >= 0 ? __lattice_env.fmt(x) : "unknown";
    return (
      count(c.succeeded) +
      " data responses · " +
      count(c.empty) + " empty · " +
      count(c.failed) +
      " failed/unavailable · " +
      count(c.notRun) +
      " not run" + (c.skippedGroups?.length ? " · skipped groups (not individual attempts): " + c.skippedGroups.join(", ") : "") + (c.catalogChecks ? (
        r?.module === "username"
          ? ` · URL catalog ${count(c.catalogChecks.urlStatusCompleted)}/${count(c.catalogChecks.urlStatusAttempted)} completed/attempted`
            + ` · WhatsMyName ${count(c.catalogChecks.wmnCompleted)}/${count(c.catalogChecks.wmnAttempted)}`
            + ` · Maigret ${count(c.catalogChecks.maigretCompleted)}/${count(c.catalogChecks.maigretAttempted)}`
            + ` · Sherlock ${count(c.catalogChecks.sherlockCompleted)}/${count(c.catalogChecks.sherlockAttempted)}`
            + " completed/attempted (per-site probes may overlap)"
          : ` · Holehe ${count(c.catalogChecks.holeheReported)} reported registered / ${count(c.catalogChecks.holeheAttempted)} attempted of ${count(c.catalogChecks.holeheCatalog)} modules · ${count(c.catalogChecks.holeheNegative)} reported not registered · unknown and not-checked are not absence`
      ) : "")
    );
  };

  __lattice_env.contextual = function contextual() {
    const r = __lattice_env.latest(),
      f = r?.findings,
      missingDetails = __lattice_env.detailCaveat(r),
      sections = [
        ["Observed", f?.observed || [], "What sources actually returned.", "observed"],
        [
          "Potential exposure",
          f?.exposure || [],
          "Signals that may deserve privacy or verification review.",
          "exposure",
        ],
        [
          "Unverified candidates",
          f?.candidates || [],
          "Possible matches that require independent review; none confirm identity.",
          "candidate",
        ],
      ];
    const body = r
      ? sections
          .map(
            ([title, items, sub, kind]) =>
              '<div class="context-section" data-finding-class="' + kind + '"><div class="context-section-head"><div><h2>' +
              title +
              "</h2><p>" +
              sub +
              "</p></div><span>" +
              items.length +
              "</span></div>" +
              (items.length
                ? '<div class="context-findings">' + __lattice_env.escList(items) + "</div>"
                : __lattice_env.empty(
                    "None recorded",
                    missingDetails ? __lattice_env.esc(missingDetails) : "No finding was generated in this category for the current result.",
                  )) +
              "</div>",
          )
          .join("")
      : '<div class="insight-panel">' +
        __lattice_env.empty(
          "No contextual findings yet.",
          "Run a module to create a source-aware review record.",
        ) +
        "</div>";
    const runRows = __lattice_env.runs.slice(-8).reverse();
    return (
      __lattice_env.header(
        "Findings",
        "Readable source summaries for observations, potential exposure, candidate matches and coverage. Raw provider data stays behind View raw data.",
      ) +
      (r
        ? '<div class="context-coverage"><b>Selected result</b><span>' + __lattice_env.esc(__lattice_env.modulesById[r.module]?.label || r.module) + ' · ' + __lattice_env.esc(r.query) + (__lattice_env.viewOnlyResult ? ' · restored pin (view only; no new lookup)' : '') + '</span></div><div class="context-coverage"><b>Coverage</b><span>' +
          __lattice_env.esc(__lattice_env.coverage(r)) +
          "</span><small>" +
          (r.findings?.coverage?.succeeded === 0
            ? "<b>Insufficient data.</b> No provider data response supports a provider-based risk conclusion."
            : r.findings?.coverage?.total || 0
              ? "Coverage is incomplete; unavailable and not-run checks are insufficient data, not low risk."
              : "No provider coverage was recorded.") +
          "</small></div>"
        : "") +
      (r && missingDetails ? '<p class="insight-footnote">' + __lattice_env.esc(missingDetails) + '</p>' : '') + body +
      (r ? '<div class="insight-panel insight-graph-panel"><div class="insight-panel-head"><h2>Entity graph for this run</h2><span>From the saved summary</span></div><div class="insight-panel-body"><div data-findings-entity-graph></div></div></div>' : '') +
      '<div class="insight-panel"><div class="insight-panel-head"><h2>Recent lookup coverage</h2><span>Latest eight runs</span></div><div class="insight-panel-body">' +
      (runRows.length
        ? '<table class="lattice-run-table"><thead><tr><th>Module</th><th>Query</th><th>Status</th><th>Coverage</th></tr></thead><tbody>' +
          runRows
            .map(
              (x) =>
                "<tr><td>" +
                __lattice_env.esc(__lattice_env.modulesById[x.module]?.label || x.module) +
                "</td><td>" +
                '<button type="button" class="secondary" data-select-run="' + __lattice_env.esc(x.id) + '">' + __lattice_env.esc(x.query) + '</button>' +
                "</td><td>" +
                __lattice_env.esc(x.status) +
                "</td><td>" +
                __lattice_env.esc(__lattice_env.coverage(x)) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table>"
        : __lattice_env.empty("No lookups yet.", "Run a module to build local history.")) +
      '</div></div><div class="insight-panel"><div class="insight-panel-head"><h2>How to read this</h2><span>Evidence first</span></div><div class="insight-panel-body"><p class="insight-footnote">Candidates are not confirmed accounts. Potential exposure is not proof of wrongdoing. Source failures, blocked requests and checks that were not run are unknown—not reassuring negatives.</p></div></div>'
    );
  };

  __lattice_env.mountFindingsGraph = function mountFindingsGraph() {
    const box = __lattice_env.$("[data-findings-entity-graph]"), r = __lattice_env.latest();
    if (!box || !r || !window.LatticeGraph) return;
    box.replaceChildren();
    window.LatticeGraph.mount(box, window.LatticeGraph.fromRuns([r], window.LatticeEngine?.extractEntities), {
      height: 420, idPrefix: "fg", emptyText: "No identifiers in the saved summary of this run.",
      onTransform: (m, v) => { __lattice_env.setView("workbench"); setTimeout(() => window.LatticeUI?.pivotTo?.(m, v), 60); },
    });
  };

  __lattice_env.latest = function latest() {
    return __lattice_env.currentRun || __lattice_env.runs[__lattice_env.runs.length - 1] || null;
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
