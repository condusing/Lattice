// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  // defined at registration so detection and validation work wherever
  // the identifiers section is loaded. `digits` is the base-unit exponent.
  __lattice_env.CRYPTO_CHAINS = {
    bitcoin: { re: /^(?:bc1[a-z0-9]{20,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,61})$/, blockchair: "bitcoin", esplora: ["mempool.space", "https://mempool.space/api", "Blockstream", "https://blockstream.info/api"], unit: 1e8, digits: 8, unitName: "BTC", label: "Bitcoin", explorers: (a) => [["Blockchair", "https://blockchair.com/bitcoin/address/" + a], ["mempool.space", "https://mempool.space/address/" + a], ["Blockstream", "https://blockstream.info/address/" + a]] },
    ethereum: { re: /^0x[a-fA-F0-9]{40}$/, blockchair: "ethereum", unit: 1e18, digits: 18, unitName: "ETH", label: "Ethereum / EVM", explorers: (a) => [["Etherscan", "https://etherscan.io/address/" + a], ["Blockchair", "https://blockchair.com/ethereum/address/" + a], ["Blockscout", "https://eth.blockscout.com/address/" + a]] },
    litecoin: { re: /^(?:ltc1[a-z0-9]{20,87}|[LM3][a-km-zA-HJ-NP-Z1-9]{26,33})$/, blockchair: "litecoin", esplora: ["Litecoin Space", "https://litecoinspace.org/api"], unit: 1e8, digits: 8, unitName: "LTC", label: "Litecoin", explorers: (a) => [["Blockchair", "https://blockchair.com/litecoin/address/" + a], ["Litecoin Space", "https://litecoinspace.org/address/" + a]] },
    dogecoin: { re: /^D[a-zA-Z0-9]{32,33}$/, blockchair: "dogecoin", unit: 1e8, digits: 8, unitName: "DOGE", label: "Dogecoin", explorers: (a) => [["Blockchair", "https://blockchair.com/dogecoin/address/" + a], ["Dogechain", "https://dogechain.ca/address/" + a]] },
    tron: { re: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, unit: 1e6, digits: 6, unitName: "TRX", label: "Tron", explorers: (a) => [["Tronscan", "https://tronscan.org/#/address/" + a]] },
    ripple: { re: /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/, unit: 1e6, digits: 6, unitName: "XRP", label: "XRP Ledger", explorers: (a) => [["XRPScan", "https://xrpscan.com/account/" + a], ["Bithomp", "https://bithomp.com/explorer/" + a]] },
    monero: { re: /^(?:[48][1-9A-HJ-NP-Za-km-z]{94}|4[1-9A-HJ-NP-Za-km-z]{105})$/, unit: 1e12, digits: 12, unitName: "XMR", label: "Monero", explorers: () => [] },
    solana: { re: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, unit: 1e9, digits: 9, unitName: "SOL", label: "Solana", explorers: (a) => [["Solscan", "https://solscan.io/account/" + a], ["Solana Explorer", "https://explorer.solana.com/address/" + a]] },
  };

  __lattice_env.CRYPTO_ENTITY_KEYS = ["bitcoin", "ethereum", "litecoin", "dogecoin", "monero", "solana", "tron", "ripple"];
  __lattice_env.CRYPTO_KEY_CHAIN = { bitcoin: "bitcoin", ethereum: "ethereum", litecoin: "litecoin", dogecoin: "dogecoin", monero: "monero", solana: "solana", tron: "tron", ripple: "ripple" };

  __lattice_env.extractEntities = function extractEntities(text) {
    const src = String(text || "");
    const out = {
      emails: [], phones: [], ipv4: [], ipv6: [], urls: [], domains: [],
      handles: [], bitcoin: [], ethereum: [], litecoin: [], dogecoin: [],
      monero: [], solana: [], tron: [], ripple: [],
      md5: [], sha1: [], sha256: [], uuids: [], macs: [], ibans: [],
      coordinates: [], base64: [], dates: [], platforms: [],
    };
    if (!src) return out;
    const seen = new Set();
    const push = (key, value, cap) => {
      const v = String(value || "").trim();
      if (!v || seen.has(key + "\u0000" + v) || out[key].length >= cap) return;
      seen.add(key + "\u0000" + v);
      out[key].push(v);
    };
    // every crypto candidate must pass its chain's local checksum
    // (Base58Check, Bech32/Bech32m, EIP-55 for mixed-case hex, 32-byte
    // decode for Solana). Monero is format-only. One address lands in one
    // chain list: the first chain whose validation passes.
    const cryptoSeen = new Set();
    const pushCrypto = (key, chain, value) => {
      const v = String(value || "");
      if (cryptoSeen.has(v)) return;
      let check;
      try { check = __lattice_env.validateCryptoAddress(v, chain); } catch (_) { check = null; }
      if (!check || check.valid === false) return;
      cryptoSeen.add(v);
      push(key, v, 12);
    };
    for (const m of src.matchAll(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,24}/g)) push("emails", m[0], 40);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9.])((?:bc1[a-z0-9]{20,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,61}))(?![A-Za-z0-9])/g)) pushCrypto("bitcoin", "bitcoin", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(0x[a-fA-F0-9]{40})(?![A-Za-z0-9])/g)) pushCrypto("ethereum", "ethereum", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])((?:ltc1[a-z0-9]{20,87}|[LM][a-km-zA-HJ-NP-Z1-9]{26,33}))(?![A-Za-z0-9])/g)) pushCrypto("litecoin", "litecoin", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(D[a-km-zA-HJ-NP-Z1-9]{32,33})(?![A-Za-z0-9])/g)) pushCrypto("dogecoin", "dogecoin", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(T[1-9A-HJ-NP-Za-km-z]{33})(?![A-Za-z0-9])/g)) pushCrypto("tron", "tron", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(r[1-9A-HJ-NP-Za-km-z]{24,34})(?![A-Za-z0-9])/g)) pushCrypto("ripple", "ripple", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])((?:[48][1-9A-HJ-NP-Za-km-z]{94}|4[1-9A-HJ-NP-Za-km-z]{105}))(?![A-Za-z0-9])/g)) pushCrypto("monero", "monero", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9/._-])([1-9A-HJ-NP-Za-km-z]{32,44})(?![A-Za-z0-9/._-])/g)) {
      // Solana keys are bare base58 with no prefix or checksum; require
      // mixed case and digits so plain words and handles never qualify.
      if (/[a-z]/.test(m[1]) && /[A-Z]/.test(m[1]) && /\d/.test(m[1])) pushCrypto("solana", "solana", m[1]);
    }
    for (const m of src.matchAll(/https?:\/\/[^\s<>"'`\\)\]}]+/g)) push("urls", m[0].replace(/[.,;:!?…]+$/, ""), 30);
    for (const m of src.matchAll(/(?:^|[^0-9A-Za-z.])((?:\d{1,3}\.){3}\d{1,3})(?![0-9A-Za-z.])/g)) {
      if (!m[1].split(".").some((n) => Number(n) > 255)) push("ipv4", m[1], 24);
    }
    // URL's IPv6 parser validates the entire candidate, including compression
    // and an optional embedded IPv4 suffix. Never accept a partial address.
    for (const m of src.matchAll(/(?:^|[^0-9A-Za-z:.])([0-9A-Fa-f:.]*:[0-9A-Fa-f:.]+)(?![0-9A-Za-z:.])/g)) {
      const candidate = m[1];
      if ((candidate.match(/:/g) || []).length < 2) continue;
      try { new URL("http://[" + candidate + "]/"); push("ipv6", candidate, 12); } catch (_) {}
    }
    const hostLike = /\b((?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24})\b/g;
    for (const m of src.matchAll(hostLike)) {
      // "jane.doe" in "jane.doe@example.org" is an email local part, not a host.
      if (src.charAt(m.index + m[0].length) === "@") continue;
      const d = m[1].toLowerCase().replace(/^www\./, "");
      // File names such as report.pdf or app.js are not hosts.
      if (/\.(?:html?|js|mjs|cjs|css|json|txt|png|jpe?g|gif|svg|webp|php|exe|dll|pdf|docx?|xlsx?|csv|log|ini|cfg|bak|tmp|zip|rar|7z|tar|gz|py|sh|bat|ps1|md|xml|ya?ml|mp4|mp3|mov|wav|heic)$/.test(d)) continue;
      push("domains", d, 40);
    }
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])((?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{3}[\s.-]?\d{2,4}[\s.-]?\d{3,4})(?![A-Za-z0-9])/g)) {
      const digits = m[1].replace(/\D/g, "");
      if (digits.length >= 10 && digits.length <= 15) push("phones", m[1].trim(), 20);
    }
    // international numbers in grouped national formats (+44 20 7946
    // 0958, +49 30 123456, +33 1 23 45 67 89) that the fixed pattern misses.
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9+])(\+[1-9]\d{0,2}(?:[\s.-]?\(?\d{1,4}\)?){2,6})(?![A-Za-z0-9])/g)) {
      const v = m[1].trim(), digits = v.replace(/\D/g, "");
      if (digits.length < 8 || digits.length > 15) continue;
      if (out.phones.some((p) => p.replace(/\D/g, "") === digits || p.replace(/\D/g, "").endsWith(digits) || digits.endsWith(p.replace(/\D/g, "")))) continue;
      push("phones", v, 20);
    }
    for (const m of src.matchAll(/\b[0-9a-fA-F]{32}\b/g)) push("md5", m[0], 12);
    for (const m of src.matchAll(/\b[0-9a-fA-F]{40}\b/g)) push("sha1", m[0], 12);
    for (const m of src.matchAll(/\b[0-9a-fA-F]{64}\b/g)) push("sha256", m[0], 12);
    for (const m of src.matchAll(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b/g)) push("uuids", m[0], 16);
    for (const m of src.matchAll(/\b[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}\b/g)) push("macs", m[0], 16);
    for (const m of src.matchAll(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g)) push("ibans", m[0], 12);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9.])(-?\d{1,3}(?:\.\d{1,8})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,8})?)(?![0-9A-Za-z]|\.\d)/g)) {
      if (Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180) push("coordinates", m[1] + "," + m[2], 12);
    }
    for (const m of src.matchAll(/(\d{1,3})[°º]\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)?["″]\s*[NSns][,\s]+(\d{1,3})[°º]\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)?["″]\s*[EWew]/g)) {
      const [lat,lm,ls,lon,om,os]=[m[1],m[2],m[3]||0,m[4],m[5],m[6]||0].map(Number);
      if (lat<=90 && lon<=180 && lm<60 && om<60 && ls<60 && os<60 && (lat<90 || (!lm&&!ls)) && (lon<180 || (!om&&!os))) push("coordinates", m[0].replace(/\s+/g," "), 8);
    }
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9+/=])([A-Za-z0-9+/]{80,}={0,2})(?![A-Za-z0-9+/=])/g)) push("base64", m[1], 6);
    for (const d of __lattice_env.extractDates(src, 24)) push("dates", d, 24);
    for (const [label, re] of __lattice_env.PLATFORM_NAMES) if (re.test(src)) push("platforms", label, 40);
    const handleSet = new Set(out.handles);
    const addHandle = (h) => {
      h = String(h || "").replace(/^@/, "");
      if (/^[A-Za-z0-9_.-]{2,40}$/.test(h) && !__lattice_env.RESERVED_PATH_WORDS.has(h.toLowerCase()) && !handleSet.has(h) && out.handles.length < 24) {
        handleSet.add(h);
        out.handles.push(h);
      }
    };
    for (const raw of out.urls) {
      let u; try { u = new URL(raw); } catch { continue; }
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      if (!(host in __lattice_env.SOCIAL_HOSTS)) continue;
      const parts = u.pathname.split("/").filter(Boolean);
      if (!parts.length) continue;
      const prefix = __lattice_env.SOCIAL_HOSTS[host];
      if (prefix === "@") addHandle(parts[0].replace(/^@/, ""));
      else if (prefix === null) addHandle(parts[0]);
      else {
        const i = parts.indexOf(prefix);
        if (i !== -1 && parts[i + 1]) addHandle(parts[i + 1]);
      }
    }
    // Scheme-less profile paths (twitter.com/name) and Reddit-style u/name.
    for (const m of src.matchAll(/(?:^|[\s(])(?:www\.)?((?:twitter|x|instagram|github|gitlab|tiktok|twitch|t|telegram)\.(?:com|me|tv))\/(@?[A-Za-z0-9_.-]{2,40})(?![A-Za-z0-9_.\/-])/g)) addHandle(m[2]);
    for (const m of src.matchAll(/(?:^|\s)\/?u\/([A-Za-z0-9_-]{3,20})\b/g)) addHandle(m[1]);
    for (const m of src.matchAll(/(?:^|\s)@([A-Za-z0-9_.]{2,40})\b/g)) addHandle(m[1]);
    return out;
  };

  __lattice_env.entityTotals = function entityTotals(entities) {
    const t = {};
    let total = 0;
    for (const [k, v] of Object.entries(entities || {})) {
      if (Array.isArray(v)) { t[k] = v.length; total += v.length; }
    }
    t.total = total;
    return t;
  };

  __lattice_env.detectCryptoChain = function detectCryptoChain(address) {
    const a = String(address || "").trim();
    // the first chain whose format matches AND whose local checksum does
    // not fail wins; if every matching chain fails validation, the first
    // format match is returned so the caller can report the failed checksum.
    let firstMatch = null;
    for (const [chain, cfg] of Object.entries(__lattice_env.CRYPTO_CHAINS)) {
      if (!cfg.re.test(a)) continue;
      if (!firstMatch) firstMatch = chain;
      let v = null;
      try { v = __lattice_env.validateCryptoAddress(a, chain); } catch (_) { v = null; }
      if (!v || v.valid !== false) return chain;
    }
    return firstMatch;
  };

  __lattice_env.requireText = function requireText(query) {
    if (
      typeof query !== "string" ||
      !query.trim() ||
      query.length > 512 ||
      /[\x00-\x1f]/.test(query)
    )
      throw Error(
        "Enter a query of 1–512 characters without control characters.",
      );
    return query.trim();
  };

  __lattice_env.emailQuery = function emailQuery(q) {
    q = __lattice_env.requireText(q);
    // one address only; local part per RFC 5322 atext, dotted domain.
    if (q.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/.test(q) || /^\.|\.\.|\.@/.test(q))
      throw Error("Enter a complete email address, such as name@example.com.");
    return q;
  };

  // Input normalization, applied before a module validates its query.
  // Turns pasted forms people actually copy (profile URLs, mailto: links,
  // "Name <address>", BIP-21 payment URIs) into the bare identifier. Returns
  // the original string when nothing applies; validation still decides.
  const PROFILE_HOSTS = /^(?:www\.|m\.|mobile\.)?(github\.com|gitlab\.com|codeberg\.org|twitter\.com|x\.com|instagram\.com|threads\.net|tiktok\.com|youtube\.com|twitch\.tv|reddit\.com|old\.reddit\.com|medium\.com|dev\.to|keybase\.io|news\.ycombinator\.com|chess\.com|lichess\.org|bsky\.app|t\.me|telegram\.me|pinterest\.com|soundcloud\.com|npmjs\.com|hub\.docker\.com|facebook\.com|linkedin\.com)$/i;
  __lattice_env.normalizeQuery = function normalizeQuery(module, raw) {
    if (typeof raw !== "string") return raw;
    let q = raw.trim();
    if (!q) return raw;
    if (module === "username") {
      let u = null;
      try { if (/^https?:\/\//i.test(q) || /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(q)) u = new URL(/^https?:/i.test(q) ? q : "https://" + q); } catch (_) {}
      if (u && PROFILE_HOSTS.test(u.hostname)) {
        const parts = u.pathname.split("/").filter(Boolean);
        const skip = ["user", "u", "users", "in", "c", "channel", "profile", "~", "package"];
        let seg = parts.find((p, i) => !(i === 0 && skip.includes(p.toLowerCase())) && !/^(?:@)?$/.test(p));
        if (/news\.ycombinator\.com$/i.test(u.hostname)) seg = u.searchParams.get("id") || seg;
        if (/bsky\.app$/i.test(u.hostname) && parts[0] === "profile") seg = parts[1];
        if (seg) { try { seg = decodeURIComponent(seg); } catch (_) {} return seg.replace(/^[@~]/, ""); }
      }
      return q.replace(/^@/, "");
    }
    if (module === "email") {
      const angle = q.match(/<\s*([^<>\s]+@[^<>\s]+)\s*>/);
      if (angle) q = angle[1];
      q = q.replace(/^mailto:/i, "").replace(/\?.*$/, "").replace(/^[<"'(]+|[>"'),;.]+$/g, "");
      try { if (/%40/i.test(q)) q = decodeURIComponent(q); } catch (_) {}
      const at = q.lastIndexOf("@");
      if (at > 0) q = q.slice(0, at) + "@" + q.slice(at + 1).toLowerCase().replace(/\.$/, "");
      return q;
    }
    if (module === "crypto") {
      const m = q.match(/^(?:bitcoin|litecoin|dogecoin|ethereum|monero|solana|tron|ripple|xrpl|xrp):(?:pay-)?([A-Za-z0-9]+)(?:@\d+)?(?:[/?].*)?$/i);
      return m ? m[1] : q;
    }
    return raw;
  };

  __lattice_env.parseNetwork = function parseNetwork(raw) {
    let q = __lattice_env.requireText(raw);
    let host = q;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) {
      const u = new URL(q);
      if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
        throw Error("Enter a public IP address or domain.");
      host = u.hostname;
    }
    host = host
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "")
      .toLowerCase();
    if (/^\d+(\.\d+){3}$/.test(host)) {
      if (
        host
          .split(".")
          .some((x) => Number(x) > 255 || (x.length > 1 && x.startsWith("0")))
      )
        throw Error("Invalid IPv4 address.");
      return { host, type: "ip" };
    }
    if (host.includes(":")) {
      try {
        new URL("https://[" + host + "]/");
        return { host, type: "ip" };
      } catch (_) {
        throw Error("Invalid IPv6 address.");
      }
    }
    try {
      host = new URL("https://" + host).hostname;
    } catch (_) {
      throw Error("Invalid domain.");
    }
    if (
      host.length > 253 ||
      !host.includes(".") ||
      !host
        .split(".")
        .every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)) ||
      /^\d+(?:\.\d+)+$/.test(host)
    )
      throw Error("Enter a valid domain or IP address.");
    return { host, type: "domain" };
  };

  __lattice_env.dnsQuery = async function dnsQuery(ctx, domain, type) {
    return __lattice_env.source(
      ctx,
      "DNS " + type,
      "https://dns.google/resolve?name=" +
        encodeURIComponent(domain) +
        "&type=" +
        type,
      {},
      (d) => {
        if (d.Status !== 0 && d.Status !== 3)
          throw Error("DNS resolver returned status " + d.Status);
        return {
          dnsStatus: d.Status,
          records: (d.Answer || []).map((a) => ({
            name: a.name,
            type: a.type,
            ttl: a.TTL,
            data: a.data,
          })),
          note:
            d.Status === 3
              ? "NXDOMAIN from this resolver at the request time."
              : "An empty record list does not prove that the domain or mailbox is invalid.",
        };
      },
    );
  };

  __lattice_env.cloudflareDns = async function cloudflareDns(ctx, domain, type) {
    return __lattice_env.source(
      ctx,
      "Cloudflare DNS " + type,
      "https://cloudflare-dns.com/dns-query?name=" +
        encodeURIComponent(domain) +
        "&type=" +
        type,
      { headers: { Accept: "application/dns-json" } },
      (d) => {
        if (d.Status !== 0 && d.Status !== 3)
          throw Error("DNS resolver returned status " + d.Status);
        return {
          dnsStatus: d.Status,
          records: (d.Answer || []).map((a) => ({
            name: a.name,
            type: a.type,
            ttl: a.TTL,
            data: a.data,
          })),
          note: "DNS responses describe the domain, not individual mailboxes.",
        };
      },
    );
  };

  __lattice_env.keyed = async function keyed(ctx, id, name, url, headers = {}, transform = (x) => x) {
    if (!__lattice_env.isLocalPage) {
      __lattice_env.omitted(
        ctx,
        name,
        "This provider requires credentials and a compatible backend; unavailable in the browser-only edition.",
      );
      return null;
    }
    if (!ctx.options.useKeyed) {
      __lattice_env.omitted(
        ctx,
        name,
        "Not checked: optional keyed or paid provider checks were not selected for this run.",
      );
      return null;
    }
    const key = await ctx.key(id);
    if (!key) {
      __lattice_env.omitted(ctx, name, "Optional API key not configured in Settings.");
      return null;
    }
    return __lattice_env.source(
      ctx,
      name,
      typeof url === "function" ? url(key) : url,
      { headers: typeof headers === "function" ? headers(key) : headers },
      transform,
    );
  };

  __lattice_env.keyedPost = async function keyedPost(ctx, id, name, url, body, transform = (x) => x) {
    if (!__lattice_env.isLocalPage) {
      __lattice_env.omitted(
        ctx,
        name,
        "This provider requires credentials and a compatible backend; unavailable in the browser-only edition.",
      );
      return null;
    }
    if (!ctx.options.useKeyed) {
      __lattice_env.omitted(
        ctx,
        name,
        "Not checked: optional keyed or paid provider checks were not selected for this run.",
      );
      return null;
    }
    const key = await ctx.key(id);
    if (!key) {
      __lattice_env.omitted(ctx, name, "Optional API key not configured in Settings.");
      return null;
    }
    const payload = typeof body === "function" ? body(key) : body;
    return __lattice_env.source(
      ctx,
      name,
      url,
      {
        method: "POST",
        headers: { "x-api-key": key, "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
      transform,
    );
  };

  // ── Address validation primitives (pure, synchronous, offline) ──────
  // SHA-256 (base58check), Keccak-256 (EIP-55), base58 with a selectable
  // alphabet, and bech32/bech32m (BIP-173/BIP-350). Validation is local and
  // never contacts a network; a passing checksum proves the string is
  // well-formed, not that the address was ever used.
  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  __lattice_env.sha256Bytes = function sha256Bytes(input) {
    const bytes = input instanceof Uint8Array ? input : Uint8Array.from(input || []);
    const l = bytes.length, n = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(n);
    m.set(bytes); m[l] = 0x80;
    const bitLen = l * 8, hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
    m[n - 8] = hi >>> 24; m[n - 7] = (hi >>> 16) & 255; m[n - 6] = (hi >>> 8) & 255; m[n - 5] = hi & 255;
    m[n - 4] = lo >>> 24; m[n - 3] = (lo >>> 16) & 255; m[n - 2] = (lo >>> 8) & 255; m[n - 1] = lo & 255;
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Array(64), rotr = (x, k) => (x >>> k) | (x << (32 - k));
    for (let i = 0; i < n; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = ((m[i + 4 * t] << 24) | (m[i + 4 * t + 1] << 16) | (m[i + 4 * t + 2] << 8) | m[i + 4 * t + 3]) >>> 0;
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[t] + w[t]) >>> 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) { out[4 * i] = H[i] >>> 24; out[4 * i + 1] = (H[i] >>> 16) & 255; out[4 * i + 2] = (H[i] >>> 8) & 255; out[4 * i + 3] = H[i] & 255; }
    return out;
  };

  const KECCAK_RC = [
    "0x0000000000000001", "0x0000000000008082", "0x800000000000808A", "0x8000000080008000",
    "0x000000000000808B", "0x0000000080000001", "0x8000000080008081", "0x8000000000008009",
    "0x000000000000008A", "0x0000000000000088", "0x0000000080008009", "0x000000008000000A",
    "0x000000008000808B", "0x800000000000008B", "0x8000000000008089", "0x8000000000008003",
    "0x8000000000008002", "0x8000000000000080", "0x000000000000800A", "0x800000008000000A",
    "0x8000000080008081", "0x8000000000008080", "0x0000000080000001", "0x8000000080008008",
  ];
  const KECCAK_ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  // Keccak-256 with the original Keccak padding (0x01), as Ethereum uses it.
  __lattice_env.keccak256Bytes = function keccak256Bytes(input) {
    const bytes = input instanceof Uint8Array ? input : Uint8Array.from(input || []);
    const M = (1n << 64n) - 1n, RC = KECCAK_RC.map((x) => BigInt(x)), rate = 136;
    const rot = (v, k) => (k === 0 ? v : ((v << BigInt(k)) | (v >> BigInt(64 - k))) & M);
    const s = new Array(25).fill(0n);
    const padLen = rate - (bytes.length % rate), msg = new Uint8Array(bytes.length + padLen);
    msg.set(bytes); msg[bytes.length] ^= 0x01; msg[msg.length - 1] ^= 0x80;
    for (let off = 0; off < msg.length; off += rate) {
      for (let i = 0; i < rate / 8; i++) {
        let lane = 0n;
        for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(msg[off + i * 8 + b]);
        s[i] ^= lane;
      }
      for (let r = 0; r < 24; r++) {
        const C = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
        for (let x = 0; x < 5; x++) {
          const D = C[(x + 4) % 5] ^ rot(C[(x + 1) % 5], 1);
          for (let y = 0; y < 25; y += 5) s[x + y] ^= D;
        }
        const B = new Array(25);
        for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rot(s[x + 5 * y], KECCAK_ROT[x + 5 * y]);
        for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = B[x + 5 * y] ^ (~B[(x + 1) % 5 + 5 * y] & M & B[(x + 2) % 5 + 5 * y]);
        s[0] ^= RC[r];
      }
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 4; i++) { let lane = s[i]; for (let b = 0; b < 8; b++) { out[i * 8 + b] = Number(lane & 255n); lane >>= 8n; } }
    return out;
  };

  __lattice_env.bytesToHex = (b) => Array.from(b || [], (x) => x.toString(16).padStart(2, "0")).join("");

  const B58_BTC = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const B58_XRP = "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz";
  __lattice_env.base58Decode = function base58Decode(str, alphabet = B58_BTC) {
    const s = String(str || "");
    if (!s || s.length > 128) return null;
    let n = 0n;
    for (const ch of s) {
      const v = alphabet.indexOf(ch);
      if (v < 0) return null;
      n = n * 58n + BigInt(v);
    }
    const body = [];
    while (n > 0n) { body.unshift(Number(n & 255n)); n >>= 8n; }
    let zeros = 0;
    while (zeros < s.length && s[zeros] === alphabet[0]) zeros++;
    return Uint8Array.from([...new Array(zeros).fill(0), ...body]);
  };
  // Returns { version, payload } for a valid base58check string, else null.
  __lattice_env.base58CheckDecode = function base58CheckDecode(str, alphabet = B58_BTC) {
    const raw = __lattice_env.base58Decode(str, alphabet);
    if (!raw || raw.length < 5) return null;
    const body = raw.slice(0, -4), sum = __lattice_env.sha256Bytes(__lattice_env.sha256Bytes(body));
    for (let i = 0; i < 4; i++) if (sum[i] !== raw[raw.length - 4 + i]) return null;
    return { version: body[0], payload: body.slice(1), length: body.length };
  };

  const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  function bech32Polymod(values) {
    const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) {
      const top = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i];
    }
    return chk >>> 0;
  }
  // Decodes a bech32/bech32m segwit address. Returns
  // { hrp, version, program, spec } or { error } for a malformed string.
  __lattice_env.bech32DecodeAddress = function bech32DecodeAddress(addr) {
    const a = String(addr || "");
    if (a.length < 8 || a.length > 90) return { error: "length" };
    if (a !== a.toLowerCase() && a !== a.toUpperCase()) return { error: "mixed case" };
    const s = a.toLowerCase(), pos = s.lastIndexOf("1");
    if (pos < 1 || pos + 7 > s.length) return { error: "separator" };
    const hrp = s.slice(0, pos), data = [];
    for (const ch of s.slice(pos + 1)) {
      const v = BECH32_CHARSET.indexOf(ch);
      if (v < 0) return { error: "character" };
      data.push(v);
    }
    const expand = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];
    const pm = bech32Polymod([...expand, ...data]);
    const spec = pm === 1 ? "bech32" : pm === 0x2bc830a3 ? "bech32m" : null;
    if (!spec) return { error: "checksum", hrp };
    const words = data.slice(0, -6);
    if (!words.length) return { error: "empty", hrp };
    const version = words[0];
    let acc = 0, bits = 0;
    const program = [];
    for (const w of words.slice(1)) {
      acc = (acc << 5) | w; bits += 5;
      while (bits >= 8) { bits -= 8; program.push((acc >> bits) & 255); }
    }
    if (bits >= 5 || ((acc << (8 - bits)) & 255)) return { error: "padding", hrp };
    if (version > 16 || program.length < 2 || program.length > 40) return { error: "program", hrp };
    if (version === 0 && program.length !== 20 && program.length !== 32) return { error: "program", hrp };
    if ((version === 0 && spec !== "bech32") || (version !== 0 && spec !== "bech32m")) return { error: "checksum variant", hrp };
    return { hrp, version, program: Uint8Array.from(program), spec };
  };

  __lattice_env.eip55Checksum = function eip55Checksum(address) {
    const lower = String(address || "").replace(/^0x/i, "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(lower)) return null;
    const hash = __lattice_env.bytesToHex(__lattice_env.keccak256Bytes(new Uint8Array([...lower].map((c) => c.charCodeAt(0)))));
    let out = "0x";
    for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
    return out;
  };

  // Local validation for one address. Returns
  // { chain, valid: true|false|null, checksum, encoding, addressType, network, note }.
  // valid null means format-only: the format matched but no checksum was
  // verified (Monero) — unknown, never treated as invalid.
  __lattice_env.validateCryptoAddress = function validateCryptoAddress(address, chainHint) {
    const a = String(address || "").trim();
    const chain = chainHint || __lattice_env.detectCryptoChain(a);
    const res = (valid, checksum, encoding, addressType, note) => ({ chain: chain || null, valid, checksum, encoding, addressType: addressType || null, network: chain ? "mainnet" : null, note: note || null });
    if (!chain) return res(false, "unknown", null, null, "No supported address format matched.");
    const b58 = (versions, alphabet, payloadLen = 20) => {
      const d = __lattice_env.base58CheckDecode(a, alphabet);
      if (!d) return res(false, "invalid", "base58check", null, "Base58Check checksum does not match (likely a typo or truncated address).");
      if (d.payload.length !== payloadLen || !(d.version in versions)) return res(false, "invalid", "base58check", null, "Checksum is valid but the version byte or length is not a mainnet address for this chain.");
      return res(true, "valid", "base58check", versions[d.version]);
    };
    const seg = (hrp) => {
      const d = __lattice_env.bech32DecodeAddress(a);
      if (d.error || d.hrp !== hrp) return res(false, "invalid", "bech32", null, "Bech32/Bech32m check failed (" + (d.error || "wrong prefix") + ").");
      const type = d.version === 0 ? (d.program.length === 20 ? "P2WPKH (native SegWit)" : "P2WSH (native SegWit script)") : d.version === 1 && d.program.length === 32 ? "P2TR (Taproot)" : "SegWit v" + d.version;
      return res(true, "valid", d.spec, type);
    };
    switch (chain) {
      case "bitcoin":
        return /^bc1/i.test(a) ? seg("bc") : b58({ 0: "P2PKH (legacy)", 5: "P2SH (script)" });
      case "litecoin":
        return /^ltc1/i.test(a) ? seg("ltc") : b58({ 48: "P2PKH (legacy, L…)", 50: "P2SH (M…)", 5: "P2SH (legacy 3…, shared prefix with Bitcoin)" });
      case "dogecoin":
        return b58({ 30: "P2PKH (D…)", 22: "P2SH" });
      case "tron":
        return b58({ 65: "Base58Check account (T…)" });
      case "ripple":
        return b58({ 0: "Classic address (r…)" }, B58_XRP);
      case "ethereum": {
        const body = a.slice(2);
        if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return res(false, "invalid", "hex", null, "Not a 20-byte hex address.");
        if (body === body.toLowerCase() || body === body.toUpperCase())
          return res(true, "none", "hex", "Account (EVM)", "Single-case address: no EIP-55 checksum is encoded, so typos cannot be detected locally.");
        return __lattice_env.eip55Checksum(a) === a
          ? res(true, "valid", "hex-eip55", "Account (EVM)")
          : res(false, "invalid", "hex-eip55", null, "Mixed-case address fails the EIP-55 checksum (likely a typo).");
      }
      case "solana": {
        const raw = __lattice_env.base58Decode(a);
        return raw && raw.length === 32
          ? res(true, "none", "base58", "Ed25519 public key / account", "Solana addresses carry no checksum; a 32-byte decode is the only local check.")
          : res(false, "invalid", "base58", null, "Does not decode to a 32-byte Solana public key.");
      }
      case "monero":
        return res(null, "format_only", "monero-base58", a.length === 106 ? "Integrated address" : a[0] === "8" ? "Subaddress" : "Standard address", "Format check only; the Monero checksum is not verified locally.");
      default:
        return res(null, "format_only", null, null, null);
    }
  };

  // Defanged indicators (hxxp, [.], (dot), [@]) back to their live form, so
  // threat-intel style pastes extract normally. Returns the text and count.
  __lattice_env.refangText = function refangText(text) {
    let count = 0;
    const out = String(text || "")
      .replace(/\bhxxp(s?)(\[:\]|:)\/\//gi, (_m, s) => { count++; return "http" + s + "://"; })
      .replace(/\bh\[tt\]p(s?):\/\//gi, (_m, s) => { count++; return "http" + s + "://"; })
      .replace(/\b(https?)\[:\]\/\//gi, (_m, p) => { count++; return p + "://"; })
      .replace(/\s?(?:\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)|\{dot\})\s?/gi, () => { count++; return "."; })
      .replace(/\s?(?:\[@\]|\(@\)|\{@\}|\[at\]|\(at\)|\{at\})\s?/gi, () => { count++; return "@"; })
      .replace(/\[:\]/g, () => { count++; return ":"; });
    return { text: out, replacements: count };
  };
  // Safe-to-share form of a live indicator.
  __lattice_env.defang = function defang(value) {
    return String(value || "").replace(/^http/i, (m) => (m[0] === "H" ? "HXXP" : "hxxp")).replace(/\./g, "[.]").replace(/@/g, "[@]");
  };

  // Small calling-code table for a country hint when the bundled
  // libphonenumber is not loaded. A hint is not a verified region.
  const CALLING_CODES = { 1: "US/CA/NANP", 7: "RU/KZ", 20: "EG", 27: "ZA", 30: "GR", 31: "NL", 32: "BE", 33: "FR", 34: "ES", 36: "HU", 39: "IT", 40: "RO", 41: "CH", 43: "AT", 44: "GB", 45: "DK", 46: "SE", 47: "NO", 48: "PL", 49: "DE", 51: "PE", 52: "MX", 53: "CU", 54: "AR", 55: "BR", 56: "CL", 57: "CO", 58: "VE", 60: "MY", 61: "AU", 62: "ID", 63: "PH", 64: "NZ", 65: "SG", 66: "TH", 81: "JP", 82: "KR", 84: "VN", 86: "CN", 90: "TR", 91: "IN", 92: "PK", 93: "AF", 94: "LK", 95: "MM", 98: "IR", 212: "MA", 213: "DZ", 216: "TN", 234: "NG", 254: "KE", 351: "PT", 352: "LU", 353: "IE", 354: "IS", 355: "AL", 358: "FI", 359: "BG", 370: "LT", 371: "LV", 372: "EE", 380: "UA", 381: "RS", 385: "HR", 420: "CZ", 421: "SK", 852: "HK", 886: "TW", 961: "LB", 962: "JO", 966: "SA", 971: "AE", 972: "IL", 974: "QA" };
  __lattice_env.phoneCountryHint = function phoneCountryHint(raw) {
    const v = String(raw || "").trim(), digits = v.replace(/\D/g, "");
    const lib = typeof window !== "undefined" ? window.libphonenumber : null;
    if (/^\+/.test(v) || /^00/.test(v)) {
      const intl = "+" + digits.replace(/^00/, "");
      if (lib?.parsePhoneNumberFromString) {
        try {
          const p = lib.parsePhoneNumberFromString(intl);
          if (p) return { value: v, e164: p.number || intl, countryHint: p.country || null, callingCode: p.countryCallingCode || null, validRange: typeof p.isValid === "function" ? p.isValid() : null, source: "libphonenumber numbering plan (offline)" };
        } catch (_) {}
      }
      const d = intl.slice(1);
      for (const len of [3, 2, 1]) {
        const cc = d.slice(0, len);
        if (CALLING_CODES[cc]) return { value: v, e164: intl, countryHint: CALLING_CODES[cc], callingCode: cc, validRange: null, source: "calling-code prefix table (hint only)" };
      }
      return { value: v, e164: intl, countryHint: null, callingCode: null, validRange: null, source: "unknown calling code" };
    }
    if (digits.length === 10 && /^[2-9]\d{2}[2-9]\d{6}$/.test(digits))
      return { value: v, e164: null, countryHint: "US/CA/NANP (assumed from 10-digit format)", callingCode: null, validRange: null, source: "national format guess — no country code present" };
    return { value: v, e164: null, countryHint: null, callingCode: null, validRange: null, source: "no country code present" };
  };

  // Known platform names mentioned in free text (canonical label → pattern).
  __lattice_env.PLATFORM_NAMES = [
    ["GitHub", /\bgithub\b/i], ["GitLab", /\bgitlab\b/i], ["Twitter / X", /\btwitter\b|\btweet(?:ed|s)?\b/i], ["Telegram", /\btelegram\b/i],
    ["Discord", /\bdiscord\b/i], ["Instagram", /\binstagram\b/i], ["Facebook", /\bfacebook\b/i], ["Reddit", /\breddit\b/i],
    ["TikTok", /\btiktok\b/i], ["YouTube", /\byoutube\b/i], ["LinkedIn", /\blinkedin\b/i], ["WhatsApp", /\bwhatsapp\b/i],
    ["Signal", /\bsignal (?:app|messenger)\b/i], ["Snapchat", /\bsnapchat\b/i], ["Mastodon", /\bmastodon\b/i], ["Bluesky", /\bbluesky\b|\bbsky\b/i],
    ["Twitch", /\btwitch\b/i], ["Steam", /\bsteam(?:community)?\b/i], ["Roblox", /\broblox\b/i], ["Keybase", /\bkeybase\b/i],
    ["PayPal", /\bpaypal\b/i], ["Cash App", /\bcash ?app\b/i], ["Venmo", /\bvenmo\b/i], ["Binance", /\bbinance\b/i],
    ["Coinbase", /\bcoinbase\b/i], ["Kraken", /\bkraken\b/i], ["OnlyFans", /\bonlyfans\b/i], ["Patreon", /\bpatreon\b/i],
    ["Medium", /\bmedium\.com\b/i], ["Pastebin", /\bpastebin\b/i], ["Hacker News", /\bhacker ?news\b/i], ["Stack Overflow", /\bstack ?overflow\b/i],
    ["Pinterest", /\bpinterest\b/i], ["Tumblr", /\btumblr\b/i], ["VK", /\bvk\.com\b|\bvkontakte\b/i], ["WeChat", /\bwechat\b/i],
    ["Threads", /\bthreads\.net\b/i], ["Skype", /\bskype\b/i], ["Matrix", /\bmatrix\.org\b/i], ["Session", /\bsession messenger\b/i],
  ];

  // Dates written in common forms. Ambiguous day/month numerics are kept as
  // written and flagged; nothing is converted to a timezone.
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  __lattice_env.extractDates = function extractDates(src, cap = 24) {
    const out = [], seen = new Set();
    const ok = (y, m, d) => y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
    const push = (v) => { v = v.trim(); if (!seen.has(v) && out.length < cap) { seen.add(v); out.push(v); } };
    const s = String(src || "");
    for (const m of s.matchAll(/(?<![\d.:-])(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?(?![\d-])/g))
      if (ok(+m[1], +m[2], +m[3]) && (!m[4] || (+m[4] < 24 && +m[5] < 60))) push(m[0]);
    for (const m of s.matchAll(/(?<![\d/.:])(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?![\d/.])/g))
      if (ok(+m[3], +m[2], +m[1]) || ok(+m[3], +m[1], +m[2])) push(m[0]);
    for (const m of s.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi))
      if (ok(+m[3], MONTHS[m[1].toLowerCase()], +m[2])) push(m[0]);
    for (const m of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?,?\s+(\d{4})\b/gi))
      if (ok(+m[3], MONTHS[m[2].toLowerCase()], +m[1])) push(m[0]);
    return out;
  };

  // Typed seeds from mixed input, shared by Deep Dive and its seed chips so
  // pre-send exclusion matches what the engine would run.
  __lattice_env.typedSeeds = function typedSeeds(raw, opts = {}) {
    const ref = __lattice_env.refangText(String(raw || ""));
    const text = ref.text;
    const ents = __lattice_env.extractEntities(text);
    const freemail = (d) => !!__lattice_env.DEEP_FREEMAIL?.has?.(String(d || "").toLowerCase());
    const out = [], seen = new Set();
    const push = (kind, value, extra) => {
      const v = String(value || "").trim();
      if (!v || seen.has(kind + "\u0000" + v.toLowerCase())) return;
      seen.add(kind + "\u0000" + v.toLowerCase());
      out.push({ kind, value: v, ...(extra || {}) });
    };
    for (const v of ents.emails) push("email", v);
    for (const v of ents.handles) push("handle", v);
    for (const v of ents.phones) push("phone", v);
    for (const v of ents.domains) if (!freemail(v)) push("domain", v);
    for (const u of ents.urls) {
      try {
        const host = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u + "/").hostname.toLowerCase().replace(/^www\./, "");
        if (host && !freemail(host)) push("domain", host);
      } catch (_) {}
    }
    for (const v of [...ents.ipv4, ...ents.ipv6]) push("ip", v);
    for (const k of __lattice_env.CRYPTO_ENTITY_KEYS) for (const v of ents[k] || []) push("crypto", v, { chain: __lattice_env.CRYPTO_KEY_CHAIN[k] });
    if (opts.includeHashes !== false) for (const k of ["md5", "sha1", "sha256"]) for (const v of ents[k] || []) push("hash", v, { algorithm: k });
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (t.length < 4 || t.length > 160) continue;
      const k = __lattice_env.deepClassify ? __lattice_env.deepClassify(t) : null;
      if (k === "name" || k === "address") push(k, t);
    }
    if (!out.length) {
      const kind = __lattice_env.deepClassify ? __lattice_env.deepClassify(text.trim()) : null;
      if (kind) push(kind, text.trim());
    }
    return out;
  };

  // Shared shape for the entity-graph emission every module writes to
  // ctx.local.graph: typed entities plus labelled links with their source.
  __lattice_env.graphEmitter = function graphEmitter() {
    const entities = [], links = [], index = new Map(), linkIndex = new Map();
    const key = (type, value) => type + "\u0000" + String(value).trim().toLowerCase();
    const api = {
      entities, links,
      entity(type, value, props) {
        const v = String(value == null ? "" : value).trim();
        if (!v) return null;
        const k = key(type, v);
        let e = index.get(k);
        if (!e) {
          if (entities.length >= 400) return null;
          e = { type, value: v.slice(0, 400), props: {}, sources: [] };
          index.set(k, e); entities.push(e);
        }
        for (const [pk, pv] of Object.entries(props || {})) {
          if (pk === "source") { if (pv && !e.sources.includes(pv) && e.sources.length < 12) e.sources.push(String(pv)); continue; }
          if (pv != null && e.props[pk] == null) e.props[pk] = pv;
        }
        return e;
      },
      link(from, to, label, props = {}) {
        if (!from || !to || from === to) return null;
        const k = key(from.type, from.value) + "|" + key(to.type, to.value) + "|" + label;
        let l = linkIndex.get(k);
        if (l) { l.weight++; if (props.source && !l.sources.includes(props.source) && l.sources.length < 12) l.sources.push(String(props.source)); return l; }
        if (links.length >= 600) return null;
        l = { from: { type: from.type, value: from.value }, to: { type: to.type, value: to.value }, label: String(label || "linked"), kind: props.kind || "observed", weight: 1, sources: props.source ? [String(props.source)] : [] };
        linkIndex.set(k, l); links.push(l);
        return l;
      },
      toJSON() { return { entities, links }; },
    };
    return api;
  };

    return function initializeSection() {

  // read-only helpers for UI code (seed chips, renderers). Separate from
  // window.LatticeEngine so its frozen export line stays unchanged.
  window.LatticeIdentifiers = {
    typedSeeds: __lattice_env.typedSeeds,
    validateCryptoAddress: __lattice_env.validateCryptoAddress,
    refangText: __lattice_env.refangText,
    defang: __lattice_env.defang,
    phoneCountryHint: __lattice_env.phoneCountryHint,
    cryptoEntityKeys: __lattice_env.CRYPTO_ENTITY_KEYS.slice(),
  };


  __lattice_env.SUBDOMAIN_WORDS = ["www","mail","webmail","smtp","imap","pop","pop3","ns1","ns2","vpn","remote","portal","api","dev","test","stage","staging","beta","demo","admin","administrator","cpanel","webdisk","ftp","git","svn","hg","jenkins","ci","cd","build","jira","confluence","wiki","docs","help","support","kb","status","monitor","grafana","kibana","elastic","db","sql","mysql","postgres","postgresql","redis","mongo","app","apps","cdn","static","assets","img","images","media","video","files","share","downloads","shop","store","cart","blog","news","forum","community","board","chat","irc","mumble","sso","auth","login","id","oauth","ldap","ad","proxy","gateway","router","internal","intranet","extranet","backup","backups","old","new","legacy","sandbox","lab","labs","secure","ssl","vpn2","office","owa","exchange","autodiscover","mx","relay","sender","track","tracking","analytics","stats","crash","sentry","logs","log"];
    };
  });
})(window.__LatticeFrontend);
