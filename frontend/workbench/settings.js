// Lattice workbench section: Settings, bring-your-own-key (BYOK) key
// management and the Local-only network mode. Private shared state is
// supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  const store = () => window.LatticeStore || window.localStorage;
  __lattice_env.$$ = (sel) => Array.from(document.querySelectorAll(sel));
  const LOCAL_ONLY_KEY = "lattice.localOnly.v1";
  const KEYED_DEFAULT_KEY = "lattice.keyedDefault.v1";
  const DENSITY_KEY = "lattice.density.v1";

  // Provider registry for BYOK. "format" is a local plausibility check only;
  // a key that passes may still be rejected by the provider.
  __lattice_env.PROVIDERS = {
    footprint: { group: "Accounts & breach exposure", modules: "Username, Email, Phone, Deep Dive", site: "https://digifootprint.dev", note: "Registered-platform lookups through the local backend; may use credits.", format: /^\S{16,200}$/ },
    hibp: { group: "Accounts & breach exposure", modules: "Email, automatic breach context", site: "https://haveibeenpwned.com/API/Key", note: "Breach names, dates and data classes. Paid subscription.", format: /^[a-f0-9]{32}$/i },
    intelbase: { group: "Accounts & breach exposure", modules: "Email, automatic breach context", site: "https://intelbase.is", note: "Lattice requests no stealer logs and keeps only breach names and dates; passwords and hashes are dropped by the local server.", format: /^\S{16,200}$/ },
    github: { group: "Accounts & breach exposure", modules: "Username, Email, Deep Dive", site: "https://github.com/settings/tokens", note: "Raises GitHub's anonymous rate limit. A token with no scopes is enough.", format: /^(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|[a-f0-9]{40})$/ },
    hunter: { group: "Email verification", modules: "Email", site: "https://hunter.io/api-keys", note: "Email deliverability verification.", format: /^[a-f0-9]{40}$/i },
    emailrep: { group: "Email verification", modules: "Email", site: "https://emailrep.io/key", note: "Optional: EmailRep reputation with your key's limits. It still runs without a key.", format: /^\S{20,100}$/ },
    zerobounce: { group: "Email verification", modules: "", site: "https://www.zerobounce.net/members/API", note: "Email deliverability verification. Key test only for now; not used by a lookup yet.", format: /^[a-f0-9]{32}$/i },
    neverbounce: { group: "Email verification", modules: "", site: "https://app.neverbounce.com/apps", note: "Email deliverability verification. Key test only for now; not used by a lookup yet.", format: /^\S{20,100}$/ },
    kickbox: { group: "Email verification", modules: "", site: "https://app.kickbox.com/settings/keys", note: "Email deliverability verification. Key test only for now; use a live_ key (sandbox keys cannot read the balance).", format: /^(live|test)_\S{20,}$/ },
    abstract: { group: "Phone (carrier and line type)", modules: "Phone", site: "https://www.abstractapi.com/api/phone-validation-api", note: "Carrier and line-type validation.", format: /^[a-f0-9]{32}$/i },
    numverify: { group: "Phone (carrier and line type)", modules: "Phone", site: "https://numverify.com/product", note: "Carrier and line-type validation (APILayer).", format: /^[a-f0-9]{32}$/i },
    veriphone: { group: "Phone (carrier and line type)", modules: "Phone", site: "https://veriphone.io", note: "Carrier and line type (mobile, fixed line, VoIP) for Phone lookups, from numbering-plan data; not live location or the current subscriber.", format: /^[a-f0-9]{32}$/i },
    numlookup: { group: "Phone (carrier and line type)", modules: "Phone", site: "https://app.numlookupapi.com", note: "Validity, carrier and line type from numbering-plan data; not the subscriber or a live location.", format: /^\S{20,100}$/ },
    twilio: { group: "Phone (carrier and line type)", modules: "", site: "https://console.twilio.com", note: "Enter Account SID:Auth Token. Key test only (a free basic Lookup); Lattice never requests caller name, SIM-swap or identity packages.", format: /^AC[a-f0-9]{32}:[A-Za-z0-9]{32}$/ },
    shodan: { group: "Hosts & attack surface", modules: "IP / Domain", site: "https://account.shodan.io", note: "Open ports, banners and host history.", format: /^[A-Za-z0-9]{32}$/ },
    censys: { group: "Hosts & attack surface", modules: "", site: "https://accounts.censys.io/settings/personal-access-tokens", note: "Hosts, services and certificates (Platform personal access token). Key test only for now.", format: /^\S{20,200}$/ },
    fullhunt: { group: "Hosts & attack surface", modules: "", site: "https://fullhunt.io/user/settings/", note: "Attack-surface and subdomain data. Key test only for now.", format: /^\S{20,100}$/ },
    netlas: { group: "Hosts & attack surface", modules: "", site: "https://app.netlas.io/profile/", note: "Internet scan data for hosts and domains. Key test only for now.", format: /^\S{20,100}$/ },
    criminalip: { group: "Hosts & attack surface", modules: "", site: "https://www.criminalip.io/mypage/information", note: "Host, port and risk context for IPs and domains. Key test only for now.", format: /^\S{20,200}$/ },
    securitytrails: { group: "Domains & DNS", modules: "IP / Domain", site: "https://securitytrails.com/app/account/credentials", note: "Historical DNS and subdomains.", format: /^\S{20,64}$/ },
    whoisxml: { group: "Domains & DNS", modules: "", site: "https://user.whoisxmlapi.com/products", note: "WHOIS and DNS history. Key test only for now (domain lookups use registry RDAP).", format: /^at_\S{20,}$|^\S{20,64}$/ },
    dnsdumpster: { group: "Domains & DNS", modules: "", site: "https://dnsdumpster.com/my-account/", note: "Passive DNS and subdomain records. Key test only for now.", format: /^\S{20,100}$/ },
    abuseipdb: { group: "IP reputation & geolocation", modules: "IP / Domain", site: "https://www.abuseipdb.com/account/api", note: "Abuse reports for an IP address.", format: /^[a-f0-9]{80}$/i },
    ipinfo: { group: "IP reputation & geolocation", modules: "IP / Domain", site: "https://ipinfo.io/account/token", note: "Network geolocation, ASN and privacy flags (VPN, proxy, hosting) for an IP address. Network location is not a person's location.", format: /^[a-f0-9]{14}$/i },
    greynoise: { group: "IP reputation & geolocation", modules: "IP / Domain", site: "https://viz.greynoise.io/account/api-key", note: "Whether an IP address is a known internet scanner or a common benign service (community API).", format: /^\S{20,100}$/ },
    ipqualityscore: { group: "IP reputation & geolocation", modules: "IP / Domain", site: "https://www.ipqualityscore.com/user/settings", note: "IP reputation only: fraud score and proxy, VPN or Tor flags for an IP address.", format: /^[A-Za-z0-9]{32}$/ },
    ipgeolocation: { group: "IP reputation & geolocation", modules: "", site: "https://app.ipgeolocation.io/", note: "Approximate network geolocation. Key test only for now (IP lookups use ipwho.is and IPinfo).", format: /^[a-f0-9]{32}$/i },
    ipdata: { group: "IP reputation & geolocation", modules: "", site: "https://dashboard.ipdata.co/", note: "Network geolocation and threat flags. Key test only for now.", format: /^[a-f0-9]{56}$/i },
    virustotal: { group: "Threat intelligence", modules: "IP / Domain", site: "https://www.virustotal.com/gui/my-apikey", note: "Reputation and passive DNS.", format: /^[a-f0-9]{64}$/i },
    urlscan: { group: "Threat intelligence", modules: "IP / Domain", site: "https://urlscan.io/user/profile/", note: "Optional: raises urlscan.io search limits. Searches still run without a key.", format: /^[a-f0-9-]{36}$/i },
    otx: { group: "Threat intelligence", modules: "IP / Domain", site: "https://otx.alienvault.com/api", note: "Optional: AlienVault OTX lookups with your account's limits. They still run without a key.", format: /^[a-f0-9]{64}$/i },
    pulsedive: { group: "Threat intelligence", modules: "IP / Domain", site: "https://pulsedive.com/account", note: "Risk rating, linked threats and feeds for an IP address or domain.", format: /^[a-f0-9]{64}$/i },
    abusech: { group: "Threat intelligence", modules: "", site: "https://auth.abuse.ch/", note: "One Auth-Key for ThreatFox, URLhaus and MalwareBazaar. Key test only for now.", format: /^\S{20,100}$/ },
    safebrowsing: { group: "Threat intelligence", modules: "", site: "https://console.cloud.google.com/apis/library/safebrowsing.googleapis.com", note: "Google Safe Browsing URL threat lists. Key test only for now.", format: /^AIza[0-9A-Za-z_-]{35}$/ },
    hybridanalysis: { group: "Threat intelligence", modules: "", site: "https://www.hybrid-analysis.com/my-account?tab=%23api-key-tab", note: "Sandbox reports for files and URLs. Key test only for now.", format: /^\S{20,100}$/ },
    etherscan: { group: "Blockchain", modules: "Crypto, Deep Dive", site: "https://etherscan.io/myapikey", note: "EVM balance and first/latest transaction for Ethereum addresses. One Etherscan V2 key also covers BNB Chain, Polygon and other EVM chains.", format: /^[A-Z0-9]{34}$/i },
    blockcypher: { group: "Blockchain", modules: "", site: "https://accounts.blockcypher.com/tokens", note: "Bitcoin, Litecoin and Dogecoin address data. Key test only for now (Crypto lookups use keyless explorers).", format: /^[a-f0-9]{32}$/i },
    blockchair: { group: "Blockchain", modules: "", site: "https://api.blockchair.com/premium", note: "Higher Blockchair limits. Key test only for now (Crypto lookups use the keyless tier).", format: /^\S{16,100}$/ },
    nvidia: { group: "AI summary", modules: "Optional AI summary", site: "https://build.nvidia.com", note: "Used only when you press Generate AI summary and approve the payload.", format: /^nvapi-\S{20,}$/ },
  };

  // OS-backed key storage through the local server (Windows DPAPI, macOS
  // Keychain, Secret Service, or a labelled encrypted-file fallback). Only a
  // document served by this launch carries the token these routes require.
  __lattice_env.vault = function vault(method, path, body) {
    const token = document.querySelector('meta[name="lattice-api-token"]')?.content;
    if (!__lattice_env.isLocal || !token) return null;
    try {
      const x = new XMLHttpRequest();
      x.open(method, path, false);
      x.setRequestHeader("X-Lattice-Token", token);
      if (body !== undefined) x.setRequestHeader("Content-Type", "application/json");
      x.send(body === undefined ? null : JSON.stringify(body));
      return x.status === 200 ? JSON.parse(x.responseText) : (x.status === 404 ? { missing: true } : null);
    } catch (_) { return null; }
  };
  __lattice_env.vaultSaved = [];
  __lattice_env.vaultStore = null;

  __lattice_env.restoreStoredKeys = function restoreStoredKeys() {
    if (!__lattice_env.isLocal) return;
    const ids = __lattice_env.fields.map(f => f[0]);
    const listed = __lattice_env.vault("GET", "/credentials");
    if (listed && Array.isArray(listed.credentials)) {
      __lattice_env.vaultStore = listed.store || null;
      for (const c of listed.credentials) {
        if (!ids.includes(c.provider)) continue;
        const one = __lattice_env.vault("GET", "/credentials/" + encodeURIComponent(c.provider));
        if (one && typeof one.key === "string") { __lattice_env.keys[c.provider] = one.key; __lattice_env.vaultSaved.push(c.provider); }
      }
    }
    try {
      const raw = store().getItem(__lattice_env.keyStorage);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && typeof saved === "object") {
          for (const [id] of __lattice_env.fields)
            if (typeof saved[id] === "string" && !__lattice_env.keys[id]) __lattice_env.keys[id] = saved[id];
          // Move keys saved by earlier builds out of browser storage into the OS-backed store.
          if (listed && Object.keys(saved).every(id => !ids.includes(id) || __lattice_env.vault("POST", "/credentials", { provider: id, key: saved[id] }))) {
            store().removeItem(__lattice_env.keyStorage);
            for (const id of Object.keys(saved)) if (ids.includes(id) && !__lattice_env.vaultSaved.includes(id)) __lattice_env.vaultSaved.push(id);
          }
        }
      }
    } catch (_) {}
    __lattice_env.$("remember-keys").checked = __lattice_env.vaultSaved.length > 0 || !!store().getItem(__lattice_env.keyStorage);
  };

  __lattice_env.persistKeys = function persistKeys() {
    if (!__lattice_env.isLocal) return;
    const remember = __lattice_env.$("remember-keys").checked;
    // Preferred: the OS-backed store. Browser storage is used only when it is unreachable.
    if (__lattice_env.vault("GET", "/credentials")) {
      let ok = true;
      for (const [id] of __lattice_env.fields) {
        const want = remember && __lattice_env.keys[id];
        if (want) ok = !!__lattice_env.vault("POST", "/credentials", { provider: id, key: __lattice_env.keys[id] }) && ok;
        else if (__lattice_env.vaultSaved.includes(id)) ok = !!__lattice_env.vault("POST", "/credentials", { provider: id, key: null }) && ok;
      }
      __lattice_env.vaultSaved = remember ? __lattice_env.fields.map(f => f[0]).filter(id => __lattice_env.keys[id]) : [];
      if (ok) { try { store().removeItem(__lattice_env.keyStorage); } catch (_) {} return; }
    }
    try {
      if (!remember) {
        store().removeItem(__lattice_env.keyStorage);
        return;
      }
      const saved = {};
      for (const [id] of __lattice_env.fields) if (__lattice_env.keys[id]) saved[id] = __lattice_env.keys[id];
      if (Object.keys(saved).length)
        store().setItem(__lattice_env.keyStorage, JSON.stringify(saved));
      else store().removeItem(__lattice_env.keyStorage);
    } catch (_) { window.LatticeStorageWarning?.(); }
  };


  __lattice_env.maskKey = function maskKey(v) {
    const s = String(v || "");
    if (!s) return "";
    return s.length <= 8 ? "•".repeat(s.length) : "••••" + s.slice(-4);
  };

  // Per-row status for the BYOK list, from the current input value.
  __lattice_env.refreshKeyRow = function refreshKeyRow(id) {
    const input = __lattice_env.$("key-" + id), row = input?.closest(".byok-row");
    if (!input || !row) return;
    const value = input.value.trim(), applied = __lattice_env.keys[id] || "", p = __lattice_env.PROVIDERS[id] || {};
    const status = row.querySelector(".byok-status"), hint = row.querySelector(".byok-hint");
    row.dataset.set = value ? "true" : "false";
    let state = "unset", text = "Not set";
    if (value && value !== applied) { state = "pending"; text = "Unsaved change"; }
    else if (value) { state = "set"; text = "Set " + __lattice_env.maskKey(value); }
    status.dataset.state = state;
    status.textContent = text;
    if (value && p.format && !p.format.test(value)) {
      hint.hidden = false;
      hint.textContent = "This does not look like a typical " + (__lattice_env.fields.find(f => f[0] === id)?.[1] || "provider") + " key. It will still be sent if you save it.";
    } else hint.hidden = true;
    __lattice_env.refreshKeySummary();
  };

  __lattice_env.refreshKeySummary = function refreshKeySummary() {
    const total = __lattice_env.fields.length;
    const set = __lattice_env.fields.filter(([id]) => (__lattice_env.$("key-" + id)?.value || "").trim()).length;
    const remembered = __lattice_env.isLocal && (__lattice_env.vaultSaved.length > 0 || !!store().getItem(__lattice_env.keyStorage));
    if (__lattice_env.$("byok-summary")) __lattice_env.$("byok-summary").textContent = set + " of " + total + " set · " + (remembered ? "saved on this device" : "memory only");
    if (__lattice_env.$("byok-count")) __lattice_env.$("byok-count").textContent = String(set);
    __lattice_env.applyKeyFilter();
  };

  __lattice_env.applyKeyFilter = function applyKeyFilter() {
    const q = (__lattice_env.$("byok-filter")?.value || "").trim().toLowerCase(), show = __lattice_env.$("byok-show")?.value || "all";
    __lattice_env.$$("#key-list .byok-row").forEach((row) => {
      const textMatch = !q || row.dataset.search.includes(q);
      const setMatch = show === "all" || (show === "set") === (row.dataset.set === "true");
      row.hidden = !(textMatch && setMatch);
    });
    __lattice_env.$$(".byok-group").forEach((g) => {
      g.hidden = !g.querySelector(".byok-row:not([hidden])");
      // A filter opens every group with a match, so matches are never hidden behind a closed group.
      if ((q || show !== "all") && !g.hidden) g.open = true;
      const rows = Array.from(g.querySelectorAll(".byok-row")), set = rows.filter((r) => r.dataset.set === "true").length;
      const count = g.querySelector(".byok-group-count");
      if (count) count.textContent = rows.length + (set ? " · " + set + " set" : "");
    });
  };

  // Settings > Test: one generic key check for any provider. The local
  // server makes the provider's cheapest read-only call (server/key-test.cjs)
  // and answers Valid, Invalid key, Couldn't reach or Rate-limited. Couldn't
  // reach is unknown, never a verdict on the key. The key is not shown.
  const TEST_LABELS = { valid: "Valid", invalid: "Invalid key", unreachable: "Couldn't reach", rate_limited: "Rate-limited" };
  __lattice_env.testProviderKey = async function testProviderKey(id, out, button) {
    const label = __lattice_env.fields.find(f => f[0] === id)?.[1] || "this provider";
    const show = (state, text) => {
      if (!out) return;
      out.dataset.state = state || "";
      out.replaceChildren();
      if (state === "testing") { const dots = __lattice_env.node("span", "byok-dots"); dots.setAttribute("aria-hidden", "true"); dots.append(__lattice_env.node("i"), __lattice_env.node("i"), __lattice_env.node("i")); out.append(dots); }
      else if (state) out.append(__lattice_env.node("b", null, TEST_LABELS[state] || "Couldn't reach"));
      if (text) out.append(document.createTextNode((state && state !== "testing" ? " · " : "") + text));
      out.hidden = !state && !text;
    };
    const key = (__lattice_env.$("key-" + id)?.value || "").trim() || __lattice_env.keys[id] || "";
    if (!key) { show("", "Paste a " + label + " key first."); return null; }
    const token = document.querySelector('meta[name="lattice-api-token"]')?.content;
    if (!__lattice_env.isLocal || !token) { show("unreachable", "Testing a key needs the local server. Start Lattice with start.bat, start.sh or node launch.cjs."); return null; }
    if (button) button.disabled = true;
    show("testing", "Testing");
    let r = null;
    try {
      const res = await fetch("/key-test", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Lattice-Token": token }, body: JSON.stringify({ provider: id, key }) });
      r = res.ok ? await res.json() : null;
    } catch (_) { r = null; }
    finally { if (button) button.disabled = false; }
    if (!r || !TEST_LABELS[r.state]) r = { state: "unreachable", message: "Could not reach the provider or read its answer. This is not a verdict on the key; try again later." };
    show(r.state, String(r.message || ""));
    if (out) out.title = r.cost ? "What the test sends: " + String(r.cost) : "";
    return r;
  };

  __lattice_env.renderProviderTestSelect = function renderProviderTestSelect() {
    const sel = __lattice_env.$("provider-test-select");
    if (!sel) return;
    const keep = sel.value;
    sel.replaceChildren();
    const withKey = __lattice_env.fields.filter(([id]) => (__lattice_env.$("key-" + id)?.value || "").trim() || __lattice_env.keys[id]);
    const list = withKey.length ? withKey : __lattice_env.fields;
    for (const [id, label] of list) { const o = __lattice_env.node("option", null, label); o.value = id; sel.append(o); }
    if (list.some(([id]) => id === keep)) sel.value = keep;
  };

  __lattice_env.selectSettingsTab = function selectSettingsTab(name) {
    __lattice_env.$$("[data-settings-tab]").forEach((t) => {
      const on = t.dataset.settingsTab === name;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
    });
    __lattice_env.$$("[data-settings-pane]").forEach((p) => { p.hidden = p.dataset.settingsPane !== name; });
    const dlg = __lattice_env.$("settings-dialog");
    if (dlg) dlg.dataset.tab = name;
    // Keys typed in this visit count too, before Save.
    if (name === "network") __lattice_env.renderProviderTestSelect?.();
    const panes = document.querySelector("#settings-dialog .settings-panes");
    if (panes) panes.scrollTop = 0;
  };

  // A grouped-list row: bold title, help text and an optional value on the right.
  const factRow = (title, help, value, state) => {
    const row = __lattice_env.node("div", "st-row"), text = __lattice_env.node("span", "st-row-text");
    text.append(__lattice_env.node("b", null, title));
    if (help) text.append(__lattice_env.node("small", null, help));
    row.append(text);
    if (value !== undefined && value !== null) {
      const v = __lattice_env.node("span", "st-value", value);
      if (state) v.dataset.state = state;
      row.append(v);
    }
    return row;
  };

  // Where remembered keys live: the OS-backed store reported by the local
  // server, its encrypted-file fallback, browser storage, or memory only.
  __lattice_env.renderKeyStore = function renderKeyStore() {
    const out = __lattice_env.$("settings-keystore"), help = __lattice_env.$("settings-keystore-help");
    if (!out) return;
    let state = "memory", text = "Memory only", note = "Keys are kept for this session only.";
    if (!__lattice_env.isLocal) { state = "unavailable"; text = "Unavailable"; note = "Keys need the local server. Start Lattice with start.bat, start.sh or node launch.cjs."; }
    else if (__lattice_env.vaultStore && typeof __lattice_env.vaultStore === "object") {
      const st = __lattice_env.vaultStore;
      state = st.osBacked ? "os" : "file";
      text = st.osBacked ? ({ dpapi: "Windows DPAPI", keychain: "macOS Keychain", "secret-service": "Secret Service" }[st.backend] || "OS key store") : "Encrypted file";
      note = String(st.label || (st.osBacked ? "Your operating system's key store." : "Encrypted file in the Lattice data folder (not OS-backed)."));
    } else if (__lattice_env.vault("GET", "/credentials") === null) { state = "browser"; text = "Browser storage"; note = "The OS key store could not be reached, so remembered keys fall back to this browser profile."; }
    out.textContent = text; out.dataset.state = state;
    if (help) help.textContent = note;
  };

  __lattice_env.renderSettingsPanes = function renderSettingsPanes() {
    __lattice_env.renderKeyStore();
    const general = __lattice_env.$("settings-general-facts");
    if (general) {
      general.replaceChildren(
        factRow("Mode", __lattice_env.isLocal ? "Served by the Lattice server on this computer (127.0.0.1)." : "Opened as a file. Keys, the username status catalog and some checks need the local server.", __lattice_env.isLocal ? "Local server" : "Browser file"),
        factRow("Version", null, String(window.LatticeEngine?.version || __lattice_env.VERSION)),
        factRow("Command palette", "Jump to any module or action.", /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘K" : "Ctrl+K"),
      );
    }
    __lattice_env.renderProviderTestSelect();
    const list = __lattice_env.$("settings-provider-list");
    if (list) {
      list.replaceChildren();
      for (const [id, label] of __lattice_env.fields) {
        const p = __lattice_env.PROVIDERS[id] || {}, set = Boolean(__lattice_env.keys[id]);
        const row = factRow(label, (p.modules ? "Used by " + p.modules + ". " : "") + (p.note || ""), set ? "Key set" : "No key", set ? "set" : "unset");
        row.dataset.provider = id;
        list.append(row);
      }
    }
    const hist = __lattice_env.$("settings-history-facts");
    if (hist) {
      const prefs = window.LatticeInsights?.getPrefs?.() || {}, runs = window.LatticeInsights?.getRuns?.() || [];
      const retention = { "session-only": "This session only", "30-days": "30 days", "until-deleted": "Until you delete it" }[prefs.retention] || "Not set";
      hist.replaceChildren(
        factRow("Save history", "Completed lookups are saved so History, Insights and Cases can use them.", prefs.saveHistory === false ? "Off" : "On", prefs.saveHistory === false ? "off" : "on"),
        factRow("Keep history", null, retention),
        factRow("Saved lookups", null, String(runs.length)),
      );
    }
  };

  __lattice_env.openSettings = function openSettings(tab) {
    for (const [id] of __lattice_env.fields) {
      __lattice_env.$("key-" + id).value = __lattice_env.keys[id] || "";
      __lattice_env.$("key-" + id).type = "password";
      __lattice_env.refreshKeyRow(id);
    }
    __lattice_env.$$("#settings-dialog .byok-test, #provider-test-status").forEach((o) => { o.replaceChildren(); o.dataset.state = ""; o.hidden = true; });
    __lattice_env.$("remember-keys").checked = __lattice_env.isLocal && (__lattice_env.vaultSaved.length > 0 || !!store().getItem(__lattice_env.keyStorage));
    if (__lattice_env.$("settings-local-only")) __lattice_env.$("settings-local-only").checked = __lattice_env.localOnlyActive();
    if (__lattice_env.$("settings-keyed-default")) __lattice_env.$("settings-keyed-default").checked = __lattice_env.readKeyedDefault();
    const theme = document.documentElement.getAttribute("data-lattice-theme") || "light";
    __lattice_env.$$('input[name="settings-theme"]').forEach((r) => { r.checked = r.value === theme; });
    const density = document.documentElement.getAttribute("data-lattice-density") || "comfortable";
    __lattice_env.$$('input[name="settings-density"]').forEach((r) => { r.checked = r.value === density; });
    __lattice_env.renderSettingsAbout();
    __lattice_env.renderSettingsPanes();
    __lattice_env.refreshKeySummary();
    __lattice_env.onSettingsOpen?.();
    __lattice_env.selectSettingsTab(typeof tab === "string" ? tab : "keys");
    __lattice_env.$("settings-dialog").showModal();
  };

  __lattice_env.renderSettingsAbout = function renderSettingsAbout() {
    const dl = __lattice_env.$("settings-about");
    if (!dl) return;
    dl.replaceChildren();
    const rows = [
      ["Version", String(window.LatticeEngine?.version || __lattice_env.VERSION)],
      ["Mode", __lattice_env.isLocal ? "Local server (state.json)" : "Browser file mode"],
      ["Keys set", String(__lattice_env.fields.filter(([id]) => __lattice_env.keys[id]).length) + " of " + __lattice_env.fields.length],
      ["License", "Apache-2.0 OR GPL-3.0-only"],
    ];
    for (const [k, v] of rows) dl.append(__lattice_env.node("dt", null, k), __lattice_env.node("dd", null, v));
  };

  /* ---------- Local-only network mode ---------- */
  // Local-only mode was removed from the UI; lookups always run online.
  __lattice_env.localOnlyActive = function localOnlyActive() { return false; };

  __lattice_env.readKeyedDefault = function readKeyedDefault() {
    try { return store().getItem(KEYED_DEFAULT_KEY) !== "off"; } catch (_) { return true; }
  };

  __lattice_env.setLocalOnly = function setLocalOnly(on, persist) {
    const box = __lattice_env.$("opt-local-only");
    if (!box) return;
    box.checked = !!on;
    if (persist !== false) { try { if (on) store().setItem(LOCAL_ONLY_KEY, "on"); else store().removeItem(LOCAL_ONLY_KEY); } catch (_) {} }
    __lattice_env.syncNetworkMode();
    __lattice_env.syncRunOptions();
  };

  __lattice_env.syncNetworkMode = function syncNetworkMode() {
    const on = __lattice_env.localOnlyActive();
    const wrap = __lattice_env.$("network-mode"), note = __lattice_env.$("network-mode-note");
    if (wrap) wrap.dataset.network = on ? "local" : "online";
    document.documentElement.setAttribute("data-lattice-network", on ? "local" : "online");
    if (note) note.textContent = on
      ? "On · nothing leaves this device. Network sources are skipped and marked not checked."
      : "Off · this lookup contacts the providers listed for the module.";
    if (__lattice_env.$("mode-top")) __lattice_env.$("mode-top").textContent = on ? "Local-only" : (__lattice_env.isLocal ? "Local server" : "Browser mode");
    const keyed = __lattice_env.$("keyed-option");
    if (keyed) keyed.classList.toggle("is-suppressed", on);
  };
    return function initializeSection() {

  __lattice_env.fields = [
    ["footprint", "Digital Footprint registered-platform lookup"],
    ["hibp", "Have I Been Pwned"],
    ["intelbase", "IntelBase.is email intelligence"],
    ["github", "GitHub"],
    ["hunter", "Hunter email verifier"],
    ["emailrep", "EmailRep"],
    ["zerobounce", "ZeroBounce"],
    ["neverbounce", "NeverBounce"],
    ["kickbox", "Kickbox"],
    ["abstract", "Abstract phone validation"],
    ["numverify", "NumVerify / APILayer"],
    ["veriphone", "Veriphone"],
    ["numlookup", "Numlookup API"],
    ["twilio", "Twilio Lookup (Account SID:Auth Token)"],
    ["shodan", "Shodan"],
    ["censys", "Censys"],
    ["fullhunt", "FullHunt"],
    ["netlas", "Netlas"],
    ["criminalip", "Criminal IP"],
    ["securitytrails", "SecurityTrails"],
    ["whoisxml", "WhoisXML API"],
    ["dnsdumpster", "DNSDumpster"],
    ["abuseipdb", "AbuseIPDB"],
    ["ipinfo", "IPinfo"],
    ["greynoise", "GreyNoise"],
    ["ipqualityscore", "IPQualityScore (IP reputation)"],
    ["ipgeolocation", "ipgeolocation.io"],
    ["ipdata", "ipdata"],
    ["virustotal", "VirusTotal"],
    ["urlscan", "urlscan.io"],
    ["otx", "AlienVault OTX"],
    ["pulsedive", "Pulsedive"],
    ["abusech", "abuse.ch Auth-Key (ThreatFox, URLhaus)"],
    ["safebrowsing", "Google Safe Browsing"],
    ["hybridanalysis", "Hybrid Analysis"],
    ["etherscan", "Etherscan (EVM explorer)"],
    ["blockcypher", "BlockCypher"],
    ["blockchair", "Blockchair"],
    ["nvidia", "AI summary provider key"],
  ];

  __lattice_env.keyStorage = "lattice.keys.v1";

  __lattice_env.kl = __lattice_env.$("key-list");

  // Grouped BYOK rows: name, modules, status, masked input, show/hide,
  // remove, and a link to where the key is issued.
  const groups = new Map();
  for (const [id, label] of __lattice_env.fields) {
    const p = __lattice_env.PROVIDERS[id] || { group: "Other", modules: "", site: "", note: "" };
    if (!groups.has(p.group)) {
      // Collapsible groups keep the long provider list usable on a phone:
      // open on wide screens, closed at phone width until opened or filtered.
      const g = __lattice_env.node("details", "byok-group");
      g.open = !window.matchMedia?.("(max-width: 640px)").matches;
      const title = __lattice_env.node("summary", "byok-group-title");
      title.append(__lattice_env.node("span", "byok-group-name", p.group), __lattice_env.node("span", "byok-group-count"));
      g.append(title);
      groups.set(p.group, g);
      __lattice_env.kl.append(g);
    }
    const row = __lattice_env.node("div", "byok-row");
    row.dataset.provider = id;
    row.dataset.search = (label + " " + p.group + " " + p.modules + " " + id).toLowerCase();
    const head = __lattice_env.node("div", "byok-head");
    const lab = __lattice_env.node("label", "byok-name", label);
    const status = __lattice_env.node("span", "byok-status", "Not set");
    status.setAttribute("aria-live", "polite");
    head.append(lab, status);
    const meta = __lattice_env.node("p", "byok-meta", (p.modules ? "Used by " + p.modules + ". " : "") + (p.note || ""));
    const line = __lattice_env.node("div", "byok-line");
    const inp = __lattice_env.node("input");
    inp.type = "password";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.id = "key-" + id;
    inp.name = "key-" + id;
    inp.placeholder = "Paste key";
    inp.disabled = !__lattice_env.isLocal;
    lab.htmlFor = inp.id;
    const reveal = __lattice_env.node("button", "byok-btn", "Show");
    reveal.type = "button";
    reveal.setAttribute("aria-label", "Show " + label + " key");
    reveal.setAttribute("aria-pressed", "false");
    reveal.disabled = !__lattice_env.isLocal;
    reveal.onclick = () => {
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      reveal.textContent = show ? "Hide" : "Show";
      reveal.setAttribute("aria-pressed", show ? "true" : "false");
    };
    const remove = __lattice_env.node("button", "byok-btn", "Remove");
    remove.type = "button";
    remove.setAttribute("aria-label", "Remove " + label + " key");
    remove.disabled = !__lattice_env.isLocal;
    remove.onclick = () => { inp.value = ""; __lattice_env.refreshKeyRow(id); inp.focus(); };
    const tester = __lattice_env.node("button", "byok-btn byok-test-btn", "Test");
    tester.type = "button";
    tester.setAttribute("aria-label", "Test " + label + " key");
    tester.disabled = !__lattice_env.isLocal;
    const result = __lattice_env.node("p", "byok-test");
    result.setAttribute("role", "status");
    result.setAttribute("aria-live", "polite");
    result.hidden = true;
    tester.onclick = () => __lattice_env.testProviderKey(id, result, tester);
    line.append(inp, tester, reveal, remove);
    if (p.site) {
      const a = __lattice_env.node("a", "byok-link", "Get a key");
      a.href = p.site;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.title = "Opens " + p.site.replace(/^https:\/\//, "") + " in a new tab";
      line.append(a);
    }
    const hint = __lattice_env.node("p", "byok-hint");
    hint.hidden = true;
    inp.addEventListener("input", () => { __lattice_env.refreshKeyRow(id); result.hidden = true; result.replaceChildren(); result.dataset.state = ""; });
    row.append(head, meta, line, hint, result);
    groups.get(p.group).append(row);
  }

  __lattice_env.restoreStoredKeys();

  // Restore network preferences before the first syncRunOptions.
  try {
    store().removeItem(LOCAL_ONLY_KEY);
    if (__lattice_env.$("opt-keyed") && store().getItem(KEYED_DEFAULT_KEY) === "off") __lattice_env.$("opt-keyed").checked = false;
    const density = store().getItem(DENSITY_KEY);
    if (density === "compact") document.documentElement.setAttribute("data-lattice-density", "compact");
  } catch (_) {}

  if (!__lattice_env.isLocal) {
    // The provider list always shows; without the local server its inputs and Test stay disabled.
    if (__lattice_env.$("byok-file-note")) __lattice_env.$("byok-file-note").hidden = false;
    __lattice_env.$("settings-clear").hidden = true;
    __lattice_env.$("settings-form").querySelector("button[type=submit]").textContent =
      "Close";
    document.querySelector(".dialog-foot").hidden = true;
    __lattice_env.$("remember-keys").closest("label").hidden = true;
    if (__lattice_env.$("byok-export")) __lattice_env.$("byok-export").closest("details").hidden = true;
  }

  __lattice_env.$("settings-btn").onclick = () => __lattice_env.openSettings();

  __lattice_env.$("settings-mobile").onclick = () => __lattice_env.openSettings();

  __lattice_env.$("settings-close").onclick = () => __lattice_env.$("settings-dialog").close();

  __lattice_env.$("settings-dialog").addEventListener("click", (e) => {
    if (e.target === __lattice_env.$("settings-dialog")) __lattice_env.$("settings-dialog").close();
    // Links to the Terms and Privacy pages leave the workbench, so close first.
    if (e.target.closest?.("[data-settings-nav]")) __lattice_env.$("settings-dialog").close();
  });

  // Tabs with arrow-key navigation.
  __lattice_env.$$("[data-settings-tab]").forEach((t, i, all) => {
    t.addEventListener("click", () => __lattice_env.selectSettingsTab(t.dataset.settingsTab));
    t.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const next = all[(i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length];
      __lattice_env.selectSettingsTab(next.dataset.settingsTab);
      next.focus();
    });
  });

  if (__lattice_env.$("byok-filter")) __lattice_env.$("byok-filter").addEventListener("input", __lattice_env.applyKeyFilter);
  if (__lattice_env.$("byok-show")) __lattice_env.$("byok-show").addEventListener("change", __lattice_env.applyKeyFilter);
  __lattice_env.$("remember-keys").addEventListener("change", __lattice_env.refreshKeySummary);

  __lattice_env.$("settings-form").onsubmit = (e) => {
    e.preventDefault();
    for (const [id] of __lattice_env.fields) __lattice_env.keys[id] = __lattice_env.$("key-" + id).value.trim();
    __lattice_env.persistKeys();
    __lattice_env.$("settings-dialog").close();
    __lattice_env.syncRunOptions();
    if (Object.values(__lattice_env.keys).some(Boolean)) window.LatticeUI?.toast?.("Keys saved " + (__lattice_env.$("remember-keys").checked ? "on this device." : "in memory for this session."));
  };

  __lattice_env.$("provider-test-btn").onclick = () => {
    const id = __lattice_env.$("provider-test-select")?.value;
    if (id) __lattice_env.testProviderKey(id, __lattice_env.$("provider-test-status"), __lattice_env.$("provider-test-btn"));
  };

  __lattice_env.$("settings-clear").onclick = () => {
    if (Object.values(__lattice_env.keys).some(Boolean) && !confirm("Remove every API key from memory and from this device?")) return;
    for (const [id] of __lattice_env.fields) {
      delete __lattice_env.keys[id];
      __lattice_env.$("key-" + id).value = "";
      __lattice_env.refreshKeyRow(id);
    }
    if (__lattice_env.isLocal) store().removeItem(__lattice_env.keyStorage);
    __lattice_env.$("remember-keys").checked = false;
    __lattice_env.refreshKeySummary();
    __lattice_env.syncRunOptions();
  };

  // Key file import / export.
  if (__lattice_env.$("byok-import")) __lattice_env.$("byok-import").addEventListener("change", async (e) => {
    const file = e.target.files?.[0], out = __lattice_env.$("byok-transfer-status");
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 64 * 1024) throw Error("File is larger than 64 KB.");
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("Expected a JSON object of provider keys.");
      let n = 0;
      for (const [id] of __lattice_env.fields) {
        if (typeof data[id] === "string" && data[id].trim() && data[id].length <= 400) { __lattice_env.$("key-" + id).value = data[id].trim(); __lattice_env.refreshKeyRow(id); n++; }
      }
      out.textContent = n ? n + " key" + (n === 1 ? "" : "s") + " loaded. Press Save to apply." : "No recognised provider keys in that file.";
    } catch (err) { out.textContent = "Import failed: " + (err.message || "unreadable file"); }
  });
  if (__lattice_env.$("byok-export")) __lattice_env.$("byok-export").onclick = () => {
    const out = {}, status = __lattice_env.$("byok-transfer-status");
    for (const [id] of __lattice_env.fields) { const v = __lattice_env.$("key-" + id).value.trim(); if (v) out[id] = v; }
    if (!Object.keys(out).length) { status.textContent = "No keys to export."; return; }
    if (!confirm("The exported file contains your API keys in plain text. Continue?")) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
    a.download = "lattice-keys.json";
    document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    status.textContent = "Exported " + Object.keys(out).length + " key(s).";
  };

  // Network & privacy pane mirrors the Workbench switch.
  if (__lattice_env.$("settings-local-only")) __lattice_env.$("settings-local-only").addEventListener("change", (e) => __lattice_env.setLocalOnly(e.target.checked));
  if (__lattice_env.$("settings-keyed-default")) __lattice_env.$("settings-keyed-default").addEventListener("change", (e) => {
    try { if (e.target.checked) store().removeItem(KEYED_DEFAULT_KEY); else store().setItem(KEYED_DEFAULT_KEY, "off"); } catch (_) {}
    if (__lattice_env.$("opt-keyed")) __lattice_env.$("opt-keyed").checked = e.target.checked;
    __lattice_env.syncRunOptions();
  });
  if (__lattice_env.$("settings-open-history")) __lattice_env.$("settings-open-history").onclick = () => {
    __lattice_env.$("settings-dialog").close();
    if (window.LatticeInsights?.setView) window.LatticeInsights.setView("history");
  };
  __lattice_env.$$('input[name="settings-theme"]').forEach((r) => r.addEventListener("change", () => {
    const current = document.documentElement.getAttribute("data-lattice-theme");
    if (r.checked && current !== r.value) document.getElementById("theme-toggle")?.click();
  }));
  __lattice_env.$$('input[name="settings-density"]').forEach((r) => r.addEventListener("change", () => {
    if (!r.checked) return;
    if (r.value === "compact") document.documentElement.setAttribute("data-lattice-density", "compact");
    else document.documentElement.removeAttribute("data-lattice-density");
    try { if (r.value === "compact") store().setItem(DENSITY_KEY, "compact"); else store().removeItem(DENSITY_KEY); } catch (_) {}
  }));

  if (__lattice_env.$("opt-local-only")) __lattice_env.$("opt-local-only").addEventListener("change", (e) => __lattice_env.setLocalOnly(e.target.checked));

  __lattice_env.$("image-input").onchange = (e) => {
    __lattice_env.$("file-name").textContent = e.target.files?.[0]?.name || "";
  };

  __lattice_env.$("cancel-btn").onclick = () => __lattice_env.controller?.abort();

  if (__lattice_env.$("opt-keyed")) __lattice_env.$("opt-keyed").onchange = __lattice_env.syncRunOptions;

  __lattice_env.syncNetworkMode();
  __lattice_env.syncRunOptions();

  if (__lattice_env.$("history-clear"))
    __lattice_env.$("history-clear").onclick = () => {
      if (
        !confirm(
          "Clear all saved search history? This does not clear API keys or separately stored pins.",
        )
      )
        return;
      window.LatticeInsights?.clearHistory?.();
      __lattice_env.renderHistory();
    };
    };
  });
})(window.__LatticeFrontend);
