// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.run = async function run(module, query, options = {}) {
    if (!__lattice_env.impl[module]) throw Error("Unknown module: " + module);
    const submitted = query;
    query = __lattice_env.normalizeQuery ? __lattice_env.normalizeQuery(module, query) : query;
    const ctx = __lattice_env.context(module, query, options);
    if (typeof submitted === "string" && typeof query === "string" && submitted.trim() !== query)
      ctx.notes.push("Input normalized from \u201c" + submitted.trim().slice(0, 160) + "\u201d to \u201c" + query.slice(0, 160) + "\u201d before checking.");
    try {
      // Username: the streamed catalog scan starts with the module's own API
      // and URL-status checks instead of after them, and is told which sites
      // those cover so nothing is checked twice.
      const scan = module === "username" && __lattice_env.usernameCatalogScan
        ? __lattice_env.usernameCatalogScan(ctx, { withUrlCatalog: options.usernameCatalog === true, withApi: true, tiered: true }).catch(() => "fallback")
        : null;
      try { await __lattice_env.impl[module](ctx); }
      catch (e) { if (scan) await scan; throw e; }
      if (module === "email") await __lattice_env.holeheLookup(ctx);
      if (module === "username") {
        const mode = scan ? await scan : "fallback";
        if (mode === "fallback") { await __lattice_env.wmnLookup(ctx); await __lattice_env.integratedCatalogLookup(ctx,"maigret"); await __lattice_env.integratedCatalogLookup(ctx,"sherlock"); }
        else __lattice_env.finalizeUsernameIntel?.(ctx);
      }
      // Enabled plugins (Settings > Plugins) answer as extra sources for the
      // modules their manifest names (frontend/providers/plugins.js).
      if (__lattice_env.pluginLookups && !options.signal?.aborted) await __lattice_env.pluginLookups(ctx);
      // Profile fingerprints for the hits (Settings > Search > Read public
      // profile details on hits): username hits by confidence, Gravatar for
      // an email. Evidence on graph edges only; nothing becomes identity.
      if (__lattice_env.profileFingerprints && !options.signal?.aborted) {
        if (module === "username" && ctx.local?.siteSummary && window.LatticeFingerprints)
          await __lattice_env.profileFingerprints(ctx, { hits: window.LatticeFingerprints.hitsFromSummary(ctx.local.siteSummary, 40), usernames: [ctx.query] });
        else if (module === "email" && typeof ctx.query === "string")
          await __lattice_env.profileFingerprints(ctx, { emails: [ctx.query], usernames: [String(ctx.query).split("@")[0]], graph: false });
      }
      if (
        !options.signal?.aborted &&
        ["username", "email", "phone"].includes(module) &&
        options.useKeyed &&
        options.useFootprint
      ) {
        ctx.log?.("Checking registered platforms with Digital Footprint…");
        await __lattice_env.footprint(ctx);
      }
    } catch (e) {
      ctx.fatal = e.message;
    }
    if (!ctx.fatal && !options.signal?.aborted) {
      try {
        await __lattice_env.automaticBreachChecks(ctx);
      } catch (e) {
        ctx.sources.push({
          name: "Automatic cross-module breach checks",
          status: "unavailable",
          requestedAt: __lattice_env.stamp(),
          completedAt: __lattice_env.stamp(),
          data: null,
          message:
            "The automatic breach pass could not complete; no negative conclusion can be drawn. " +
            String(e?.message || "unknown error").slice(0, 180),
        });
      }
    }
    if (
      module === "deep" &&
      ctx.local.investigation?.budget &&
      typeof ctx.local.investigation.budget === "object"
    ) {
      ctx.local.investigation.budget.automaticBreachRecords = ctx.sources.filter(
        (source) => source.crossModule === true || source.name === "Automatic cross-module breach checks",
      ).length;
    }
    // The result is built from ctx; a username deep scan that continues after
    // the quick tier rebuilds it once it ends.
    const build = () => {
      const ok = ctx.sources.filter((x) => x.status === "ok").length,
        failed = ctx.sources.filter((x) => window.LatticeSourceGroup(x) === "unavailable").length;
      const local = Object.keys(ctx.local).length > 0;
      const catalogScan = module === "username" ? ctx.local?.catalogScan : null;
      const catalogCompleted = Number(catalogScan?.sitesChecked || 0);
      const catalogFailed = [catalogScan?.blockedOrBotProtected, catalogScan?.rateLimited, catalogScan?.errorOrUnreachable].reduce((n, x) => n + (Array.isArray(x) ? x.length : 0), 0);
      const catalogIncomplete = catalogFailed > 0 || Number(catalogScan?.notAttempted || 0) > 0;
      const unconfigured = ctx.sources.some((x) => x.status === "not_configured");
      const status = options.signal?.aborted
        ? "cancelled"
        : ctx.fatal
          ? "invalid"
          : options.localOnly === true && local
            ? "local_only"
            : failed && (ok || catalogCompleted || local)
              ? "partial"
              : failed
                ? "unavailable"
                : (ok || catalogCompleted) && (unconfigured || catalogIncomplete)
                  ? "partial"
                  : ok || catalogCompleted
                    ? "complete"
                    : local
                      ? "local_data"
                      : "links_only";
      const result = {
        schemaVersion: 1,
        appVersion: __lattice_env.VERSION,
        id: ctx.id,
        source: module,
        query: typeof ctx.query === "string" ? ctx.query : "",
        startedAt: ctx.startedAt,
        completedAt: __lattice_env.stamp(),
        status,
        localOnly: options.localOnly === true,
        success: !ctx.fatal && !options.signal?.aborted && (ok > 0 || local),
        error: ctx.fatal || null,
        data: {
          summary: {
            query: typeof ctx.query === "string" ? ctx.query : "",
            status,
            retrievedSources: ok,
            failedSources: failed,
            usernameCatalogAttempted: Number(catalogScan?.sitesAttempted || 0),
            usernameCatalogCompleted: catalogCompleted,
            usernameCatalogFailedSites: catalogFailed,
          },
          local: __lattice_env.scrub(ctx.local),
          breachRecords: (() => {
            // Name-based groupings are possible overlaps, not verified identity of incidents.
            const groups = new Map();
            for (const source of ctx.sources) for (const row of source.data?.records || []) {
              if (!row?.breachName || !row.queriedIdentifier || !row.provider) continue;
              const key = row.queriedIdentifier.toLowerCase() + "\0" + row.breachName.toLowerCase();
              if (!groups.has(key)) groups.set(key, {queriedIdentifier: row.queriedIdentifier, breachName: row.breachName, grouping: "Possible overlap by exact case-insensitive name; not verified as the same incident.", reports: []});
              const reports = groups.get(key).reports;
              if (!reports.some(r => r.provider === row.provider && r.breachDate === row.breachDate && r.addedDate === row.addedDate)) reports.push(row);
            }
            return [...groups.values()];
          })(),
          sources: ctx.sources,
          notes: ctx.notes,
          links: ctx.links,
        },
      };
    return result;
    };
    const result = build();
    if (ctx.deepScan && !options.signal?.aborted) {
      result.data.summary.usernameDeepScan = { state: "running", total: ctx.deepScan.total };
      const deep = ctx.deepScan;
      // A macrotask later, so the caller has shown the quick result first.
      deep.done.then(() => new Promise((r) => setTimeout(r, 0))).then(async () => {
        __lattice_env.finalizeUsernameIntel?.(ctx);
        // Profile fingerprints for hits the deep tier added (read once more
        // with the full hit list so new and earlier profiles are compared;
        // earlier reads come from the server's short cache). Skipped when the
        // user stopped the deep scan or nothing new made the top hits.
        try {
          const state = ctx.sources.find((x) => x.data?.deepScan)?.data.deepScan?.state;
          if (__lattice_env.profileFingerprints && window.LatticeFingerprints && ctx.local?.siteSummary && state !== "stopped" && !options.signal?.aborted) {
            const hits = window.LatticeFingerprints.hitsFromSummary(ctx.local.siteSummary, 40);
            const read = new Set((ctx.local.profileFingerprints?.profiles || []).map((p) => p.url));
            if (hits.some((x) => !read.has(x.url))) await __lattice_env.profileFingerprints(ctx, { hits, usernames: [ctx.query] });
          }
        } catch (_) {}
        const next = build();
        next.id = result.id;
        const rec = ctx.sources.find((x) => x.data?.deepScan);
        if (rec) next.data.summary.usernameDeepScan = { ...rec.data.deepScan };
        try { options.onDeepDone?.(next); } catch (_) {}
      });
      result.deepScan = { stop: () => deep.stop(), total: deep.total };
      Object.defineProperty(result, "deepScan", { enumerable: false });
    }
    return result;
  };
    return function initializeSection() {

  __lattice_env.impl = { username: __lattice_env.username, email: __lattice_env.email, ip: __lattice_env.network, phone: __lattice_env.phone, image: __lattice_env.image, text: __lattice_env.text, crypto: __lattice_env.cryptoModule, deep: __lattice_env.deep };

  window.LatticeEngine = { run: __lattice_env.run, transport: __lattice_env.transport, safeLink: __lattice_env.safeLink, usernameCatalogEligibility: __lattice_env.usernameCatalogEligibility, extractEntities: __lattice_env.extractEntities, detectCryptoChain: __lattice_env.detectCryptoChain, entityTotals: __lattice_env.entityTotals, classifyCatalogPage: __lattice_env.classifyCatalogPage, deepClassify: __lattice_env.deepClassify, isFreemailDomain: (d) => __lattice_env.DEEP_FREEMAIL.has(String(d || "").toLowerCase()) };
  window.LatticeEngine.version = __lattice_env.VERSION;
  // Settings: the Veriphone Test key button and the request-timeout bounds.
  window.LatticeEngine.testVeriphoneKey = __lattice_env.testVeriphoneKey;
  window.LatticeEngine.requestTimeoutMs = __lattice_env.requestTimeoutMs;
    };
  });
})(window.__LatticeFrontend);
