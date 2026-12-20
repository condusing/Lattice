// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.deepClassify = function deepClassify(value) {
    const s = String(value || "").trim();
    if (!s || s.length > 254) return null;
    if (/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,24}$/.test(s)) return "email";
    // "@name" typed as a seed is a handle; "@name@host" a fediverse handle.
    if (/^@[A-Za-z0-9_.-]{2,64}(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,24})?$/.test(s)) return "handle";
    if (/^[+]?[\d\s().-]{7,20}$/.test(s)) {
      const d = s.replace(/\D/g, "");
      if (d.length >= 10 && d.length <= 15) return "phone";
    }
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(s) && !s.split(".").some((n) => Number(n) > 255)) return "ip";
    if (/^[0-9a-fA-F:]{6,45}$/.test(s) && (s.includes("::") || /^([0-9a-fA-F]{1,4}:){7}/.test(s))) return "ip";
    let chain = null;
    try { chain = __lattice_env.detectCryptoChain(s); } catch (_) { chain = null; }
    // only an address that passes local validation is a crypto seed.
    if (chain) {
      let v = null;
      try { v = __lattice_env.validateCryptoAddress(s, chain); } catch (_) { v = null; }
      if (!v || v.valid !== false) return "crypto";
    }
    // Hex digests are artifacts, not usernames.
    if (/^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(s)) return "hash";
    if (/^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/.test(s)) return "domain";
    if (/^[A-Za-z0-9_.-]{2,64}$/.test(s)) return "handle";
    // Person-mode seeds, conservative by design; anything ambiguous stays a
    // handle or unknown. Street address: a line with a street-type keyword
    // and a number, or a "city, ST ZIP" form.
    if (
      s.length >= 8 && s.length <= 160 && /\s/.test(s) && /\d/.test(s) &&
      (/\b(?:st|sts|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|ct|court|way|pl|place|hwy|highway|sq|square|ter|terrace|trl|trail|apt|suite|ste|unit|fl|floor|rm|room|po\s*box)\b/i.test(s) ||
        /[A-Za-z .]+,\s*[A-Za-z]{2}\s+\d{5}(?:-\d{4})?$/.test(s))
    ) return "address";
    // Person or organization name: 2–4 alphabetic tokens, no digits.
    if (
      s.length >= 4 && s.length <= 80 && /\s/.test(s) && !/\d/.test(s) &&
      /^[A-Za-z][A-Za-z'’.-]*(?:\s+[A-Za-z][A-Za-z'’.-]*){1,3}$/.test(s)
    ) return "name";
    return null;
  };

  __lattice_env.deep = async function deep(ctx) {
    // defanged indicators (hxxp://, example[.]com) are refanged first so
    // typed seeds come out of threat-intel style pastes.
    const refanged = __lattice_env.refangText ? __lattice_env.refangText(String(ctx.query || "")) : { text: String(ctx.query || ""), replacements: 0 };
    const raw = refanged.text;
    const ents = __lattice_env.extractEntities(raw);
    const excluded = new Set(
      (Array.isArray(ctx.options.deepExcluded) ? ctx.options.deepExcluded : [])
        .map((v) => String(v).trim().toLowerCase())
        .filter(Boolean),
    );
    const findings = [], byKey = new Map();
    const attributes = [], edges = [], log = [];
    const nodeTypeFor = (confidence) => ({
      seed: "Seed",
      candidate: "Candidate",
      reported: "Reported",
      observed: "Observed",
      negative: "Negative",
      unknown: "Unknown",
    }[confidence] || "Unknown");
    const sourceRecordId = (s) => s?.recordId || ("record:" + String(s?.deepModule || s?.module || "provider") + ":" + String(s?.name || "unknown").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80));
    const adapterForSource = (s) => window.LatticeProviderAdapters?.forName?.(s?.name) || null;
    function addFinding(kind, value, round, confidence, via) {
      const v = String(value || "").trim();
      if (!v) return null;
      const key = kind + "\u0000" + v.toLowerCase();
      if (byKey.has(key)) {
        const f = byKey.get(key);
        if (via && via.length) f.via.push(...via);
        // A later, better-attested discovery of the same value upgrades a
        // candidate to reported (e.g. payload harvest finds the IP first as a
        // candidate, then the structured A/AAAA pivot confirms it as a
        // provider-reported answer). Never downgrades; seeds stay seeds.
        // Payload repetition is not corroboration. Promotion requires an
        // adapter-declared exact match; generic same-value discoveries stay
        // candidates even when they appear in another response.
        if (f.confidence === "candidate" && confidence === "reported" && via?.some((x) => x.exactMatch === true)) {
          f.confidence = "reported";
          f.nodeType = nodeTypeFor(f.confidence);
        }
        return f;
      }
      const f = {
        id: "n" + (findings.length + 1), kind, value: v, round,
        discoveredAt: __lattice_env.stamp(),
        confidence, nodeType: nodeTypeFor(confidence), entityType: kind,
        via: (via || []).slice(0, 12),
      };
      byKey.set(key, f);
      findings.push(f);
      return f;
    }
    // Seed round: everything extractable from the input, then the whole
    // input itself as a fallback for a single clean identifier.
    const seedPush = (kind, list) => {
      for (const v of list || [])
        addFinding(kind, v, 1, "seed", [{ module: "input", source: "pasted input" }]);
    };
    seedPush("email", ents.emails);
    seedPush("handle", ents.handles);
    seedPush("phone", ents.phones);
    // Freemail provider domains (gmail.com, outlook.com, …) are never seeded:
    // their infrastructure says nothing about the target. Use the IP/Domain
    // module directly if you genuinely want the provider's records.
    seedPush("domain", (ents.domains || []).filter((d) => !__lattice_env.DEEP_FREEMAIL.has(String(d).toLowerCase())));
    // Mail domains of non-freemail addresses (the extractor lists only
    // standalone domain mentions, so an email's host is added here once).
    seedPush("domain", (ents.emails || []).map((e) => String(e).split("@")[1]?.toLowerCase()).filter((d) => d && !__lattice_env.DEEP_FREEMAIL.has(d)));
    seedPush("ip", [...ents.ipv4, ...ents.ipv6]);
    seedPush("crypto", (__lattice_env.CRYPTO_ENTITY_KEYS || ["bitcoin", "ethereum", "litecoin", "dogecoin"]).flatMap((k) => ents[k] || []));
    // Hashes are recorded as typed seeds for the graph and timeline; no
    // lookup runs on them inside Deep Dive.
    seedPush("hash", [...(ents.md5 || []), ...(ents.sha1 || []), ...(ents.sha256 || [])]);
    // Hosts from pasted URLs become domain seeds: a profile or page link
    // points at infrastructure worth checking. Only the host is investigated
    // — the full URL never becomes a node, and freemail provider hosts are
    // skipped for the same reason as above.
    {
      const urlHosts = new Set();
      for (const u of ents.urls || []) {
        try {
          const host = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u + "/").hostname.toLowerCase().replace(/^www\./, "");
          if (host) urlHosts.add(host);
        } catch (_) {}
      }
      seedPush("domain", [...urlHosts].filter((d) => !__lattice_env.DEEP_FREEMAIL.has(d)));
    }
    // Person-mode seeds: whole lines that classify as a person/organization
    // name or a street address, so mixed pastes keep their person seeds.
    // Pattern-matched name lines can be false positives; they stay removable
    // guess-tier seeds.
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (t.length < 4 || t.length > 160) continue;
      const k = __lattice_env.deepClassify(t);
      if (k === "name" || k === "address") seedPush(k, [t]);
    }
    if (!findings.length) {
      const kind = __lattice_env.deepClassify(raw);
      if (kind) addFinding(kind, raw.trim(), 1, "seed", [{ module: "input", source: "input target" }]);
    }
    const seeds = findings.filter((f) => !excluded.has(f.value.toLowerCase()));
    if (!findings.length)
      ctx.notes.push(
        "No usable starting identifiers were found in this input. Deep Dive works from emails, usernames, phone numbers, domains, IPs, crypto addresses, person or organization names, and street addresses.",
      );
    for (const f of findings)
      if (excluded.has(f.value.toLowerCase())) f.excluded = true;
    const maxRounds = Math.min(4, Math.max(1, Number(ctx.options.deepRounds) || 2));
    const budgetCap = Math.min(600, Math.max(20, Number(ctx.options.deepBudget) || 150));
    const handleScan = new Map(); // finding id -> username scan share
    const urlCatalog = { enabled: ctx.options.deepCatalog === true && !ctx.options.localOnly, attempted: 0, completed: 0, notAttempted: 0, pageFetchAttempts: 0 };
    const perRoundCaps = { handle: 3, domain: 4, ip: 3, email: 2, phone: 2, crypto: 2, ens: 2, hash: 2 };
    const roundKinds = {}; // round → {kind → count}
    const processed = new Set();
    let pending = seeds.slice(), round = 1, stoppedReason = "complete";
    const logEv = (msg) => {
      if (log.length < 400) log.push({ at: __lattice_env.stamp(), message: msg });
      if (ctx.log) ctx.log(msg);
    };
    if (!pending.length) logEv("No usable starting identifiers were found in the input.");
    const describe = (f) => (__lattice_env.DEEP_KIND_META[f.kind] || { label: f.kind }).label + " " + (f.value.length > 28 ? f.value.slice(0, 27) + "…" : f.value);
    function discover(kind, value, fromFinding, viaModule, viaText, confidence, roundNow, capOverride, bucket, provenance = {}) {
      const caps = (roundKinds[roundNow + 1] ||= {});
      // capOverride raises the limit; bucket counts separately per pivot
      // source so one fan-out (name variants) cannot starve another
      // (GitHub search hits) inside the same round.
      const capKey = bucket || kind;
      if ((caps[capKey] || 0) >= (capOverride || perRoundCaps[kind] || 2)) return null;
      const f = addFinding(kind, value, roundNow + 1, confidence, [
        { module: viaModule, source: viaText },
      ]);
      if (!f || f.round !== roundNow + 1) return null;
      caps[capKey] = (caps[capKey] || 0) + 1;
      const adapter = window.LatticeProviderAdapters?.forName?.(viaText) || null;
      edges.push({
        id: "e" + (edges.length + 1), from: fromFinding.id, to: f.id,
        type: "discovered-by", relation: "Discovered-by", via: viaText,
        sourceRecordId: "record:" + String(viaModule || "unknown") + ":" + String(viaText || "unknown").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80),
        providerId: adapter?.id || null, module: viaModule || null, round: roundNow + 1,
        requestStatus: provenance.requestStatus || "ok", timestamp: provenance.timestamp || __lattice_env.stamp(),
        confidence, exactMatch: provenance.exactMatch === true,
        evidenceSummary: String(viaText || "").slice(0, 240),
      });
      return f;
    }
    function harvestAttributes(f, child, roundNow) {
      for (const s of child.sources) {
        if (!["ok", "complete", "data"].includes(String(s.status || "").toLowerCase())) continue;
        const d = s.data;
        if (!d || typeof d !== "object" || Array.isArray(d)) continue;
        for (const [k, v] of Object.entries(d)) {
          if (["note", "notice", "caveat", "privacy"].includes(k)) continue;
          const label = __lattice_env.DEEP_ATTR_LABELS[k];
          if (!label || v === null || v === undefined || v === "") continue;
          const str = String(v).trim().slice(0, 140);
          if (!str) continue;
          if (__lattice_env.DEEP_HANDLE_KEYS.has(k) && str.toLowerCase() === f.value.toLowerCase()) {
            f.via.push({ module: child.module, source: s.name, sourceRecordId: sourceRecordId(s), status: "reported this handle", exactMatch: true });
            if (f.confidence === "candidate" || f.confidence === "seed") {
              f.confidence = "reported";
              f.nodeType = nodeTypeFor(f.confidence);
            }
            continue;
          }
          if (attributes.length < 200)
            attributes.push({
              label, value: str, seedId: f.id, seedValue: f.value, source: s.name,
              sourceRecordId: sourceRecordId(s), providerId: s.providerId || adapterForSource(s)?.id || null,
              evidenceGroup: adapterForSource(s)?.evidenceGroup || String(s.name || "unknown"),
              round: roundNow, requestStatus: s.status, timestamp: s.completedAt || s.requestedAt || null,
            });
        }
      }
      const scan = child.local && child.local.catalogScan;
      if (scan && Array.isArray(scan.candidateMatches)) {
        for (const c of scan.candidateMatches.slice(0, 12)) {
          const site = c.site || c.platform || c.name || "catalog site";
          attributes.push({
            label: "platform candidate", value: String(site) + (c.confidence ? " · " + c.confidence : ""),
            seedId: f.id, seedValue: f.value, source: "username URL catalog (page-verified)",
            round: roundNow,
          });
        }
        if (scan.candidateMatches.length) {
          f.via.push({ module: "username", source: "URL catalog", status: scan.candidateMatches.length + " page-verified candidate(s)", sites: scan.candidateMatches.slice(0, 50).map((c) => ({ site: c.site || c.platform || c.name || null, url: c.profileUrl || c.url || null })) });
          if (f.confidence !== "reported") {
            f.confidence = "candidate";
            f.nodeType = nodeTypeFor(f.confidence);
          }
        }
      }
    }
    // ---- Payload identifier harvesting ----
    // Provider-reported bios, descriptions and URLs often contain NEW
    // identifiers (a contact email in a bio, a linked domain). Each child
    // response payload is scanned locally with the same extractor the Text
    // module uses, and matches become candidate findings whose discovery
    // path names the reporting source — a lead to verify, never a confirmed
    // link. Bounded: 60KB of payload per child, the shared "harvested" bucket
    // cap (8 per round), and every other cap/filter still applies. Phone
    // numbers are deliberately NOT harvested from payloads: bare digit runs
    // in JSON are usually IDs, and treating them as phone numbers would
    // manufacture false leads.
    function harvestPayloadEntities(f, child, roundNow, discoveries) {
      // Settings > Search can leave payload-harvested candidate leads out.
      if (ctx.options.deepHarvestCandidates === false) return;
      if (ctx.sources.length >= budgetCap) return;
      let scanned = 0;
      for (const s of child.sources) {
        if (scanned >= 60000) break;
        if (!["ok", "complete", "data"].includes(String(s.status || "").toLowerCase())) continue;
        if (!s.data || typeof s.data !== "object") continue;
        // Harvest only explicitly allowlisted normalized fields. Never scan
        // arbitrary free-form provider payloads for identifiers.
        const harvestable = Object.fromEntries(Object.entries(s.data).filter(([key]) => Object.hasOwn(__lattice_env.DEEP_ATTR_LABELS, key)));
        let blob;
        try { blob = JSON.stringify(harvestable); } catch (_) { continue; }
        if (!blob) continue;
        scanned += Math.min(blob.length, 20000); // charge only the bytes actually examined below
        const found = __lattice_env.extractEntities(blob.slice(0, 20000));
        const viaText = "reported in the " + s.name + " response — a lead, not a link";
        for (const e of found.emails || []) {
          const d = discover("email", e, f, child.module, viaText, "candidate", roundNow, 8, "harvested");
          if (d) { discoveries.push(d); logEv("Harvest: email “" + e + "” reported by " + s.name + " (candidate)."); }
        }
        for (const h of found.handles || []) {
          if (h.toLowerCase() === f.value.toLowerCase()) continue;
          const d = discover("handle", h, f, child.module, viaText, "candidate", roundNow, 8, "harvested");
          if (d) { discoveries.push(d); logEv("Harvest: handle “" + h + "” reported by " + s.name + " (candidate)."); }
        }
        const hosts = new Set((found.domains || []).map((d) => String(d).toLowerCase()));
        for (const u of found.urls || []) {
          try { hosts.add(new URL(u).hostname.toLowerCase().replace(/^www\./, "")); } catch (_) {}
        }
        for (const dom of hosts) {
          if (dom === String(f.value).toLowerCase()) continue;
          if (__lattice_env.DEEP_FREEMAIL.has(dom)) continue;
          const d = discover("domain", dom, f, child.module, viaText, "candidate", roundNow, 8, "harvested");
          if (d) { discoveries.push(d); logEv("Harvest: domain " + dom + " reported by " + s.name + " (candidate)."); }
        }
        for (const ip of found.ipv4 || []) {
          const d = discover("ip", ip, f, child.module, viaText, "candidate", roundNow, 8, "harvested");
          if (d) { discoveries.push(d); logEv("Harvest: IP " + ip + " reported by " + s.name + " (candidate)."); }
        }
      }
    }
    // ---- Person mode: name and street-address seeds ----
    // These kinds have no standalone module. A name fans out to clearly
    // labeled handle-variant guesses plus public GitHub/web searches; an
    // address is geocoded to a canonical form and coordinates. None of this
    // can prove anything about a person — every discovery stays a candidate.
    async function personSeedChecks(f, roundNow, discoveries) {
      const tagLast = (name) => {
        for (let i = ctx.sources.length - 1; i >= 0; i--) {
          const s = ctx.sources[i];
          if (s.name === name && s.deepSeed == null) {
            s.deepSeed = f.id; s.deepModule = "deep"; s.deepRound = roundNow;
            return s;
          }
        }
        return null;
      };
      if (f.kind === "name") {
        const tokens = f.value.split(/\s+/).filter(Boolean);
        const first = (tokens[0] || "").replace(/[^A-Za-z]/g, "").toLowerCase();
        const last = (tokens[tokens.length - 1] || "").replace(/[^A-Za-z]/g, "").toLowerCase();
        let made = 0;
        if (first && last && first !== last) {
          for (const v of [first + last, first + "." + last, first + "_" + last, first + "-" + last, first[0] + last]) {
            if (made >= 6) break;
            if (!/^[A-Za-z0-9_.-]{2,64}$/.test(v)) continue;
            const d = discover("handle", v, f, "deep", "handle variant of the name — reuse is a guess, not a link", "candidate", roundNow, 6, "nameVariant");
            if (d) { discoveries.push(d); made++; logEv("Pivot: name variant “" + v + "” → username checks (candidate)."); }
          }
        }
        logEv("Searching public GitHub profiles for the name…");
        const gh = await __lattice_env.source(
          ctx, "GitHub name search",
          "https://api.github.com/search/users?q=" + encodeURIComponent('"' + f.value + '"') + "&per_page=5",
          {},
          (d) => {
            const items = (d && Array.isArray(d.items) ? d.items : []).slice(0, 5);
            if (!items.length) return null;
            return { profiles: items.map((x) => ({ login: x.login || null, profileUrl: x.html_url || null })) };
          },
        );
        tagLast("GitHub name search");
        if (gh && Array.isArray(gh.profiles)) {
          // GitHub search matches loosely; only the top hits become pivot
          // handles (the rest stay listed as attributes).
          for (const p of gh.profiles.slice(0, 3)) {
            if (!p.login) continue;
            const d = discover("handle", p.login, f, "deep", "GitHub profile-search hit for the name — unverified candidate", "candidate", roundNow, 3, "ghHit");
            if (d) { discoveries.push(d); logEv("Pivot: GitHub search hit “" + p.login + "” → username checks (candidate)."); }
            if (attributes.length < 200)
              attributes.push({ label: "GitHub profile-search hit", value: p.login + (p.profileUrl ? " · " + p.profileUrl : ""), seedId: f.id, seedValue: f.value, source: "GitHub name search", round: roundNow });
          }
        }
        if (ctx.options.deepWebSearch !== false) {
          logEv("Running an exact-phrase web search for the name (DuckDuckGo)…");
          await __lattice_env.source(
            ctx, "Web exact-phrase search (DuckDuckGo)",
            "https://lite.duckduckgo.com/lite/?q=" + encodeURIComponent('"' + f.value + '"'),
            { text: true },
            (html) => {
              const results = [];
              for (const m of String(html || "").matchAll(/<a\b([^>]*\bclass=["']result-link["'][^>]*)>([\s\S]*?)<\/a>/gi)) {
                if (results.length >= 8) break;
                const hrefMatch = m[1] && m[1].match(/\bhref=["']([^"']+)["']/i);
                if (!hrefMatch) continue;
                let href = hrefMatch[1];
                try {
                  if (/duckduckgo\.com\/l\/|uddg=/.test(href)) {
                    const u = new URL(href.startsWith("//") ? "https:" + href : href, "https://lite.duckduckgo.com/");
                    const target = u.searchParams.get("uddg");
                    if (target) href = target;
                  }
                } catch (_) {}
                const title = String(m[2]).replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
                if (href && title) results.push({ title: title.slice(0, 140), url: href.slice(0, 300) });
              }
              const normalized = window.LatticeProviderAdapters?.normalizeSearchResults?.(
                results.map((x) => ({ ...x, provider: "DuckDuckGo exact-phrase search" })),
              ) || [];
              return normalized.length ? { results: normalized } : null;
            },
          );
          const web = tagLast("Web exact-phrase search (DuckDuckGo)");
          if (web && web.status === "ok" && web.data && Array.isArray(web.data.results)) {
            for (const r of web.data.results.slice(0, 8)) {
              if (attributes.length >= 200) break;
              let host = String(r.url || "");
              try { host = new URL(r.url).hostname; } catch (_) {}
              attributes.push({
                label: "web mention", value: String(r.title || "").slice(0, 100) + " · " + host,
                seedId: f.id, seedValue: f.value, source: "DuckDuckGo exact-phrase search", round: roundNow,
              });
            }
          }
        }
      } else if (f.kind === "address") {
        logEv("Geocoding the address (OpenStreetMap)…");
        await __lattice_env.source(
          ctx, "Address geocoding (OpenStreetMap)",
          "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=0&q=" + encodeURIComponent(f.value),
          {},
          (d) => {
            const hit = Array.isArray(d) && d[0];
            if (!hit) return null;
            return {
              canonicalForm: hit.display_name || null,
              latitude: hit.lat || null,
              longitude: hit.lon || null,
              featureType: [hit.class, hit.type].filter(Boolean).join(" / ") || null,
            };
          },
        );
        tagLast("Address geocoding (OpenStreetMap)");
        for (const s of ctx.sources) {
          if (s.name !== "Address geocoding (OpenStreetMap)" || s.status !== "ok" || !s.data) continue;
          if (s.data.canonicalForm && attributes.length < 200)
            attributes.push({ label: "canonical address form", value: String(s.data.canonicalForm).slice(0, 140), seedId: f.id, seedValue: f.value, source: "OpenStreetMap", round: roundNow });
          if (s.data.latitude && s.data.longitude && attributes.length < 200)
            attributes.push({ label: "coordinates", value: String(s.data.latitude) + ", " + String(s.data.longitude), seedId: f.id, seedValue: f.value, source: "OpenStreetMap", round: roundNow });
          if (s.data.canonicalForm)
            f.via.push({ module: "deep", source: "OpenStreetMap", status: "geocoded to a mapped place" });
        }
      }
    }
    // ---- Orchestration: bounded concurrency per round ----
    // Up to `deepConcurrency` identifiers (1–4, default 3) are investigated at
    // once; each child module keeps its own request slots. Person-mode checks
    // share the deep context, so they run one at a time behind a lock. The
    // source-record threshold is still checked before every child starts.
    const concurrency = Math.min(4, Math.max(1, Number(ctx.options.deepConcurrency) || 3));
    const moduleGraphs = [];
    // Profile URLs found along the way, for the profile fingerprint pass.
    const fpHits = [];
    // Profile URL -> the handle finding whose lookup reported it (backlink leads).
    const fpHitFrom = new Map();
    let personLock = Promise.resolve();
    async function investigate(f, roundNow, discoveries) {
      const meta = __lattice_env.DEEP_KIND_META[f.kind];
      if (!meta) return;
      if (!meta.module) {
        // Person-mode seeds (name, street address) have no standalone
        // module; their checks and pivots run inline. Hash and ENS findings
        // are recorded without a lookup.
        const run = personLock.then(() => personSeedChecks(f, roundNow, discoveries));
        personLock = run.catch(() => {});
        await run;
        f.checked = f.kind === "name" || f.kind === "address";
        return;
      }
      const childModule = meta.module;
      logEv("Running " + childModule + " checks on " + describe(f) + "…");
      const child = __lattice_env.context(childModule, f.value, {
        ...ctx.options,
        suppressBreachProviders: childModule === "email",
        usernameCatalog: childModule === "username" ? ctx.options.deepCatalog === true : false,
        subdomainScan: childModule === "ip" ? false : ctx.options.subdomainScan,
        log: (ev) => {
          if (ev && typeof ev === "object" && ev.name)
            logEv("· " + ev.name + " → " + String(ev.status || "").replace(/_/g, " "));
          else if (typeof ev === "string" && ev)
            logEv("· " + ev);
        },
      });
      try {
        await __lattice_env.impl[childModule](child);
        if (
          ["username", "email", "phone"].includes(childModule) &&
          child.options.useKeyed && child.options.useFootprint
        ) {
          logEv("Checking registered platforms for " + describe(f) + "…");
          await __lattice_env.footprint(child);
        }
      } catch (e) {
        child.fatal = e && e.message;
        logEv("· " + describe(f) + ": " + String(child.fatal || "check failed").slice(0, 160));
      }
      if (childModule === "username" && child.local?.catalogScan) {
        const c = child.local.catalogScan;
        urlCatalog.attempted += Number(c.sitesAttempted || 0);
        urlCatalog.completed += Number(c.sitesChecked || 0);
        urlCatalog.notAttempted += Number(c.notAttempted || 0);
        urlCatalog.pageFetchAttempts += Number(c.pageFetchAttempts || 0);
      }
      for (const s of child.sources) {
        s.deepSeed = f.id; s.deepModule = childModule; s.deepRound = roundNow;
        ctx.sources.push(s);
      }
      for (const n of child.notes) ctx.notes.push(n);
      for (const l of child.links) ctx.links.push(l);
      if (child.local?.graph && Array.isArray(child.local.graph.entities)) moduleGraphs.push({ seedId: f.id, module: childModule, graph: child.local.graph });
      // Scan share for username rarity (unknown sites excluded by mergeSites).
      if (childModule === "username" && child.local?.siteSummary?.rarity?.scan) handleScan.set(f.id, child.local.siteSummary.rarity.scan);
      if (childModule === "username" && child.local?.siteSummary && window.LatticeFingerprints && fpHits.length < 200) { const hs = window.LatticeFingerprints.hitsFromSummary(child.local.siteSummary, 40); fpHits.push(...hs); for (const hh of hs) if (!fpHitFrom.has(hh.url)) fpHitFrom.set(hh.url, f.id); }
      f.checked = !child.fatal;
      if (child.fatal) f.checkError = String(child.fatal).slice(0, 240);
      harvestAttributes(f, child, roundNow);
      harvestPayloadEntities(f, child, roundNow, discoveries);
      // Structured pivots — conservative by design.
      try {
        if (f.kind === "email" && /@/.test(f.value)) {
          const [localPart, domain] = f.value.toLowerCase().split("@");
          if (
            localPart && !__lattice_env.DEEP_ROLE_LOCALS.has(localPart) &&
            /^[A-Za-z0-9_.-]{2,64}$/.test(localPart)
          ) {
            const d = discover("handle", localPart, f, "email", "email local part — handle reuse is a guess, not a link", "candidate", roundNow);
            if (d) { discoveries.push(d); logEv("Pivot: local part “" + localPart + "” → username checks (candidate)."); }
          }
          if (domain && !__lattice_env.DEEP_FREEMAIL.has(domain)) {
            const d = discover("domain", domain, f, "email", "domain from email address (not a freemail provider)", "candidate", roundNow);
            if (d) { discoveries.push(d); logEv("Pivot: domain " + domain + " → domain checks (candidate)."); }
          }
        }
        if (f.kind === "domain") {
          const ips = [];
          for (const s of child.sources) {
            if (s.name !== "DNS A" || !s.data || !Array.isArray(s.data.records)) continue;
            for (const r of s.data.records)
              if (r && r.data && /^(\d{1,3}\.){3}\d{1,3}$/.test(String(r.data)) && ips.length < 3)
                ips.push(String(r.data));
          }
          for (const ip of [...new Set(ips)]) {
            const d = discover("ip", ip, f, "ip", "A record resolved for this domain", "reported", roundNow, undefined, undefined, { exactMatch: true });
            if (d) { discoveries.push(d); logEv("Pivot: A record " + ip + " → IP checks."); }
          }
          // AAAA answers pivot the same way — an IPv6 address the domain
          // actually resolves to is provider-reported infrastructure.
          const v6 = [];
          for (const s of child.sources) {
            if (s.name !== "DNS AAAA" || !s.data || !Array.isArray(s.data.records)) continue;
            for (const r of s.data.records)
              if (r && r.data && /^[0-9a-fA-F:]{6,45}$/.test(String(r.data)) && String(r.data).includes(":") && v6.length < 3)
                v6.push(String(r.data).toLowerCase());
          }
          for (const ip of [...new Set(v6)]) {
            const d = discover("ip", ip, f, "ip", "AAAA record resolved for this domain", "reported", roundNow, undefined, undefined, { exactMatch: true });
            if (d) { discoveries.push(d); logEv("Pivot: AAAA record " + ip + " → IP checks."); }
          }
        }
        if (f.kind === "crypto") {
          // A primary ENS name whose forward record resolves back to the
          // address is provider-reported; anything else stays a candidate.
          const ens = child.local?.onChainSummary?.ensName;
          if (ens && ens.value) {
            const exact = ens.forwardResolvesToAddress === true;
            const d = discover("ens", ens.value, f, "crypto", "reverse ENS name reported by " + ens.source, exact ? "reported" : "candidate", roundNow, undefined, undefined, { exactMatch: exact });
            if (d) { discoveries.push(d); logEv("Pivot: ENS name " + ens.value + " recorded" + (exact ? " (forward record matches)." : " (candidate).")); }
          }
          if (child.local?.chainLabel && attributes.length < 200)
            attributes.push({ label: "chain", value: child.local.chainLabel + (child.local.validation?.checksum ? " · checksum " + child.local.validation.checksum : ""), seedId: f.id, seedValue: f.value, source: "local address validation", round: roundNow });
        }
      } catch (_) {}
    }
    // Runs one batch with at most `concurrency` children in flight. Returns
    // false when the batch stopped early (budget or cancellation).
    async function runBatch(list, roundNow, discoveries) {
      const queue = list.slice();
      let stopped = false;
      const worker = async () => {
        while (queue.length && !stopped) {
          if (ctx.signal?.aborted) { stoppedReason = "cancelled"; stopped = true; return; }
          const f = queue.shift();
          if (processed.has(f.id)) continue;
          if (ctx.sources.length >= budgetCap) {
            stoppedReason = "budget";
            logEv("Source-record threshold reached (" + budgetCap + "); stopping before " + describe(f) + ".");
            stopped = true;
            return;
          }
          processed.add(f.id);
          f.investigatedRound = roundNow;
          await investigate(f, roundNow, discoveries);
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, queue.length)) }, worker));
      return !stopped;
    }
    while (round <= maxRounds && pending.length) {
      if (ctx.signal?.aborted) { stoppedReason = "cancelled"; break; }
      logEv("Round " + round + " of " + maxRounds + " — investigating " + pending.length + " identifier" + (pending.length === 1 ? "" : "s") + (concurrency > 1 ? " (up to " + concurrency + " at a time)" : "") + ".");
      const discoveries = [];
      await runBatch(pending, round, discoveries);
      if (stoppedReason !== "complete") break;
      if (round >= maxRounds) { logEv("Configured round limit (" + maxRounds + ") reached."); break; }
      pending = discoveries.filter((d) => !processed.has(d.id));
      if (!pending.length) { logEv("No new pivotable identifiers were discovered; investigation finished early."); break; }
      logEv("Discovered " + pending.length + " new identifier" + (pending.length === 1 ? "" : "s") + " to pivot on.");
      round++;
    }
    // ---- Opt-in pivot hop ----
    // One extra, capped hop over identifiers discovered in the last round
    // that the round limit left unchecked. Off by default; never runs in
    // Local-only mode; discoveries made during the hop are recorded but not
    // pivoted further.
    const hopCap = Math.min(10, Math.max(1, Number(ctx.options.deepPivotHopCap) || 6));
    const pivotHop = { enabled: ctx.options.deepPivotHop === true, cap: hopCap, ran: 0, identifiers: [], skippedReason: null };
    if (pivotHop.enabled) {
      const left = findings.filter((f) => !processed.has(f.id) && !f.excluded && __lattice_env.DEEP_KIND_META[f.kind]?.module);
      if (ctx.options.localOnly) pivotHop.skippedReason = "Local-only mode";
      else if (stoppedReason !== "complete") pivotHop.skippedReason = "Investigation stopped (" + stoppedReason + ")";
      else if (!left.length) pivotHop.skippedReason = "No unchecked discoveries";
      else {
        const rank = { reported: 0, candidate: 1 };
        const batch = left.sort((a, b) => (rank[a.confidence] ?? 2) - (rank[b.confidence] ?? 2) || a.round - b.round).slice(0, hopCap);
        logEv("Pivot hop: checking " + batch.length + " unchecked discover" + (batch.length === 1 ? "y" : "ies") + " (cap " + hopCap + ").");
        await runBatch(batch, maxRounds + 1, []);
        pivotHop.ran = batch.filter((f) => processed.has(f.id)).length;
        pivotHop.identifiers = batch.filter((f) => processed.has(f.id)).map((f) => f.value);
      }
    }
    // ---- Optional catalog sweep (explicit opt-in; runs after the rounds) ----
    // Reuses the standalone adapters — WhatsMyName, Maigret, Sherlock on
    // handles, Holehe on emails — with their own per-site caps and states.
    // Site probes here are NOT part of the round budget above; the sweep is
    // bounded by its handle/email caps instead and every candidate stays an
    // unverified lead (attributes + provenance only, never graph nodes).
    const sweep = { mode: "off", handles: [], emails: [], adapterRecords: 0, unknownAdapters: 0, sitesAttempted: 0, sitesCompleted: 0, sitesUnknown: 0, sitesNotRun: 0, sitesUnsupported: 0, holeheAttempted: 0, holeheInterpretable: 0, holeheUnknown: 0, holeheNotRun: 0, holeheUnspecified: 0, candidates: 0 };
    const sweepMode = String(ctx.options.deepSweep || "off");
    if (sweepMode !== "off" && !ctx.options.localOnly && !ctx.signal?.aborted) {
      const sweepRank = { seed: 0, reported: 1, candidate: 2 };
      const sweepableHandles = (sweepMode === "all"
        ? findings
            .filter((f) => f.kind === "handle" && !f.excluded)
            .sort((a, b) => (a.round - b.round) || ((sweepRank[a.confidence] ?? 3) - (sweepRank[b.confidence] ?? 3)))
        : findings.filter((f) => f.kind === "handle" && f.round === 1 && !f.excluded)
      ).slice(0, sweepMode === "all" ? 4 : 2);
      const sweepEmails = findings.filter((f) => f.kind === "email" && f.round === 1 && !f.excluded).slice(0, 2);
      if (!sweepableHandles.length && !sweepEmails.length) {
        logEv("Catalog sweep requested, but no eligible handle or email identifier was found; nothing to sweep.");
      } else {
        sweep.mode = sweepMode;
        logEv(
          "Catalog sweep: WhatsMyName, Maigret and Sherlock on " + sweepableHandles.length +
          " handle(s); Holehe on " + sweepEmails.length + " email(s). Site probes here run outside the round budget and every candidate stays unverified.",
        );
        const sweepLog = (ev) => {
          if (ev && typeof ev === "object" && ev.name)
            logEv("· " + ev.name + " → " + String(ev.status || "").replace(/_/g, " "));
          else if (typeof ev === "string" && ev)
            logEv("· " + ev);
        };
        for (const f of sweepableHandles) {
          if (ctx.signal?.aborted) { stoppedReason = "cancelled"; break; }
          logEv("Sweep: username catalogs on " + describe(f) + " — " + f.confidence + " finding from round " + f.round + "…");
          const sctx = __lattice_env.context("username", f.value, {
            ...ctx.options,
            useWmn: true, useMaigret: true, useSherlock: true, useHolehe: false,
            deepSweep: "off", deepRounds: 1, deepBudget: 20,
            log: sweepLog,
          });
          // Catalogs only: the sweep deliberately does NOT re-run the base
          // username module's provider checks. Every disclosure (Before you
          // run, the source plan, the run log) describes the sweep as
          // WhatsMyName + Maigret + Sherlock on handles (Holehe on emails).
          try {
            const mode = __lattice_env.usernameCatalogScan ? await __lattice_env.usernameCatalogScan(sctx, { withUrlCatalog: false, withApi: false }) : "fallback";
            if (mode === "fallback") {
              await __lattice_env.wmnLookup(sctx);
              await __lattice_env.integratedCatalogLookup(sctx, "maigret");
              await __lattice_env.integratedCatalogLookup(sctx, "sherlock");
            }
          } catch (e) { sctx.fatal = e && e.message; }
          sweep.handles.push(f.value);
          for (const s of sctx.sources) {
            s.deepSeed = f.id; s.deepModule = "username"; s.deepRound = round; s.deepSweep = true;
            sweep.adapterRecords++;
            if (!s.data) sweep.unknownAdapters++;
            sweep.sitesAttempted += Number(s.data?.attempted || 0);
            sweep.sitesCompleted += Number(s.data?.completed || 0);
            if (s.data) {
              sweep.sitesUnknown += (s.data.results || []).filter(x => !["candidate", "found", "not_found"].includes(x?.status)).length;
              sweep.sitesNotRun += Math.max(0, Number(s.data.eligible || 0) - Number(s.data.attempted || 0));
              sweep.sitesUnsupported += Math.max(0, Number(s.data.unsupported ?? (Number(s.data.totalDefinitions || 0) - Number(s.data.eligible || 0))));
            }
            ctx.sources.push(s);
          }
          for (const s of sctx.sources) {
            if (s.status !== "ok" || !s.data || !Array.isArray(s.data.results)) continue;
            if (s.name !== "WhatsMyName content checks" && s.name !== "Maigret catalog checks" && s.name !== "Sherlock catalog checks") continue;
            const cands = s.data.results.filter((x) => x && (x.status === "candidate" || x.status === "found"));
            sweep.candidates += cands.length;
            for (const c of cands) if (fpHits.length < 200 && typeof (c.profileUrl || c.url) === "string" && !c.username) fpHits.push({ site: String(c.name || c.id || "site"), url: c.profileUrl || c.url, confidence: s.name === "WhatsMyName content checks" ? "medium" : "low", status: "candidate" });
            if (cands.length) {
              for (const c of cands.slice(0, 12)) {
                if (attributes.length >= 200) break;
                attributes.push({
                  label: "catalog candidate (unverified)",
                  value: String(c.name || c.id || "site") + (c.url ? " · " + c.url : ""),
                  seedId: f.id, seedValue: f.value, source: s.name, round,
                });
              }
              f.via.push({ module: "username", source: s.name, status: cands.length + " unverified candidate site(s)", sites: cands.slice(0, 50).map((c) => ({ site: c.name || c.id || null, url: c.profileUrl || c.url || null })) });
              if (f.confidence !== "reported") {
                f.confidence = "candidate";
                f.nodeType = nodeTypeFor(f.confidence);
              }
            }
          }
        }
        for (const f of sweepEmails) {
          if (ctx.signal?.aborted) { stoppedReason = "cancelled"; break; }
          logEv("Sweep: Holehe on " + describe(f) + "…");
          const hctx = __lattice_env.context("email", f.value, {
            ...ctx.options, useHolehe: true, deepSweep: "off",
            log: sweepLog,
          });
          try { await __lattice_env.holeheLookup(hctx); } catch (e) { hctx.fatal = e && e.message; }
          sweep.emails.push(f.value);
          for (const s of hctx.sources) {
            s.deepSeed = f.id; s.deepModule = "email"; s.deepRound = round; s.deepSweep = true;
            sweep.adapterRecords++;
            if (!s.data) sweep.unknownAdapters++;
            for (const result of s.data?.results || []) {
              if (result.attempted === true) {
                sweep.holeheAttempted++;
                if (result.state === "reported" || result.state === "negative") sweep.holeheInterpretable++;
                else sweep.holeheUnknown++;
              } else if (result.attempted === false) sweep.holeheNotRun++;
              else sweep.holeheUnspecified++;
            }
            ctx.sources.push(s);
          }
          const rec = hctx.sources.find((s) => s.name === "Holehe email checks");
          if (rec && rec.status === "ok" && rec.data && Array.isArray(rec.data.results)) {
            const reported = rec.data.results.filter((x) => x && x.state === "reported");
            const negative = rec.data.results.filter((x) => x && x.state === "negative");
            const unknown = rec.data.results.filter((x) => x && x.state === "unknown");
            sweep.candidates += reported.length;
            for (const x of reported.slice(0, 12)) {
              if (attributes.length >= 200) break;
              attributes.push({
                label: "registered on (provider-reported, unverified)", value: String(x.platform || "?"),
                seedId: f.id, seedValue: f.value, source: "Holehe", round,
              });
            }
            if (reported.length) {
              f.via.push({ module: "email", source: "Holehe", status: reported.length + " platform(s) reported this address — unverified", sites: reported.slice(0, 50).map((x) => String(x.platform || x.name || "")).filter(Boolean) });
              if (f.confidence !== "reported") {
                f.confidence = "candidate";
                f.nodeType = nodeTypeFor(f.confidence);
              }
            }
            if (negative.length)
              f.via.push({
                module: "email", source: "Holehe", supports: false,
                status: negative.length + " platform(s) reported not registered; " + unknown.length + " unknown — unknown is not negative",
              });
          }
        }
        ctx.notes.push(
          "The catalog sweep ran the integrated catalogs outside the round budget. Sweep candidates are content and status matches and provider reports — unverified leads to check by hand, never proof that an account exists or that identifiers belong together.",
        );
      }
    }
    // ---- Merged entity graph with source attribution ----
    // Findings and discovery links, plus what each child module emitted
    // (crypto chain/ENS links and the like). Every entity and link lists the
    // sources that reported it; correlated sources are not independent.
    // ---- Profile fingerprints ----
    // Public profile details of the accounts found (and Gravatar for the
    // email identifiers), compared pairwise. Matches become observed graph
    // edges from "profile fingerprint"; no finding's confidence changes.
    if (!ctx.signal?.aborted && __lattice_env.profileFingerprints) {
      const fpEmails = findings.filter((f) => f.kind === "email" && !f.excluded).map((f) => f.value).slice(0, 3);
      const fpHandles = findings.filter((f) => f.kind === "handle" && !f.excluded).map((f) => f.value).slice(0, 8);
      try { await __lattice_env.profileFingerprints(ctx, { hits: fpHits, emails: fpEmails, usernames: fpHandles, graph: false }); } catch (_) {}
    }
    // ---- Backlink leads ----
    // Account links a found profile declares on a site the lookup did not
    // find become candidate handle findings: unchecked pivot candidates for a
    // later lookup, never found accounts. Handles already found stay as they
    // are (a declared link is not another source for them). Capped at 6.
    const backlinkLeads = [];
    const fpRes = ctx.local.profileFingerprints;
    if (fpRes && Array.isArray(fpRes.leads) && Array.isArray(fpRes.profiles)) {
      const profById = new Map(fpRes.profiles.map((p) => [p.id, p]));
      const leadRound = Math.min(round, maxRounds) + 1;
      for (const l of fpRes.leads) {
        if (backlinkLeads.length >= 6) break;
        if (!l || l.kind !== "account" || typeof l.handle !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{1,39}$/.test(l.handle)) continue;
        if (byKey.has("handle\u0000" + l.handle.toLowerCase()) || excluded.has(l.handle.toLowerCase())) continue;
        const prof = profById.get((l.from || [])[0]);
        const parent = findings.find((x) => x.id === (prof && fpHitFrom.get(prof.url))) || seeds[0];
        if (!parent) break;
        let host = ""; try { host = new URL(l.url).hostname.replace(/^www\./, ""); } catch (_) {}
        const via = "profile backlink";
        const nf = addFinding("handle", l.handle, leadRound, "candidate", [{ module: "username", source: via, status: "declared link (candidate lead)", url: String(l.url).slice(0, 300), declaredOn: prof ? String(prof.site || "").slice(0, 80) : null }]);
        if (!nf || nf.round !== leadRound) continue;
        nf.lead = "profile backlink";
        edges.push({
          id: "e" + (edges.length + 1), from: parent.id, to: nf.id, type: "declared-link", relation: "declares link (lead)", via,
          sourceRecordId: "record:username:profile-backlink", providerId: null, module: "username", round: leadRound,
          requestStatus: "ok", timestamp: __lattice_env.stamp(), confidence: "candidate", exactMatch: false,
          evidenceSummary: ("Declared on " + (prof ? prof.site : "a found profile") + ": " + host + " (candidate lead, not checked)").slice(0, 240),
        });
        backlinkLeads.push({ findingId: nf.id, handle: l.handle, url: l.url, declaredOn: prof ? prof.site : null });
      }
      if (backlinkLeads.length) logEv("Backlinks: " + backlinkLeads.length + " declared account link" + (backlinkLeads.length === 1 ? "" : "s") + " on sites not found, recorded as candidate leads (not checked).");
    }
    function buildDeepGraph() {
      const g = __lattice_env.graphEmitter();
      const typeOf = { email: "email", handle: "alias", phone: "phone", domain: "domain", ip: "ip", crypto: "wallet", name: "person", address: "location", hash: "hash", ens: "ens", url: "url" };
      const byId = new Map();
      for (const f of findings) {
        if (f.excluded) continue;
        const props = { confidence: f.confidence, round: f.round, findingId: f.id, checked: f.checked === true };
        const e = g.entity(typeOf[f.kind] || f.kind, f.value, props);
        if (!e) continue;
        for (const v of f.via || []) {
          const src = v.source || v.module;
          if (src && !e.sources.includes(src) && e.sources.length < 12) e.sources.push(String(src).slice(0, 120));
        }
        byId.set(f.id, e);
      }
      for (const ed of edges) {
        const a = byId.get(ed.from), b = byId.get(ed.to);
        if (a && b) g.link(a, b, ed.relation || "Discovered-by", { kind: ed.exactMatch ? "observed" : ed.confidence === "candidate" ? "candidate" : "provider", source: ed.via || ed.module });
      }
      if (ctx.local.profileFingerprints && window.LatticeFingerprints) {
        for (const l of window.LatticeFingerprints.graphLinks(ctx.local.profileFingerprints)) {
          const a = g.entity(l.from.type, l.from.value, { ...(l.from.props || {}), source: l.source });
          const b = g.entity(l.to.type, l.to.value, { ...(l.to.props || {}), source: l.source });
          if (a && b) g.link(a, b, l.label, { kind: l.kind === "candidate" ? "candidate" : "observed", source: l.source });
        }
      }
      for (const mg of moduleGraphs) {
        const local = new Map();
        for (const ent of mg.graph.entities || []) {
          const e = g.entity(ent.type, ent.value, { ...(ent.props || {}) });
          if (!e) continue;
          for (const src of ent.sources || []) if (!e.sources.includes(src) && e.sources.length < 12) e.sources.push(src);
          local.set(ent.type + "\u0000" + String(ent.value).toLowerCase(), e);
        }
        for (const l of mg.graph.links || []) {
          const a = local.get(l.from.type + "\u0000" + String(l.from.value).toLowerCase()) || g.entity(l.from.type, l.from.value);
          const b = local.get(l.to.type + "\u0000" + String(l.to.value).toLowerCase()) || g.entity(l.to.type, l.to.value);
          for (const src of l.sources && l.sources.length ? l.sources : [mg.module + " module"]) g.link(a, b, l.label, { kind: l.kind, source: src });
        }
      }
      return g.toJSON();
    }
    // ---- Timeline of findings ----
    // Two kinds of event on one axis: when this run discovered each
    // identifier, and dated activity providers reported (account created,
    // first/last on-chain activity). Provider dates are reports, not facts.
    function buildDeepTimeline() {
      const events = [];
      const toIso = (v) => {
        if (v === null || v === undefined || v === "") return null;
        let t = null;
        const n = Number(v);
        if (typeof v === "number" || /^\d{9,13}$/.test(String(v))) t = n > 1e11 ? n : n * 1000;
        else t = Date.parse(String(v).replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, "$1T$2"));
        if (!Number.isFinite(t)) return null;
        const y = new Date(t).getUTCFullYear();
        return y >= 1990 && y <= 2100 ? new Date(t).toISOString() : null;
      };
      for (const f of findings) {
        if (f.excluded) continue;
        events.push({ at: f.discoveredAt || null, type: "discovery", label: (f.round === 1 && f.confidence === "seed" ? "Seed" : "Discovered") + " · " + ((__lattice_env.DEEP_KIND_META[f.kind] || {}).label || f.kind), value: f.value, findingId: f.id, round: f.round, confidence: f.confidence, source: (f.via && f.via[0] && (f.via[0].source || f.via[0].module)) || null });
      }
      const dated = /account created|joined|first seen|last seen/i;
      for (const a of attributes) {
        if (!dated.test(a.label || "")) continue;
        const at = toIso(a.value);
        if (!at) continue;
        events.push({ at, type: "activity", label: a.label, value: a.seedValue, findingId: a.seedId, round: a.round || null, confidence: "reported", source: a.source || null, reportedValue: String(a.value).slice(0, 60) });
      }
      events.sort((x, y) => String(x.at || "").localeCompare(String(y.at || "")));
      return events.slice(0, 300);
    }
    // ---- Independent-source score ----
    // Distinct source families behind each finding and each discovery link.
    // Sources sharing upstream data count once, repeated payloads never add,
    // unknown sources add nothing. Descriptive only: no confidence changes.
    // Username rarity (shared/username-rarity.js) weighs handle findings and
    // username-only links (handle to URL or handle); it never promotes one.
    const SF = window.LatticeSourceFamilies, RU = window.LatticeUsernameRarity;
    const findingById = new Map(findings.map((f) => [f.id, f]));
    if (RU) for (const f of findings) if (f.kind === "handle") { const r = RU.score(f.value, { scan: handleScan.get(f.id) || null }); if (r) f.rarity = RU.brief(r); }
    if (SF) {
      for (const f of findings) { f.independence = SF.score(f.via || []); if (RU && f.rarity) f.independence = RU.weigh(f.independence, f.rarity); }
      for (const ed of edges) {
        ed.independence = SF.score([{ name: ed.via || ed.module, providerId: ed.providerId, status: ed.requestStatus }]);
        const a = findingById.get(ed.from), b = findingById.get(ed.to);
        const hf = a?.kind === "handle" && ["url", "handle"].includes(b?.kind) ? a : b?.kind === "handle" && a?.kind === "url" ? b : null;
        if (RU && hf?.rarity) ed.independence = RU.weigh(ed.independence, hf.rarity);
      }
    }
    ctx.local.investigation = {
      seeds: seeds.map((f) => f.id),
      findings, attributes, edges, log,
      provenanceLedger: ctx.sources.map((s) => ({
        sourceRecordId: sourceRecordId(s),
        providerId: s.providerId || adapterForSource(s)?.id || null,
        module: s.deepModule || s.module || null,
        round: s.deepRound || null,
        status: s.status || "unknown",
        timestamp: s.completedAt || s.requestedAt || null,
        confidence: s.status === "ok" ? "observed" : "unknown",
        exactMatch: false,
        evidenceSummary: String(s.message || (s.status === "ok" ? "Provider response recorded; inspect the normalized fields." : "No positive evidence; status remains unknown.")).slice(0, 240),
      })),
      rounds: { configured: maxRounds, executed: Math.min(round, maxRounds) },
      budget: (() => {
        // Sweep probes are deliberately outside the round budget; report them
        // separately so "used" never conflates the two (fix-spec §3 review).
        const sweepRecords = ctx.sources.filter((s) => s.deepSweep === true).length;
        return { cap: budgetCap, used: ctx.sources.length - sweepRecords, sweepRecords, soft: true, urlCatalog };
      })(),
      sweep,
      pivotHop,
      backlinkLeads: { count: backlinkLeads.length, leads: backlinkLeads, note: "Account links declared on found profiles, on sites the lookup did not find. Candidate leads to check, never found accounts." },
      payloadHarvest: { enabled: ctx.options.deepHarvestCandidates !== false, note: ctx.options.deepHarvestCandidates === false ? "Payload-harvested candidate leads were turned off in Settings > Search; structured pivots still ran." : "Identifiers reported inside provider payloads are recorded as candidate leads, never as identity." },
      concurrency,
      refang: { applied: refanged.replacements > 0, replacements: refanged.replacements },
      graph: buildDeepGraph(),
      timeline: buildDeepTimeline(),
      stoppedReason,
      honesty: "Chained identifiers are research candidates with their discovery path recorded. Sources are grouped into families by shared upstream data (provider, site, dataset); correlated sources are not counted as independent corroboration. In this review, nothing here proves one identifier belongs to the same person, and differing values are kept side by side rather than merged.",
    };
    ctx.notes.push(
      "Deep investigation chains modules on discovered identifiers. A discovered identifier (for example a handle guessed from an email's local part) is a lead to verify — not a confirmed link between accounts.",
      "Attributes below are provider-reported values shown with their source; conflicting values are displayed side by side and are never merged into one fact.",
    );
  };
    return function initializeSection() {

  // ── Deep investigation ────────────────────────────────────────────────
  // Chains the existing modules: every identifier extractable from the
  // input becomes a seed; the matching module runs on each seed; structured
  // discoveries (an email's local part → a handle to check, a domain → DNS
  // answers → IPs, …) become new seeds for the next round, under a hard
  // request budget and round limit. Discovered identifiers stay candidates
  // with provenance — nothing is merged into an identity on a single signal.
  // The source-record threshold is soft and checked between child batches.
  // URL-status site probes can run during username pivots; the separate
  // integrated catalogs (WhatsMyName, Maigret, Sherlock) and Holehe remain
  // outside that threshold. They are available as an
  // explicit, separately-bounded "catalog sweep" phase that runs after the
  // rounds (opt-in control; reuses the same adapters, caps and honesty rules
  // as the standalone modules). Sweep candidates never become graph nodes —
  // they stay attributes and provenance entries, unverified.
  __lattice_env.DEEP_FREEMAIL = new Set([
    "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "yahoo.fr",
    "yahoo.de", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com",
    "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me",
    "protonmail.com", "protonmail.ch", "gmx.com", "gmx.de", "gmx.net",
    "mail.com", "mail.ru", "yandex.com", "yandex.ru", "zoho.com",
    "tutanota.com", "tutanota.de", "fastmail.com", "hey.com", "pm.me",
    // Disposable inboxes are public: a domain shared by everyone who used one.
    "mailinator.com", "guerrillamail.com", "yopmail.com", "sharklasers.com",
    "trashmail.com", "10minutemail.com", "dispostable.com", "maildrop.cc",
    "mailnesia.com", "temp-mail.org", "throwawaymail.com", "getnada.com",
    "mohmal.com", "fakeinbox.com", "mytemp.email", "emailondeck.com",
    "grr.la", "mintemail.com", "tempinbox.com", "discard.email", "tempmail.net",
  ]);

  // Role account local parts are organizational, not a person's handle:
  // pivoting username checks off "info@" would manufacture false leads.
  __lattice_env.DEEP_ROLE_LOCALS = new Set([
    "info", "infos", "contact", "contacts", "admin", "administrator",
    "hello", "hi", "support", "help", "helpdesk", "sales", "marketing",
    "mail", "mailer", "noreply", "no-reply", "donotreply", "do-not-reply",
    "notifications", "notification", "team", "billing", "invoice",
    "accounts", "accounting", "jobs", "careers", "press", "pr", "media",
    "office", "enquiries", "enquiry", "inquiries", "service", "services",
    "customercare", "customerservice", "care", "welcome", "postmaster",
    "webmaster", "hostmaster", "abuse", "security", "privacy", "legal",
    "root", "sysadmin", "it", "hr", "recruitment", "newsletter",
    "updates", "news", "dev", "developer", "api", "no", "none", "null",
  ]);

  __lattice_env.DEEP_ATTR_LABELS = {
    name: "display name", displayName: "display name",
    username: "reported handle", login: "reported handle",
    handle: "reported handle", id: "reported identifier",
    bio: "bio", description: "description", about: "about text",
    company: "company", location: "location", city: "city (reported)",
    region: "region (reported)", country: "country (reported)",
    createdAt: "account created", created: "account created",
    createdUtc: "account created", joined: "joined",
    did: "decentralized identifier", timezone: "timezone",
    followers: "followers", karma: "karma", linkKarma: "link karma",
    commentKarma: "comment karma", publicRepos: "public repositories",
    balance: "reported balance", transactionCount: "reported transactions",
    firstSeen: "first seen", lastSeen: "last seen", registered: "registered",
    ensName: "ENS name", accountSequence: "account sequence",
    unconfirmedTransactions: "unconfirmed transactions",
    url: "reported URL", web_url: "reported URL",
  };

  __lattice_env.DEEP_HANDLE_KEYS = new Set(["login", "username", "handle"]);

  __lattice_env.DEEP_KIND_META = {
    email: { module: "email", label: "email address", icon: "✉" },
    handle: { module: "username", label: "username / handle", icon: "@" },
    phone: { module: "phone", label: "phone number", icon: "+" },
    domain: { module: "ip", label: "domain", icon: "◎" },
    ip: { module: "ip", label: "IP address", icon: "⌗" },
    crypto: { module: "crypto", label: "crypto address", icon: "₿" },
    // Person-mode seeds: no standalone module — their checks and pivots run
    // inline in deep() via personSeedChecks().
    name: { module: null, label: "person / organization name", icon: "◍" },
    address: { module: null, label: "street address", icon: "⌂" },
    // Record-only kinds: typed findings in the graph and timeline with
    // no lookup of their own.
    hash: { module: null, label: "file / data hash", icon: "#" },
    ens: { module: null, label: "ENS name", icon: "Ξ" },
  };
    };
  });
})(window.__LatticeFrontend);
