// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.normalizeBreachEmail = function normalizeBreachEmail(value) {
    const email = String(value || "").trim().toLowerCase();
    return /^[^\s@]{1,64}@[^\s@.]{1,253}\.[A-Za-z]{2,24}$/.test(email)
      ? email
      : null;
  };

  __lattice_env.collectBreachEmails = function collectBreachEmails(ctx) {
    const found = [];
    const seen = new Set();
    const add = (value) => {
      const email = __lattice_env.normalizeBreachEmail(value);
      if (!email || seen.has(email) || found.length >= 8) return;
      seen.add(email);
      found.push(email);
    };
    const scan = (value, key = "", depth = 0) => {
      if (found.length >= 8 || depth > 4 || value === null || value === undefined)
        return;
      const field = String(key).toLowerCase();
      // Never harvest credential material or unrelated network/contact
      // fields from provider payloads into a new outbound lookup.
      if (
        /password|passcode|secret|token|credential|authorization|cookie|session|private.?key|hash|salt|phone|ip.?address/.test(
          field,
        )
      )
        return;
      if (typeof value === "string") {
        const text = value.slice(0, 12000);
        for (const match of text.matchAll(__lattice_env.BREACH_EMAIL_PATTERN)) add(match[0]);
        return;
      }
      if (Array.isArray(value)) {
        value.slice(0, 40).forEach((item) => scan(item, field, depth + 1));
        return;
      }
      if (typeof value === "object")
        Object.entries(value)
          .slice(0, 80)
          .forEach(([name, item]) => scan(item, name, depth + 1));
    };
    scan(ctx.query, "query");
    scan(ctx.local, "local");
    for (const record of ctx.sources) {
      if (record.crossModule || record.data === null || record.data === undefined)
        continue;
      scan(record.data, record.name);
      if (found.length >= 8) break;
    }
    return found;
  };

  __lattice_env.parseXon = function parseXon(d, q) {
    if (!d || !Array.isArray(d.breaches)) throw Error("Unexpected breach schema");
    const names = d.breaches.flat();
    if (!names.every(x => typeof x === "string" && x.trim())) throw Error("Unexpected breach schema");
    if (!names.length) return null;
    const unique = [...new Set(names)];
    return {status: d.status, exposureStatus: "positive", breachCategories: unique, records: unique.map(n => __lattice_env.breachRecord("XposedOrNot", q, n)), note: "Provider-reported breach names; not independently verified."};
  };

  // LeakCheck public index: breach names and dates only. The response also
  // lists which field *names* the matching leaks contained; those labels are
  // kept as data categories for the address, never any field value.
  __lattice_env.parseLeakCheckPublic = function parseLeakCheckPublic(d, q) {
    if (!d || typeof d !== "object" || Array.isArray(d)) throw Error("Unexpected breach schema");
    if (d.success === false && /not found/i.test(String(d.error || ""))) return null;
    if (d.success !== true || !Array.isArray(d.sources)) throw Error("Unexpected breach schema");
    const sources = d.sources.filter((x) => x && typeof x.name === "string" && x.name.trim()).slice(0, 200)
      .map((x) => ({ name: __lattice_env.breachString(x.name), date: __lattice_env.breachString(x.date) }));
    if (!sources.length) return null;
    const fieldNames = (Array.isArray(d.fields) ? d.fields : []).filter((x) => typeof x === "string" && /^[A-Za-z0-9_ -]{1,40}$/.test(x)).slice(0, 40);
    return {
      exposureStatus: "positive",
      found: __lattice_env.breachNumber(d.found),
      exposedFieldNames: fieldNames,
      records: sources.map((x) => __lattice_env.breachRecord("LeakCheck", q, x.name, x.date)),
      note: "Provider-reported breach names and months from LeakCheck's public index. Field names describe what the leaks contained in general; no value of any field is requested or shown.",
    };
  };

  __lattice_env.parseHibp = function parseHibp(d, q) {
    if (!Array.isArray(d) || !d.every(x => x && typeof x.Name === "string" && x.Name.trim())) throw Error("Unexpected breach schema");
    if (!d.length) return null;
    const breaches = d.map(x => ({name: __lattice_env.breachString(x.Name), title: __lattice_env.breachString(x.Title), domain: __lattice_env.breachString(x.Domain), breachDate: __lattice_env.breachString(x.BreachDate), addedDate: __lattice_env.breachString(x.AddedDate), modifiedDate: __lattice_env.breachString(x.ModifiedDate), dataClasses: Array.isArray(x.DataClasses) ? x.DataClasses.filter(v => typeof v === "string").slice(0,50) : null}));
    return {breaches, exposureStatus: "positive", records: breaches.map(x => __lattice_env.breachRecord("Have I Been Pwned", q, x.name, x.breachDate, x.addedDate, x.dataClasses)), note: "Provider-reported; sensitive and retired breaches are excluded. Unverified breaches may be included."};
  };

  __lattice_env.parseIntelbase = function parseIntelbase(d, q) {
    if (!d || typeof d !== "object" || Array.isArray(d) || !d.data_breaches || typeof d.data_breaches !== "object" || Array.isArray(d.data_breaches)) throw Error("Unexpected breach schema");
    const b = d.data_breaches;
    if (b.results != null && !Array.isArray(b.results)) throw Error("Unexpected breach schema");
    const records = (b.results || []).slice(0, 50).map(x => ({source: __lattice_env.breachString(x?.source?.name), date: __lattice_env.breachString(x?.source?.date)})).filter(x => x.source);
    return {accountsFound: Array.isArray(d?.identifier?.accounts) ? d.identifier.accounts.length : null,
      registeredServices: Array.isArray(d?.validator?.registered) ? d.validator.registered.slice(0,80).map(x => __lattice_env.breachString(x?.name_formatted || x?.name)).filter(Boolean) : [],
      unregisteredCount: Array.isArray(d?.validator?.unregistered) ? d.validator.unregistered.length : null,
      exposureStatus: __lattice_env.breachNumber(b.amount) > 0 || records.length > 0 ? "positive" : __lattice_env.breachNumber(b.amount) === 0 && b.redacted === false && b.partially_redacted === false ? "empty" : "unknown",
      dataBreachAmount: __lattice_env.breachNumber(b.amount), dataBreachSources: __lattice_env.breachNumber(b.sources), dataBreachRecords: records, recordsTruncated: b.results_truncated === true || (Array.isArray(b.results) && b.results.length > 50) ? true : b.results_truncated === false || Array.isArray(b.results) ? false : null,
      breachesRedacted: b.redacted === true || b.partially_redacted === true ? true : b.redacted === false && b.partially_redacted === false ? false : null,
      stealerLogCount: null, stealerLogTypes: [], stealerLogsRedacted: null, stealerLogsCompromised: null,
      firstSeen: __lattice_env.breachString(d?.meta?.first_seen), lastSeen: __lattice_env.breachString(d?.meta?.last_seen),
      cloaked: typeof d?.meta?.cloaked === "boolean" ? d.meta.cloaked : null, complete: d?.meta?.cloaked === true ? false : null,
      records: records.map(x => __lattice_env.breachRecord("IntelBase.is", q, x.source, x.date)),
      note: "Breach visibility depends on plan and timeout; completeness is unknown. Sensitive record fields and stealer logs are excluded from displayed results."
    };
  };

  __lattice_env.breachProviders = async function breachProviders(ctx, email, scope = "cross-module") {
    const q = __lattice_env.normalizeBreachEmail(email);
    if (!q) return;
    const before = ctx.sources.length;
    const calls = [
      __lattice_env.source(
        ctx,
        "XposedOrNot email exposure check",
        "https://api.xposedornot.com/v1/check-email/" + encodeURIComponent(q),
        { cache: false },
        (d) => __lattice_env.parseXon(d, q),
      ),
    ];
    if (ctx.options.useKeyed) {
      calls.push(
        __lattice_env.keyed(
          ctx,
          "hibp",
          "Have I Been Pwned breach search",
          () =>
            "https://haveibeenpwned.com/api/v3/breachedaccount/" +
            encodeURIComponent(q) +
            "?truncateResponse=false",
          (k) => ({ "hibp-api-key": k, "user-agent": "Lattice local research" }),
          (d) => __lattice_env.parseHibp(d, q),
        ),
        __lattice_env.keyedPost(
          ctx,
          "intelbase",
          "IntelBase.is email intelligence",
          "https://api.intelbase.is/lookup/email",
          {
            email: q,
            timeout_ms: 10000,
            include_data_breaches: true,
            include_stealer_logs: false,
          },
          (d) => __lattice_env.parseIntelbase(d, q),
        ),
      );
    } else {
      ctx.sources.push({
        name: "Credentialed breach sources (HIBP and IntelBase.is)",
        status: "not_checked",
        requestedAt: __lattice_env.stamp(),
        completedAt: __lattice_env.stamp(),
        data: null,
        message:
          "Not checked: enable Run Keyed Provider Check and configure the provider keys to query these additional breach indexes.",
      });
    }
    await Promise.all(calls);
    for (const record of ctx.sources.slice(before)) {
      record.crossModule = scope === "cross-module";
      record.breachLookupEmail = q;
      record.breachLookupScope = scope;
    }
  };

  __lattice_env.automaticBreachChecks = async function automaticBreachChecks(ctx) {
    if (ctx.module === "email") return;
    if (ctx.options.useBreachChecks !== true || ctx.options.localOnly) {
      ctx.sources.push({
        name: "Automatic cross-module breach checks",
        status: "not_checked",
        requestedAt: __lattice_env.stamp(),
        completedAt: __lattice_env.stamp(),
        data: null,
        message:
          "Not checked: automatic breach checks were disabled for this run.",
      });
      return;
    }
    const limit = ctx.options.useKeyed ? 1 : 8;
    const detectedEmails = __lattice_env.collectBreachEmails(ctx);
    const emails = detectedEmails.slice(0, limit);
    ctx.local.breachContext = {
      enabled: true,
      candidateCount: emails.length,
      remainingNotSelected: detectedEmails.length - emails.length,
      candidateLimit: limit,
      candidates: emails,
      note:
        ctx.options.automaticBreachMode === true
          ? "Automatic pass after the pre-run disclosure; no separate approval prompt. A rate limit or cancellation may leave candidates unchecked. Keyed mode selects only the first detected address."
          : "Candidates require approval before a breach check. A rate limit or cancellation may leave candidates unchecked. Keyed mode selects only the first detected address.",
    };
    if (!emails.length) {
      ctx.sources.push({
        name: "Automatic cross-module breach checks",
        status: "not_checked",
        requestedAt: __lattice_env.stamp(),
        completedAt: __lattice_env.stamp(),
        data: null,
        message:
          "No email address was found in the submitted target or provider-returned fields; no breach provider was queried.",
      });
      return;
    }
    const providers = ["XposedOrNot"];
    if (ctx.options.useKeyed && await ctx.key("hibp")) providers.push("Have I Been Pwned");
    if (ctx.options.useKeyed && await ctx.key("intelbase")) providers.push("IntelBase.is");
    if (ctx.signal?.aborted || (ctx.options.automaticBreachMode !== true &&
        (typeof ctx.options.confirmBreachEmails !== "function" ||
        !(await ctx.options.confirmBreachEmails(emails.slice(), providers))))) {
      ctx.local.breachContext.enabled = false;
      ctx.local.breachContext.candidates = [];
      ctx.local.breachContext.candidateCount = 0;
      ctx.sources.push({name: "Automatic cross-module breach checks", status: "not_checked", data: null, message: "Not checked: discovered addresses were not approved for breach providers."});
      return;
    }
    if (ctx.options.automaticBreachMode === true) ctx.local.breachContext.dispatchMode = "automatic";
    else ctx.local.breachContext.approved = true;
    ctx.log?.(
      "Checking breach indexes for " +
        emails.length +
        " discovered email address" +
        (emails.length === 1 ? "" : "es") +
        "…",
    );
    for (const email of emails) {
      if (ctx.signal?.aborted) break;
      await __lattice_env.breachProviders(ctx, email, "cross-module");
      if (ctx.sources.some(s => s.crossModule && s.status === "rate_limited")) {
        ctx.sources.push({name: "Automatic cross-module breach checks", status: "not_checked", data: null, message: "Remaining addresses skipped after a provider rate limit; retry later under its terms."});
        break;
      }
      if (email !== emails[emails.length - 1]) await new Promise(resolve => {
        const timer = setTimeout(done, 650);
        function done() { clearTimeout(timer); ctx.signal?.removeEventListener("abort", done); resolve(); }
        ctx.signal?.addEventListener("abort", done, {once:true});
        if (ctx.signal?.aborted) done();
      });
    }
  };

  __lattice_env.footprint = async function footprint(ctx) {
    if (ctx.options.localOnly || !ctx.options.useKeyed || !ctx.options.useFootprint) return;
    const name = "Digital Footprint platform lookup";
    if (!__lattice_env.isLocalPage) {
      __lattice_env.omitted(ctx, name, "A compatible local server is required.");
      return;
    }
    if (__lattice_env.providerDisabled(ctx, "footprint")) {
      __lattice_env.skippedBySettings(ctx, name);
      return;
    }
    const key = await ctx.key("footprint");
    if (!key) {
      __lattice_env.omitted(
        ctx,
        name,
        "Add a Digital Footprint API key in Settings, then enable this option and run the lookup again.",
      );
      return;
    }
    const rec = {
      name,
      endpoint: "https://api.digifootprint.dev/v2/lookup",
      // POST-only API (keyed); a browser tab cannot open it — the UI must
      // not offer a link that the provider would reject with HTTP 405.
      method: "POST",
      requestedAt: __lattice_env.stamp(),
      status: "pending",
      data: null,
    };
    ctx.sources.push(rec);
    const ctrl = new AbortController(),
      timer = setTimeout(() => ctrl.abort(), 100000),
      cancel = () => ctrl.abort();
    ctx.signal?.addEventListener("abort", cancel, { once: true });
    try {
      if (ctx.signal?.aborted)
        throw new DOMException("Cancelled", "AbortError");
      const response = await fetch("/platform-footprint", {
        method: "POST",
        credentials: "same-origin",
        signal: ctrl.signal,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ kind: ctx.module, query: ctx.query, key }),
      });
      rec.httpStatus = response.status;
      const data = await response.json();
      if (!response.ok) {
        rec.providerStatus = Number.isInteger(data.upstreamStatus) ? data.upstreamStatus : response.status;
        rec.errorCode = typeof data.code === "string" ? data.code : null;
        rec.status =
          response.status === 401 ? "invalid_credentials" :
          response.status === 402 ? "quota_exceeded" :
          response.status === 403 ? "forbidden" :
          response.status === 429 ? "rate_limited" :
          response.status === 499 ? "cancelled" :
          response.status === 504 ? "timeout" :
          response.status >= 500 ? "provider_error" : "unavailable";
        rec.message = [Number.isInteger(data.upstreamStatus) ? `Upstream provider HTTP ${data.upstreamStatus}.` : `Local backend or network HTTP ${response.status}; upstream status unknown.`, rec.errorCode ? `[${rec.errorCode}]` : null, data.error || "Provider lookup unavailable."].filter(Boolean).join(" ");
        return;
      }
      if (!data || !Array.isArray(data.results))
        throw Error("Invalid platform response.");
      rec.status = "ok";
      rec.data = __lattice_env.scrub(data);
      rec.message =
        data.complete === false || data.partial
          ? "Provider-reported platform checks are incomplete; missing, locked or pending platforms remain unknown."
          : "Provider-reported platform checks; missing platforms are unknown and identity is not verified.";
    } catch (e) {
      rec.status = ctx.signal?.aborted ? "cancelled" : "unavailable";
      rec.message =
        e.name === "AbortError"
          ? "Lookup timed out or was cancelled; no negative conclusion can be drawn."
          : "Could not complete provider lookup. No negative conclusion can be drawn.";
    } finally {
      clearTimeout(timer);
      ctx.signal?.removeEventListener("abort", cancel);
      rec.completedAt = __lattice_env.stamp();
      rec.durationMs = Math.max(
        0,
        Date.parse(rec.completedAt) - Date.parse(rec.requestedAt),
      );
    }
  };
    return function initializeSection() {

  __lattice_env.BREACH_EMAIL_PATTERN = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,24}/g;

  // Provider parsers only retain allowlisted metadata, never raw credential records.
  __lattice_env.breachNumber = v => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

  __lattice_env.breachString = v => typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null;

  __lattice_env.breachRecord = (provider, identifier, name, date = null, added = null, classes = null) => ({
    provider, queriedIdentifier: identifier, breachName: __lattice_env.breachString(name), breachDate: __lattice_env.breachString(date),
    addedDate: __lattice_env.breachString(added), exposedDataCategories: Array.isArray(classes) ? classes.filter(x => typeof x === "string").map(x => x.slice(0, 100)).slice(0, 50) : null,
    sourceLink: null, retrievedAt: __lattice_env.stamp(), limitations: "Provider-reported; not independently verified. Coverage may be incomplete; a match does not establish identity or current compromise."
  });
    };
  });
})(window.__LatticeFrontend);
