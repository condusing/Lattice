// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

    // Deep-scan bar: shown above the results while a username deep scan
    // keeps checking the rest of the catalog after the quick tier.
    function deepBar() {
      let bar = document.getElementById("deep-scan-bar");
      if (bar) return bar;
      const results = __lattice_env.$("results");
      if (!results || !results.parentNode) return null;
      bar = document.createElement("div");
      bar.id = "deep-scan-bar";
      bar.className = "deep-scan-bar";
      bar.setAttribute("role", "status");
      bar.hidden = true;
      bar.innerHTML = '<span class="pulse-indicator" aria-hidden="true"><i></i><i></i><i></i></span><span class="deep-scan-copy"><span class="deep-scan-text"></span><span class="deep-scan-sub"></span></span><span class="deep-scan-track" aria-hidden="true"><span class="deep-scan-fill"></span></span><button type="button" class="deep-scan-stop">Stop</button>';
      results.parentNode.insertBefore(bar, results);
      bar.querySelector(".deep-scan-stop").addEventListener("click", () => { __lattice_env.deepScan?.stop(); });
      return bar;
    }
    const fmt = (n) => Number(n || 0).toLocaleString("en-US");
    __lattice_env.deepScanEvent = function deepScanEvent(ev) {
      const bar = deepBar();
      if (!bar || !ev) return;
      clearTimeout(__lattice_env.deepScanHide);
      const total = Number(ev.total || 0), done = Math.min(total, Number(ev.done || 0));
      const running = ev.type === "start" || ev.type === "progress";
      bar.hidden = false;
      bar.classList.toggle("is-running", running);
      bar.classList.toggle("is-done", !running);
      bar.querySelector(".deep-scan-text").textContent = running
        ? "Deep scan: " + fmt(done) + " of " + fmt(total) + " checked"
        : ev.state === "complete" ? "Deep scan complete: " + fmt(done) + " of " + fmt(total) + " checked"
          : "Deep scan " + (ev.state === "stopped" ? "stopped" : "ended early") + ": " + fmt(done) + " of " + fmt(total) + " checked";
      bar.querySelector(".deep-scan-sub").textContent = running
        ? (ev.candidates ? fmt(ev.candidates) + " more candidate" + (ev.candidates === 1 ? "" : "s") + " so far · " : "") + "Quick-tier results are shown below; they update when the deep scan ends."
        : (ev.candidates ? fmt(ev.candidates) + " more candidate" + (ev.candidates === 1 ? "" : "s") + " added to the results. " : "No further candidates. ") + (ev.state === "complete" ? "" : "Sites not reached stay unknown, not absent.");
      bar.querySelector(".deep-scan-fill").style.width = (total ? Math.round((done / total) * 1000) / 10 : 100) + "%";
      const stop = bar.querySelector(".deep-scan-stop");
      stop.hidden = !running;
      stop.disabled = !running;
      if (!running) __lattice_env.deepScanHide = setTimeout(() => { bar.hidden = true; }, 8000);
    };
    __lattice_env.stopDeepScan = function stopDeepScan() {
      const d = __lattice_env.deepScan;
      __lattice_env.deepScan = null;
      d?.stop?.();
      const bar = document.getElementById("deep-scan-bar");
      if (bar) bar.hidden = true;
    };

    // The engine options a lookup runs with: Settings > Search, the module's
    // own switches and the local-backend capabilities. Shared by the lookup
    // form and Watchlist checks so both use one pipeline and the same rules.
    __lattice_env.lookupOptions = function lookupOptions(selected, signal, searchOptions, online, localOnly) {
      searchOptions = searchOptions || {};
      online = online !== false;
      localOnly = localOnly === true;
      return {
        ...searchOptions,
        signal: signal,
        getKey: async (id) => __lattice_env.keys[id] || "",
        useFootprint: online && __lattice_env.isLocal && __lattice_env.$("opt-keyed")?.checked === true,
        usernameCatalog: online && __lattice_env.isLocal && selected === "username",
        deepRounds: Number(__lattice_env.$("deep-rounds")?.value || 2),
        deepBudget: Number(__lattice_env.$("deep-budget")?.value || 150),
        deepWebSearch: __lattice_env.$("deep-web-search")?.value !== "off",
        deepConcurrency: Number(__lattice_env.$("deep-concurrency")?.value || 3),
        deepPivotHop: __lattice_env.$("deep-pivot-hop")?.value === "on",
        deepPivotHopCap: searchOptions.deepPivotHopCap || 6,
        deepCatalog: false,
        deepSweep: selected === "deep" ? (__lattice_env.$("deep-catalogs")?.value || "off") : "off",
        deepExcluded: [...__lattice_env.deepExcluded],
        subdomainScan: __lattice_env.$("opt-subdomain")?.checked || false,
        useWmn: online && __lattice_env.isLocal && selected === "username",
        useMaigret: online && __lattice_env.isLocal && selected === "username",
        useSherlock: online && __lattice_env.isLocal && selected === "username",
        useHolehe: online && __lattice_env.isLocal && selected === "email",
        usernameVariants: online && __lattice_env.isLocal && selected === "username" && __lattice_env.$("opt-username-variants")?.checked === true,
        useKeyed: online && __lattice_env.isLocal && __lattice_env.$("opt-keyed")?.checked === true,
        useBreachChecks: online,
        automaticBreachMode: true,
        localOnly,
        useExiftool: online && (__lattice_env.$("opt-exiftool")?.checked || false),
        checkCommons: online && (__lattice_env.$("opt-commons")?.checked || false),
        checkHashlookup: online && (__lattice_env.$("opt-hashlookup")?.checked || false),
        reverseGeocode: online && (__lattice_env.$("opt-geocode")?.checked || false),
      };
    };

    // A Watchlist check: one lookup through the same engine and options as
    // the form, without touching the form, the results on screen or the
    // deep-scan bar. Waits for a username deep scan to finish so the check
    // compares complete results. Refuses while a lookup from the form runs;
    // a lookup started from the form cancels it (unfinished checks stay
    // unknown and the watch is retried later).
    __lattice_env.runBackground = async function runBackground(module, query) {
      if (__lattice_env.controller || __lattice_env.backgroundRun) return { ok: false, reason: "busy" };
      const controller = new AbortController();
      let settle;
      const job = { controller, settled: new Promise((r) => { settle = r; }) };
      __lattice_env.backgroundRun = job;
      try {
        const searchPrefs = __lattice_env.searchPrefs ? __lattice_env.searchPrefs() : null;
        const SP = window.LatticeSearchPrefs;
        const searchOptions = searchPrefs && SP ? SP.toEngineOptions(searchPrefs) : {};
        let deepDone = null;
        const deepFinished = new Promise((r) => { deepDone = r; });
        const result = await LatticeEngine.run(module, query, {
          ...__lattice_env.lookupOptions(module, controller.signal, searchOptions, true, false),
          onDeepDone: (next) => deepDone(next),
        });
        let final = result;
        if (result.deepScan && !controller.signal.aborted) {
          const stop = () => { try { result.deepScan.stop(); } catch (_) {} };
          controller.signal.addEventListener("abort", stop, { once: true });
          // A deep scan that has not ended after 15 minutes is stopped; the
          // sites it did not reach stay unknown.
          const cap = setTimeout(stop, 15 * 60 * 1000);
          try { final = await deepFinished; } finally { clearTimeout(cap); }
        }
        if (controller.signal.aborted) return { ok: false, reason: "cancelled", result: final };
        return { ok: true, result: final };
      } catch (e) {
        return { ok: false, reason: "error", error: String(e?.message || e) };
      } finally {
        if (__lattice_env.backgroundRun === job) __lattice_env.backgroundRun = null;
        settle();
      }
    };
    __lattice_env.cancelBackground = function cancelBackground() {
      const job = __lattice_env.backgroundRun;
      if (!job) return Promise.resolve();
      job.controller.abort();
      return job.settled;
    };

    return function initializeSection() {

  __lattice_env.$("scan-form").onsubmit = async (e) => {
    e.preventDefault();
    // A new search cancels the one still running (its unfinished checks stay
    // unknown) and starts once that run has wound down.
    if (__lattice_env.controller) {
      __lattice_env.controller.abort();
      try { await __lattice_env.runSettled; } catch (_) {}
      if (__lattice_env.controller) return;
    }
    // A new search also stops a deep scan still running from the last one,
    // and a Watchlist check still running (it is retried later).
    __lattice_env.stopDeepScan();
    if (__lattice_env.backgroundRun) { try { await __lattice_env.cancelBackground(); } catch (_) {} }
    if (__lattice_env.controller) return;
    let settle;
    __lattice_env.runSettled = new Promise((r) => { settle = r; });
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
    const runToken = {};
    __lattice_env.deepScan = { owner: runToken, stop: () => {} };
    __lattice_env.controller = new AbortController();
    __lattice_env.scanProgress = { resolved: 0, latest: null };
    const progress = __lattice_env.createRunProgress(__lattice_env.$("status-box"));
    progress.reset();
    const live = __lattice_env.createLiveHits ? __lattice_env.createLiveHits(__lattice_env.$("status-box")) : null;
    live?.reset();
    __lattice_env.$("status-title").textContent =
      "Checking " + __lattice_env.mods.find((x) => x.id === __lattice_env.selected).label + " sources";
    __lattice_env.$("status-message").textContent = localOnly
      ? "Local-only mode: running on-device checks; network sources are skipped."
      : __lattice_env.selected === "username" && __lattice_env.isLocal
        ? "Checking APIs and the highest-signal catalog sites first; the rest of the catalog continues in the background."
        : __lattice_env.selected === "email" && __lattice_env.isLocal ? "Checking email sources and automatic Holehe modules; this may take several minutes." : __lattice_env.selected === "deep" ? "Running chained checks; the source-record threshold is soft and catalog calls are additional. Watch the log for progress." : "This can take a moment.";
    // Settings > Search: timeouts, scan tier, switched-off providers and
    // Deep Dive pivot rules for this run.
    const searchPrefs = __lattice_env.searchPrefs ? __lattice_env.searchPrefs() : null;
    const SP = window.LatticeSearchPrefs;
    const searchOptions = searchPrefs && SP ? SP.toEngineOptions(searchPrefs) : {};
    try {
      const result = await LatticeEngine.run(__lattice_env.selected, val, {
        ...__lattice_env.lookupOptions(__lattice_env.selected, __lattice_env.controller.signal, searchOptions, online, localOnly),
        onLive: live ? (ev) => live.event(ev) : undefined,
        onDeep: (ev) => { if (__lattice_env.deepScan?.owner === runToken) __lattice_env.deepScanEvent(ev); },
        onDeepDone: (next) => {
          if (__lattice_env.deepScan?.owner !== runToken) return;
          __lattice_env.deepScan = null;
          window.LatticeInsights?.updateCompleted?.(next);
          if (__lattice_env.current?.id !== next.id) return;
          __lattice_env.current = next;
          const y = window.scrollY;
          __lattice_env.renderResult(next);
          window.scrollTo(0, y);
        },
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
      if (result.deepScan && __lattice_env.deepScan?.owner === runToken) __lattice_env.deepScan.stop = result.deepScan.stop;
      else if (__lattice_env.deepScan?.owner === runToken) __lattice_env.deepScan = null;
      __lattice_env.current = result;
      window.LatticeInsights?.recordCompleted?.(result);
      __lattice_env.filter = searchPrefs && searchPrefs.sourceFilter === "data" ? "data" : "all";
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
      live?.reset();
      settle();
      __lattice_env.$("status-box").hidden = true;
      __lattice_env.$("scan-button").disabled = false;
      document.querySelector(".image-submit").disabled = false;
      if (__lattice_env.$("textarea-button")) __lattice_env.$("textarea-button").disabled = false;
    }
  };
    };
  });
})(window.__LatticeFrontend);
