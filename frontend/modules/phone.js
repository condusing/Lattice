// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.ftcPhoneCheck = async function ftcPhoneCheck(ctx, q) {
    const rec = {
      name: "FTC public unwanted-call reports — latest daily file",
      endpoint:
        "https://www.ftc.gov/policy-notices/open-government/data-sets/do-not-call-data",
      requestedAt: __lattice_env.stamp(),
      status: "pending",
      data: null,
    };
    ctx.sources.push(rec);
    if (ctx.options.localOnly) {
      rec.status = "not_checked";
      rec.message = "Skipped in Local-only mode; no outbound request was made.";
      rec.completedAt = __lattice_env.stamp();
      return;
    }
    if (!/^\+1[2-9]\d{9}$/.test(q)) {
      rec.status = "not_applicable";
      rec.message =
        "The FTC daily-file check supports +1 numbers with 10 national digits.";
      return;
    }
    if (!__lattice_env.isLocalPage || !window.OSINTv6.corsConfig.enabled) {
      rec.status = "not_configured";
      rec.message =
        "Start the local server to check the latest FTC daily file.";
      return;
    }
    const ctrl = new AbortController(),
      timer = setTimeout(() => ctrl.abort(), 28000),
      cancel = () => ctrl.abort();
    ctx.signal?.addEventListener("abort", cancel, { once: true });
    try {
      if (ctx.signal?.aborted)
        throw new DOMException("Cancelled", "AbortError");
      const r = await fetch("/ftc-check", {
        method: "POST",
        credentials: "same-origin",
        signal: ctrl.signal,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ number: q }),
      });
      rec.httpStatus = r.status;
      const d = await r.json();
      if (!r.ok) {
        rec.status = r.status === 429 ? "rate_limited" : "unavailable";
        rec.message = d.error || "FTC source unavailable. The local server could not retrieve or parse the current daily file; this may be an FTC endpoint change, a network failure, or provider blocking. This is not a negative result.";
        return;
      }
      if (!d || typeof d.matchCount !== "number" || !d.fetchedAt)
        throw Error("FTC returned an unverifiable dataset response");
      rec.status = "ok";
      rec.data = __lattice_env.scrub(d);
    } catch (e) {
      rec.status = ctx.signal?.aborted ? "cancelled" : "unavailable";
      rec.message =
        e.name === "AbortError"
          ? "FTC check timed out or was cancelled."
          : e.message;
    } finally {
      clearTimeout(timer);
      ctx.signal?.removeEventListener("abort", cancel);
      rec.completedAt = __lattice_env.stamp();
    }
  };

  // Correct only known provider spelling quirks; do not infer a location or region.
  __lattice_env.formatNumVerifyLocation = function formatNumVerifyLocation(value) {
    if (typeof value !== "string") return value ?? null;
    const cleaned = value.trim().replace(/\s+/g, " ");
    if (!cleaned) return null;
    return NUMVERIFY_JOINED_CITIES[cleaned.toLowerCase()] || cleaned;
  };
  // NumVerify sometimes returns multi-word US city names run together ("Lasvegas").
  const NUMVERIFY_JOINED_CITIES = {
    lasvegas: "Las Vegas", losangeles: "Los Angeles", newyork: "New York", sanfrancisco: "San Francisco",
    sandiego: "San Diego", sanjose: "San Jose", sanantonio: "San Antonio", saltlakecity: "Salt Lake City",
    stlouis: "St. Louis", neworleans: "New Orleans", oklahomacity: "Oklahoma City"
  };

  // one vocabulary for the line type every provider reports in its own words.
  __lattice_env.normalizePhoneLineType = function normalizePhoneLineType(value) {
    if (value === null || value === undefined) return null;
    const v = String(value).trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!v || ["unknown", "null", "undefined", "n/a", "none"].includes(v)) return null;
    if (/^(mobile|cellular|cell|wireless|mobile_phone|cell_phone)$/.test(v)) return "mobile";
    if (/^(landline|land_line|fixed_line|fixedline|fixed|line|wireline)$/.test(v)) return "landline";
    if (/^(voip|fixedvoip|fixed_voip|nonfixedvoip|non_fixed_voip|virtual|voip_fixed|voip_non_fixed)$/.test(v)) return "voip";
    if (/^(toll_free|tollfree|freephone)$/.test(v)) return "toll_free";
    if (/^(premium_rate|premium|premiumrate)$/.test(v)) return "premium_rate";
    if (/^(fixed_line_or_mobile|fixed_or_mobile|landline_or_mobile)$/.test(v)) return "landline_or_mobile";
    if (/^(shared_cost|uan|pager|personal_number|voicemail|special_services|satellite|paging)$/.test(v)) return v;
    return v.replace(/[^a-z0-9_]/g, "").slice(0, 40) || null;
  };

  // Merge one field across providers: equal values (case-insensitive) agree;
  // differing values are kept side by side, never merged.
  function profileField(reports, unknownReason) {
    const list = reports.filter((r) => r.value !== null && r.value !== undefined && String(r.value).trim() !== "");
    if (!list.length) return { value: "unknown", reason: unknownReason, reportedBy: [] };
    const distinct = [...new Map(list.map((r) => [String(r.value).trim().toLowerCase(), r])).values()];
    return {
      value: distinct.length === 1 ? distinct[0].value : distinct.map((r) => r.value + " (" + r.source + ")").join(" / "),
      conflict: distinct.length > 1,
      reportedBy: list.map((r) => ({ source: r.source, value: r.value, ...(r.raw !== undefined && r.raw !== r.value ? { asReported: r.raw } : {}) })),
    };
  }

  __lattice_env.buildNumberProfile = function buildNumberProfile(ctx, q, geo, libType) {
    const names = {
      abstract: "Abstract phone validation",
      numverify: "NumVerify / APILayer number verification",
      numlookup: "Numlookup API number validation",
      veriphone: "Veriphone validation (static)",
    };
    const src = (n) => ctx.sources.find((s) => s.name === n);
    const rows = [];
    for (const n of Object.values(names)) {
      const s = src(n);
      if (s && s.status === "ok" && s.data && typeof s.data === "object") rows.push([n, s.data]);
    }
    const checked = Object.values(names).filter((n) => {
      const s = src(n);
      return s && !["not_configured", "not_checked"].includes(s.status);
    }).length;
    const reason = ctx.options.localOnly
      ? "Not checked: Local-only mode makes no provider requests."
      : !checked
        ? "Not checked: no keyed phone provider ran (keys not configured or keyed checks not selected)."
        : "No checked provider returned this field.";
    const pick = (d, ...keys) => {
      for (const k of keys) {
        const v = k.split(".").reduce((o, x) => (o && typeof o === "object" ? o[x] : undefined), d);
        if (v !== undefined && v !== null && String(v).trim() !== "") return v;
      }
      return null;
    };
    const lineReports = [], carrierReports = [], locReports = [], portReports = [], validReports = [];
    for (const [name, d] of rows) {
      const rawType = pick(d, "lineType", "line_type", "phone_type", "type");
      lineReports.push({ source: name, value: __lattice_env.normalizePhoneLineType(rawType), raw: rawType });
      carrierReports.push({ source: name, value: pick(d, "carrier", "carrier_name", "network") });
      const loc = [pick(d, "location", "city"), pick(d, "region", "phone_region", "state")].filter(Boolean);
      locReports.push({ source: name, value: loc.length ? [...new Set(loc.map(String))].join(", ") : null });
      const ported = pick(d, "ported", "is_ported", "number_ported", "portability.ported");
      portReports.push({ source: name, value: typeof ported === "boolean" ? (ported ? "ported" : "not ported") : ported });
      if (typeof d.valid === "boolean") validReports.push({ source: name, value: d.valid ? "valid" : "invalid" });
    }
    const offlineType = __lattice_env.normalizePhoneLineType(libType);
    const fields = {
      lineType: profileField(lineReports, reason),
      carrier: profileField(carrierReports, reason),
      providerLocation: profileField(locReports, reason),
      ported: profileField(portReports, ctx.options.localOnly ? reason : "Not reported by the configured providers (none of them returns portability)."),
      providerValidity: profileField(validReports, reason),
    };
    const by = (f) => (f.reportedBy.length ? [...new Set(f.reportedBy.map((r) => r.source))].join(", ") : null);
    const evidence = [];
    for (const [field, f] of Object.entries(fields))
      for (const r of f.reportedBy) evidence.push({ field, source: r.source, value: r.value, ...(r.asReported !== undefined ? { asReported: r.asReported } : {}) });
    const conflicts = Object.entries(fields).filter(([, f]) => f.conflict).map(([k]) => k);
    return {
      number: q,
      numberingPlanLocation: geo.description || "unknown",
      lineType: fields.lineType.value,
      lineTypeReportedBy: by(fields.lineType),
      offlineLineType: offlineType
        ? offlineType + " (libphonenumber range type" + (offlineType === "landline_or_mobile" ? "; this plan does not separate mobile from fixed ranges" : "") + ")"
        : "unknown",
      carrier: fields.carrier.value,
      carrierReportedBy: by(fields.carrier),
      carrierNote: "Carrier may be the original range holder, not the current service provider; numbers can be ported.",
      providerLocation: fields.providerLocation.value,
      providerLocationReportedBy: by(fields.providerLocation),
      ported: fields.ported.value,
      ...(fields.ported.value === "unknown" && fields.ported.reason !== reason ? { portedNote: fields.ported.reason } : {}),
      providerValidity: fields.providerValidity.value,
      ...(conflicts.length ? { conflictingFields: conflicts } : {}),
      unknownMeans: reason,
      providersChecked: checked,
      providersWithData: rows.length,
      evidence,
      note: "Normalized from provider responses; values that differ between providers are shown side by side with their source. Unknown is not negative.",
    };
  };

  // Entity-graph links for this run (read by LatticeGraph.fromRun when the
  // shared graph patch is applied). `from: null` means the run's root entity.
  function phoneGraphLinks(q, geo, profile, extra) {
    const links = [];
    if (geo.description)
      links.push({ from: null, to: { type: "location", value: geo.description, props: { precision: geo.precision, basis: "numbering-plan allocation area" } }, label: "numbering-plan area", kind: "observed", source: geo.source || "libphonenumber-js" });
    for (const r of profile.evidence.filter((x) => x.field === "carrier"))
      links.push({ from: null, to: { type: "organization", value: String(r.value), props: { role: "carrier (provider-reported)" } }, label: "carrier", kind: "provider", source: r.source });
    for (const r of profile.evidence.filter((x) => x.field === "providerLocation"))
      links.push({ from: null, to: { type: "location", value: String(r.value), props: { basis: "provider numbering-plan field" } }, label: "provider-reported numbering location", kind: "provider", source: r.source });
    for (const x of extra)
      links.push({ from: null, to: { type: "phone", value: x.number }, label: "pasted with", kind: "candidate", source: "input" });
    return links.slice(0, 60);
  }

  __lattice_env.phone = async function phone(ctx) {
    const raw = __lattice_env.requireText(
      typeof ctx.query === "object" && ctx.query ? ctx.query.full : ctx.query,
    );
    const pickedRegion =
      (typeof ctx.query === "object" && ctx.query && ctx.query.region) || ctx.options.phoneRegion || null;
    const parsed = __lattice_env.parsePhoneInput(raw, { region: pickedRegion });
    const primary = parsed.items[0];
    if (!primary)
      throw Error(
        "Use an international-format number: + followed by 7–15 digits, or choose the country for a national number.",
      );
    let q = primary.e164;
    if (!/^\+[1-9]\d{6,14}$/.test(q))
      throw Error(
        "Use an international-format number: + followed by 7–15 digits.",
      );
    ctx.query = q;
    const lib = window.libphonenumber,
      p = lib?.parsePhoneNumberFromString(q);
    const nanp = /^\+1\d{10}$/.test(q),
      areaCode = nanp ? q.slice(2, 5) : null,
      area = areaCode ? __lattice_env.areaCodeInfo(areaCode) : null;
    const geo = __lattice_env.phoneGeography(q);
    const libType = p ? p.getType() || null : null;
    ctx.local = {
      numberProfile: null,
      numberingPlanLocation: geo,
      number: q,
      extension: primary.ext || null,
      digitCount: q.length - 1,
      areaCode,
      areaCodeRegion: area
        ? area.region
        : "Unknown — no entry in the bundled area-code reference for this numbering plan",
      areaCodeRegionType: area ? area.kind : null,
      areaCodeSource: area
        ? "Bundled NANP area-code reference (state/province, principal city and time zones of the allocation area; may lag new overlays)"
        : null,
      localTimeAtNumber: geo.localTimes.length
        ? geo.localTimes.map((t) => t.localTime + " (" + t.timeZone + (t.utcOffset ? ", " + t.utcOffset : "") + ")").join(" · ")
        : "unknown (no time zone for this numbering area)",
      metadataSource: lib
        ? "libphonenumber-js 1.12.24 numbering-plan metadata (offline)"
        : "Local numbering-plan library unavailable",
      possibleLength: lib ? (p ? p.isPossible() : false) : null,
      validNumberingPlanRange: lib ? (p ? p.isValid() : false) : null,
      internationalFormat: p ? p.formatInternational() : null,
      nationalFormat: p ? p.formatNational() : null,
      countryCallingCode: p ? p.countryCallingCode : null,
      numberingPlanCountry: p ? p.country || null : null,
      numberingPlanType: libType,
      countryInference: primary.countryInference || null,
      assignment: "Not checked",
      reachability: "Not checked",
    };
    if (primary.vanity) {
      ctx.local.vanityInput = primary.input;
      ctx.notes.push("Vanity letters converted with the telephone keypad: \u201c" + primary.input.slice(0, 60) + "\u201d \u2192 " + q + ".");
    }
    if (primary.ext)
      ctx.notes.push("Extension " + primary.ext + " was kept separately; providers receive the number without it.");
    try {
      if (p?.country && typeof Intl.DisplayNames === "function")
        ctx.local.numberingPlanCountryName = new Intl.DisplayNames(["en"], {
          type: "region",
        }).of(p.country);
    } catch (_) {}
    const extra = parsed.items.slice(1, 11).map((it) => {
      const g = __lattice_env.phoneGeography(it.e164);
      let t = null;
      try { t = lib?.parsePhoneNumberFromString(it.e164)?.getType() || null; } catch (_) {}
      return {
        number: it.e164,
        extension: it.ext || null,
        validNumberingPlanRange: it.valid,
        numberingPlanType: t,
        numberingPlanLocation: g.description || "unknown",
        precision: g.precision,
        localTime: g.localTimes[0] ? g.localTimes[0].localTime + " (" + g.localTimes[0].timeZone + ")" : null,
      };
    });
    if (extra.length) {
      ctx.local.additionalNumbers = extra;
      ctx.notes.push(
        parsed.items.length + " numbers were found in the input. Provider checks ran for the first (" + q + "); the others have offline numbering-plan details only. Run each one on its own for provider checks.",
      );
    }
    if (parsed.rejected.length) ctx.local.unreadInput = parsed.rejected.map((r) => r.input);
    const e = encodeURIComponent(q);
    await Promise.all([
      __lattice_env.ftcPhoneCheck(ctx, q),
      __lattice_env.keyed(
        ctx,
        "abstract",
        "Abstract phone validation",
        (k) =>
          "https://phonevalidation.abstractapi.com/v1/?api_key=" +
          encodeURIComponent(k) +
          "&phone=" +
          e,
      ),
      __lattice_env.keyed(
        ctx,
        "numverify",
        "NumVerify / APILayer number verification",
        (k) =>
          "https://apilayer.net/api/validate?access_key=" +
          encodeURIComponent(k) +
          "&number=" +
          e,
        {},
        (d) => {
          if (typeof d.valid !== "boolean")
            throw Error("Unexpected NumVerify response");
          return {
            valid: d.valid,
            internationalFormat: d.international_format,
            localFormat: d.local_format,
            country: d.country_name,
            countryCode: d.country_code,
            location: __lattice_env.formatNumVerifyLocation(d.location),
            ...(typeof d.location === "string" && __lattice_env.formatNumVerifyLocation(d.location) !== d.location
              ? { locationAsReported: d.location }
              : {}),
            carrier: d.carrier,
            lineType: d.line_type,
            note: "Provider numbering-plan assessment, not current location; carrier may reflect original allocation, not current service or subscriber.",
          };
        },
      ),
      __lattice_env.keyed(
        ctx,
        "numlookup",
        "Numlookup API number validation",
        (k) => "https://api.numlookupapi.com/v1/validate/" + e + "?apikey=" + encodeURIComponent(k),
        {},
        (d) => {
          if (typeof d.valid !== "boolean") throw Error("Unexpected Numlookup response");
          return {
            valid: d.valid,
            internationalFormat: d.international_format,
            localFormat: d.local_format,
            country: d.country_name,
            countryCode: d.country_code,
            location: d.location || null,
            carrier: d.carrier,
            lineType: d.line_type,
            note: "Provider numbering-plan assessment, not current location; carrier may reflect original allocation, not current service or subscriber.",
          };
        },
      ),
      __lattice_env.keyed(
        ctx,
        "veriphone",
        "Veriphone validation (static)",
        "https://api.veriphone.io/v3/verify?phone=" + e + "&mode=static",
        (k) => ({ Authorization: "Bearer " + k }),
        (d) => {
          if (d.status !== "success" || typeof d.phone_valid !== "boolean")
            throw Error("Unexpected Veriphone response");
          return {
            valid: d.phone_valid,
            reason: d.reason,
            country: d.country,
            countryCode: d.country_code,
            region: d.phone_region,
            internationalFormat: d.international_number,
            nationalFormat: d.local_number,
            lineType: d.phone_type,
            carrier: d.carrier,
            mode: d.mode,
            note: "Numbering-plan information (Veriphone static mode): the carrier and line type the number range was allocated to. Not the current carrier after porting, not the subscriber, and not a live location.",
          };
        },
      ),
    ]);
    ctx.local.numberProfile = __lattice_env.buildNumberProfile(ctx, q, geo, libType);
    ctx.local.entityLinks = phoneGraphLinks(q, geo, ctx.local.numberProfile, extra);
    __lattice_env.link(
      ctx,
      "FTC reported-call data (daily files)",
      "https://www.ftc.gov/policy-notices/open-government/data-sets/do-not-call-data",
    );
    __lattice_env.link(ctx, "NANPA numbering resources", "https://www.nanpa.com/");
    __lattice_env.link(
      ctx,
      "ITU numbering resources",
      "https://www.itu.int/en/ITU-T/inr/Pages/default.aspx",
    );
    __lattice_env.link(ctx, "Carrier lookup (manual)", "https://freecarrierlookup.com/");
    __lattice_env.link(
      ctx,
      "Search exact number",
      "https://www.google.com/search?q=" + encodeURIComponent('"' + q + '"'),
    );
    ctx.notes.push(
      "Numbering-plan validity is not proof that the number is assigned, reachable, or owned by anyone. The numbering-plan location is the allocation/registration area of the number's prefix (area code), not an exact address or the subscriber's live location; numbers can be ported and mobile/VoIP numbers move with their users. Lattice does not perform live network (HLR/SS7) location lookups. The bundled area-code reference may lag new overlays. FTC complaints are unverified and caller ID can be spoofed. The FCC portal is a public dataset reference rather than a phone-ownership or breach verdict.",
    );
  };
  // Settings > API keys > Veriphone > Test key. Asks Veriphone's credits
  // endpoint (no lookup credit is used) through the same transport as
  // lookups. "valid" and "invalid" come only from Veriphone's own answer;
  // anything else (network, local server, provider error) is "unknown",
  // never a verdict on the key.
  __lattice_env.testVeriphoneKey = async function testVeriphoneKey(key, options = {}) {
    const k = String(key || "").trim();
    if (!k) return { state: "unknown", message: "Enter a Veriphone key first." };
    if (!__lattice_env.isLocalPage) return { state: "unknown", message: "Testing a key needs the local server. Start Lattice with start.bat, start.sh or node launch.cjs." };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(30000, Math.max(3000, Number(options.timeoutMs) || 10000)));
    try {
      const r = await __lattice_env.transport("https://api.veriphone.io/v3/credits", { headers: { Authorization: "Bearer " + k } }, ctrl.signal);
      let d = null;
      try { d = await r.json(); } catch (_) {}
      if (r.status === 200 && d && typeof d === "object" && !Array.isArray(d) && ("active" in d || "limit" in d || "counter" in d)) {
        if (d.active === false) return { state: "unknown", httpStatus: 200, message: "Veriphone recognised the key but reports the account as inactive." };
        const limit = Number(d.limit), used = Number(d.counter), payg = Number(d.payg) || 0;
        const left = Number.isFinite(limit) && Number.isFinite(used) ? Math.max(0, limit - used) + payg : null;
        return { state: "valid", httpStatus: 200, plan: typeof d.plan === "string" ? d.plan.slice(0, 40) : null, creditsLeft: left, message: "Key accepted by Veriphone" + (typeof d.plan === "string" ? " · " + d.plan.slice(0, 40) + " plan" : "") + (left !== null ? " · " + left + " lookups left this period" : "") + "." };
      }
      // Only Veriphone's own Unauthorized body counts; a bare 401 from
      // anywhere else stays unknown.
      if (r.status === 401 && d && typeof d === "object" && (d.type === "Unauthorized" || d.code === 401 || d.status === "error")) return { state: "invalid", httpStatus: 401, message: "Veriphone rejected this key (HTTP 401). Check it on veriphone.io." };
      if (r.status === 402) return { state: "valid", httpStatus: 402, message: "Key accepted, but Veriphone reports no credits left (HTTP 402)." };
      return { state: "unknown", httpStatus: r.status, message: "Could not confirm the key (HTTP " + r.status + "). This is not a verdict on the key; try again later." };
    } catch (_) {
      return { state: "unknown", message: "Could not reach Veriphone. This is not a verdict on the key; try again later." };
    } finally {
      clearTimeout(timer);
    }
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
