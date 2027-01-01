// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.cleanUrl = function cleanUrl(raw) {
    try {
      const u = new URL(raw);
      for (const k of [...u.searchParams.keys()])
        if (__lattice_env.sensitive.test(k)) u.searchParams.set(k, "[REDACTED]");
      // IPQualityScore carries the key as a path segment.
      if (/(^|\.)ipqualityscore\.com$/i.test(u.hostname)) u.pathname = u.pathname.replace(/^(\/api\/json\/[a-z]+\/)[^/]+/i, "$1[REDACTED]");
      return u.href;
    } catch (_) {
      return String(raw);
    }
  };

  __lattice_env.scrub = function scrub(value, depth = 0) {
    if (depth > 18) return "[depth limit]";
    if (value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "bigint") return value.toString();
    if (Array.isArray(value)) return value.map((v) => __lattice_env.scrub(v, depth + 1));
    if (value && typeof value === "object") {
      const out = {};
      for (const [k, v] of Object.entries(value))
        if (!__lattice_env.sensitive.test(k)) out[k] = __lattice_env.scrub(v, depth + 1);
      return out;
    }
    return value;
  };

  __lattice_env.safeLink = function safeLink(raw) {
    try {
      const u = new URL(raw);
      return ["https:", "http:"].includes(u.protocol) &&
        !u.username &&
        !u.password
        ? u.href
        : null;
    } catch (_) {
      return null;
    }
  };

  __lattice_env.transport = async function transport(url, options = {}, signal) {
    if (__lattice_env.isLocalPage && window.OSINTv6.corsConfig.enabled) {
      return fetch("/proxy", {
        method: "POST",
        credentials: "same-origin",
        signal,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url,
          method: options.method || "GET",
          headers: options.headers || {},
          body: options.body || null,
        }),
      });
    }
    const headers = new Headers(options.headers || {});
    if (
      [...headers.keys()].some((k) => __lattice_env.sensitive.test(k)) ||
      [...new URL(url).searchParams.keys()].some((k) => __lattice_env.sensitive.test(k))
    )
      throw Error(
        "Authenticated providers are unavailable in this browser-only edition.",
      );
    return fetch(url, {
      ...options,
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  };

  __lattice_env.context = function context(module, query, options) {
    return {
      id:
        globalThis.crypto?.randomUUID?.() ||
        "scan-" +
          Date.now().toString(36) +
          "-" +
          Math.random().toString(36).slice(2, 10),
      module,
      query,
      startedAt: __lattice_env.stamp(),
      sources: [],
      notes: [],
      links: [],
      local: {},
      key: __lattice_env.settingsKey(module, options),
      log: (options && options.log) || null,
      signal: options && options.signal,
      queue: [],
      active: 0,
      probeQueue: [],
      probeActive: 0,
      options: options || {},
    };
  };

  // Settings > Search can switch a provider off for one module
  // ("phone:veriphone"). A switched-off provider gets no key, so nothing is
  // sent to it, and keyed checks report it as not checked.
  __lattice_env.providerDisabled = function providerDisabled(ctx, id) {
    const list = ctx && ctx.options && ctx.options.disabledProviders;
    return Array.isArray(list) && list.includes(String(ctx.module) + ":" + id);
  };
  __lattice_env.settingsKey = function settingsKey(module, options) {
    const base = (options && options.getKey) || ((id) => window.OSINTv6.getKey(id));
    const list = options && Array.isArray(options.disabledProviders) ? options.disabledProviders : null;
    if (!list || !list.length) return base;
    return (id) => (list.includes(String(module) + ":" + id) ? Promise.resolve("") : base(id));
  };
  __lattice_env.skippedBySettings = function skippedBySettings(ctx, name) {
    if (ctx.sources.some((x) => x && x.name === name && x.status === "not_checked")) return;
    ctx.sources.push({
      name,
      status: "not_checked",
      message: "Not checked: this provider is turned off for this module in Settings > Search. Not checked is unknown, not a negative.",
      requestedAt: __lattice_env.stamp(),
      completedAt: __lattice_env.stamp(),
      data: null,
    });
    try {
      ctx.options?.log?.({ name, status: "not_checked" });
    } catch (_) {}
  };
  // Per-request timeout, from Settings > Search (5 to 60 s; 14 s default).
  __lattice_env.requestTimeoutMs = function requestTimeoutMs(options) {
    const n = Number(options && options.requestTimeoutMs);
    return Number.isFinite(n) && n > 0 ? Math.min(60000, Math.max(5000, Math.round(n))) : 14000;
  };

  __lattice_env.slot = async function slot(ctx, fn) {
    if (ctx.active >= 4) await new Promise((r) => ctx.queue.push(r));
    ctx.active++;
    try {
      return await fn();
    } finally {
      ctx.active--;
      ctx.queue.shift()?.();
    }
  };

  __lattice_env.probeSlot = async function probeSlot(ctx, fn) {
    if (ctx.probeActive >= 10) await new Promise((r) => ctx.probeQueue.push(r));
    ctx.probeActive++;
    try {
      return await fn();
    } finally {
      ctx.probeActive--;
      ctx.probeQueue.shift()?.();
    }
  };

  __lattice_env.probeFetch = async function probeFetch(url, signal, ctx) {
    if (ctx?.options?.localOnly) throw Error("local_only");
    if (!__lattice_env.isLocalPage || !window.OSINTv6.corsConfig.enabled)
      throw Error("probes_unsupported");
    const r = await fetch("/probe", {
      method: "POST",
      credentials: "same-origin",
      signal,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url }),
    });
    if (r.status === 429) throw Error("probe_rate_limited");
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}));
      const error = Error(detail.error || "Probe failed with HTTP " + r.status);
      if (detail.code) error.code = detail.code;
      throw error;
    }
    return r.json();
  };

  __lattice_env.probePageFetch = async function probePageFetch(url, signal, ctx) {
    // Bounded page verification for a candidate hit. The local server GETs
    // the URL (catalog probe hosts only), caps the capture and returns parse
    // metadata plus a SHA-256 over the captured bytes; the raw body never
    // reaches this page.
    if (ctx?.options?.localOnly) throw Error("local_only");
    if (!__lattice_env.isLocalPage || !window.OSINTv6.corsConfig.enabled)
      throw Error("probes_unsupported");
    ctx.probePageRequests = (ctx.probePageRequests || 0) + 1;
    const r = await fetch("/probe-page", {
      method: "POST",
      credentials: "same-origin",
      signal,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url }),
    });
    if (r.status === 429) throw Error("probe_rate_limited");
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}));
      const error = Error(detail.error || "Page probe failed with HTTP " + r.status);
      if (detail.code) error.code = detail.code;
      throw error;
    }
    return r.json();
  };

  __lattice_env.enrichProfileSources = async function enrichProfileSources(ctx, specs = {}) {
    // Only callers in the email/username modules provide these explicit field
    // paths. Never harvest arbitrary URLs from provider text. Page bodies stay
    // server-side; the browser receives a bounded sanitized text excerpt.
    if (ctx?.options?.localOnly || !__lattice_env.isLocalPage || !window.OSINTv6.corsConfig.enabled) return;
    const read = (value, path) => {
      if (!Array.isArray(path) || !path.length) return [value];
      const [head, ...tail] = path;
      const values = head === "*"
        ? (Array.isArray(value) ? value : [])
        : [value && typeof value === "object" ? value[head] : undefined];
      return values.flatMap((item) => tail.length ? read(item, tail) : [item]);
    };
    const seen = new Set();
    let attempted = 0;
    for (const [sourceName, fields] of Object.entries(specs)) {
      if (ctx.signal?.aborted || attempted >= 24) break;
      const source = ctx.sources.find((item) => item.name === sourceName);
      if (!source || source.status !== "ok" || !source.data) continue;
      const urls = [];
      for (const field of Array.isArray(fields) ? fields : []) {
        for (const value of read(source.data, field)) {
          if (typeof value === "string" && value && !urls.includes(value)) urls.push(value);
        }
      }
      for (const raw of urls) {
        if (ctx.signal?.aborted || attempted >= 24) break;
        const site = window.LatticeProviderAdapters?.profileSiteForUrl?.(raw);
        if (!site || seen.has(raw)) continue;
        seen.add(raw);
        attempted++;
        let page;
        try { page = await __lattice_env.probePageFetch(raw, ctx.signal, ctx); }
        catch (_) { continue; }
        if (!page || page.status < 200 || page.status >= 300) continue;
        if (!Array.isArray(source.data.profilePages)) source.data.profilePages = [];
        source.data.profilePages.push({
          site: site.name,
          url: __lattice_env.cleanUrl(raw),
          finalUrl: __lattice_env.cleanUrl(page.finalUrl || raw),
          status: page.status,
          title: page.ogTitle || page.title || null,
          canonical: page.canonical || null,
          pageExcerpt: typeof page.excerpt === "string" ? page.excerpt.slice(0, 500) : null,
          capturedBytes: Number.isFinite(Number(page.capturedBytes)) ? Number(page.capturedBytes) : null,
          sha256: typeof page.sha256 === "string" ? page.sha256 : null,
          fetchedAt: __lattice_env.stamp(),
          note: "Bounded sanitized page-text excerpt; not a complete copy of the remote page.",
        });
      }
    }
    if (attempted) ctx.profilePageRequests = (ctx.profilePageRequests || 0) + attempted;
  };

  __lattice_env.normPageTitle = function normPageTitle(t) {
    return String(t || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  };

  __lattice_env.classifyCatalogPage = function classifyCatalogPage(page, baseline) {
    // page: /probe-page result for the candidate URL. baseline: the same
    // shape fetched for a random non-existent handle on this host, or null.
    if (!page || typeof page !== "object")
      return {
        verdict: "candidate",
        confidence: "candidate",
        reasons: ["page fetch unavailable; status-only candidate"],
        parsed: null,
      };
    const title = page.ogTitle || page.title || "";
    const hay = (
      title +
      " " +
      (page.ogDescription || "") +
      " " +
      (page.excerpt || "")
    ).slice(0, 2400);
    // Challenge/bot pages come first: when a host challenges everything, a
    // baseline match says "everything looks the same", not "not found".
    if (__lattice_env.CHALLENGE_PAGE_RE.test(hay))
      return {
        verdict: "bot_block",
        confidence: "probable",
        reasons: ["challenge or bot-block page signature"],
        parsed: null,
      };
    let weakTitleMatch = false;
    if (baseline && typeof baseline === "object") {
      weakTitleMatch = !!(title && (baseline.ogTitle || baseline.title) && __lattice_env.normPageTitle(title) === __lattice_env.normPageTitle(baseline.ogTitle || baseline.title));
      const byteMatch =
        page.sha256 && baseline.sha256 && page.sha256 === baseline.sha256;
      if (byteMatch)
        return {
          verdict: "soft_404",
          confidence: "confirmed",
          reasons: ["captured bytes identical to this host's not-found page"],
          parsed: null,
        };
    }
    if (__lattice_env.PARKED_PAGE_RE.test(hay))
      return {
        verdict: "parked",
        confidence: "probable",
        reasons: ["domain-parking page signature"],
        parsed: null,
      };
    const finalUrl = String(page.finalUrl || "");
    if (__lattice_env.LOGIN_WALL_RE.test(hay) || __lattice_env.LOGIN_URL_RE.test(finalUrl.replace(/\?.*$/, "")))
      return {
        verdict: "login_wall",
        confidence: "probable",
        reasons: ["content hidden behind a sign-in wall"],
        parsed: null,
      };
    if (weakTitleMatch) return { verdict: "inconclusive", confidence: "candidate", reasons: ["title matches the control page, but content differs or cannot be compared"], parsed: null };
    return {
      verdict: "content",
      confidence: page.ogTitle || page.title ? "probable" : "candidate",
      reasons: [
        page.ogTitle
          ? "Open Graph title parsed from the page"
          : page.title
            ? "HTML title parsed from the page"
            : "no title metadata parsed",
      ],
      parsed: {
        title: title || null,
        description: page.ogDescription || null,
        canonical: page.canonical || null,
      },
    };
  };

  __lattice_env.negBaseLoad = function negBaseLoad() {
    try {
      return JSON.parse((window.LatticeStore || window.localStorage).getItem(__lattice_env.NEG_BASE_KEY) || "{}") || {};
    } catch (_) {
      return {};
    }
  };

  __lattice_env.negBaseSave = function negBaseSave(store) {
    try {
      const keys = Object.keys(store);
      if (keys.length > __lattice_env.NEG_BASE_MAX_HOSTS) {
        keys.sort((a, b) => (store[a].ts || 0) - (store[b].ts || 0));
        for (const k of keys.slice(0, keys.length - __lattice_env.NEG_BASE_MAX_HOSTS))
          delete store[k];
      }
      (window.LatticeStore || window.localStorage).setItem(__lattice_env.NEG_BASE_KEY, JSON.stringify(store));
    } catch (_) {}
  };

  __lattice_env.negativeBaselineFor = async function negativeBaselineFor(host, tpl, ctx) {
    // Returns {ts, sha256, title, ogTitle} for the host's not-found page, or
    // {ts, sha256:null} when the control handle 404s (the healthy case: no
    // soft-404 risk). Cached per host for one week in this browser profile.
    const store = __lattice_env.negBaseLoad();
    const cached = store[host];
    if (cached && Date.now() - (cached.ts || 0) < __lattice_env.NEG_BASE_TTL_MS) return cached;
    const junk =
      "lattice-" +
      Array.from(
        { length: 8 },
        () => "0123456789abcdef"[Math.floor(Math.random() * 16)],
      ).join("");
    let page = null;
    try {
      await __lattice_env.probeSlot(ctx, async () => {
        page = await __lattice_env.probePageFetch(tpl.replace("{u}", junk), ctx.signal, ctx);
      });
    } catch (_) {
      page = null;
    }
    if (page && typeof page === "object" && page.sha256) {
      const rec = {
        ts: Date.now(),
        sha256: page.status === 200 ? page.sha256 : null,
        title: page.status === 200 ? page.title || null : null,
        ogTitle: page.status === 200 ? page.ogTitle || null : null,
        controlHandle: junk,
      };
      store[host] = rec;
      __lattice_env.negBaseSave(store);
      return rec;
    }
    if (cached) {
      cached.ts = Date.now();
      return cached;
    }
    return null;
  };

  // Public GET responses may be reused briefly within this page only. This
  // cache is deliberately in-memory: it never stores credentials, is cleared
  // on reload, and is disabled for POSTs, request bodies, or sensitive
  // headers/query parameters. A cached response is still presented as the
  // same provider status; the record is marked so provenance stays honest.
  __lattice_env.SOURCE_CACHE_MAX = 160;
  __lattice_env.sourceCache = new Map();
  __lattice_env.sourceCacheKey = function sourceCacheKey(url, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    if (method !== "GET" || options.body || options.cache === false) return null;
    const ttl = Number(options.cacheTtlMs ?? 15000);
    if (!Number.isFinite(ttl) || ttl <= 0) return null;
    try {
      const parsed = new URL(url);
      if ([...parsed.searchParams.keys()].some((key) => __lattice_env.sensitive.test(key))) return null;
      if (/(^|\.)ipqualityscore\.com$/i.test(parsed.hostname)) return null;
      const headers = new Headers(options.headers || {});
      for (const [key, value] of headers.entries()) {
        if (__lattice_env.sensitive.test(key) || __lattice_env.sensitive.test(value)) return null;
      }
      return method + " " + __lattice_env.cleanUrl(parsed.href);
    } catch (_) {
      return null;
    }
  };
  __lattice_env.sourceCacheRead = function sourceCacheRead(key, ttl) {
    if (!key) return null;
    const cached = __lattice_env.sourceCache.get(key);
    if (!cached || Date.now() - cached.createdAt >= ttl) {
      if (cached) __lattice_env.sourceCache.delete(key);
      return null;
    }
    return cached;
  };
  __lattice_env.sourceCacheWrite = function sourceCacheWrite(key, value) {
    if (!key || !value) return;
    __lattice_env.sourceCache.set(key, { ...value, createdAt: Date.now() });
    while (__lattice_env.sourceCache.size > __lattice_env.SOURCE_CACHE_MAX)
      __lattice_env.sourceCache.delete(__lattice_env.sourceCache.keys().next().value);
  };

  __lattice_env.source = async function source(ctx, name, url, options = {}, transform = (x) => x) {
    // Progress: announce the source when it is queued so the Workbench can
    // show real per-source completion (every path below reports settling).
    try {
      ctx.options?.log?.({ name, status: "pending", phase: "queued" });
    } catch (_) {}
    return __lattice_env.slot(ctx, async () => {
      const record = {
        name,
        endpoint: __lattice_env.cleanUrl(url),
        // Recorded up front (even if the run is skipped) so the UI never
        // offers a browsable link for a POST-only API endpoint.
        method: (options.method || "GET").toUpperCase(),
        requestedAt: __lattice_env.stamp(),
        status: "pending",
        httpStatus: null,
        recordId: `${ctx.id}:${ctx.sources.length + 1}`,
        providerId: options.adapterId || null,
        data: null,
      };
      ctx.sources.push(record);
      if (ctx.options.localOnly) {
        record.status = "not_checked";
        record.message = "Skipped in Local-only mode; no outbound request was made.";
        record.completedAt = __lattice_env.stamp();
        try {
          ctx.options?.log?.({ name, status: "not_checked" });
        } catch (_) {}
        return null;
      }
      const cacheTtl = Number(options.cacheTtlMs ?? 15000);
      const cacheKey = __lattice_env.sourceCacheKey(url, options);
      const cached = __lattice_env.sourceCacheRead(cacheKey, cacheTtl);
      if (cached) {
        record.status = cached.status;
        record.data = __lattice_env.scrub(cached.data);
        record.providerState = cached.providerState || null;
        record.cached = true;
        record.message = "Served from a short-lived in-memory cache; no provider request was made.";
        record.completedAt = __lattice_env.stamp();
        record.evidence = { cached: true, fetchedAt: cached.fetchedAt || null };
        try {
          ctx.options?.log?.({ name, status: record.status });
        } catch (_) {}
        return record.data;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), __lattice_env.requestTimeoutMs(ctx.options));
      const cancel = () => ctrl.abort();
      ctx.signal?.addEventListener("abort", cancel, { once: true });
      try {
        if (ctx.signal?.aborted) {
          record.status = "cancelled";
          record.message = "Scan cancelled before request.";
          return null;
        }
        const r = await __lattice_env.transport(url, options, ctrl.signal);
        record.httpStatus = r.status;
        // Evidence envelope: where the answer actually came from, digest and
        // size of what was captured, how long it took, when. Values the local
        // server does not provide (browser-only edition) stay null — unknown
        // is reported as unknown, never invented. No query values, bodies or
        // credentials are retained.
        record.evidence = {
          host: null,
          finalHost: null,
          method: (options.method || "GET").toUpperCase(),
          sha256: null,
          capturedBytes: null,
          durationMs: null,
          fetchedAt: __lattice_env.stamp(),
        };
        try {
          record.evidence.host = new URL(url).hostname.toLowerCase();
        } catch (_) {}
        for (const [k, dest] of [
          ["X-Lattice-Final-Host", "finalHost"],
          ["X-Lattice-Sha256", "sha256"],
          ["X-Lattice-Bytes", "capturedBytes"],
          ["X-Lattice-Duration-Ms", "durationMs"],
        ]) {
          const v = r.headers.get(k);
          if (v === null || v === "") continue;
          record.evidence[dest] =
            dest === "finalHost"
              ? String(v).toLowerCase()
              : dest === "sha256"
                ? String(v)
                : Number(v);
        }
        const adapter = options.adapterId && window.LatticeProviderAdapters?.get?.(options.adapterId);
        if (adapter && typeof adapter.parseResponse === "function") {
          const parsed = adapter.parseResponse({
            status: r.status,
            headers: Object.fromEntries(r.headers.entries()),
            body: await r.text(),
            requestedUsername: ctx.query,
          });
          record.providerState = parsed?.state || "unavailable";
          if (parsed?.retryAfter) record.retryAfter = String(parsed.retryAfter).slice(0, 100);
          if (!parsed || parsed.status !== "ok") {
            record.status = parsed?.status || "unavailable";
            record.message = parsed?.message || "Provider response was unavailable; this is not a negative result.";
            return null;
          }
          record.status = "ok";
          record.data = __lattice_env.scrub(parsed.data);
          __lattice_env.sourceCacheWrite(cacheKey, {
            status: record.status,
            data: record.data,
            providerState: record.providerState,
            fetchedAt: record.evidence?.fetchedAt || null,
          });
          return record.data;
        }
        if (r.status === 429) {
          record.status = "rate_limited";
          record.message =
            "Provider rate limit. Retry later; this is not a negative result.";
          record.retryAfter = r.headers.get("Retry-After");
          return null;
        }
        if (r.status === 404) {
          // Breach indexes commonly use 404 for an address with no indexed
          // record. That is an empty provider response, not a missing
          // endpoint and never proof that the address was not exposed.
          if (["XposedOrNot email exposure check", "Have I Been Pwned breach search", "keys.openpgp.org verified key", "Ubuntu keyserver OpenPGP key"].includes(name)) {
            record.status = "empty";
            record.message = /keys\.openpgp|keyserver/i.test(name)
              ? "This key directory lists no key for the address; keys can live on other servers or carry other addresses."
              : "No indexed breach record returned by this provider; this does not establish absence elsewhere or current safety.";
            return null;
          }
          record.status = ctx.module === "phone" ? "unavailable" : "not_found";
          record.message =
            ctx.module === "phone"
              ? "Lookup endpoint returned HTTP 404; this is not a number-validation verdict."
              : "No match at this endpoint (HTTP 404). This does not establish absence elsewhere or profile privacy.";
          return null;
        }
        if (!r.ok) {
          record.status =
            r.status === 401 ? "unauthorized"
              : r.status === 403 ? "forbidden"
                : "unavailable";
          let backendMessage = null;
          try {
            const detail = JSON.parse(await r.text());
            if (detail && typeof detail.error === "string")
              backendMessage = detail.error;
          } catch (_) {}
          const localDenial =
            /^(Loopback access required|Cross-origin API request denied|Cross-site API request denied|Upstream host is not in the source catalog)$/.test(
              backendMessage || "",
            );
          if (localDenial) {
            record.message =
              "The local backend rejected this request before any provider was contacted: “" +
              backendMessage +
              "”. Restart Lattice (or reload this page) and run the lookup again. This is a local configuration issue, not a provider result.";
          } else {
            record.message =
              r.status === 401
                ? "HTTP 401 — authentication failed; check the configured credential."
                : r.status === 403
                  ? "HTTP 403 — access denied or blocked by the provider; privacy is unknown."
                  : "HTTP " +
                    r.status +
                    " — access denied, subscription issue, provider failure, or unsupported endpoint.";
          }
          return null;
        }
        const text = await r.text();
        if (text.length > 6 * 1024 * 1024) throw Error("Response too large");
        let data;
        if (options.text) {
          // Text mode (search-engine HTML): the transform parses the raw text
          // and returns structured rows; unparseable markup degrades to null
          // ("empty") instead of a format error.
          data = transform(text);
        } else {
          try {
            data = JSON.parse(text);
          } catch (_) {
            throw Error("Expected JSON; provider returned a different format");
          }
          if (data === null) {
            record.status = /XposedOrNot email exposure check|Have I Been Pwned breach search|IntelBase.is email intelligence/.test(name) ? "malformed" : "empty";
            record.message = record.status === "malformed" ? "Unexpected null provider response; result unknown." : "No matching item returned by this source.";
            return null;
          }
          if (
            (data?.Error === "Not found" && name === "XposedOrNot email exposure check") ||
            (data?.success === false && /^not found$/i.test(String(data?.error || "")) && name === "LeakCheck public breach index")
          ) {
            record.status = "empty";
            record.message =
              "No indexed breach names returned for this address; this does not establish absence.";
            return null;
          }
          if (data?.error === "Account not found" && name === "Nano node account info") {
            record.status = "empty";
            record.message =
              "The node reports no opened account for this address; funds sent to it may still be waiting to be received, so this is not proof it is unused.";
            return null;
          }
          if (
            data?.error ||
            data?.Error ||
            data?.status === "fail" ||
            data?.status === "error" ||
            data?.success === false
          ) {
            record.status = "unavailable";
            record.message =
              "Provider returned an error response; no negative finding can be drawn.";
            return null;
          }
          data = transform(data);
        }
        if (data === null) {
          record.status = "empty";
          record.message = "No matching item returned by this source.";
          return null;
        }
        if (
          data === null ||
          data === undefined ||
          (Array.isArray(data) && !data.length)
        ) {
          record.status = "empty";
          record.message = "No matching item returned by this source.";
          return null;
        }
        record.status = "ok";
        record.data = __lattice_env.scrub(data);
        __lattice_env.sourceCacheWrite(cacheKey, {
          status: record.status,
          data: record.data,
          providerState: record.providerState,
          fetchedAt: record.evidence?.fetchedAt || null,
        });
        return record.data;
      } catch (e) {
        record.status = ctx.signal?.aborted ? "cancelled" : /json|parse|schema|unexpected/i.test(String(e?.message || "")) ? "malformed" : e.name === "AbortError" ? "timeout" : "unavailable";
        const provider = name || "This source";
        const msg = String(e?.message || "request failed");
        record.message =
          e.name === "AbortError"
            ? ctx.signal?.aborted ? `${provider}: cancelled by the user.` : `${provider}: request timed out; this is not a negative result.`
            : /429|rate.?limit|quota/i.test(msg) ? `${provider}: provider rate limit or quota reached; this is not a negative result.`
            : /401|403|auth|key|credential/i.test(msg) ? `${provider}: authentication or permission failed; this is not a negative result.`
            : /json|parse|schema|unexpected/i.test(msg) ? `${provider}: invalid or unexpected provider response; this is not a negative result.`
            : e instanceof TypeError ? `${provider}: network or browser transport failure; the exact cause is unknown and this is not a negative result.`
            : `${provider}: ${msg.slice(0, 240)}; this is not a negative result.`;
        return null;
      } finally {
        clearTimeout(timer);
        ctx.signal?.removeEventListener("abort", cancel);
        record.completedAt = __lattice_env.stamp();
        record.durationMs = Math.max(
          0,
          Date.parse(record.completedAt) - Date.parse(record.requestedAt),
        );
        try {
          ctx.options?.log?.({ name, status: record.status });
        } catch (_) {}
      }
    });
  };

  __lattice_env.omitted = function omitted(ctx, name, message) {
    ctx.sources.push({
      name,
      status: "not_configured",
      message,
      requestedAt: __lattice_env.stamp(),
      data: null,
    });
    try {
      ctx.options?.log?.({ name, status: "not_configured" });
    } catch (_) {}
  };

  __lattice_env.link = function link(ctx, name, url) {
    const safe = __lattice_env.safeLink(url);
    if (safe && !ctx.links.some((x) => x.url === safe))
      ctx.links.push({ name, url: safe, verified: false });
  };
    return function initializeSection() {


  __lattice_env.VERSION = "2.1.1";

  // A loopback URL is only a transport location.  The local-proxy marker is
  // the verified capability; static localhost fixtures remain browser-only.
  __lattice_env.hasLocalBackend = !!window.LatticeRuntime?.hasLocalBackend?.(document, location);
  __lattice_env.isLocalPage = __lattice_env.hasLocalBackend;

  // One source-status taxonomy for lookup summaries, source cards and insights.
  window.LatticeSourceGroup = (s) => {
    const status = String(s?.status || "").toLowerCase();
    if (["ok", "data", "complete"].includes(status)) return "data";
    if (["not_found", "empty"].includes(status)) return "empty";
    if (["unavailable", "rate_limited", "cancelled", "forbidden", "unauthorized", "malformed", "invalid_credentials", "quota_exceeded", "provider_error", "timeout", "blocked", "error", "failed"].includes(status)) return "unavailable";
    return "not_checked";
  };

  __lattice_env.stamp = () => new Date().toISOString();

  __lattice_env.pause = (ms) => new Promise((r) => setTimeout(r, ms));

  __lattice_env.sensitive = /^(?:api[_-]?key|apikey|access[_-]?(?:token|key)|token|authorization|password|secret|key|hibp-api-key)$/i;


  // --- Candidate-hit page classification (accuracy core) -------------------
  // A 200 from the URL-status catalog proves nothing by itself. Each candidate
  // hit is verified with a bounded GET; the page is classified against a
  // per-host negative baseline (fetched once for a random non-existent
  // handle) plus conservative signature sets. Precision first: an uncertain
  // page stays "candidate"; only a byte/title match with the host's own
  // not-found page becomes a soft-404 negative.
  __lattice_env.NEG_BASE_KEY = "lattice.negbase.v1";

  __lattice_env.NEG_BASE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  __lattice_env.NEG_BASE_MAX_HOSTS = 400;

  __lattice_env.CHALLENGE_PAGE_RE = /just a moment|attention required|verify (?:that )?you are human|cf-chl|enable javascript and cookies|press & hold|are you a robot|unusual traffic|captcha (?:challenge|required)|access denied \| ?cloudflare|client challenge|checking your browser|browser check|ddos protection/i;

  __lattice_env.PARKED_PAGE_RE = /this domain (?:is |may be )?(?:for sale|parked)|domain (?:is )?for sale|buy this domain|parked free|future home of something quite special|is for sale \| sedo|afternic|hugedomains/i;

  __lattice_env.LOGIN_WALL_RE = /sign in to (?:continue|view|see|watch)|log ?in to (?:continue|view|see|watch)|create an account to (?:view|see|continue)|login required to (?:view|continue)/i;

  __lattice_env.LOGIN_URL_RE = /\/(?:login|signin|signup|auth)(?:\/|$|\?)/i;

  // Local pattern extraction shared by the Text module and the entity map.
  // Every match is a candidate, never a verified entity.
  __lattice_env.SOCIAL_HOSTS = {
    "twitter.com": null, "x.com": null, "instagram.com": null, "github.com": null,
    "gitlab.com": null, "tiktok.com": null, "t.me": null, "telegram.me": null,
    "reddit.com": "u", "youtube.com": "c", "facebook.com": null, "twitch.tv": null,
    "mastodon.social": null, "bsky.app": "profile", "vk.com": null, "ok.ru": null,
    "soundcloud.com": null, "steamcommunity.com": "id", "patreon.com": null,
    "medium.com": "@", "keybase.io": null, "behance.net": null, "dribbble.com": null,
    "threads.net": "@", "threads.com": "@", "linkedin.com": "in", "pinterest.com": null, "snapchat.com": "add",
    "kick.com": null, "linktr.ee": null, "about.me": null, "gitlab.io": null, "codeberg.org": null,
    "hackerone.com": null, "bugcrowd.com": null, "news.ycombinator.com": null, "lichess.org": "@", "chess.com": "member",
    "flickr.com": "people", "vimeo.com": null, "spotify.com": "user", "discord.gg": null, "tumblr.com": null,
  };

  __lattice_env.RESERVED_PATH_WORDS = new Set(["u", "user", "users", "c", "id", "p", "profile", "share", "shares", "search", "explore", "home", "settings", "login", "signup", "about", "help", "terms", "privacy", "watch", "video", "videos", "tag", "tags", "post", "posts", "status", "statuses", "intl", "i", "intent", "hashtag", "sharer", "channel", "results", "feed", "notifications", "messages", "compose", "groups", "pages", "events", "marketplace", "stories", "reel", "reels", "trending", "topics", "lists", "account", "accounts", "oauth", "api", "blog", "jobs", "careers", "download", "apps", "orgs", "organizations", "sponsors", "features", "pricing", "enterprise", "collections", "contact", "legal", "policies", "embed", "plugins", "dialog", "photo", "photos", "people", "public", "joinchat", "addstickers", "proxy", "web", "s", "r", "in", "company", "school", "watch", "playlist", "shorts", "live", "discover", "new", "submit", "item", "wiki", "issues", "pulls", "trending", "index.php", "profile.php", "story.php"]);
    };
  });
})(window.__LatticeFrontend);
