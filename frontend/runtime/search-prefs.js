/* Lattice search preferences: the Settings > Search controls.
 *
 * One plain object, validated and clamped to safe bounds, saved under
 * lattice.searchPrefs.v1 with the existing settings storage (state.json when
 * the local server runs, browser storage otherwise). Unknown keys are dropped
 * on load, so nothing outside this list can be switched on from a saved file.
 * toEngineOptions() turns the preferences into the lookup options the engine
 * reads; every preference here is wired into a lookup or the result view.
 * Works in the browser (window.LatticeSearchPrefs) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LatticeSearchPrefs = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const STORAGE_KEY = "lattice.searchPrefs.v1";
  const MODULES = Object.freeze(["username", "email", "phone", "ip", "image", "text", "crypto", "deep"]);

  // Sources each module can switch off. Catalogs and Holehe are keyless;
  // the rest are the keyed providers from API keys. Turning one off skips it
  // for that module only; a skipped source is reported as not checked.
  const PROVIDERS = Object.freeze({
    username: Object.freeze([["wmn", "WhatsMyName catalog"], ["maigret", "Maigret catalog"], ["sherlock", "Sherlock catalog"], ["github", "GitHub API (token)"], ["footprint", "Digital Footprint"]]),
    email: Object.freeze([["holehe", "Holehe modules"], ["hibp", "Have I Been Pwned"], ["intelbase", "IntelBase.is"], ["hunter", "Hunter verifier"], ["github", "GitHub API (token)"], ["footprint", "Digital Footprint"]]),
    phone: Object.freeze([["veriphone", "Veriphone"], ["numverify", "NumVerify / APILayer"], ["abstract", "Abstract phone validation"], ["numlookup", "Numlookup API"], ["footprint", "Digital Footprint"]]),
    ip: Object.freeze([["shodan", "Shodan"], ["abuseipdb", "AbuseIPDB"], ["virustotal", "VirusTotal"], ["securitytrails", "SecurityTrails"], ["ipinfo", "IPinfo"], ["greynoise", "GreyNoise"], ["ipqualityscore", "IPQualityScore"], ["pulsedive", "Pulsedive"]]),
    crypto: Object.freeze([["etherscan", "Etherscan"]]),
  });

  const CHOICES = Object.freeze({
    usernameTier: ["deep", "quick"],
    usernameConcurrency: [32, 64, 96, 128],
    usernameTimeoutMs: [3000, 5000, 8000, 10000],
    requestTimeoutMs: [8000, 14000, 20000, 30000, 45000, 60000],
    resultView: ["all", "hide-not-found", "hits-only"],
    minConfidence: ["low", "medium", "high"],
    sourceFilter: ["all", "data"],
    exportFormat: ["json", "redacted", "csv", "txt", "md", "html"],
  });

  const BOUNDS = Object.freeze({ pivotHopCap: [1, 10] });

  const DEFAULTS = Object.freeze({
    usernameTier: "deep",
    usernameConcurrency: 128,
    usernameTimeoutMs: 5000,
    calibrateHits: true,
    readProfiles: true,
    requestTimeoutMs: 14000,
    disabledProviders: Object.freeze([]),
    resultView: "all",
    minConfidence: "low",
    sourceFilter: "all",
    candidateLeads: true,
    pivotHop: false,
    pivotHopCap: 6,
    exportFormat: "json",
    historySkip: Object.freeze([]),
  });

  const VALID_PROVIDER = new Set();
  for (const [mod, list] of Object.entries(PROVIDERS)) for (const [id] of list) VALID_PROVIDER.add(mod + ":" + id);

  function pick(list, value, fallback) {
    if (list.includes(value)) return value;
    const n = Number(value);
    return list.includes(n) ? n : fallback;
  }

  function normalize(raw) {
    const p = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const out = {};
    for (const [key, list] of Object.entries(CHOICES)) out[key] = pick(list, p[key], DEFAULTS[key]);
    const cap = Math.round(Number(p.pivotHopCap));
    out.pivotHopCap = Number.isFinite(cap) ? Math.min(BOUNDS.pivotHopCap[1], Math.max(BOUNDS.pivotHopCap[0], cap)) : DEFAULTS.pivotHopCap;
    out.calibrateHits = typeof p.calibrateHits === "boolean" ? p.calibrateHits : DEFAULTS.calibrateHits;
    out.readProfiles = typeof p.readProfiles === "boolean" ? p.readProfiles : DEFAULTS.readProfiles;
    out.candidateLeads = typeof p.candidateLeads === "boolean" ? p.candidateLeads : DEFAULTS.candidateLeads;
    out.pivotHop = typeof p.pivotHop === "boolean" ? p.pivotHop : DEFAULTS.pivotHop;
    out.disabledProviders = [...new Set((Array.isArray(p.disabledProviders) ? p.disabledProviders : []).filter((x) => typeof x === "string" && VALID_PROVIDER.has(x)))].sort();
    out.historySkip = [...new Set((Array.isArray(p.historySkip) ? p.historySkip : []).filter((x) => MODULES.includes(x)))].sort();
    return out;
  }

  function load(store) {
    try {
      const raw = store && store.getItem(STORAGE_KEY);
      return normalize(raw ? JSON.parse(raw) : null);
    } catch (_) {
      return normalize(null);
    }
  }

  function save(store, prefs) {
    const clean = normalize(prefs);
    if (store) store.setItem(STORAGE_KEY, JSON.stringify(clean));
    return clean;
  }

  function providerEnabled(prefs, module, id) {
    return !normalize(prefs).disabledProviders.includes(module + ":" + id);
  }

  // Lookup options for one run of `module`. Deep Dive child checks reuse the
  // same list, keyed by each child module.
  function toEngineOptions(prefs) {
    const p = normalize(prefs);
    return {
      requestTimeoutMs: p.requestTimeoutMs,
      disabledProviders: p.disabledProviders.slice(),
      usernameScanTier: p.usernameTier,
      usernameConcurrency: p.usernameConcurrency,
      usernameTimeoutMs: p.usernameTimeoutMs,
      usernameCalibrate: p.calibrateHits,
      readProfiles: p.readProfiles,
      deepPivotHopCap: p.pivotHopCap,
      deepHarvestCandidates: p.candidateLeads,
    };
  }

  function shouldSaveHistory(prefs, module) {
    return !normalize(prefs).historySkip.includes(String(module || ""));
  }

  // Result view for the username Accounts list. Unknown and not-found rows
  // are hidden from the list only; their counts stay on screen.
  const RANK = { low: 1, medium: 2, high: 3 };
  function siteVisible(prefs, site) {
    const p = normalize(prefs);
    if (!site) return false;
    if (site.status === "found") return (RANK[site.confidence] || 1) >= RANK[p.minConfidence];
    if (site.status === "not_found") return p.resultView === "all";
    return p.resultView !== "hits-only";
  }

  return Object.freeze({ STORAGE_KEY, MODULES, PROVIDERS, CHOICES, BOUNDS, DEFAULTS, normalize, load, save, providerEnabled, toEngineOptions, shouldSaveHistory, siteVisible });
});
