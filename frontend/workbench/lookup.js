// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

    return function initializeSection() {

  __lattice_env.$("scan-form").onsubmit = async (e) => {
    e.preventDefault();
    if (__lattice_env.controller) return;
    const val =
      __lattice_env.selected === "image"
        ? __lattice_env.$("image-input").files?.[0]
        : __lattice_env.selected === "text" || __lattice_env.selected === "deep"
          ? __lattice_env.$("target-area").value
          : __lattice_env.selected === "phone"
            ? __lattice_env.phoneValueForLookup()
            : __lattice_env.$("target-input").value.trim();
    if (!val || (typeof val === "string" && !val.trim())) {
      __lattice_env.$("form-error").textContent =
        __lattice_env.selected === "image"
          ? "Choose an image to analyze."
          : __lattice_env.selected === "phone" ? "Enter a valid number: international (+country code), or national with its country selected. Extensions, vanity letters (1-800-FLOWERS) and several numbers separated by commas are accepted." : "Enter a target to begin.";
      __lattice_env.$("form-error").hidden = false;
      return;
    }
    if (__lattice_env.selected === "deep") {
      const active = __lattice_env.deepSeedList().filter(
        (s) => !__lattice_env.deepExcluded.has(s.value.toLowerCase()),
      );
      if (!active.length) {
        __lattice_env.$("form-error").textContent =
          "Every detected starting point was removed — include at least one identifier to investigate.";
        __lattice_env.$("form-error").hidden = false;
        return;
      }
    }
    __lattice_env.$("form-error").hidden = true;
    // Local-only: the engine skips every network transport and marks those
    // sources not_checked (options.localOnly is honoured by all modules).
    const localOnly = false; // Local-only mode removed from the UI
    const online = !localOnly;
    __lattice_env.$("status-box").hidden = false;
    __lattice_env.$("empty-state").hidden = true;
    __lattice_env.$("results").hidden = true;
    __lattice_env.$("scan-button").disabled = true;
    document.querySelector(".image-submit").disabled = true;
    if (__lattice_env.$("textarea-button")) __lattice_env.$("textarea-button").disabled = true;
    const loadingStarted = performance.now();
    __lattice_env.controller = new AbortController();
    __lattice_env.scanProgress = { resolved: 0, latest: null };
    const progress = __lattice_env.createRunProgress(__lattice_env.$("status-box"));
    progress.reset();
    __lattice_env.$("status-title").textContent =
      "Checking " + __lattice_env.mods.find((x) => x.id === __lattice_env.selected).label + " sources";
    __lattice_env.$("status-message").textContent = localOnly
      ? "Local-only mode: running on-device checks; network sources are skipped."
      : __lattice_env.selected === "username" && __lattice_env.isLocal
        ? "Checking APIs and automatic catalog sources; this may take several minutes."
        : __lattice_env.selected === "email" && __lattice_env.isLocal ? "Checking email sources and automatic Holehe modules; this may take several minutes." : __lattice_env.selected === "deep" ? "Running chained checks; the source-record threshold is soft and catalog calls are additional. Watch the log for progress." : "This can take a moment.";
    try {
      const result = await LatticeEngine.run(__lattice_env.selected, val, {
        signal: __lattice_env.controller.signal,
        getKey: async (id) => __lattice_env.keys[id] || "",
        useFootprint: online && __lattice_env.isLocal && __lattice_env.$("opt-keyed")?.checked === true,
        usernameCatalog: online && __lattice_env.isLocal && __lattice_env.selected === "username",
        deepRounds: Number(__lattice_env.$("deep-rounds")?.value || 2),
        deepBudget: Number(__lattice_env.$("deep-budget")?.value || 150),
        deepWebSearch: __lattice_env.$("deep-web-search")?.value !== "off",
        deepConcurrency: Number(__lattice_env.$("deep-concurrency")?.value || 3),
        deepPivotHop: __lattice_env.$("deep-pivot-hop")?.value === "on",
        deepPivotHopCap: 6,
        deepCatalog: false,
        deepSweep: __lattice_env.selected === "deep" ? (__lattice_env.$("deep-catalogs")?.value || "off") : "off",
        deepExcluded: [...__lattice_env.deepExcluded],
        subdomainScan: __lattice_env.$("opt-subdomain")?.checked || false,
        useWmn: online && __lattice_env.isLocal && __lattice_env.selected === "username",
        useMaigret: online && __lattice_env.isLocal && __lattice_env.selected === "username",
        useSherlock: online && __lattice_env.isLocal && __lattice_env.selected === "username",
        useHolehe: online && __lattice_env.isLocal && __lattice_env.selected === "email",
        usernameVariants: online && __lattice_env.isLocal && __lattice_env.selected === "username" && __lattice_env.$("opt-username-variants")?.checked === true,
        useKeyed: online && __lattice_env.isLocal && __lattice_env.$("opt-keyed")?.checked === true,
        useBreachChecks: online,
        automaticBreachMode: true,
        localOnly,
        useExiftool: online && (__lattice_env.$("opt-exiftool")?.checked || false),
        checkCommons: online && (__lattice_env.$("opt-commons")?.checked || false),
        checkHashlookup: online && (__lattice_env.$("opt-hashlookup")?.checked || false),
        reverseGeocode: online && (__lattice_env.$("opt-geocode")?.checked || false),
        log: (ev) => {
          if (typeof ev === "string") {
            progress.message(ev);
            __lattice_env.$("status-message").textContent = ev;
            return;
          }
          const step = progress.event(ev);
          if (!step || !step.settled) return;
          __lattice_env.scanProgress.resolved = step.finished;
          __lattice_env.scanProgress.latest = ev;
          __lattice_env.$("status-message").textContent =
            step.finished + " of " + step.total + " checks finished · latest: " +
            step.name + " (" + String(step.status || "").replace(/_/g, " ") + ")";
        },
      });
      progress.finish();
      __lattice_env.current = result;
      window.LatticeInsights?.recordCompleted?.(result);
      __lattice_env.filter = "all";
      __lattice_env.renderResult(result);
      __lattice_env.$("results").hidden = false;
      // Move to the results: fold the picker and form into a summary bar.
      __lattice_env.collapseToResults?.(result, val);
      if (result.error) {
        __lattice_env.$("form-error").textContent = result.error;
        __lattice_env.$("form-error").hidden = false;
      }
    } catch (err) {
      __lattice_env.$("form-error").textContent =
        "Lookup could not be completed: " + (err.message || "Unknown error");
      __lattice_env.$("form-error").hidden = false;
      __lattice_env.$("empty-state").hidden = false;
    } finally {
      const wait = Math.max(0, 350 - (performance.now() - loadingStarted));
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      __lattice_env.controller = null;
      __lattice_env.$("status-box").hidden = true;
      __lattice_env.$("scan-button").disabled = false;
      document.querySelector(".image-submit").disabled = false;
      if (__lattice_env.$("textarea-button")) __lattice_env.$("textarea-button").disabled = false;
    }
  };
    };
  });
})(window.__LatticeFrontend);
