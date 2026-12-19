// Lattice workbench section: Settings > Search (lookup behaviour), the
// Veriphone card under API keys, the General overview and the sidebar
// search. Preferences live in frontend/runtime/search-prefs.js (window.LatticeSearchPrefs)
// and are saved with the existing settings storage as soon as they change.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  const store = () => window.LatticeStore || window.localStorage;
  const SP = () => window.LatticeSearchPrefs || null;
  const MODULE_LABELS = { username: "Username", email: "Email", phone: "Phone", ip: "IP / Domain", image: "Image", text: "Text", crypto: "Crypto", deep: "Deep Dive" };
  const KEYLESS = new Set(["wmn", "maigret", "sherlock", "holehe"]);

  __lattice_env.searchPrefs = function searchPrefs() {
    const api = SP();
    if (!api) return null;
    try { return api.load(store()); } catch (_) { return api.normalize(null); }
  };

  let savedTimer = null;
  function flashSaved(text) {
    const out = __lattice_env.$("settings-saved");
    if (!out) return;
    out.textContent = text || "Saved";
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { out.textContent = ""; }, 1600);
  }

  __lattice_env.saveSearchPrefs = function saveSearchPrefs(patch) {
    const api = SP();
    if (!api) return null;
    let next;
    try { next = api.save(store(), { ...(__lattice_env.searchPrefs() || {}), ...(patch || {}) }); flashSaved("Saved"); }
    catch (_) { next = __lattice_env.searchPrefs(); flashSaved("Could not save"); window.LatticeStorageWarning?.(); }
    __lattice_env.applySearchPrefs(next);
    return next;
  };

  // Workbench controls that start from a Search preference.
  __lattice_env.applySearchPrefs = function applySearchPrefs(p) {
    p = p || __lattice_env.searchPrefs();
    if (!p) return;
    const hop = __lattice_env.$("deep-pivot-hop");
    if (hop) {
      hop.value = p.pivotHop ? "on" : "off";
      const on = hop.querySelector('option[value="on"]');
      if (on) on.textContent = "On — check up to " + p.pivotHopCap + " discover" + (p.pivotHopCap === 1 ? "y" : "ies") + " left after the last round";
    }
  };

  function switchRow(id, title, help, checked, data) {
    const row = __lattice_env.node("label", "st-row settings-switch");
    row.htmlFor = id;
    const text = __lattice_env.node("span", "st-row-text");
    text.append(__lattice_env.node("b", null, title));
    if (help) text.append(__lattice_env.node("small", null, help));
    const input = __lattice_env.node("input");
    input.type = "checkbox";
    input.id = id;
    input.setAttribute("role", "switch");
    input.checked = !!checked;
    for (const [k, v] of Object.entries(data || {})) input.dataset[k] = v;
    row.append(text, input, __lattice_env.node("span", "switch-track"));
    row.lastChild.setAttribute("aria-hidden", "true");
    return row;
  }

  __lattice_env.renderSearchSettings = function renderSearchSettings() {
    const api = SP(), p = __lattice_env.searchPrefs();
    const pane = __lattice_env.$("settings-pane-search");
    if (!api || !p || !pane) return;
    pane.querySelectorAll("select[data-search-pref]").forEach((sel) => { sel.value = String(p[sel.dataset.searchPref]); });
    pane.querySelectorAll('input[type="checkbox"][data-search-pref]').forEach((box) => { box.checked = !!p[box.dataset.searchPref]; });
    for (const name of ["usernameTier", "minConfidence"]) pane.querySelectorAll('input[name="search-' + name + '"]').forEach((r) => { r.checked = r.value === String(p[name]); });
    // Providers by module.
    const wrap = __lattice_env.$("search-providers");
    if (wrap) {
      wrap.replaceChildren();
      for (const [mod, list] of Object.entries(api.PROVIDERS)) {
        const box = __lattice_env.node("div", "st-module");
        box.dataset.module = mod;
        const on = list.filter(([id]) => api.providerEnabled(p, mod, id)).length;
        const head = __lattice_env.node("div", "st-module-head");
        head.append(__lattice_env.node("b", null, MODULE_LABELS[mod] || mod), __lattice_env.node("small", null, on + " of " + list.length + " on"));
        const group = __lattice_env.node("div", "st-group");
        for (const [id, label] of list) {
          const keyless = KEYLESS.has(id), hasKey = !keyless && Boolean(__lattice_env.keys?.[id]);
          const help = keyless ? "Keyless" : hasKey ? "Key set" : "Needs a key under API keys";
          group.append(switchRow("search-provider-" + mod + "-" + id, label, help, api.providerEnabled(p, mod, id), { provider: mod + ":" + id }));
        }
        box.append(head, group);
        wrap.append(box);
      }
    }
    // Modules saved to History.
    const chips = __lattice_env.$("search-history");
    if (chips) {
      chips.replaceChildren();
      for (const mod of api.MODULES) {
        const lab = __lattice_env.node("label", "st-chip");
        const box = __lattice_env.node("input");
        box.type = "checkbox";
        box.value = mod;
        box.dataset.historyModule = mod;
        box.checked = api.shouldSaveHistory(p, mod);
        lab.append(box, __lattice_env.node("span", null, MODULE_LABELS[mod] || mod));
        chips.append(lab);
      }
      const help = __lattice_env.$("search-history-help"), hp = window.LatticeInsights?.getPrefs?.() || {};
      if (help) help.textContent = hp.saveHistory === false
        ? "History saving is off in History settings, so no lookup is saved until you turn it on there."
        : "Applies while History saving is on. Unticked modules are not saved.";
    }
  };

  // General overview tiles.
  __lattice_env.renderSettingsOverview = function renderSettingsOverview() {
    const out = __lattice_env.$("settings-overview");
    if (!out) return;
    const p = __lattice_env.searchPrefs() || {};
    const keysSet = (__lattice_env.fields || []).filter(([id]) => __lattice_env.keys?.[id]).length;
    const tiles = [
      ["Version", String(window.LatticeEngine?.version || __lattice_env.VERSION || "")],
      ["Mode", __lattice_env.isLocal ? "Local server" : "Browser file"],
      ["API keys", keysSet + " of " + (__lattice_env.fields || []).length + " set"],
      ["Username scan", p.usernameTier === "quick" ? "Quick" : "Deep"],
    ];
    out.replaceChildren(...tiles.map(([k, v]) => {
      const t = __lattice_env.node("div", "st-tile");
      t.append(__lattice_env.node("small", null, k), __lattice_env.node("b", null, v));
      return t;
    }));
  };

  // Veriphone card: key state and the Test key button.
  __lattice_env.refreshVeriphoneCard = function refreshVeriphoneCard() {
    const pill = __lattice_env.$("veriphone-state"), input = __lattice_env.$("key-veriphone");
    if (!pill || !input) return;
    const value = input.value.trim(), applied = __lattice_env.keys?.veriphone || "";
    const fmt = __lattice_env.PROVIDERS?.veriphone?.format;
    let state = "unset", text = "Not set";
    if (value && fmt && !fmt.test(value)) { state = "warn"; text = "Check format"; }
    else if (value && value !== applied) { state = "pending"; text = "Unsaved"; }
    else if (value) { state = "set"; text = "Key set"; }
    pill.dataset.state = state;
    pill.textContent = text;
    const card = __lattice_env.$("veriphone-card");
    if (card) card.dataset.state = state;
  };

  __lattice_env.testVeriphone = async function testVeriphone() {
    const out = __lattice_env.$("veriphone-test-status"), btn = __lattice_env.$("veriphone-test");
    const key = (__lattice_env.$("key-veriphone")?.value || "").trim() || __lattice_env.keys?.veriphone || "";
    if (!out) return null;
    out.dataset.state = "";
    if (!key) { out.textContent = "Paste a Veriphone key first."; out.dataset.state = "unknown"; return null; }
    if (typeof window.LatticeEngine?.testVeriphoneKey !== "function") { out.textContent = "Key test is unavailable in this build. This is not a verdict on the key."; out.dataset.state = "unknown"; return null; }
    if (btn) btn.disabled = true;
    out.textContent = "Testing with Veriphone…";
    let r;
    try { r = await window.LatticeEngine.testVeriphoneKey(key); }
    catch (_) { r = { state: "unknown", message: "Could not reach Veriphone. This is not a verdict on the key; try again later." }; }
    finally { if (btn) btn.disabled = false; }
    const label = { valid: "Valid", invalid: "Invalid", unknown: "Unknown" }[r.state] || "Unknown";
    out.dataset.state = ["valid", "invalid"].includes(r.state) ? r.state : "unknown";
    out.textContent = label + " · " + String(r.message || "");
    return r;
  };

  __lattice_env.onSettingsOpen = function onSettingsOpen() {
    __lattice_env.renderSearchSettings();
    __lattice_env.renderSettingsOverview();
    __lattice_env.refreshVeriphoneCard();
    const status = __lattice_env.$("veriphone-test-status");
    if (status) { status.textContent = ""; status.dataset.state = ""; }
    const find = __lattice_env.$("settings-find");
    if (find && find.value) { find.value = ""; __lattice_env.filterSettingsTabs(""); }
  };

  // Sidebar search: narrows the section list by name and keywords.
  __lattice_env.filterSettingsTabs = function filterSettingsTabs(q) {
    q = String(q || "").trim().toLowerCase();
    let shown = 0;
    __lattice_env.$$("#settings-dialog [data-settings-tab]").forEach((t) => {
      const hay = (t.textContent + " " + (t.dataset.keywords || "")).toLowerCase();
      const hit = !q || q.split(/\s+/).every((w) => hay.includes(w));
      t.hidden = !hit;
      if (hit) shown++;
    });
    __lattice_env.$$("#settings-dialog .st-side-label").forEach((l) => { l.hidden = !!q; });
    const empty = __lattice_env.$("settings-find-empty");
    if (empty) empty.hidden = shown > 0;
    return shown;
  };

    return function initializeSection() {
  const pane = __lattice_env.$("settings-pane-search");
  if (pane) {
    pane.addEventListener("change", (e) => {
      const t = e.target;
      if (!t) return;
      if (t.matches("select[data-search-pref]")) __lattice_env.saveSearchPrefs({ [t.dataset.searchPref]: t.value });
      else if (t.matches('input[type="checkbox"][data-search-pref]')) __lattice_env.saveSearchPrefs({ [t.dataset.searchPref]: t.checked });
      else if (t.matches('input[type="radio"][name^="search-"]') && t.checked) __lattice_env.saveSearchPrefs({ [t.name.slice(7)]: t.value });
      else if (t.matches("input[data-provider]")) {
        const cur = new Set((__lattice_env.searchPrefs() || {}).disabledProviders || []);
        if (t.checked) cur.delete(t.dataset.provider); else cur.add(t.dataset.provider);
        __lattice_env.saveSearchPrefs({ disabledProviders: [...cur] });
        __lattice_env.renderSearchSettings();
      } else if (t.matches("input[data-history-module]")) {
        const cur = new Set((__lattice_env.searchPrefs() || {}).historySkip || []);
        if (t.checked) cur.delete(t.dataset.historyModule); else cur.add(t.dataset.historyModule);
        __lattice_env.saveSearchPrefs({ historySkip: [...cur] });
      }
      __lattice_env.renderSettingsOverview();
    });
  }
  if (__lattice_env.$("search-reset")) __lattice_env.$("search-reset").onclick = () => {
    const api = SP();
    if (!api) return;
    try { api.save(store(), {}); flashSaved("Defaults restored"); } catch (_) { flashSaved("Could not save"); }
    __lattice_env.applySearchPrefs();
    __lattice_env.renderSearchSettings();
    __lattice_env.renderSettingsOverview();
  };
  if (__lattice_env.$("veriphone-test")) __lattice_env.$("veriphone-test").onclick = __lattice_env.testVeriphone;
  const find = __lattice_env.$("settings-find");
  if (find) {
    find.addEventListener("input", () => __lattice_env.filterSettingsTabs(find.value));
    find.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const first = __lattice_env.$$("#settings-dialog [data-settings-tab]").find((t) => !t.hidden);
      if (first) { __lattice_env.selectSettingsTab(first.dataset.settingsTab); first.focus(); }
    });
  }
  __lattice_env.$$("#settings-dialog [data-settings-goto]").forEach((b) => b.addEventListener("click", () => {
    __lattice_env.selectSettingsTab(b.dataset.settingsGoto);
    __lattice_env.$("settings-tab-" + b.dataset.settingsGoto)?.focus();
  }));
  __lattice_env.applySearchPrefs();
    };
  });
})(window.__LatticeFrontend);
