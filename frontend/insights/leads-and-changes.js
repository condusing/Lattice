// Lattice insights: Leads and Changes.
// Both views read only saved History summaries on this device. They make no
// lookups of their own. A lead is an identifier that appeared in saved
// findings but was never searched itself; Changes compares two saved runs of
// the same subject. Neither proves ownership, identity or wrongdoing.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  const esc = (v) => __lattice_env.esc(v);
  const PROVIDER_HOSTS = /(^|\.)(xposedornot\.com|haveibeenpwned\.com|github\.com|gravatar\.com|google\.com|cloudflare-dns\.com|rdap\.org|archive\.org|blockchair\.com|intelbase\.is|etherscan\.io|numverify\.com|veriphone\.io|abstractapi\.com|ipinfo\.io|ip-api\.com|shodan\.io|virustotal\.com|crt\.sh)$/i;
  const KIND = {
    emails: ["email", "Email", "email"], phones: ["phone", "Phone", "phone"], handles: ["username", "Username", "username"],
    domains: ["domain", "Domain", "ip"], ipv4: ["ip", "IP address", "ip"], ipv6: ["ip", "IP address", "ip"],
    bitcoin: ["crypto", "Bitcoin", "crypto"], ethereum: ["crypto", "Ethereum", "crypto"], litecoin: ["crypto", "Litecoin", "crypto"],
    dogecoin: ["crypto", "Dogecoin", "crypto"], tron: ["crypto", "Tron", "crypto"], ripple: ["crypto", "XRP", "crypto"],
    solana: ["crypto", "Solana", "crypto"], monero: ["crypto", "Monero", "crypto"], nano: ["crypto", "Nano", "crypto"],
  };
  const TYPE_LABEL = { email: "Email", phone: "Phone", username: "Username", domain: "Domain", ip: "IP", crypto: "Wallet" };
  const TYPE_ENT = { email: "contact", phone: "contact", username: "identity", domain: "infra", ip: "infra", crypto: "financial" };
  const norm = (type, v) => {
    let s = String(v || "").trim();
    if (type === "username") s = s.replace(/^@/, "");
    if (type === "phone") s = s.replace(/[^\d+]/g, "");
    if (type !== "crypto") s = s.toLowerCase();
    return type + ":" + s;
  };
  const queryType = (r) => {
    const q = String(r?.query || "");
    if (r?.module === "ip") return /^[\d.]+$|:/.test(q) ? "ip" : "domain";
    return { email: "email", phone: "phone", username: "username", crypto: "crypto" }[r?.module] || null;
  };
  const subjectKey = (r) => (r?.module || "run") + "|" + String(r?.query || "").trim().toLowerCase();
  const when = (t) => (__lattice_env.hasNumericValue(t) && Number(t) > 0 ? new Date(Number(t)) : null);
  const day = (t) => { const d = when(t); return d ? d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Date unknown"; };
  const stamp = (t) => { const d = when(t); return d ? d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Time unknown"; };
  const moduleLabel = (m) => __lattice_env.modulesById?.[m]?.label || m || "Lookup";

  // Entities a saved run mentions, from its query and saved findings.
  const entityCache = new WeakMap();
  __lattice_env.runEntities = function runEntities(r) {
    if (!r || typeof r !== "object") return [];
    if (entityCache.has(r)) return entityCache.get(r);
    const extract = window.LatticeEngine?.extractEntities;
    const out = [], seen = new Set();
    if (typeof extract === "function") {
      let blob = "";
      try { blob = JSON.stringify(r.findings || {}); } catch (_) { blob = ""; }
      const ents = extract(blob.slice(0, 80000)) || {};
      Object.keys(KIND).forEach((k) => (Array.isArray(ents[k]) ? ents[k] : []).forEach((v) => {
        const [type, label, mod] = KIND[k];
        if (type === "domain" && PROVIDER_HOSTS.test(v)) return;
        const key = norm(type, v);
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ key, type, value: String(v).trim(), label, module: mod });
      }));
    }
    entityCache.set(r, out);
    return out;
  };

  // The same entities, each marked guess:true when it appears only in parts
  // Lattice generated (variants, permutations, catalog candidates, guessed
  // pivots) and never in what a provider reported or Lattice observed.
  const provenanceCache = new WeakMap();
  const entitiesFrom = (value, extract) => {
    let blob = "";
    try { blob = JSON.stringify(value || {}); } catch (_) { blob = ""; }
    const ents = extract(blob.slice(0, 80000)) || {}, out = new Map();
    Object.keys(KIND).forEach((k) => (Array.isArray(ents[k]) ? ents[k] : []).forEach((v) => {
      const [type, label, mod] = KIND[k];
      if (type === "domain" && PROVIDER_HOSTS.test(v)) return;
      const key = norm(type, v);
      if (!out.has(key)) out.set(key, { key, type, value: String(v).trim(), label, module: mod });
    }));
    return out;
  };
  __lattice_env.runEntitiesWithProvenance = function runEntitiesWithProvenance(r) {
    if (!r || typeof r !== "object") return [];
    if (provenanceCache.has(r)) return provenanceCache.get(r);
    const extract = window.LatticeEngine?.extractEntities, split = window.LatticeLeadProvenance?.splitFindings;
    let out = [];
    if (typeof extract === "function" && typeof split === "function") {
      const parts = split(r.findings || {});
      const reported = entitiesFrom(parts.reported, extract), guessed = entitiesFrom(parts.guessed, extract);
      out = [...reported.values()].map((e) => ({ ...e, guess: false }))
        .concat([...guessed.values()].filter((e) => !reported.has(e.key)).map((e) => ({ ...e, guess: true })));
    } else out = __lattice_env.runEntities(r).map((e) => ({ ...e, guess: false }));
    provenanceCache.set(r, out);
    return out;
  };

  __lattice_env.findingSources = function findingSources(r) {
    const s = new Set();
    ["observed", "exposure", "candidates"].forEach((k) => (Array.isArray(r?.findings?.[k]) ? r.findings[k] : []).forEach((f) => { if (f && f.source) s.add(String(f.source)); }));
    return s;
  };

  /* ------------------------------ Leads ------------------------------ */
  __lattice_env.leadsModel = function leadsModel() {
    const runs = (__lattice_env.runs || []).slice(-200);
    const searched = new Set();
    runs.forEach((r) => { const t = queryType(r); if (t && r.query) searched.add(norm(t, r.query)); });
    const map = new Map();
    runs.forEach((r) => {
      const own = queryType(r) && r.query ? norm(queryType(r), r.query) : "";
      const exposureBlob = (() => { try { return JSON.stringify(r.findings?.exposure || []); } catch (_) { return ""; } })();
      __lattice_env.runEntitiesWithProvenance(r).forEach((e) => {
        if (e.key === own) return;
        let x = map.get(e.key);
        if (!x) { x = { ...e, guess: true, runs: [], subjects: new Set(), first: Infinity, last: 0, exposure: false }; map.set(e.key, x); }
        // One reported or observed mention anywhere makes it a finding.
        if (!e.guess) x.guess = false;
        if (!x.runs.includes(r)) x.runs.push(r);
        x.subjects.add(subjectKey(r));
        const t = Number(r.at) || 0;
        if (t) { x.first = Math.min(x.first, t); x.last = Math.max(x.last, t); }
        if (exposureBlob && exposureBlob.includes(e.value)) x.exposure = true;
      });
    });
    // Generated guesses stay out of Leads and Bridges unless the reviewer
    // turns on "Show generated guesses"; then they carry a Guess badge.
    const showGuesses = __lattice_env.leadsShowGuesses === true;
    const visible = window.LatticeLeadProvenance?.visibleLeads || ((items, show) => items.filter((x) => show || x.guess !== true));
    const everything = [...map.values()].map((x) => ({ ...x, searched: searched.has(x.key), weight: x.subjects.size * 3 + x.runs.length + (x.exposure ? 2 : 0) }));
    const all = visible(everything, showGuesses);
    const leads = all.filter((x) => !x.searched).sort((a, b) => (a.guess === b.guess ? 0 : a.guess ? 1 : -1) || b.weight - a.weight || b.last - a.last);
    const bridges = all.filter((x) => x.subjects.size >= 2).sort((a, b) => (a.guess === b.guess ? 0 : a.guess ? 1 : -1) || b.subjects.size - a.subjects.size || b.runs.length - a.runs.length);
    const byType = {};
    leads.forEach((x) => { byType[x.type] = (byType[x.type] || 0) + 1; });
    const guessCount = everything.filter((x) => x.guess === true && (!x.searched || x.subjects.size >= 2)).length;
    return { runs, leads, bridges, all, byType, explored: all.filter((x) => x.searched).length, guessCount, showGuesses };
  };

  // Phone leads are stored as they appeared in findings ("+1 202-555-0147",
  // "(312) 555-0188"). The Phone module needs one valid E.164 number, so read
  // it with the offline numbering plan: as written, then with the browser's
  // region, then as a North American number. A number written without a
  // country code that only reads under an assumed region keeps that
  // assumption (assumed: "US") so the row can label it. A value that is not a
  // valid number anywhere returns e164 "" and a reason; it is never sent to
  // the Phone module as if it were a number.
  const regionName = (r) => { try { return new Intl.DisplayNames([navigator.language || "en"], { type: "region" }).of(r) || r; } catch (_) { return r; } };
  __lattice_env.leadPhone = function leadPhone(raw) {
    const s = String(raw || "").trim();
    if (!s) return { e164: "", assumed: null, reason: "The lead has no value." };
    const bridge = window.LatticePhoneInput, lib = window.libphonenumber;
    if (!bridge && !lib?.parsePhoneNumberFromString) return { e164: "", assumed: null, reason: "The offline numbering plan did not load, so this number cannot be read." };
    const intl = /^\s*(?:\+|00)/.test(s);
    let locale = "";
    try { locale = new Intl.Locale(navigator.language).region?.toUpperCase() || ""; } catch (_) {}
    const read = (region) => {
      try {
        let v = "";
        if (bridge) {
          // Only a number the numbering plan calls valid; an unknown calling
          // code (valid: null) is not looked up as if it were a number.
          const it = (bridge.parse(s, region)?.items || []).find((x) => x && x.valid === true);
          v = it ? it.e164 + (it.ext ? " ext. " + it.ext : "") : "";
        }
        else {
          const p = lib.parsePhoneNumberFromString(s, region ? { defaultCountry: region } : undefined);
          v = p && p.isValid() ? p.number + (p.ext ? " ext. " + p.ext : "") : "";
        }
        return /^\+[1-9]\d{6,14}(?: ext\. \d{1,10})?$/.test(v) ? v : "";
      } catch (_) { return ""; }
    };
    if (intl) {
      const v = read(undefined);
      return v ? { e164: v, assumed: null, reason: "" } : { e164: "", assumed: null, reason: "Not a valid number for its country calling code in the offline numbering plan." };
    }
    // Written without a country code: whatever country it reads as is an
    // assumption, labelled on the row.
    const countryOf = (v) => { try { return lib?.parsePhoneNumberFromString?.(v.split(" ext. ")[0])?.country || ""; } catch (_) { return ""; } };
    const tried = [...new Set([locale, "US"].filter((r) => /^[A-Z]{2}$/.test(r)))];
    for (const region of [undefined].concat(tried)) {
      const v = read(region);
      if (v) return { e164: v, assumed: countryOf(v) || region || "US", reason: "" };
    }
    return { e164: "", assumed: null, reason: "No country code, and not a valid number in " + tried.map(regionName).join(" or ") + ". Open Phone and enter it with its +country code." };
  };
  __lattice_env.leadPhoneE164 = (raw) => __lattice_env.leadPhone(raw).e164;

  // The module and normalised value a lead's Look up button runs. A phone
  // lead that is not a valid number is returned blocked, with the reason.
  const LEAD_MODULE = { email: "email", phone: "phone", username: "username", domain: "ip", ip: "ip", crypto: "crypto" };
  __lattice_env.leadTarget = function leadTarget(x) {
    if (!x || !LEAD_MODULE[x.type]) return null;
    const raw = String(x.value || "").trim();
    if (!raw) return null;
    const module = LEAD_MODULE[x.type];
    if (x.type === "phone") {
      const ph = __lattice_env.leadPhone(raw);
      return ph.e164 ? { module, value: ph.e164, assumed: ph.assumed } : { module, value: raw, blocked: true, reason: ph.reason };
    }
    if (x.type === "username") return { module, value: raw.replace(/^@+/, "") };
    if (x.type === "email" || x.type === "domain") return { module, value: raw.toLowerCase().replace(/\.$/, "") };
    if (x.type === "ip") return { module, value: raw.replace(/^\[|\]$/g, "") };
    return { module, value: raw };
  };

  // Look up: open the lead's module with its value and run it. Resolves to
  // { ok, reason }. Waits for a lookup still running instead of writing the
  // value into the wrong module, and says so.
  __lattice_env.openLead = function openLead(x) {
    const t = __lattice_env.leadTarget(x);
    if (!t) return Promise.resolve({ ok: false, reason: "This lead has no module to look it up in." });
    if (t.blocked) {
      window.LatticeUI?.toast?.("Can't look up " + String(x.value) + ": " + t.reason, true);
      return Promise.resolve({ ok: false, reason: t.reason, announced: true });
    }
    __lattice_env.setView("workbench");
    const pivot = window.LatticeUI?.pivotTo;
    if (typeof pivot !== "function") return Promise.resolve({ ok: false, reason: "The workbench is not ready." });
    return Promise.resolve(pivot(t.module, t.value, { run: true }));
  };

  const chip = (type) => '<span class="lx-type lx-ent-' + (TYPE_ENT[type] || "unknown") + '">' + esc(TYPE_LABEL[type] || type) + "</span>";

  __lattice_env.leadsView = function leadsView() {
    const m = __lattice_env.leadsModel();
    let filter = __lattice_env.leadsFilter || "all";
    if (filter !== "all" && !m.byType[filter]) filter = __lattice_env.leadsFilter = "all";
    const head = __lattice_env.header("Leads", "Identifiers your saved findings mention that you haven't looked up yet, ranked by how often they recur across subjects.");
    if (!m.runs.length) return head + __lattice_env.empty("No saved runs yet.", "Leads come from your saved History. Complete a few lookups with History saving on, and identifiers they mention appear here.");
    const total = m.all.length || 1, pct = Math.round((m.explored / total) * 100);
    const types = Object.keys(m.byType).sort((a, b) => m.byType[b] - m.byType[a]);
    // Each coloured segment of the frontier bar is a button that filters the
    // list to that type, so the numbers behind it can be opened.
    const seg = types.map((t) => '<button type="button" class="lx-seg lx-ent-' + (TYPE_ENT[t] || "unknown") + '" style="flex:' + m.byType[t] + '" data-lead-filter="' + t + '" title="' + esc(TYPE_LABEL[t] + ": " + m.byType[t] + " unexplored") + '" aria-label="' + esc("Show " + m.byType[t] + " " + TYPE_LABEL[t] + " lead" + (m.byType[t] === 1 ? "" : "s")) + '"></button>').join("");
    const matching = m.leads.filter((x) => filter === "all" || x.type === filter);
    const limit = Math.max(40, Number(__lattice_env.leadsLimit) || 40);
    const list = matching.slice(0, limit);
    const maxW = Math.max(1, ...m.leads.map((x) => x.weight));
    const rows = list.map((x, i) => {
      const t = __lattice_env.leadTarget(x) || { blocked: true, reason: "No module looks up this type." };
      const shown = x.type === "phone" && !t.blocked && t.value !== x.value ? '<small class="lx-norm">Looks up as <code>' + esc(t.value) + "</code></small>" : "";
      const assumed = t.assumed ? '<span class="lx-flag lx-assumed" title="Written without a country code. Lattice read it as a ' + esc(regionName(t.assumed)) + ' number; that is an assumption, not a finding.">Country assumed: ' + esc(t.assumed) + "</span>" : "";
      const runsLabel = x.runs.length + " run" + (x.runs.length === 1 ? "" : "s") + " · " + x.subjects.size + " subject" + (x.subjects.size === 1 ? "" : "s");
      return '<li class="lx-row' + (t.blocked ? " is-blocked" : "") + '" data-lead-type="' + esc(x.type) + '">' +
        '<div class="lx-strength" aria-hidden="true"><span style="--h:' + Math.max(12, Math.round((x.weight / maxW) * 100)) + '%"></span></div>' +
        '<div class="lx-main">' + chip(x.type) + '<b class="lx-value" title="' + esc(x.value) + '">' + esc(x.value) + "</b>" +
          (x.guess ? '<span class="lx-flag lx-guess" title="Generated by Lattice (variant, permutation, catalog candidate or guessed pivot). No provider reported it.">Guess</span>' : "") +
          assumed +
          (x.exposure ? '<span class="lx-flag">In exposure context</span>' : "") +
          '<small><button type="button" class="lx-count" data-lead-runs="' + i + '" aria-expanded="false" title="Show the saved runs that mention it">' + esc(runsLabel) + "</button> · last seen " + esc(day(x.last)) + "</small>" + shown +
          (t.blocked ? '<small class="lx-blocked-reason" data-lead-reason="' + i + '">Can\u2019t look up: ' + esc(t.reason) + "</small>" : "") + "</div>" +
        '<div class="lx-actions"><button type="button" class="lx-btn" data-lead-runs="' + i + '" aria-expanded="false">Where</button>' +
        (t.blocked ? '<button type="button" class="lx-btn lx-primary" data-lead-pivot="' + i + '" aria-disabled="true" title="' + esc(t.reason) + '">Look up</button>'
          : '<button type="button" class="lx-btn lx-primary" data-lead-pivot="' + i + '" title="' + esc("Run " + moduleLabel(t.module) + " for " + t.value) + '">Look up</button>') + "</div>" +
        '<div class="lx-where" data-lead-where="' + i + '" hidden>' + x.runs.slice(-6).reverse().map((r) =>
          '<button type="button" class="lx-run" data-select-run="' + esc(r.id) + '"><span>' + esc(moduleLabel(r.module)) + '</span>' + esc(String(r.query || "Lookup").slice(0, 60)) + '<small>' + esc(stamp(r.at)) + "</small></button>").join("") +
          (x.runs.length > 6 ? '<p class="lx-where-more">Showing the 6 most recent of ' + x.runs.length + " runs.</p>" : "") + "</div>" +
      "</li>";
    }).join("");
    const more = matching.length > list.length ? '<button type="button" class="lx-btn lx-more" data-lead-more>Show ' + Math.min(40, matching.length - list.length) + " more · " + list.length + " of " + matching.length + " shown</button>" : "";
    // Bridge subjects open the most recent saved run of that subject.
    const latestRun = (key) => m.runs.filter((r) => subjectKey(r) === key).sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))[0];
    const bridges = m.bridges.slice(0, 6).map((x) => {
      const subs = [...x.subjects].slice(0, 4).map((s) => { const i = s.indexOf("|"), mod = s.slice(0, i), q = s.slice(i + 1), r = latestRun(s); const inner = "<i>" + esc(moduleLabel(mod)) + '</i><span class="lx-sub-q" title="' + esc(q) + '">' + esc(q.slice(0, 80)) + "</span>"; return r ? '<button type="button" class="lx-sub" data-select-run="' + esc(r.id) + '" title="Open this saved run">' + inner + "</button>" : '<span class="lx-sub">' + inner + "</span>"; }).join('<span class="lx-link" aria-hidden="true"></span>') + (x.subjects.size > 4 ? '<span class="lx-sub lx-sub-more">+' + (x.subjects.size - 4) + " more</span>" : "");
      return '<li class="lx-bridge' + (x.guess ? " is-guess" : "") + '"><div>' + chip(x.type) + '<b title="' + esc(x.value) + '">' + esc(x.value) + "</b>" + (x.guess ? '<span class="lx-flag lx-guess" title="Generated by Lattice. No provider reported it.">Guess</span>' : "") + '</div><div class="lx-subs">' + subs + "</div></li>";
    }).join("");
    __lattice_env._leadRows = list;
    return head +
      '<section class="lx-hero insight-panel">' +
        '<button type="button" class="lx-stat" data-lead-jump="list" title="Show every unexplored lead"><strong>' + __lattice_env.fmt(m.leads.length) + '</strong><span>Unexplored leads</span></button>' +
        '<button type="button" class="lx-stat" data-lead-jump="bridges" title="Go to Bridges"><strong>' + __lattice_env.fmt(m.bridges.length) + '</strong><span>Bridges between subjects</span></button>' +
        '<div class="lx-stat lx-frontier"><div class="lx-frontier-top"><strong>' + pct + '%</strong><span>of mentioned identifiers explored</span></div>' +
          '<div class="lx-frontier-bar" role="group" aria-label="' + esc(m.explored + " explored of " + m.all.length + "; select a colour to filter by type") + '"><span class="lx-explored" style="flex:' + m.explored + '" title="' + esc(m.explored + " already looked up") + '"></span>' + seg + "</div></div>" +
      "</section>" +
      '<div class="lx-guess-bar"><label class="lx-guess-toggle"><input type="checkbox" data-lead-guesses' + (m.showGuesses ? " checked" : "") + '> Show generated guesses</label>' +
        '<small>' + (m.guessCount ? m.guessCount + " generated guess" + (m.guessCount === 1 ? "" : "es") + (m.showGuesses ? " shown with a Guess badge" : " hidden") : "No generated guesses in saved findings") + ' · variants, permutations, catalog candidates and guessed pivots that no provider reported</small></div>' +
      '<div class="lx-layout"><section class="insight-panel" id="lx-next"><div class="insight-panel-head"><h2>Next to look up</h2>' +
        '<div class="lx-filters" role="group" aria-label="Filter leads">' + ["all"].concat(types).map((t) => '<button type="button" data-lead-filter="' + t + '" aria-pressed="' + (filter === t) + '">' + (t === "all" ? "All " + m.leads.length : esc(TYPE_LABEL[t]) + " " + m.byType[t]) + "</button>").join("") + "</div></div>" +
        '<div class="insight-panel-body">' + (rows ? '<ol class="lx-list">' + rows + "</ol>" + more : '<p class="insight-footnote">Every identifier your saved findings mention has been looked up.</p>') +
        '<p class="insight-footnote">A lead is an identifier that appeared in saved findings. It is unverified and may belong to someone else. Phone lookups read the numbering-plan area and original carrier only, never a live location. Look up only identifiers you are authorised to research.</p></div></section>' +
      '<section class="insight-panel" id="lx-bridges"><div class="insight-panel-head"><h2>Bridges</h2><span>One identifier, several subjects</span></div><div class="insight-panel-body">' +
        (bridges ? '<ul class="lx-bridges">' + bridges + "</ul>" : '<p class="insight-footnote">No identifier appears under more than one subject yet.</p>') +
        '<p class="insight-footnote">A bridge means two subjects\u2019 findings mentioned the same value. It is not proof that they are related.</p></div></section></div>';
  };

  __lattice_env.bindLeads = function bindLeads() {
    const focusSection = (id) => { const el = __lattice_env.$("#" + id); if (!el) return; el.scrollIntoView({ block: "start" }); const h = el.querySelector("h2"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } };
    __lattice_env.$$("[data-lead-filter]").forEach((b) => b.addEventListener("click", () => {
      __lattice_env.leadsFilter = b.dataset.leadFilter; __lattice_env.leadsLimit = 40; __lattice_env.render();
      if (b.classList.contains("lx-seg")) focusSection("lx-next");
    }));
    __lattice_env.$$("[data-lead-jump]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.leadJump === "list") { __lattice_env.leadsFilter = "all"; __lattice_env.render(); focusSection("lx-next"); }
      else focusSection("lx-bridges");
    }));
    __lattice_env.$$("[data-lead-more]").forEach((b) => b.addEventListener("click", () => { __lattice_env.leadsLimit = (Math.max(40, Number(__lattice_env.leadsLimit) || 40)) + 40; __lattice_env.render(); }));
    __lattice_env.$$("[data-lead-guesses]").forEach((b) => b.addEventListener("change", () => { __lattice_env.leadsShowGuesses = b.checked === true; __lattice_env.render(); }));
    __lattice_env.$$("[data-lead-runs]").forEach((b) => b.addEventListener("click", () => {
      const i = b.dataset.leadRuns, box = __lattice_env.$('[data-lead-where="' + i + '"]');
      if (!box) return;
      box.hidden = !box.hidden;
      __lattice_env.$$('[data-lead-runs="' + i + '"]').forEach((x) => x.setAttribute("aria-expanded", String(!box.hidden)));
    }));
    __lattice_env.$$("[data-lead-pivot]").forEach((b) => b.addEventListener("click", () => {
      // A blocked lead's button stays focusable; pressing it says why.
      const x = (__lattice_env._leadRows || [])[Number(b.dataset.leadPivot)];
      __lattice_env.openLead(x).then((r) => { if (r && r.ok === false && r.reason && !r.announced) window.LatticeUI?.toast?.(r.reason, true); });
    }));
  };

  /* ------------------------------ Changes ------------------------------ */
  __lattice_env.changeSubjects = function changeSubjects() {
    const groups = new Map();
    (__lattice_env.runs || []).forEach((r) => {
      if (!r || !r.query || /…$/.test(String(r.query))) return;
      const k = subjectKey(r);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    return [...groups.entries()].filter(([, rs]) => rs.length >= 2)
      .map(([k, rs]) => ({ key: k, runs: rs.slice().sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0)) }))
      .sort((a, b) => (Number(b.runs[b.runs.length - 1].at) || 0) - (Number(a.runs[a.runs.length - 1].at) || 0));
  };

  __lattice_env.diffRuns = function diffRuns(a, b) {
    const ea = new Map(__lattice_env.runEntitiesWithProvenance(a).map((e) => [e.key, e])), eb = new Map(__lattice_env.runEntitiesWithProvenance(b).map((e) => [e.key, e]));
    const sa = __lattice_env.findingSources(a), sb = __lattice_env.findingSources(b);
    const cov = (r) => __lattice_env.riskCoverageCounts ? __lattice_env.riskCoverageCounts(r) : { data: Number(r.data) || 0, empty: Number(r.empty) || 0, failed: Number(r.unavailable) || 0, notRun: Number(r.notChecked) || 0 };
    const ca = cov(a), cb = cov(b);
    const exp = (r) => (Array.isArray(r?.findings?.exposure) ? r.findings.exposure.length : 0);
    return {
      appeared: [...eb.values()].filter((e) => !ea.has(e.key)),
      gone: [...ea.values()].filter((e) => !eb.has(e.key)),
      kept: [...eb.values()].filter((e) => ea.has(e.key)).length,
      newSources: [...sb].filter((s) => !sa.has(s)),
      quietSources: [...sa].filter((s) => !sb.has(s)),
      ca, cb,
      moreUnknown: cb.failed + cb.notRun > ca.failed + ca.notRun,
      scoreA: a.score?.scored ? Number(a.score.score) : null, scoreB: b.score?.scored ? Number(b.score.score) : null,
      findA: __lattice_env.findingCount(a), findB: __lattice_env.findingCount(b),
      expA: exp(a), expB: exp(b),
      detailsUnknown: a.findingDetailsSaved !== true || b.findingDetailsSaved !== true,
    };
  };

  const delta = (a, b, unit) => {
    if (a === null || b === null) return '<span class="cx-delta is-flat">Not scored</span>';
    const d = b - a;
    return '<span class="cx-delta ' + (d > 0 ? "is-up" : d < 0 ? "is-down" : "is-flat") + '">' + (d > 0 ? "+" : d < 0 ? "\u2212" : "") + Math.abs(d) + (unit || "") + "</span>";
  };

  __lattice_env.changesView = function changesView() {
    const head = __lattice_env.header("Changes", "What moved between two saved runs of the same subject: new identifiers, ones that went quiet, and sources that started or stopped reporting.");
    const subjects = __lattice_env.changeSubjects();
    if (!subjects.length) return head + __lattice_env.empty("Nothing to compare yet.", "Run the same lookup twice, on different days if you can, with History saving on. Changes compares the saved runs.");
    let sel = subjects.find((s) => s.key === __lattice_env.changeSubject) || subjects[0];
    __lattice_env.changeSubject = sel.key;
    const rs = sel.runs;
    let ia = rs.findIndex((r) => String(r.id) === String(__lattice_env.changeFrom)), ib = rs.findIndex((r) => String(r.id) === String(__lattice_env.changeTo));
    if (ib < 0) ib = rs.length - 1;
    if (ia < 0 || ia >= ib) ia = Math.max(0, ib - 1);
    const a = rs[ia], b = rs[ib], d = __lattice_env.diffRuns(a, b);
    const t0 = Number(rs[0].at) || 0, t1 = Number(rs[rs.length - 1].at) || t0 + 1, span = Math.max(1, t1 - t0);
    const dots = rs.map((r, i) => {
      const x = rs.length === 1 ? 50 : 4 + (((Number(r.at) || t0) - t0) / span) * 92;
      const role = i === ia ? " is-from" : i === ib ? " is-to" : "";
      return '<button type="button" class="cx-dot' + role + '" style="left:' + x.toFixed(2) + '%" data-change-pick="' + esc(r.id) + '" title="' + esc(stamp(r.at)) + '" aria-label="Run ' + (i + 1) + ", " + esc(stamp(r.at)) + (role ? (i === ia ? ", compared from" : ", compared to") : "") + '"></button>';
    }).join("");
    const list = subjects.slice(0, 30).map((s) => {
      const last = s.runs[s.runs.length - 1], prev = s.runs[s.runs.length - 2], dd = __lattice_env.diffRuns(prev, last);
      const [mod, q] = s.key.split("|");
      return '<button type="button" class="cx-subject" data-change-subject="' + esc(s.key) + '" aria-pressed="' + (s.key === sel.key) + '"><span class="cx-subj-mod">' + esc(moduleLabel(mod)) + '</span><b>' + esc(last.query || q) + '</b><small>' + s.runs.length + " runs · " + esc(day(last.at)) + "</small>" +
        '<span class="cx-badge">' + (dd.appeared.length ? '<i class="is-up">+' + dd.appeared.length + "</i>" : "") + (dd.gone.length ? '<i class="is-down">\u2212' + dd.gone.length + "</i>" : "") + (!dd.appeared.length && !dd.gone.length ? '<i>No change</i>' : "") + "</span></button>";
    }).join("");
    // "Not seen again" domains and URLs link to their Internet Archive
    // captures (shared/wayback.js; a plain link, nothing is fetched).
    const archiveOf = (e) => { const WB = window.LatticeWayback; if (!WB || !e) return null; return e.type === "url" ? WB.calendarUrl(e.value) : e.type === "domain" && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(e.value || "")) ? WB.calendarUrl("https://" + e.value + "/") : null; };
    const ents = (arr, cls, empty) => arr.length ? '<ul class="cx-ents">' + arr.slice(0, 24).map((e) => '<li class="' + cls + '">' + chip(e.type) + '<span title="' + esc(e.value) + '">' + esc(e.value) + "</span>" + (e.guess ? '<span class="lx-flag lx-guess" title="Generated by Lattice. No provider reported it.">Guess</span>' : "") + (cls === "is-down" && archiveOf(e) ? '<a class="cx-archive" href="' + esc(archiveOf(e)) + '" target="_blank" rel="noopener noreferrer" title="Captures of this page at the Internet Archive (history, not a live account)">Archive</a>' : "") + "</li>").join("") + (arr.length > 24 ? '<li class="cx-more">and ' + (arr.length - 24) + " more</li>" : "") + "</ul>" : '<p class="cx-none">' + empty + "</p>";
    const srcs = (arr, sign) => arr.map((s) => '<span class="cx-src ' + (sign > 0 ? "is-up" : "is-down") + '">' + (sign > 0 ? "+ " : "\u2212 ") + esc(s) + "</span>").join("");
    const covRow = (label, x, y, key) => '<div class="cx-cov"><span>' + label + "</span><b>" + x[key] + " \u2192 " + y[key] + "</b></div>";
    return head +
      '<div class="cx-layout"><aside class="insight-panel cx-subjects"><div class="insight-panel-head"><h2>Subjects</h2><span>' + subjects.length + " with 2+ runs</span></div><div class=\"cx-subject-list\">" + list + "</div></aside>" +
      '<div class="cx-main">' +
        '<section class="insight-panel cx-hero"><div class="cx-hero-head"><div><span class="cx-subj-mod">' + esc(moduleLabel(b.module)) + "</span><h2>" + esc(b.query) + '</h2></div><div class="cx-range"><span>' + esc(stamp(a.at)) + '</span><span class="cx-arrow" aria-hidden="true">\u2192</span><span>' + esc(stamp(b.at)) + "</span></div></div>" +
          '<div class="cx-timeline"><div class="cx-track"></div><div class="cx-span" style="left:' + (rs.length === 1 ? 50 : 4 + (((Number(a.at) || t0) - t0) / span) * 92).toFixed(2) + "%;right:" + (100 - (rs.length === 1 ? 50 : 4 + (((Number(b.at) || t0) - t0) / span) * 92)).toFixed(2) + '%"></div>' + dots + '</div><p class="cx-hint">Select a dot to compare against that run. The newer run stays on the right.</p>' +
          '<div class="cx-metrics">' +
            '<div><span>Identifiers</span><strong>' + d.appeared.length + ' new</strong><small>' + d.gone.length + " not seen again · " + d.kept + " unchanged</small></div>" +
            '<div><span>Risk score</span><strong>' + (d.scoreB === null ? "\u2014" : d.scoreB) + " " + delta(d.scoreA, d.scoreB) + '</strong><small>Was ' + (d.scoreA === null ? "not scored" : d.scoreA) + "</small></div>" +
            '<div><span>Findings</span><strong>' + d.findB + " " + delta(d.findA, d.findB) + '</strong><small>' + d.expB + " exposure context" + (d.expB === d.expA ? "" : ", was " + d.expA) + "</small></div>" +
            '<div><span>Checks answered</span><strong>' + d.cb.data + " " + delta(d.ca.data, d.cb.data) + '</strong><small>' + (d.cb.failed + d.cb.notRun) + " unknown, was " + (d.ca.failed + d.ca.notRun) + "</small></div>" +
          "</div></section>" +
        (d.moreUnknown ? '<p class="cx-warn">The newer run had more unavailable or skipped checks. Some identifiers marked "not seen again" may simply be unknown this time.</p>' : "") +
        '<div class="cx-grid"><section class="insight-panel"><div class="insight-panel-head"><h2>New in the newer run</h2><span>' + d.appeared.length + "</span></div><div class=\"insight-panel-body\">" + ents(d.appeared, "is-up", "No new identifiers.") + "</div></section>" +
        '<section class="insight-panel"><div class="insight-panel-head"><h2>Not seen again</h2><span>' + d.gone.length + "</span></div><div class=\"insight-panel-body\">" + ents(d.gone, "is-down", "Everything from the earlier run is still there.") + "</div></section></div>" +
        '<section class="insight-panel"><div class="insight-panel-head"><h2>Sources</h2><span>Reporting findings</span></div><div class="insight-panel-body">' +
          ((d.newSources.length || d.quietSources.length) ? '<div class="cx-srcs">' + srcs(d.newSources, 1) + srcs(d.quietSources, -1) + "</div>" : '<p class="cx-none">The same sources reported findings both times.</p>') +
          '<div class="cx-covs">' + covRow("Data", d.ca, d.cb, "data") + covRow("Empty", d.ca, d.cb, "empty") + covRow("Unavailable", d.ca, d.cb, "failed") + covRow("Not run", d.ca, d.cb, "notRun") + "</div>" +
          '<p class="insight-footnote">Built from saved summaries. ' + (d.detailsUnknown ? "Finding details were not saved for at least one of these runs, so identifier changes may be incomplete. " : "") + "A change shows what the sources returned, not what changed in the world. Unavailable checks stay unknown.</p></div></section>" +
      "</div></div>";
  };

  __lattice_env.bindChanges = function bindChanges() {
    __lattice_env.$$("[data-change-subject]").forEach((b) => b.addEventListener("click", () => {
      __lattice_env.changeSubject = b.dataset.changeSubject; __lattice_env.changeFrom = null; __lattice_env.changeTo = null; __lattice_env.render();
    }));
    __lattice_env.$$("[data-change-pick]").forEach((b) => b.addEventListener("click", () => {
      const s = __lattice_env.changeSubjects().find((x) => x.key === __lattice_env.changeSubject);
      if (!s) return;
      const ids = s.runs.map((r) => String(r.id)), i = ids.indexOf(b.dataset.changePick);
      const curTo = ids.indexOf(String(__lattice_env.changeTo)), to = curTo < 0 ? ids.length - 1 : curTo;
      if (i === to) return;
      if (i > to) { __lattice_env.changeFrom = ids[to]; __lattice_env.changeTo = ids[i]; }
      else { __lattice_env.changeFrom = ids[i]; __lattice_env.changeTo = ids[to]; }
      __lattice_env.render();
    }));
  };

    return function initializeSection() {};
  });
})(window.__LatticeFrontend);
