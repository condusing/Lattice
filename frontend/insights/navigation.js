// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";


  __lattice_env.navButton = function navButton(label, view) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "nav-item lattice-extra-nav";
    b.dataset.latticeView = view;
    b.setAttribute("aria-current", "false");
    b.setAttribute("aria-pressed", "false");
    b.innerHTML =
      '<span class="nav-icon" aria-hidden="true">' +
      ({
        analytics: '<svg viewBox="0 0 24 24" focusable="false"><path d="M4 20h16"></path><path d="M6 17v-5"></path><path d="M12 17V5"></path><path d="M18 17V9"></path></svg>',
        findings: '<svg viewBox="0 0 24 24" focusable="false"><circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4.5 4.5"></path></svg>',
        risk: '<svg viewBox="0 0 24 24" focusable="false"><path d="M12 3 2.5 20h19L12 3Z"></path><path d="M12 9v4.5"></path><path d="M12 17h.01"></path></svg>',
        leads: '<svg viewBox="0 0 24 24" focusable="false"><circle cx="6" cy="12" r="2.5"></circle><path d="M8.5 12h4"></path><path d="M12.5 12 17 6.5"></path><path d="M12.5 12 17 17.5"></path><circle cx="18.5" cy="5.5" r="1.6"></circle><circle cx="18.5" cy="18.5" r="1.6" stroke-dasharray="2 2"></circle></svg>',
        changes: '<svg viewBox="0 0 24 24" focusable="false"><path d="M4 8h13"></path><path d="m14 4.5 3.5 3.5L14 11.5"></path><path d="M20 16H7"></path><path d="m10 12.5-3.5 3.5 3.5 3.5"></path></svg>',
        watchlist: '<svg viewBox="0 0 24 24" focusable="false"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
        cases: '<svg viewBox="0 0 24 24" focusable="false"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h5l2 2h8A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-11Z"></path></svg>',
        history: '<svg viewBox="0 0 24 24" focusable="false"><path d="M12 7v5l3.5 2"></path><circle cx="12" cy="12" r="8.5"></circle></svg>',
        health: '<svg viewBox="0 0 24 24" focusable="false"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"></path></svg>'
      }[view] || "") +
      "</span><span>" +
      label +
      '</span><span class="nav-number">' +
      ({ history: "09", analytics: "10", findings: "11", leads: "12", changes: "13", risk: "14", cases: "15", health: "16", watchlist: "17" }[view] || "16") +
      "</span>" + (view === "watchlist" ? '<span class="wl-badge" data-watchlist-badge hidden></span>' : "");
    b.addEventListener("click", () => __lattice_env.setView(view));
    return b;
  };

  __lattice_env.ensureInsightsNav = function ensureInsightsNav() {
    if (!__lattice_env.nav.querySelector(".lattice-extra-nav")) {
      const divider = document.createElement("div");
      divider.className = "lattice-nav-separator";
      divider.textContent = "Review";
      const history = __lattice_env.navButton("History", "history");
      history.dataset.moduleId = "history";
      __lattice_env.nav.append(
        divider,
        history,
        // Risk Intelligence and Cases sit near the top of Review so they stay
        // in view on short desktop windows, where the rail scrolls.
        __lattice_env.navButton("Findings", "findings"),
        __lattice_env.navButton("Risk Intelligence", "risk"),
        __lattice_env.navButton("Cases", "cases"),
        __lattice_env.navButton("Leads", "leads"),
        __lattice_env.navButton("Changes", "changes"),
        __lattice_env.navButton("Watchlist", "watchlist"),
        __lattice_env.navButton("Analytics", "analytics"),
        __lattice_env.navButton("Provider health", "health"),
      );
    }
    __lattice_env.$$("#module-nav .nav-item:not(.lattice-extra-nav)").forEach((b) => {
      if (b.dataset.latticeWorkbenchBound) return;
      b.dataset.latticeWorkbenchBound = "true";
      b.addEventListener("click", () => __lattice_env.setView("workbench"), {
        capture: true,
      });
    });
  };

  __lattice_env.syncNavState = function syncNavState(view) {
    const moduleButtons = __lattice_env.$$("#module-nav .nav-item:not(.lattice-extra-nav)"),
      activeTile = __lattice_env.$$("#module-grid .tile").find(
        (x) => x.getAttribute("aria-pressed") === "true",
      ),
      activeTileId = activeTile?.dataset.moduleId || "history";
    moduleButtons.forEach((b) =>
      b.setAttribute(
        "aria-current",
        view === "workbench" && b.dataset.moduleId === activeTileId
          ? "page"
          : "false",
      ),
    );
    __lattice_env.$$(".lattice-extra-nav").forEach((b) => {
      const active = b.dataset.latticeView === view;
      b.setAttribute("aria-current", active ? "page" : "false");
      b.setAttribute("aria-pressed", String(active));
    });
  };

  __lattice_env.setView = function setView(view) {
    const crumb = __lattice_env.$("#crumb-active");
    if (view !== "workbench" && __lattice_env.activeView === "workbench" && crumb) __lattice_env.workbenchCrumb=crumb.textContent;
    if (view === "history") __lattice_env.workbenchCrumb = "History";
    if (crumb) crumb.textContent = view === "workbench" ? __lattice_env.workbenchCrumb : ({history:"History",analytics:"Analytics",findings:"Findings",leads:"Leads",changes:"Changes",watchlist:"Watchlist",risk:"Risk Intelligence",cases:"Cases",health:"Provider health"}[view] || view);
    // Opening the Watchlist marks its news as read (bindWatchlist).
    if (view === "watchlist" && __lattice_env.activeView !== "watchlist") __lattice_env.watchOpenPending = true;
    __lattice_env.activeView = view;
    __lattice_env.content.classList.toggle("lattice-dashboard-active", view !== "workbench" && view !== "history");
    if (typeof __lattice_env.dash !== "undefined") __lattice_env.dash.hidden = view === "workbench" || view === "history";
    __lattice_env.nav.scrollLeft = 0;
    window.scrollTo(0, 0);
    __lattice_env.syncNavState(view);
    const historyPanel = __lattice_env.$("#history-panel");
    if (view === "history") {
      __lattice_env.$("#search-panel").hidden = true;
      if (historyPanel) historyPanel.hidden = false;
      __lattice_env.$("#status-box").hidden = true;
      __lattice_env.$("#empty-state").hidden = true;
      __lattice_env.$("#results").hidden = true;
      window.LatticeHistory?.render?.();
      return;
    }
    if (historyPanel) historyPanel.hidden = true;
    if (view !== "workbench") __lattice_env.render();
  };
    return function initializeSection() {

  __lattice_env.workbenchCrumb = __lattice_env.$("#crumb-active")?.textContent || "Username";

  document.addEventListener("click", (e) => {
    const b = e.target.closest("#module-nav .nav-item:not(.lattice-extra-nav)");
    if (b) __lattice_env.setView("workbench");
  });

  __lattice_env.ensureInsightsNav();

  new MutationObserver(__lattice_env.ensureInsightsNav).observe(__lattice_env.nav, { childList: true });

  __lattice_env.dash = document.createElement("section");

  __lattice_env.dash.id = "lattice-dashboard";

  __lattice_env.dash.hidden = true;

  __lattice_env.content.insertBefore(__lattice_env.dash, __lattice_env.content.querySelector(".foot"));

  // Phone widths: the section tabs scroll sideways; keep the selected tab in
  // view after every render (only the strip scrolls, never the page).
  new MutationObserver(() => {
    const strip = __lattice_env.dash.querySelector(".insights-tabs"), on = strip && strip.querySelector('[aria-selected="true"]');
    if (!on || strip.scrollWidth <= strip.clientWidth) return;
    const left = on.offsetLeft - strip.offsetLeft, right = left + on.offsetWidth;
    if (left < strip.scrollLeft || right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = Math.max(0, left - (strip.clientWidth - on.offsetWidth) / 2);
  }).observe(__lattice_env.dash, { childList: true });
    };
  });
})(window.__LatticeFrontend);
