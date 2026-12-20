// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  __lattice_env.buildNavigation = function buildNavigation() {
    const nav = __lattice_env.$("module-nav"),
      grid = __lattice_env.$("module-grid");
    nav.replaceChildren();
    grid.replaceChildren();
    __lattice_env.mods.forEach((m, i) => {
      const n = __lattice_env.node("button", "nav-item");
      n.type = "button";
      n.dataset.moduleId = m.id;
      n.setAttribute("aria-current", m.id === __lattice_env.selected ? "page" : "false");
      n.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24">' + __lattice_env.icons[m.id] + "</svg>";
      n.append(
        __lattice_env.node("span", null, m.label),
        __lattice_env.node("span", "nav-number", String(i + 1).padStart(2, "0")),
      );
      n.onclick = () => __lattice_env.select(m.id);
      nav.append(n);
      if (m.id === "history") return;
      const t = __lattice_env.node("button", "tile");
      t.type = "button";
      t.dataset.moduleId = m.id;
      t.setAttribute("aria-pressed", String(m.id === __lattice_env.selected));
      let top = __lattice_env.node("div", "tile-top");
      top.append(
        __lattice_env.svg(m.id),
        __lattice_env.node("span", "tile-index", String(i + 1).padStart(2, "0")),
      );
      t.append(top, __lattice_env.node("strong", null, m.label), __lattice_env.node("small", null, m.sub));
      t.onclick = () => __lattice_env.select(m.id);
      grid.append(t);
    });
  };

  __lattice_env.syncRunOptions = function syncRunOptions() {
    if (__lattice_env.$("opt-footprint")) {
      const keyedEnabled = __lattice_env.$("opt-keyed")?.checked === true;
      __lattice_env.$("opt-footprint").disabled = !__lattice_env.isLocal || !keyedEnabled || !["username", "email", "phone", "deep"].includes(__lattice_env.selected);
      if (!keyedEnabled) __lattice_env.$("opt-footprint").checked = false;
    }
    if (__lattice_env.$("opt-username-catalog")) { __lattice_env.$("opt-username-catalog").disabled = true; __lattice_env.$("opt-username-catalog").checked = __lattice_env.isLocal && __lattice_env.selected === "username"; }
    if (__lattice_env.$("opt-subdomain")) __lattice_env.$("opt-subdomain").disabled = true;
    if (__lattice_env.$("deep-catalogs")) __lattice_env.$("deep-catalogs").disabled = !__lattice_env.isLocal;
    for (const [id, active] of [["opt-wmn", __lattice_env.selected === "username"], ["opt-maigret", __lattice_env.selected === "username"], ["opt-sherlock", __lattice_env.selected === "username"], ["opt-holehe", __lattice_env.selected === "email"]]) {
      if (__lattice_env.$(id)) { __lattice_env.$(id).disabled = true; __lattice_env.$(id).checked = __lattice_env.isLocal && active; }
    }
    const localOnly = __lattice_env.$("opt-local-only")?.checked === true;
    if (__lattice_env.$("opt-keyed")) __lattice_env.$("opt-keyed").disabled = !__lattice_env.isLocal || localOnly;
    if (__lattice_env.$("keyed-state")) {
      const state = !__lattice_env.isLocal ? "unavailable" : localOnly ? "local" : __lattice_env.$("opt-keyed")?.checked ? "on" : "off";
      __lattice_env.$("keyed-state").dataset.state = state;
      __lattice_env.$("keyed-state").textContent = state === "on" ? "Enabled" : state === "off" ? "Disabled" : state === "local" ? "Skipped — Local-only mode" : "Unavailable — start the local server";
    }
    if (__lattice_env.$("keyed-config-status")) {
      const configured = ["footprint", "hibp", "intelbase", "github", "hunter", "abstract", "numverify", "veriphone", "shodan", "abuseipdb", "virustotal", "securitytrails", "urlscan", "otx", "emailrep", "etherscan", "ipinfo", "greynoise", "ipqualityscore", "pulsedive", "numlookup"].filter(id => Boolean(__lattice_env.keys[id]));
      __lattice_env.$("keyed-config-status").textContent = !__lattice_env.isLocal ? "Keyed checks require the local server. Close this file, run start.bat (Windows) or start.sh (macOS, Linux), and use the address it opens." : !__lattice_env.$("opt-keyed")?.checked ? "Keyed checks are disabled for this run." : !configured.length ? "No provider API keys are configured. Add your own keys in Settings; public searches can still run." : `${configured.length} provider key${configured.length === 1 ? "" : "s"} configured; only supported, applicable providers are queried. A configured key does not guarantee access.`;
    }
    if (__lattice_env.$("outbound-notice") && localOnly) {
      __lattice_env.$("outbound-notice").textContent = "Local-only mode: no identifiers, discovered emails or keys are sent to any provider.";
    } else if (__lattice_env.$("outbound-notice")) {
      const destinations = ["XposedOrNot"];
      if (__lattice_env.isLocal && __lattice_env.$("opt-keyed")?.checked && __lattice_env.keys.hibp) destinations.push("Have I Been Pwned");
      if (__lattice_env.isLocal && __lattice_env.$("opt-keyed")?.checked && __lattice_env.keys.intelbase) destinations.push("IntelBase.is");
      __lattice_env.$("outbound-notice").textContent = "Runs send identifiers to online providers. Discovered emails may be sent to " + destinations.join(", ") + " without a separate prompt (one email with keyed checks enabled; up to eight otherwise). Use only authorized identifiers; coverage is incomplete and charges may apply.";
    }
  };

  __lattice_env.select = function select(id) {
    if (__lattice_env.controller) return;
    __lattice_env.selected = id;
    __lattice_env.current = null;
    __lattice_env.filter = "all";
    const m = __lattice_env.mods.find((x) => x.id === id) || (id === "history" ? __lattice_env.historyModule : null);
    if (!m) return;
    __lattice_env.buildNavigation();
    if (id === "history") {
      __lattice_env.$("crumb-active").textContent = m.label;
      __lattice_env.$("module-num").textContent = "/ 09";
      __lattice_env.$("form-title").textContent = m.title;
      __lattice_env.$("form-description").textContent = m.desc;
      __lattice_env.$("form-badge").textContent = "HISTORY";
      __lattice_env.$("search-panel").hidden = true;
      __lattice_env.$("history-panel").hidden = false;
      __lattice_env.$("status-box").hidden = true;
      __lattice_env.$("empty-state").hidden = true;
      __lattice_env.$("results").hidden = true;
      __lattice_env.renderHistory();
      return;
    }
    __lattice_env.$("search-panel").hidden = false;
    __lattice_env.$("history-panel").hidden = true;
    __lattice_env.$("crumb-active").textContent = m.label;
    __lattice_env.$("module-num").textContent =
      "/ " + String(__lattice_env.mods.indexOf(m) + 1).padStart(2, "0");
    __lattice_env.$("form-title").textContent = m.title;
    __lattice_env.$("form-description").textContent = m.desc;
    __lattice_env.$("form-badge").textContent = m.label.toUpperCase();
    __lattice_env.$("target-label").textContent = m.input;
    __lattice_env.$("target-label").htmlFor =
      id === "image" ? "image-input" : id === "text" || id === "deep" ? "target-area" : "target-input";
    __lattice_env.$("target-input").placeholder = m.ph || "";
    __lattice_env.$("target-input").value = "";
    __lattice_env.$("input-icon").textContent = m.icon;
    __lattice_env.$("input-wrap").classList.toggle("phone-mode", id === "phone");
    __lattice_env.$("phone-country-control").hidden = id !== "phone";
    __lattice_env.$("input-icon").hidden = id === "phone";
    if (id === "phone") __lattice_env.$("phone-country").value = "auto";
    __lattice_env.phoneFieldRefresh?.(true);
    __lattice_env.$("form-hint").textContent = m.hint;
    __lattice_env.$("text-row").hidden = id === "image" || id === "text" || id === "deep";
    __lattice_env.$("textarea-row").hidden = id !== "text" && id !== "deep";
    if (__lattice_env.$("target-area")) {
      __lattice_env.$("target-area").value = "";
      __lattice_env.$("target-area").placeholder = m.ph || "";
      if (__lattice_env.$("target-area-count"))
        __lattice_env.$("target-area-count").textContent = "0 / 200000 characters";
    }
    __lattice_env.$("image-row").hidden = id !== "image";
    __lattice_env.$("deep-option").hidden = id !== "deep";
    __lattice_env.$("deep-seeds-row").hidden = id !== "deep";
    __lattice_env.deepExcluded = new Set();
    if (id === "deep") __lattice_env.renderDeepSeeds();
    const deepBtn = document.querySelector("#textarea-button span");
    if (deepBtn) deepBtn.textContent = id === "deep" ? "Begin deep investigation" : "Extract entities";
    __lattice_env.$("keyed-option").hidden = false;
    __lattice_env.$("opt-username-catalog").checked = __lattice_env.isLocal && id === "username";
    __lattice_env.$("opt-wmn").checked = __lattice_env.isLocal && id === "username";
    __lattice_env.$("opt-maigret").checked = __lattice_env.isLocal && id === "username";
    __lattice_env.$("opt-sherlock").checked = __lattice_env.isLocal && id === "username";
    __lattice_env.$("opt-holehe").checked = __lattice_env.isLocal && id === "email";
    if (__lattice_env.$("username-variants-option")) __lattice_env.$("username-variants-option").hidden = id !== "username" || !__lattice_env.isLocal;
    if (__lattice_env.$("subdomain-option")) {
      __lattice_env.$("subdomain-option").hidden = id !== "ip";
      __lattice_env.$("opt-subdomain").checked = false;
    }
    __lattice_env.$("target-label").hidden = id === "image";
    __lattice_env.$("image-input").value = "";
    __lattice_env.$("file-name").textContent = "";
    __lattice_env.$("form-error").hidden = true;
    __lattice_env.$("results").hidden = true;
    __lattice_env.$("empty-state").hidden = false;
    __lattice_env.syncRunOptions();
  };
    return function initializeSection() {

  __lattice_env.$("mode-title").textContent = __lattice_env.isLocal ? "Local server mode" : "Browser mode";

  __lattice_env.$("mode-side").textContent = __lattice_env.isLocal
    ? "Provider access may vary"
    : "Some providers may block requests";

  __lattice_env.$("mode-top").textContent = __lattice_env.isLocal ? "Local server" : "Browser mode";

  __lattice_env.$("settings-notice").textContent = __lattice_env.isLocal
    ? "Configured provider checks run automatically on supported modules while the form option is enabled. AI summaries send scan data to the configured AI provider only when requested. You may opt in to remembering keys locally on this device."
    : "Direct file mode: API keys, AI summaries, the username status catalog, ExifTool and FTC checks require the compatible local server. Public APIs may work directly, subject to browser restrictions.";

  for (const id of ["opt-exiftool", "opt-geocode"]) {
    __lattice_env.$(id).disabled = !__lattice_env.isLocal;
  }

  __lattice_env.$("opt-footprint").disabled = true;

  __lattice_env.$("opt-username-catalog").disabled = !__lattice_env.isLocal;

  __lattice_env.$("opt-keyed").disabled = !__lattice_env.isLocal;

  if (!__lattice_env.isLocal) __lattice_env.$("opt-keyed").checked = false;

  if (__lattice_env.$("footprint-mode-note")) __lattice_env.$("footprint-mode-note").hidden = __lattice_env.isLocal;

  if (__lattice_env.$("username-catalog-mode-note")) __lattice_env.$("username-catalog-mode-note").hidden = __lattice_env.isLocal;

  if (__lattice_env.$("keyed-mode-note")) __lattice_env.$("keyed-mode-note").hidden = __lattice_env.isLocal;

  const backToTop = __lattice_env.$("back-to-top");
  if (backToTop && !backToTop.dataset.bound) {
    backToTop.dataset.bound = "true";
    const updateBackToTop = () => { backToTop.hidden = window.scrollY < 480; };
    backToTop.addEventListener("click", () => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    });
    window.addEventListener("scroll", updateBackToTop, { passive: true });
    updateBackToTop();
  }
    };
  });
})(window.__LatticeFrontend);
