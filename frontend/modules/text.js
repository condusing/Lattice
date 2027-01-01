// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  // Entity kind → graph type and the lookup module a one-click pivot opens.
  __lattice_env.TEXT_KIND_META = {
    emails: { type: "email", module: "email", label: "Email" },
    phones: { type: "phone", module: "phone", label: "Phone" },
    handles: { type: "alias", module: "username", label: "Username" },
    domains: { type: "domain", module: "ip", label: "IP / Domain" },
    urls: { type: "url", module: "ip", label: "IP / Domain (host)" },
    ipv4: { type: "ip", module: "ip", label: "IP / Domain" },
    ipv6: { type: "ip", module: "ip", label: "IP / Domain" },
    bitcoin: { type: "wallet", module: "crypto", label: "Crypto" },
    ethereum: { type: "wallet", module: "crypto", label: "Crypto" },
    litecoin: { type: "wallet", module: "crypto", label: "Crypto" },
    dogecoin: { type: "wallet", module: "crypto", label: "Crypto" },
    monero: { type: "wallet", module: "crypto", label: "Crypto" },
    nano: { type: "wallet", module: "crypto", label: "Crypto" },
    solana: { type: "wallet", module: "crypto", label: "Crypto" },
    tron: { type: "wallet", module: "crypto", label: "Crypto" },
    ripple: { type: "wallet", module: "crypto", label: "Crypto" },
    md5: { type: "hash", module: null }, sha1: { type: "hash", module: null }, sha256: { type: "hash", module: null },
    uuids: { type: "uuid", module: null }, macs: { type: "mac", module: null }, ibans: { type: "iban", module: null },
    coordinates: { type: "location", module: null }, dates: { type: "date", module: null },
    platforms: { type: "platform", module: null },
  };

  // Co-occurrence: identifiers found on the same line (or the same short
  // paragraph for wrapped text) are linked as candidates. Co-occurrence is
  // proximity in the pasted text, never evidence of common ownership.
  __lattice_env.textCooccurrence = function textCooccurrence(text, entities, graph, rootEntity) {
    const items = [];
    for (const [kind, list] of Object.entries(entities || {})) {
      const meta = __lattice_env.TEXT_KIND_META[kind];
      if (!meta || !Array.isArray(list) || kind === "platforms" || kind === "dates") continue;
      for (const v of list.slice(0, 40)) items.push({ kind, value: String(v), meta, needle: String(v).toLowerCase() });
      if (items.length >= 200) break;
    }
    const segments = String(text || "").split(/\r?\n/).map((s) => s.toLowerCase());
    let pairs = 0;
    for (const seg of segments) {
      if (!seg.trim() || pairs >= 300) continue;
      const here = items.filter((it) => seg.includes(it.needle)).slice(0, 15);
      for (let i = 0; i < here.length; i++)
        for (let j = i + 1; j < here.length; j++) {
          const a = here[i], b = here[j];
          if (a.needle.includes(b.needle) || b.needle.includes(a.needle)) continue; // email ⊃ domain, URL ⊃ host
          const ea = graph.entity(a.meta.type, a.value, { kind: a.kind }), eb = graph.entity(b.meta.type, b.value, { kind: b.kind });
          if (graph.link(ea, eb, "co-occurs with", { kind: "candidate", source: "Text co-occurrence (same line)" })) pairs++;
          if (pairs >= 300) break;
        }
    }
    return pairs;
  };

  // Text module: local pattern extraction over pasted text. The separate
  // automatic breach pass may check discovered emails after extraction;
  // matches remain candidates, not verified entities.
  __lattice_env.text = async function text(ctx) {
    const raw = typeof ctx.query === "string" ? ctx.query : "";
    if (!raw.trim()) throw Error("Paste some text to extract identifiers from.");
    if (raw.length > 200000)
      throw Error("Paste up to 200,000 characters at a time.");
    if (/\x00/.test(raw)) throw Error("Remove null bytes before extracting.");
    const preview =
      raw.trim().length > 400 ? raw.trim().slice(0, 400) + "…" : raw.trim();
    const label =
      raw.trim().replace(/\s+/g, " ").slice(0, 72) +
      (raw.trim().replace(/\s+/g, " ").length > 72 ? "…" : "");
    ctx.query = label;
    // Refang defanged indicators (hxxp://, example[.]com, name[@]host) before
    // matching; the original text is never modified or sent.
    const refanged = __lattice_env.refangText(raw);
    const entities = __lattice_env.extractEntities(refanged.text);
    const totals = __lattice_env.entityTotals(entities);
    const phoneHints = entities.phones.map((p) => __lattice_env.phoneCountryHint(p));
    const cryptoChecks = [];
    for (const k of __lattice_env.CRYPTO_ENTITY_KEYS)
      for (const v of entities[k] || []) {
        const c = __lattice_env.validateCryptoAddress(v, __lattice_env.CRYPTO_KEY_CHAIN[k]);
        cryptoChecks.push({ address: v, chain: c.chain, checksum: c.checksum, addressType: c.addressType });
      }
    const defanged = {
      urls: entities.urls.slice(0, 30).map(__lattice_env.defang),
      domains: entities.domains.slice(0, 40).map(__lattice_env.defang),
      emails: entities.emails.slice(0, 40).map(__lattice_env.defang),
      ipv4: entities.ipv4.slice(0, 24).map((v) => v.replace(/\.(?=\d+$)/, "[.]")),
    };
    // One-click pivots: the first values of each pivotable kind, plus one
    // Deep Dive pivot carrying the strongest identifiers together.
    const pivots = [];
    for (const [kind, meta] of Object.entries(__lattice_env.TEXT_KIND_META)) {
      if (!meta.module) continue;
      for (const v of (entities[kind] || []).slice(0, 5)) pivots.push({ kind, value: v, module: meta.module, label: "Open in " + meta.label });
    }
    const deepSeedValues = [...entities.emails.slice(0, 3), ...entities.handles.slice(0, 3), ...entities.phones.slice(0, 2), ...entities.domains.slice(0, 3), ...entities.ipv4.slice(0, 2), ...__lattice_env.CRYPTO_ENTITY_KEYS.flatMap((k) => (entities[k] || []).slice(0, 2))];
    if (deepSeedValues.length > 1) pivots.push({ kind: "mixed", value: deepSeedValues.join("\n"), module: "deep", label: "Open all in Deep Dive (" + deepSeedValues.length + " identifiers)" });
    // Entity graph: the pasted document, every extracted entity, structural
    // links (email → mail domain, URL → host) and same-line co-occurrence.
    const graph = __lattice_env.graphEmitter();
    const doc = graph.entity("document", label || "Pasted text", { characters: raw.length });
    for (const [kind, list] of Object.entries(entities)) {
      const meta = __lattice_env.TEXT_KIND_META[kind];
      if (!meta || !Array.isArray(list)) continue;
      for (const v of list.slice(0, 40)) {
        const n = graph.entity(meta.type, v, { kind, source: "Local entity extractor" });
        graph.link(doc, n, kind === "platforms" ? "mentions platform" : "extracted", { kind: "candidate", source: "Local entity extractor" });
        if (kind === "emails") {
          const host = String(v).split("@")[1];
          if (host) graph.link(n, graph.entity("domain", host.toLowerCase()), "mail domain", { kind: "observed", source: "address syntax" });
        }
        if (kind === "urls") {
          try { graph.link(n, graph.entity("domain", new URL(v).hostname.toLowerCase().replace(/^www\./, "")), "hosted on", { kind: "observed", source: "URL parse" }); } catch (_) {}
        }
      }
    }
    const cooccurrenceLinks = __lattice_env.textCooccurrence(refanged.text, entities, graph, doc);
    ctx.local = {
      characters: raw.length,
      words: raw.trim() ? raw.trim().split(/\s+/).length : 0,
      preview,
      entities,
      entityTotals: totals,
      refang: { applied: refanged.replacements > 0, replacements: refanged.replacements },
      defanged,
      phoneHints,
      cryptoChecks,
      pivots: pivots.slice(0, 60),
      cooccurrenceLinks,
      graph: graph.toJSON(),
      caveat:
        "Pattern matches are candidates, not verified entities. False positives and disguised references are expected; verify before acting.",
    };
    const rec = {
      name: "Local entity extractor",
      endpoint: null,
      method: "local",
      requestedAt: __lattice_env.stamp(),
      status: "pending",
      data: null,
    };
    ctx.sources.push(rec);
    rec.status = "ok";
    rec.data = {
      patternsCovered: [
        "emails", "phone numbers (with country hint)", "IPv4", "IPv6", "domains", "URLs",
        "social handles (@name, u/name, profile URLs)",
        "Bitcoin/Ethereum/Litecoin/Dogecoin/Monero/Nano/Solana/Tron/XRP addresses (checksum-validated where the format has one)",
        "MD5/SHA-1/SHA-256 hashes", "UUIDs", "MAC addresses", "IBANs",
        "coordinates (decimal and DMS)", "dates", "known platform names", "long base64 blobs",
        "defanged indicators (hxxp, [.], [@]) are refanged before matching",
      ],
      totals,
      note: "Extraction ran entirely on this device; matches are unverified candidates. If enabled, the separate breach pass may send discovered email-shaped values to its disclosed providers.",
    };
    rec.completedAt = __lattice_env.stamp();
    const first = (k) => (entities[k] && entities[k].length ? entities[k][0] : null);
    const dorkTargets = [
      ["email address", first("emails")],
      ["domain", first("domains")],
      ["handle", first("handles")],
      ["phone number", first("phones")],
    ];
    for (const [kind, v] of dorkTargets) {
      if (!v) continue;
      __lattice_env.link(
        ctx,
        "Google exact " + kind + " (manual)",
        "https://www.google.com/search?q=" + encodeURIComponent('"' + v + '"'),
      );
      __lattice_env.link(
        ctx,
        "DuckDuckGo exact " + kind + " (manual)",
        "https://duckduckgo.com/?q=" + encodeURIComponent('"' + v + '"'),
      );
    }
    if (first("domains"))
      __lattice_env.link(
        ctx,
        "Google site: search (manual)",
        "https://www.google.com/search?q=" +
          encodeURIComponent("site:" + first("domains")),
      );
    if (refanged.replacements)
      ctx.notes.push("Defanged indicators were refanged locally before matching (" + refanged.replacements + " replacement" + (refanged.replacements === 1 ? "" : "s") + "). Defanged copies of the results are included for safe sharing.");
    ctx.notes.push(
      "The extractor runs locally and sends nothing. Extracted identifiers are pattern candidates only: a matched email, handle or address is not proof it belongs to any person, and an absent pattern proves nothing. Co-occurrence links mean two values appear on the same line, not that they are connected.",
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
