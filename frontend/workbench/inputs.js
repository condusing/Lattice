// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  __lattice_env.deepSeedList = function deepSeedList() {
    const text = __lattice_env.$("target-area")?.value || "";
    const ents = window.LatticeEngine?.extractEntities?.(window.LatticeIdentifiers?.refangText ? window.LatticeIdentifiers.refangText(text).text : text) || {};
    const out = [];
    const seen = new Set();
    const push = (kind, v) => {
      if (!v || seen.has(kind + v.toLowerCase())) return;
      seen.add(kind + v.toLowerCase());
      out.push({ kind, value: String(v) });
    };
    const isFreemail = window.LatticeEngine?.isFreemailDomain || (() => false);
    for (const v of ents.emails || []) push("email", v);
    for (const v of ents.handles || []) push("handle", v);
    for (const v of ents.phones || []) push("phone", v);
    for (const v of ents.domains || []) if (!isFreemail(v)) push("domain", v);
    // URL hosts become removable domain chips, matching what the engine seeds
    // (only the host is investigated; the full URL never becomes a node).
    // Freemail provider hosts and the leading www. are filtered exactly as the
    // engine filters them, so the chips show what can actually be checked.
    for (const u of ents.urls || []) {
      try {
        const host = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u + "/").hostname.toLowerCase().replace(/^www\./, "");
        if (host && !isFreemail(host)) push("domain", host);
      } catch (_) {}
    }
    for (const v of [...(ents.ipv4 || []), ...(ents.ipv6 || [])]) push("ip", v);
    for (const v of (window.LatticeIdentifiers?.cryptoEntityKeys || ["bitcoin", "ethereum", "litecoin", "dogecoin"]).flatMap((k) => ents[k] || [])) push("crypto", v);
    for (const v of [...(ents.md5 || []), ...(ents.sha1 || []), ...(ents.sha256 || [])]) push("hash", v);
    // Person-mode seeds: whole lines that classify as names or addresses.
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (t.length < 4 || t.length > 160) continue;
      const k = window.LatticeEngine?.deepClassify?.(t);
      if (k === "name" || k === "address") push(k, t);
    }
    if (!out.length) {
      const kind = window.LatticeEngine?.deepClassify?.(text.trim());
      if (kind) push(kind, text.trim());
    }
    return out.slice(0, 40);
  };

  __lattice_env.renderDeepSeeds = function renderDeepSeeds() {
    const box = __lattice_env.$("deep-seeds");
    if (!box) return;
    box.replaceChildren();
    const seeds = __lattice_env.deepSeedList();
    __lattice_env.$("deep-seeds-note").textContent = !seeds.length
      ? "Nothing recognized yet — paste an email, username, phone, domain, IP or crypto address."
      : seeds.length === 1
        ? "1 starting point extracted on this device · remove it to cancel"
        : seeds.length + " starting points extracted on this device · remove any you do not want to send";
    for (const s of seeds) {
      const meta = __lattice_env.DEEP_SEED_META[s.kind] || ["·", s.kind, "infra"];
      const chip = __lattice_env.node("span", "deep-seed-chip g-" + meta[2] + (__lattice_env.deepExcluded.has(s.value.toLowerCase()) ? " off" : ""));
      const rm = __lattice_env.node("button", "deep-seed-x");
      rm.type = "button";
      rm.textContent = __lattice_env.deepExcluded.has(s.value.toLowerCase()) ? "＋" : "×";
      rm.setAttribute("aria-label", __lattice_env.deepExcluded.has(s.value.toLowerCase()) ? "Include " + s.value : "Exclude " + s.value);
      rm.onclick = () => {
        const key = s.value.toLowerCase();
        if (__lattice_env.deepExcluded.has(key)) __lattice_env.deepExcluded.delete(key);
        else __lattice_env.deepExcluded.add(key);
        __lattice_env.renderDeepSeeds();
      };
      chip.append(__lattice_env.node("i", null, meta[0]), __lattice_env.node("b", null, s.value.length > 34 ? s.value.slice(0, 33) + "…" : s.value), __lattice_env.node("small", null, meta[1]), rm);
      box.append(chip);
    }
  };

  __lattice_env.countryFlag = function countryFlag(code) {
    return String(code || "")
      .toUpperCase()
      .replace(/[A-Z]/g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
  };

  __lattice_env.countryName = function countryName(code) {
    try {
      return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
    } catch (_) {
      return code;
    }
  };

  __lattice_env.populatePhoneCountries = function populatePhoneCountries() {
    const select = __lattice_env.$("phone-country");
    if (!select || !window.libphonenumber?.getCountries) return;
    const countries = window.libphonenumber
      .getCountries()
      .map((country) => {
        let dial = "";
        try {
          dial = window.libphonenumber.getCountryCallingCode(country);
        } catch (_) {}
        return { country, dial, name: __lattice_env.countryName(country) };
      })
      .filter((x) => x.dial)
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const item of countries) {
      const option = document.createElement("option");
      option.value = item.country;
      option.dataset.dial = item.dial;
      // Plain text labels: flag emoji do not render on every system (Windows
      // shows letter pairs, minimal Linux shows boxes).
      option.textContent = item.name + " (+" + item.dial + ")";
      select.append(option);
    }
    const auto = select.querySelector('option[value="auto"]');
    if (auto) auto.textContent = "Detect country from the number";
    __lattice_env.initPhoneField();
  };

  /* ---------- Phone field: country selector, as-you-type, inline check ---------- */
  // One field: a compact country button (ISO code and dial code) over a
  // native select, the number input, and one inline line that says whether
  // the number reads as valid. Nothing here starts a lookup.
  __lattice_env.initPhoneField = function initPhoneField() {
    const control = __lattice_env.$("phone-country-control"), select = __lattice_env.$("phone-country"), input = __lattice_env.$("target-input");
    if (!control || !select || !input || control.dataset.phoneField) return;
    control.dataset.phoneField = "ready";
    control.replaceChildren();
    const face = __lattice_env.node("span", "pc-face");
    face.setAttribute("aria-hidden", "true");
    const code = __lattice_env.node("b", "pc-code", "Auto"), dial = __lattice_env.node("i", "pc-dial", "");
    face.append(code, dial);
    control.append(face, select);
    const row = __lattice_env.$("text-row");
    let hint = __lattice_env.$("phone-hint");
    if (!hint) {
      hint = __lattice_env.node("p", "phone-hint");
      hint.id = "phone-hint";
      hint.setAttribute("aria-live", "polite");
      hint.hidden = true;
      row?.after(hint);
    }
    let timer = 0, settled = false;
    const lib = () => window.libphonenumber;
    const picked = () => (select.value && select.value !== "auto" ? select.value : undefined);
    const countryName = (c) => (c ? __lattice_env.countryName(c) : "");
    function paintCountry() {
      const v = select.value || "auto", opt = select.selectedOptions?.[0];
      code.textContent = v === "auto" ? "Auto" : v;
      dial.textContent = v === "auto" ? "" : "+" + (opt?.dataset.dial || "");
      control.title = v === "auto" ? "Country: detected from the number" : "Country: " + (opt?.textContent || v);
    }
    function setHint(state, text) {
      hint.className = "phone-hint" + (state ? " is-" + state : "");
      hint.dataset.state = state || "neutral";
      hint.textContent = text;
    }
    function check(final, keepCountry) {
      const raw = input.value.trim(), bridge = window.LatticePhoneInput;
      if (!raw) { setHint("", "Include + and the country code, or choose the country first. Separate several numbers with commas."); return; }
      if (!bridge) { setHint("", ""); return; }
      let r;
      try { r = bridge.parse(raw, picked()); } catch (_) { r = { items: [], rejected: [{ reason: "Could not read a phone number." }] }; }
      const items = r.items || [], valid = items.filter((x) => x.valid !== false);
      // A typed or pasted +country code picks the country, unless the user
      // has just chosen one; then a mismatch is pointed out instead.
      if (keepCountry && /^\s*(?:\+|00)/.test(raw) && items[0]?.country && picked() && picked() !== items[0].country) { setHint("warn", "This number has the +" + (lib()?.getCountryCallingCode?.(items[0].country) || "") + " code of " + countryName(items[0].country) + "; the international code wins over the chosen country."); return; }
      if (!keepCountry && /^\s*(?:\+|00)/.test(raw) && items[0]?.country && select.value !== items[0].country && [...select.options].some((o) => o.value === items[0].country)) { select.value = items[0].country; paintCountry(); }
      if (items.length > 1) {
        setHint(valid.length === items.length ? "valid" : "warn", valid.length + " of " + items.length + " numbers read as valid" + (r.rejected?.length ? "; " + r.rejected.length + " could not be read" : "") + ".");
      } else if (items.length === 1) {
        const it = items[0], where = countryName(it.country);
        if (it.valid === false) setHint(final ? "invalid" : "", final ? "Not a valid number" + (where ? " for " + where : "") + ". Check the digits or the country." : "Keep typing…");
        else setHint("valid", "Valid" + (where ? " " + where : "") + " number" + (it.ext ? " · extension " + it.ext : "") + (it.vanity ? " · letters read as " + it.vanityDigits : "") + ".");
      } else setHint(final ? "invalid" : "", final ? (r.rejected?.[0]?.reason || "Could not read a phone number.") : "Keep typing…");
    }
    function formatAsYouType(ev) {
      const raw = input.value, AYT = lib()?.AsYouType;
      if (!AYT || ev?.inputType?.startsWith("delete")) return;
      if (!/^[\d\s()+.\-]{1,24}$/.test(raw) || (raw.match(/\+/g) || []).length > 1) return;
      if (input.selectionStart !== raw.length) return;
      try {
        const out = new AYT(raw.trim().startsWith("+") ? undefined : picked()).input(raw.trim());
        if (out && out !== raw) { input.value = out; input.setSelectionRange(out.length, out.length); }
      } catch (_) {}
    }
    input.addEventListener("input", (ev) => {
      if (__lattice_env.selected !== "phone") return;
      formatAsYouType(ev);
      settled = false;
      clearTimeout(timer);
      timer = setTimeout(() => check(false), 120);
    });
    input.addEventListener("paste", () => {
      if (__lattice_env.selected !== "phone") return;
      setTimeout(() => {
        // A single pasted number is rewritten in its international format.
        try {
          const r = window.LatticePhoneInput?.parse(input.value, picked());
          if (r && r.items.length === 1 && r.items[0].valid !== false && !r.items[0].ext && !r.items[0].vanity) {
            const p = lib()?.parsePhoneNumberFromString(r.items[0].e164);
            if (p) input.value = p.formatInternational();
          }
        } catch (_) {}
        check(true);
      }, 0);
    });
    input.addEventListener("blur", () => { if (__lattice_env.selected === "phone" && input.value.trim()) { clearTimeout(timer); settled = true; check(true); } });
    select.addEventListener("change", () => { paintCountry(); if (__lattice_env.selected === "phone") check(settled || !!input.value.trim(), true); input.focus({ preventScroll: true }); });
    __lattice_env.phoneFieldRefresh = function phoneFieldRefresh(reset) {
      const on = __lattice_env.selected === "phone";
      hint.hidden = !on;
      if (on) input.setAttribute("aria-describedby", "phone-hint"); else if (input.getAttribute("aria-describedby") === "phone-hint") input.removeAttribute("aria-describedby");
      paintCountry();
      if (on) check(!reset && !!input.value.trim());
    };
    __lattice_env.phoneFieldRefresh(true);
  };

  __lattice_env.phoneLocaleRegion = function phoneLocaleRegion() {
    try {
      return new Intl.Locale(navigator.language).region?.toUpperCase() || "";
    } catch (_) {
      return "";
    }
  };

  __lattice_env.syncPhoneCountryFromInput = function syncPhoneCountryFromInput() {
    const raw = __lattice_env.$("target-input").value.trim();
    if (!raw.startsWith("+")) return;
    try {
      const parsed = window.libphonenumber?.parsePhoneNumberFromString(
        raw.replace(/[^\d+]/g, ""),
      );
      if (parsed?.country) __lattice_env.$("phone-country").value = parsed.country;
    } catch (_) {}
  };

  __lattice_env.phoneValueForLookup = function phoneValueForLookup() {
    const raw = __lattice_env.$("target-input").value.trim();
    if (!raw) return "";
    const bridge = window.LatticePhoneInput;
    if (bridge) {
      try {
        const picked = __lattice_env.$("phone-country")?.value;
        const pickedRegion = picked && picked !== "auto" ? picked : undefined;
        const value = bridge.forLookup(raw, pickedRegion);
        const inferred = value && (!pickedRegion || /^\s*(?:\+|00)/.test(raw)) ? bridge.inferCountry(raw, pickedRegion) : null;
        const select = __lattice_env.$("phone-country");
        if (inferred && select && [...select.options].some((o) => o.value === inferred)) select.value = inferred;
        return value;
      } catch (_) { return ""; }
    }
    try {
      const selectedRegion = __lattice_env.$("phone-country")?.value;
      const region = selectedRegion && selectedRegion !== "auto" ? selectedRegion : undefined;
      if (!raw.startsWith("+") && !region) return "";
      const parsed = window.libphonenumber?.parsePhoneNumberFromString(raw, { defaultCountry: region, extract: false });
      if (!parsed || parsed.ext || !parsed.isValid()) return "";
      if (raw.startsWith("+")) __lattice_env.syncPhoneCountryFromInput();
      return parsed.number;
    } catch (_) { return ""; }
  };

  __lattice_env.svg = function svg(id) {
    const wrap = __lattice_env.node("span", "tile-icon");
    wrap.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 24 24">' + __lattice_env.icons[id] + "</svg>";
    return wrap;
  };

  __lattice_env.group = function group(s) { return window.LatticeSourceGroup(s); };
    return function initializeSection() {

  // Deep mode: extract seeds locally as the user types, so they can see and
  // remove anything they do not want to send before any request happens.
  __lattice_env.DEEP_SEED_META = {
    email: ["✉", "email", "contact"], handle: ["@", "handle", "handle"],
    phone: ["+", "phone", "contact"], domain: ["◎", "domain", "infra"],
    ip: ["⌗", "IP", "infra"], crypto: ["₿", "crypto", "infra"],
    name: ["◍", "name", "contact"], address: ["⌂", "address", "contact"],
    hash: ["#", "hash (recorded, not looked up)", "infra"], ens: ["Ξ", "ENS name", "handle"],
  };

  if (__lattice_env.$("target-area")) {
    let deepSeedTimer = null;
    __lattice_env.$("target-area").addEventListener("input", () => {
      if (__lattice_env.$("target-area-count"))
        __lattice_env.$("target-area-count").textContent =
          __lattice_env.$("target-area").value.length + " / 200000 characters";
      if (__lattice_env.selected !== "deep") return;
      clearTimeout(deepSeedTimer);
      deepSeedTimer = setTimeout(__lattice_env.renderDeepSeeds, 250);
    });
  }
    };
  });
})(window.__LatticeFrontend);
