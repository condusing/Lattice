// Lattice workbench: after a lookup finishes, the lookup picker and the form
// fold into one summary bar (module + query) and the page moves to the
// results. "Edit search" opens the form again with the same input; "New
// search" opens it empty. Choosing a module always opens the form.
(function (root, loader) {
  "use strict";

  const MAX_QUERY = 120;

  // The query as one short line for the summary bar. Pure: no DOM.
  function summaryQuery(moduleId, value, fileName) {
    if (moduleId === "image") {
      const name = String(fileName || (value && typeof value === "object" ? value.name : "") || "").trim();
      return name || "Image";
    }
    let s = typeof value === "string" ? value : value == null ? "" : String(value);
    s = s.replace(/\s+/g, " ").trim();
    if (!s) return "";
    return s.length > MAX_QUERY ? s.slice(0, MAX_QUERY - 1).trimEnd() + "\u2026" : s;
  }

  // Fold the form only for a run that produced results. A run that ended in
  // an input or engine error keeps the form open so the error stays visible.
  function shouldCollapse(result) {
    return !!result && typeof result === "object" && !result.error;
  }

  const api = { summaryQuery, shouldCollapse, MAX_QUERY };
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (root && typeof root === "object") root.LatticeRunSummary = api;
  if (!loader) return;

  loader.register("workbench", function (__lattice_env) {
    let collapsed = false;
    const reduced = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const content = () => document.querySelector("#workbench-layout .content");

    function bar() {
      let el = document.getElementById("run-summary");
      if (el) return el;
      const panel = __lattice_env.$("search-panel");
      if (!panel || !panel.parentNode) return null;
      el = document.createElement("section");
      el.id = "run-summary";
      el.className = "run-summary";
      el.setAttribute("aria-label", "Current lookup");
      el.hidden = true;
      el.innerHTML =
        '<div class="run-summary-main">' +
          '<span class="run-summary-module" id="run-summary-module"></span>' +
          '<b class="run-summary-query" id="run-summary-query"></b>' +
        "</div>" +
        '<div class="run-summary-actions">' +
          '<button type="button" class="secondary run-summary-edit" id="run-summary-edit" aria-controls="search-panel" aria-expanded="false">Edit search</button>' +
          '<button type="button" class="secondary run-summary-new" id="run-summary-new">New search</button>' +
        "</div>";
      panel.parentNode.insertBefore(el, panel);
      el.querySelector("#run-summary-edit").addEventListener("click", () => __lattice_env.expandSearch({ focus: true }));
      el.querySelector("#run-summary-new").addEventListener("click", () => {
        if (__lattice_env.controller) return;
        __lattice_env.select(__lattice_env.selected);
        window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" });
        focusInput();
      });
      return el;
    }

    function focusInput() {
      const id = __lattice_env.selected === "image" ? "image-input" : __lattice_env.selected === "text" || __lattice_env.selected === "deep" ? "target-area" : "target-input";
      const input = __lattice_env.$(id);
      try { input?.focus({ preventScroll: true }); } catch (_) {}
    }

    function apply() {
      const c = content(), el = bar();
      if (c) c.classList.toggle("wb-results-focus", collapsed);
      if (el) {
        el.hidden = !collapsed;
        el.querySelector("#run-summary-edit")?.setAttribute("aria-expanded", String(!collapsed));
      }
    }

    __lattice_env.isSearchCollapsed = () => collapsed;

    __lattice_env.collapseToResults = function collapseToResults(result, value) {
      if (!shouldCollapse(result)) { __lattice_env.expandSearch(); return false; }
      const el = bar();
      if (!el) return false;
      const m = __lattice_env.mods.find((x) => x.id === (result.source || __lattice_env.selected)) || __lattice_env.mods.find((x) => x.id === __lattice_env.selected);
      const fileName = __lattice_env.selected === "image" ? __lattice_env.$("image-input")?.files?.[0]?.name : "";
      const shown = summaryQuery(result.source || __lattice_env.selected, typeof value === "string" ? value : result.query, fileName) || summaryQuery(result.source, result.query);
      el.querySelector("#run-summary-module").textContent = m ? m.label : "Lookup";
      const q = el.querySelector("#run-summary-query");
      q.textContent = shown;
      q.title = shown;
      collapsed = true;
      apply();
      // Bring the summary bar (and the results under it) to the top of the
      // viewport, below the sticky top bar.
      requestAnimationFrame(() => {
        // Leave the page alone if the reviewer moved to an Insights view
        // while the lookup was running.
        if (content()?.classList.contains("lattice-dashboard-active") || el.offsetParent === null) return;
        const top = el.getBoundingClientRect().top + window.scrollY;
        const sticky = document.querySelector("#workbench-layout .topbar");
        const offset = sticky && getComputedStyle(sticky).position === "sticky" ? sticky.getBoundingClientRect().height : 0;
        window.scrollTo({ top: Math.max(0, top - offset - 12), behavior: reduced() ? "auto" : "smooth" });
      });
      return true;
    };

    __lattice_env.expandSearch = function expandSearch(opts) {
      const was = collapsed;
      collapsed = false;
      apply();
      if (was && opts && opts.focus) {
        const panel = __lattice_env.$("search-panel");
        panel?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
        focusInput();
      }
    };

    return function initializeSection() {
      bar();
      // Choosing a module (rail, tiles, pivots) always shows its form.
      const select = __lattice_env.select;
      if (typeof select === "function" && !select.__runSummary) {
        __lattice_env.select = function (id) {
          if (!__lattice_env.controller) __lattice_env.expandSearch();
          return select.apply(this, arguments);
        };
        __lattice_env.select.__runSummary = true;
      }
    };
  });
})(typeof window !== "undefined" ? window : null, typeof window !== "undefined" ? window.__LatticeFrontend : null);
