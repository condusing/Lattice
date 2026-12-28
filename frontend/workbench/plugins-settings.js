// Settings > Plugins: list the plugins the local server found (the user's
// plugins folder plus the bundled examples), turn each one on or off, and
// set its key. Plugins are off by default and run on the server in a
// sandbox (server/plugins.cjs). A plugin key goes to the credential store
// through /plugins/key and is never read back into this page.
(function () {
  "use strict";
  const root = document.getElementById("settings-plugins");
  if (!root) return;
  const token = document.querySelector('meta[name="lattice-api-token"]')?.content;
  const local = !!document.querySelector('meta[name="lattice-local-backend"]') && !!token;
  if (!local) return; // the static placeholder row stays: needs the local server
  const MODULE_TEXT = { email: "Email", username: "Username", phone: "Phone", network: "IP", domain: "Domain", crypto: "Crypto" };
  let state = null, loading = null;
  const notes = new Map(); // plugin id -> last status line

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  async function api(method, path, body) {
    const res = await fetch(path, { method, credentials: "same-origin", headers: Object.assign({ "X-Lattice-Token": token }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch (_) {}
    if (!res.ok) throw new Error((data && data.error) || "Request failed (" + res.status + ")");
    return data;
  }
  function dots() { const d = el("span", "byok-dots"); d.setAttribute("aria-hidden", "true"); d.append(el("i"), el("i"), el("i")); return d; }
  function infoRow(title, help, value, cls) {
    const row = el("div", "st-row" + (cls ? " " + cls : "")), text = el("span", "st-row-text");
    text.append(el("b", null, title)); if (help) text.append(typeof help === "string" ? el("small", null, help) : help);
    row.append(text); if (value != null) row.append(typeof value === "string" ? el("span", "st-value", value) : value);
    return row;
  }

  function load() {
    loading = loading || api("GET", "/plugins").then((d) => { state = d; render(); }).catch((e) => { state = null; render(e.message); }).finally(() => { loading = null; });
    return loading;
  }
  async function act(id, path, body, note) {
    try { state = await api("POST", path, body); if (note) notes.set(id, { text: note, error: false }); }
    catch (e) { notes.set(id, { text: e.message, error: true }); }
    render();
  }

  function keyRow(p) {
    const k = p.key || {};
    if (!k.required) return infoRow("Key", "Not needed.", null);
    const row = el("div", "st-row st-row-wrap st-plugin-key");
    const text = el("span", "st-row-text");
    text.append(el("b", null, "Key"), el("small", null, (k.label ? k.label + ". " : "") + "Sent as the " + (k.in === "header" ? "header " : "query parameter ") + k.name + " to the hosts above only. Kept in the key store; the plugin code never sees it."));
    const status = el("span", "st-value", k.set ? "Set ····" + (k.last4 || "") : "Not set");
    status.dataset.state = k.set ? "set" : "unset";
    const fields = el("div", "st-plugin-key-fields");
    const input = el("input"); input.type = "password"; input.autocomplete = "off"; input.spellcheck = false; input.id = "plugin-key-" + p.id; input.placeholder = k.set ? "Replace key" : "Paste key"; input.setAttribute("aria-label", p.name + " key");
    const save = el("button", "byok-btn", "Save"); save.type = "button";
    save.addEventListener("click", () => { const v = input.value.trim(); if (!v) return; input.value = ""; act(p.id, "/plugins/key", { id: p.id, key: v }, "Key saved."); });
    fields.append(input, save);
    if (k.set) {
      const remove = el("button", "byok-btn", "Remove"); remove.type = "button";
      remove.addEventListener("click", () => act(p.id, "/plugins/key", { id: p.id, key: null }, "Key removed."));
      fields.append(remove);
      if (k.testable) {
        const test = el("button", "byok-btn byok-test-btn", "Test"); test.type = "button";
        test.addEventListener("click", async () => {
          test.disabled = true; test.replaceChildren(dots(), document.createTextNode("Testing"));
          try { const r = await api("POST", "/plugins/key-test", { id: p.id }); notes.set(p.id, { text: (r.label || r.state) + ": " + (r.message || ""), error: r.state !== "valid" }); }
          catch (e) { notes.set(p.id, { text: e.message, error: true }); }
          render();
        });
        fields.append(test);
      }
    }
    row.append(text, status, fields);
    return row;
  }

  function card(p) {
    const g = el("div", "st-group st-plugin");
    g.dataset.plugin = p.id || p.file;
    if (!p.valid) {
      g.append(infoRow(p.file, "Could not be loaded: " + (p.error || "unknown error"), "Not loaded", "st-plugin-bad"));
      return g;
    }
    // Title row with the on/off switch.
    const row = el("label", "st-row settings-switch st-plugin-head"); row.htmlFor = "plugin-on-" + p.id;
    const text = el("span", "st-row-text");
    const title = el("b"); title.append(document.createTextNode(p.name + " "), el("span", "st-plugin-ver", "v" + p.version));
    text.append(title, el("small", null, (p.source === "example" ? "Bundled example" : "Your plugin") + " · " + p.file + " · " + p.modules.map((m) => MODULE_TEXT[m] || m).join(", ")));
    const badge = el("span", "st-pill st-plugin-badge", "Unverified"); badge.dataset.state = "warn"; badge.title = "Unverified third-party code";
    const input = el("input"); input.type = "checkbox"; input.id = "plugin-on-" + p.id; input.setAttribute("role", "switch"); input.checked = !!p.enabled;
    input.setAttribute("aria-label", "Turn on " + p.name + " (unverified third-party code)");
    input.addEventListener("change", () => act(p.id, "/plugins", { id: p.id, enabled: input.checked }, input.checked ? "On: runs in matching lookups." : "Off."));
    const track = el("span", "switch-track"); track.setAttribute("aria-hidden", "true");
    row.append(text, badge, input, track);
    g.append(row);
    if (p.changedSinceEnabled) g.append(infoRow("File changed", "This file changed after you turned it on, so it is off again. Review it, then turn it on.", "Off", "st-plugin-changed"));
    g.append(infoRow("What it does", p.description, null));
    const hosts = el("span", "st-plugin-hosts");
    for (const h of p.hosts) hosts.append(el("code", null, h));
    g.append(infoRow("Can reach", hosts, null, "st-row-wrap"));
    g.append(keyRow(p));
    g.append(infoRow("Limitations", p.limitations, null));
    const n = notes.get(p.id);
    if (n) { const s = el("p", "st-plugin-status", n.text); s.setAttribute("role", "status"); if (n.error) s.dataset.state = "error"; g.append(s); }
    return g;
  }

  function render(error) {
    root.replaceChildren();
    if (!state) { const g0 = el("div", "st-group"); g0.append(infoRow("Plugins", error || "Could not read the plugin list from the local server.", "Unknown")); root.append(g0); return; }
    const on = state.plugins.filter((p) => p.enabled).length;
    root.dataset.enabled = String(on);
    const mine = state.plugins.filter((p) => p.source === "user"), examples = state.plugins.filter((p) => p.source === "example");
    const head = el("h4", "st-group-title", "Your plugins"); root.append(head);
    if (mine.length) mine.forEach((p) => root.append(card(p)));
    else { const g = el("div", "st-group"); g.append(infoRow("No plugins yet", "Put a plugin file (.cjs) in the folder below, then press Reload.", null)); root.append(g); }
    if (examples.length) { root.append(el("h4", "st-group-title", "Bundled examples")); examples.forEach((p) => root.append(card(p))); }
    root.append(el("h4", "st-group-title", "Plugin folder"));
    const fg = el("div", "st-group");
    const code = el("small"); code.append(el("code", null, state.folder));
    const reload = el("button", "byok-btn", "Reload"); reload.type = "button"; reload.id = "plugins-reload";
    reload.addEventListener("click", () => { notes.clear(); load(); });
    fg.append(infoRow("Folder", code, reload, "st-row-wrap st-plugin-folder"));
    const L = state.limits || {};
    fg.append(infoRow("Limits", "Each lookup: " + Math.round((L.lookupTimeoutMs || 20000) / 1000) + " s and " + (L.maxFetches || 8) + " requests at most, " + Math.round((L.maxResponseBytes || 524288) / 1024) + " KB per response. Results are checked, stripped of anything credential-like and kept as leads, never as a confirmed identity.", null));
    root.append(fg);
    root.append(el("p", "st-foot-note", "How to write a plugin: docs/PLUGINS.md in the Lattice folder."));
  }

  // Load when the section is opened (and once now, for the overview count).
  document.getElementById("settings-tab-plugins")?.addEventListener("click", () => load());
  document.getElementById("settings-btn")?.addEventListener("click", () => load());
  load();
})();
