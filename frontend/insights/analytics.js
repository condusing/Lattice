// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  __lattice_env.lineChart = function lineChart(list) {
    if (!list.length)
      return __lattice_env.empty(
        "No lookup activity yet.",
        "Run a module to start a local activity history.",
      );
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push(d);
    }
    const vals = days.map((d) => {
        const tomorrow = new Date(d);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const next = tomorrow.getTime();
        return list.filter((x) => x.at >= d.getTime() && x.at < next).length;
      }),
      max = Math.max(1, ...vals),
      W = 720,
      H = 224,
      L = 34,
      R = 10,
      T = 16,
      B = 32,
      innerW = W - L - R,
      innerH = H - T - B,
      pts = vals.map((v, i) => [
        L + (i / (vals.length - 1)) * innerW,
        T + innerH - (v / max) * innerH,
      ]),
      path = pts
        .map(
          (p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1),
        )
        .join(" ");
    let svg =
      '<svg class="insight-chart" viewBox="0 0 ' +
      W +
      " " +
      H +
      '" role="group" aria-label="Lookup activity over the last fourteen days. Select a point for its exact count.">';
    const steps = max < 4 ? max : 3;
    for (let i = 0; i <= steps; i++) {
      const y = T + innerH - (i / steps) * innerH;
      svg +=
        '<line class="gridline" x1="' +
        L +
        '" x2="' +
        (W - R) +
        '" y1="' +
        y +
        '" y2="' +
        y +
        '"/><text x="4" y="' +
        (y + 4) +
        '">' +
        Math.round((max * i) / steps) +
        "</text>";
    }
    svg += '<path class="trend-line" d="' + path + '"/>';
    pts.forEach((p, i) => {
      svg +=
        '<circle class="trend-dot" tabindex="0" role="button" data-activity-day="' + days[i].getTime() + '" data-activity-label="' + __lattice_env.esc(days[i].toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"}) + ": " + vals[i] + " saved lookup" + (vals[i]===1?"":"s")) + '" aria-label="' + __lattice_env.esc(days[i].toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"}) + ": " + vals[i] + " saved lookup" + (vals[i]===1?"":"s")) + '" cx="' +
        p[0] +
        '" cy="' +
        p[1] +
        '" r="3"/><text x="' +
        p[0] +
        '" y="' +
        (H - 9) +
        '" text-anchor="middle">' +
        (i % 2 === 0
          ? String(days[i].getMonth() + 1) + "/" + days[i].getDate()
          : "") +
        "</text>";
    });
    return svg + '</svg><p class="chart-interaction-detail" data-activity-detail role="status">Select a point for its date and saved lookup count.</p>';
  };

  __lattice_env.moduleBars = function moduleBars(list) {
    const counts = [...__lattice_env.MODULES, {id:"crypto",label:"Crypto"}, {id:"text",label:"Text"}, {id:"deep",label:"Deep Dive"}].map((m) => ({
        id: m.id, label: m.label,
        count: list.filter((x) => x.module === m.id).length,
      })),
      max = Math.max(1, ...counts.map((x) => x.count));
    return (
      '<div class="module-bars">' +
      counts
        .map(
          (x) =>
            '<button type="button" class="module-bar-row" data-module-id="' + __lattice_env.esc(x.id) + '" data-module-chart="' + __lattice_env.esc(x.label + ": " + x.count + " saved lookup" + (x.count===1?"":"s")) + '"><span>' +
            x.label +
            '</span><div class="module-bar-track">' +
            (x.count > 0 ? '<div class="module-bar-fill" style="width:' + (x.count / max) * 100 + '%"></div>' : '') +
            '</div><b>' +
            x.count +
            "</b></button>",
        )
        .join("") +
      '</div><p class="chart-interaction-detail" data-module-chart-detail role="status">Select a module to inspect its saved lookup count.</p>'
    );
  };

  __lattice_env.sourceDirectory = function sourceDirectory() {
    const directoryModules = [
      ...__lattice_env.MODULES,
      { id: "shared-breach", label: "Cross-module breach context", sources: __lattice_env.SHARED_SOURCES },
    ];
    return (
      '<div class="source-directory">' +
      directoryModules.map(
        (m) =>
          "<details><summary>" +
          m.label +
          " <span>" +
          m.sources.length +
          ' sources</span></summary><ul class="source-list">' +
          m.sources
            .map(
              (s) =>
                '<li><a href="' +
                __lattice_env.esc(s[2]) +
                '" target="_blank" rel="noopener noreferrer">' +
                __lattice_env.esc(s[0]) +
                " ↗</a><small>" +
                __lattice_env.esc(s[1]) +
                "</small></li>",
            )
            .join("") +
          "</ul></details>",
      ).join("") +
      "</div>"
    );
  };

  __lattice_env.analyticsRunList = function analyticsRunList(rows, label) {
    const list = rows.slice().reverse();
    return '<p class="insight-footnote">' + __lattice_env.esc(label) + ' · ' + __lattice_env.fmt(list.length) + ' saved run(s). Select one to review it in Findings and Risk Intelligence.</p>' +
      (list.length ? list.slice(0, 12).map(r => '<div class="case-row"><div>' + __lattice_env.caseRunText(r) + '</div><button type="button" class="secondary" data-select-run="' + __lattice_env.esc(r.id) + '">Select run</button></div>').join('') + (list.length > 12 ? '<p class="insight-footnote">Showing 12 of ' + __lattice_env.fmt(list.length) + '; use History or the run selector for the rest.</p>' : '') : '<p class="insight-footnote">No saved runs match this selection.</p>');
  };

  __lattice_env.summedCount = function summedCount(key) {
    const missing = __lattice_env.runs.some(r => !__lattice_env.hasNumericValue(r[key]) || Number(r[key]) < 0);
    const sum = __lattice_env.runs.reduce((n,r) => n + (__lattice_env.hasNumericValue(r[key]) && Number(r[key]) >= 0 ? Number(r[key]) : 0), 0);
    return (missing ? "At least " : "") + __lattice_env.fmt(sum);
  };

  __lattice_env.mountAnalyticsGraph = function mountAnalyticsGraph() {
    const box = __lattice_env.$("[data-analytics-entity-graph]");
    if (!box || !window.LatticeGraph) return;
    box.replaceChildren();
    const graph = window.LatticeGraph.fromRuns(__lattice_env.runs, window.LatticeEngine?.extractEntities);
    window.LatticeGraph.mount(box, graph, {
      height: 520, idPrefix: "ag", emptyText: "No saved runs yet. Completed lookups appear here when History saving is on.",
      extraActions: (n) => n.type === "run" && n.props.runId ? [["Open in Findings", () => __lattice_env.selectSavedRun(n.props.runId, "findings")]] : [],
      onTransform: (m, v) => { __lattice_env.setView("workbench"); setTimeout(() => window.LatticeUI?.pivotTo?.(m, v), 60); },
    });
  };

  __lattice_env.analytics = function analytics() {
    const total = __lattice_env.runs.length,
      data = __lattice_env.summedCount("data"),
      unavailable = __lattice_env.summedCount("unavailable"),
      notRun = __lattice_env.summedCount("notChecked"),
      findings = __lattice_env.runs.reduce((a, x) => a + __lattice_env.findingCount(x), 0),
      detailsUnknown = __lattice_env.runs.filter(x => x.findingDetailsSaved !== true).length;
    return (
      __lattice_env.header(
        "Analytics",
        "A local view of what each module observed, what may be exposed, and where coverage is incomplete.",
      ) +
      '<div class="insight-grid"><div class="insight-card"><span class="card-kicker">LOOKUPS</span><strong>' +
      __lattice_env.fmt(total) +
      '</strong><small>Stored on this device</small></div><div class="insight-card"><span class="card-kicker">OBSERVED</span><strong>' +
      data +
      '</strong><small>Data responses; missing historical counts are excluded</small></div><div class="insight-card"><span class="card-kicker">UNAVAILABLE</span><strong>' +
      unavailable +
      '</strong><small>Not treated as negative evidence</small></div><div class="insight-card"><span class="card-kicker">FINDINGS</span><strong>' +
      (detailsUnknown ? "At least " : "") + __lattice_env.fmt(findings) +
      '</strong><small>Saved finding entries, not unique incidents' + (detailsUnknown ? ' · details omitted or unknown for ' + __lattice_env.fmt(detailsUnknown) + ' run(s)' : '') + '</small></div></div><div class="insight-layout"><div class="insight-panel"><div class="insight-panel-head"><h2>Lookup activity</h2><span>Last 14 days · local history</span></div><div class="insight-panel-body">' +
      __lattice_env.lineChart(__lattice_env.runs) +
      '</div></div><div class="insight-panel"><div class="insight-panel-head"><h2>By module</h2><span>All saved runs</span></div><div class="insight-panel-body">' +
      __lattice_env.moduleBars(__lattice_env.runs) +
      '</div></div></div><div class="insight-panel insight-graph-panel"><div class="insight-panel-head"><h2>Entity graph across saved runs</h2><span>Shared identifiers connect runs</span></div><div class="insight-panel-body"><div data-analytics-entity-graph></div><p class="insight-footnote">Built from saved summaries on this device, newest 60 runs. A shared identifier means two runs mentioned the same value; it does not establish that they concern the same person. Select a run entity and open it from History.</p></div></div><div class="insight-panel"><div class="insight-panel-head"><h2>Explore saved runs</h2><span>Filter using a chart</span></div><div class="insight-panel-body" data-analytics-runs>' + __lattice_env.analyticsRunList(__lattice_env.runs, 'All saved runs') + '</div></div><div class="insight-panel"><div class="insight-panel-head"><h2>Coverage notes</h2><span>' +
      notRun +
      ' not run</span></div><div class="insight-panel-body"><p class="insight-footnote">Unavailable and not-run checks are shown explicitly. They never lower concern or create reassurance.</p></div></div><div class="insight-panel"><div class="insight-panel-head"><h2>Public source directory</h2><span>Five modules listed · ' +
      __lattice_env.MODULES.reduce((a, m) => a + m.sources.length, 0) +
      ' references</span></div><div class="insight-panel-body">' +
      __lattice_env.sourceDirectory() +
      '<p class="insight-footnote">A listed source may rate-limit, change, require a key, or block automated requests. A link is not a verified result.</p></div></div>'
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
