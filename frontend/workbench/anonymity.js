// Settings > Privacy > Anonymity: route every lookup through Tor or the
// investigator's own SOCKS5/HTTP proxy (server/anonymity.cjs). Default off.
// Changes apply at once; the proxy password stays in the server's memory.
(function () {
  "use strict";
  const root = document.getElementById("settings-anonymity");
  if (!root) return;
  const token = document.querySelector('meta[name="lattice-api-token"]')?.content;
  const local = !!document.querySelector('meta[name="lattice-local-backend"]') && !!token;
  if (!local) return; // the static placeholder row stays: needs the local server
  const MODE_TEXT = { tor: "Tor", socks5: "SOCKS5 proxy", http: "HTTP proxy" };
  let state = null, busy = false, seq = 0; // seq: a slower read never overwrites a newer save

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  async function api(method, path, body) {
    const res = await fetch(path, { method, credentials: "same-origin", headers: Object.assign({ "X-Lattice-Token": token }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch (_) {}
    if (!res.ok) throw new Error((data && data.error) || "Request failed (" + res.status + ")");
    return data;
  }
  function switchRow(id, title, help, checked) {
    const row = el("label", "st-row settings-switch"); row.htmlFor = id;
    const text = el("span", "st-row-text"); text.append(el("b", null, title), el("small", null, help));
    const input = el("input"); input.type = "checkbox"; input.id = id; input.setAttribute("role", "switch"); input.checked = !!checked;
    row.append(text, input, el("span", "switch-track")); row.lastChild.setAttribute("aria-hidden", "true");
    return { row, input };
  }
  function infoRow(title, help, value) {
    const row = el("div", "st-row"), text = el("span", "st-row-text");
    text.append(el("b", null, title)); if (help) text.append(el("small", null, help));
    row.append(text); if (value != null) row.append(el("span", "st-value", value));
    return row;
  }
  function dots() { const d = el("span", "byok-dots"); d.setAttribute("aria-hidden", "true"); d.append(el("i"), el("i"), el("i")); return d; }
  function keyedNames() {
    return [...document.querySelectorAll("#settings-pane-keys .byok-row")].filter((r) => r.querySelector('.byok-status[data-state="set"]')).map((r) => (r.querySelector(".byok-name")?.textContent || "").trim()).filter(Boolean);
  }
  function networkValue() {
    const v = document.getElementById("settings-network-value");
    if (v) v.textContent = state && state.enabled ? "Online · via " + MODE_TEXT[state.mode] : "Online";
  }

  // Saves run one after another, in the order made (none is dropped).
  let chain = Promise.resolve();
  function save(patch, note) {
    seq++;
    chain = chain.then(async () => {
      busy = true;
      try { state = await api("POST", "/anonymity", patch); render(note || "Saved"); }
      catch (e) { render(null, e.message); }
      finally { busy = false; }
    });
    return chain;
  }

  function render(saved, error) {
    root.replaceChildren();
    root.dataset.state = state && state.enabled ? "on" : "off";
    networkValue();
    if (!state) { const g0 = el("div", "st-group"); g0.append(infoRow("Anonymity", error || "Could not read the anonymity settings from the local server.", "Unknown")); root.append(g0); return; }
    const g = el("div", "st-group");
    const on = switchRow("settings-anon-enabled", "Route lookups through Tor or a proxy", "Providers see the proxy's address instead of yours, and host names are resolved by the proxy, not this computer. Off by default.", state.enabled);
    on.input.addEventListener("change", () => save({ enabled: on.input.checked }, on.input.checked ? "Anonymity on" : "Anonymity off"));
    g.append(on.row);

    // Connection type
    const typeRow = el("div", "st-row st-row-wrap");
    const tt = el("span", "st-row-text"); tt.append(el("b", null, "Connection"), el("small", null, state.mode === "tor" ? "Tor must be running: the tor service listens on 9050, Tor Browser on 9150 while it is open. Lattice does not bundle or start Tor; get it from torproject.org." : "A SOCKS5 or HTTP proxy you run or trust, such as your VPN client's proxy. Use only a proxy you are allowed to use."));
    const seg = el("div", "settings-radio st-seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Connection type");
    for (const m of ["tor", "socks5", "http"]) {
      const lab = el("label"), r = el("input"); r.type = "radio"; r.name = "settings-anon-mode"; r.value = m; r.checked = state.mode === m;
      r.addEventListener("change", () => { if (r.checked) save(m === "tor" ? { mode: m, host: state.torHost || "127.0.0.1", port: 9050 } : { mode: m }); });
      lab.append(r, el("span", null, MODE_TEXT[m].replace(" proxy", ""))); seg.append(lab);
    }
    typeRow.append(tt, seg); g.append(typeRow);

    // Address
    const addr = el("div", "st-row st-row-wrap st-anon-addr");
    const at = el("span", "st-row-text"); at.append(el("b", null, "Address"), el("small", null, state.mode === "tor" ? (state.torHost && state.torHost !== "127.0.0.1" ? "Usually " + state.torHost + ". Find Tor checks ports 9050 and 9150 on " + state.torHost + "." : "Usually 127.0.0.1. Find Tor checks ports 9050 and 9150 on this computer.") : "Host name or IP address and port of the proxy."));
    const fields = el("div", "st-anon-fields");
    const host = el("input"); host.type = "text"; host.id = "settings-anon-host"; host.value = state.host; host.setAttribute("aria-label", "Proxy host"); host.autocomplete = "off"; host.spellcheck = false;
    const port = el("input"); port.type = "number"; port.id = "settings-anon-port"; port.min = "1"; port.max = "65535"; port.value = String(state.port); port.setAttribute("aria-label", "Proxy port");
    const apply = el("button", "byok-btn", "Apply"); apply.type = "button";
    apply.addEventListener("click", () => save({ host: host.value, port: Number(port.value) }));
    fields.append(host, port, apply);
    if (state.mode === "tor") {
      const find = el("button", "byok-btn byok-test-btn", "Find Tor"); find.type = "button"; find.id = "settings-anon-find";
      find.addEventListener("click", async () => {
        find.disabled = true; const prev = find.textContent; find.replaceChildren(dots(), document.createTextNode("Finding"));
        try { const d = await api("POST", "/anonymity/detect-tor"); if (d.port) await save({ host: d.host || "127.0.0.1", port: d.port }, "Tor found on port " + d.port); else render(null, "No Tor found on " + (d.host || "127.0.0.1") + " ports 9050 or 9150. Start the tor service or open Tor Browser."); }
        catch (e) { render(null, e.message); }
        finally { find.disabled = false; find.textContent = prev; }
      });
      fields.append(find);
    }
    addr.append(at, fields); g.append(addr);

    if (state.mode !== "tor") {
      const cred = el("div", "st-row st-row-wrap st-anon-addr");
      const ct = el("span", "st-row-text"); ct.append(el("b", null, "Proxy sign-in (optional)"), el("small", null, state.auth ? "Set for this launch. Kept in memory only; enter it again after restarting Lattice." : "Kept in memory only, never written to disk."));
      const f2 = el("div", "st-anon-fields");
      const user = el("input"); user.type = "text"; user.id = "settings-anon-user"; user.placeholder = "Username"; user.autocomplete = "off"; user.setAttribute("aria-label", "Proxy username");
      const pass = el("input"); pass.type = "password"; pass.id = "settings-anon-pass"; pass.placeholder = "Password"; pass.autocomplete = "new-password"; pass.setAttribute("aria-label", "Proxy password");
      const set = el("button", "byok-btn", state.auth ? "Replace" : "Set"); set.type = "button";
      set.addEventListener("click", () => save({ username: user.value, password: pass.value }, user.value ? "Sign-in set" : "Sign-in cleared"));
      f2.append(user, pass, set); cred.append(ct, f2); g.append(cred);
    }

    const ks = switchRow("settings-anon-kill", "Kill switch", "If the proxy cannot be reached, block lookups instead of sending them directly. Recommended.", state.killSwitch);
    ks.input.addEventListener("change", () => save({ killSwitch: ks.input.checked }));
    g.append(ks.row);
    if (state.mode === "tor") {
      const iso = switchRow("settings-anon-isolate", "Separate circuit per provider", "Each provider site gets its own Tor circuit, so providers cannot link your requests by exit address.", state.isolate);
      iso.input.addEventListener("change", () => save({ isolate: iso.input.checked }));
      g.append(iso.row);
    }

    // Exit check
    const ex = el("div", "st-row st-row-wrap");
    const et = el("span", "st-row-text"); et.append(el("b", null, "Check my exit IP"), el("small", null, "Asks check.torproject.org which address it sees, along the same route lookups take."));
    const exBtn = el("button", "byok-btn byok-test-btn", "Check"); exBtn.type = "button"; exBtn.id = "settings-anon-check";
    const result = el("p", "byok-test st-anon-result"); result.id = "settings-anon-exit"; result.setAttribute("role", "status"); result.setAttribute("aria-live", "polite");
    exBtn.addEventListener("click", async () => {
      exBtn.disabled = true; result.dataset.state = ""; result.replaceChildren(dots(), document.createTextNode("Checking…"));
      try {
        const d = await api("POST", "/anonymity/exit-check");
        result.dataset.state = d.via === "direct" ? (state.enabled ? "invalid" : "unreachable") : d.isTor || state.mode !== "tor" ? "valid" : "invalid";
        const b = el("b", null, d.ip);
        result.replaceChildren(b, document.createTextNode(d.via === "direct" ? (d.fallback ? " · direct: the proxy was unreachable and the kill switch is off" : " · your direct address (anonymity off)") : " · via " + d.via + (d.isTor ? " · a Tor exit" : state.mode === "tor" ? " · not a Tor exit" : "")));
      } catch (e) { result.dataset.state = "invalid"; result.replaceChildren(el("b", null, "Blocked or failed"), document.createTextNode(" · " + e.message)); }
      finally { exBtn.disabled = false; }
    });
    ex.append(et, exBtn, result); g.append(ex);

    const status = el("p", "st-group-help st-anon-status"); status.id = "settings-anon-status"; status.setAttribute("role", "status");
    const s = state.stats || {};
    status.textContent = error ? error : (state.enabled ? "On · " + MODE_TEXT[state.mode] + " at " + state.host + ":" + state.port + (state.killSwitch ? " · kill switch on" : " · kill switch off") + " · " + (s.proxied || 0) + " routed, " + (s.blocked || 0) + " blocked" + (s.direct ? ", " + s.direct + " sent directly" : "") + (state.lastError ? " · last proxy error: " + state.lastError : "") : "Off · lookups go out directly from this computer.") + (saved ? " · " + saved : "");
    if (error) status.dataset.state = "error";

    // What still identifies you
    const keys = keyedNames();
    const g2 = el("div", "st-group st-anon-ids");
    g2.append(
      infoRow("API keys you added" + (keys.length ? " (" + keys.length + ")" : ""), keys.length ? "These requests carry your key, which ties them to your account at that provider even through Tor: " + keys.slice(0, 12).join(", ") + (keys.length > 12 ? " and " + (keys.length - 12) + " more." : ".") : "None set. A keyed request carries your key, which ties it to your account at that provider even through Tor.", keys.length ? "Identifies you" : null),
      infoRow("Holehe", "Off while anonymity is on: it makes its own connections, which cannot go through the proxy.", state.enabled ? "Off" : null),
      infoRow("Links you open", "Opening a result link uses your browser, not this proxy. Use Tor Browser for those. Remote images are blocked in Lattice while anonymity is on."),
      infoRow("Request headers", "One generic browser User-Agent for every provider, no cookies, no Referer, nothing shared between providers."),
    );
    root.append(g, status, el("h4", "st-group-title", "Still identifies you"), g2);
  }

  async function load() {
    const my = ++seq;
    try { const st = await api("GET", "/anonymity"); if (my !== seq) return; state = st; render(); } catch (e) { if (my !== seq) return; state = null; render(null, e.message); }
  }
  load();
  document.getElementById("settings-tab-privacy")?.addEventListener("click", () => { if (!busy) load(); });
})();
