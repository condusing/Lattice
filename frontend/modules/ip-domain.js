// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.waybackHistory = async function waybackHistory(ctx, host) {
    return __lattice_env.slot(ctx, async () => {
      const record = {
        name: "Wayback Machine capture history",
        endpoint: "https://web.archive.org/cdx/search/cdx (oldest and newest)",
        requestedAt: __lattice_env.stamp(),
        status: "pending",
        httpStatus: null,
        data: null,
      };
      ctx.sources.push(record);
      if (ctx.options.localOnly) {
        record.status = "not_checked";
        record.message = "Skipped in Local-only mode; no outbound request was made.";
        record.completedAt = __lattice_env.stamp();
        return null;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 14000);
      const cancel = () => ctrl.abort();
      ctx.signal?.addEventListener("abort", cancel, { once: true });
      const parseCdx = (rows) =>
        Array.isArray(rows) && rows.length > 1
          ? rows
              .slice(1)
              .map((x) => ({
                timestamp: String(x[1] || ""),
                original: String(x[2] || ""),
                httpStatus: Number(x[3]) || null,
              }))
          : [];
      try {
        if (ctx.signal?.aborted) {
          record.status = "cancelled";
          record.message = "Scan cancelled before request.";
          return null;
        }
        const base =
          "https://web.archive.org/cdx/search/cdx?url=" +
          encodeURIComponent(host + "/") +
          "&output=json&fl=timestamp,original,statuscode&limit=";
        const [firstR, lastR] = await Promise.all([
          __lattice_env.transport(base + "1", {}, ctrl.signal),
          __lattice_env.transport(base + "-1", {}, ctrl.signal),
        ]);
        if (firstR.status === 429 || lastR.status === 429) {
          record.status = "rate_limited";
          record.message =
            "Provider rate limit. Retry later; this is not a negative result.";
          return null;
        }
        if (!firstR.ok && !lastR.ok) {
          record.status = "unavailable";
          record.message =
            "Web archive lookup unavailable (HTTP " +
            firstR.status +
            "/" +
            lastR.status +
            "); this is not a negative result.";
          return null;
        }
        let first = [];
        let last = [];
        try {
          first = parseCdx(JSON.parse(await firstR.text()));
        } catch (_) {}
        try {
          last = parseCdx(JSON.parse(await lastR.text()));
        } catch (_) {}
        if (!first.length && !last.length) {
          record.status = "empty";
          record.message =
            "No archived captures found; absence of archives is not evidence the site never existed.";
          return null;
        }
        record.status = "ok";
        record.httpStatus = firstR.status;
        record.data = __lattice_env.scrub({
          firstCapture: first[0] || null,
          lastCapture: last[last.length - 1] || null,
          note: "Internet Archive captures are historical observations; they do not prove current ownership or content.",
        });
        return record.data;
      } catch (e) {
        record.status = ctx.signal?.aborted ? "cancelled" : "unavailable";
        record.message =
          "Wayback Machine: " +
          (e?.name === "AbortError"
            ? ctx.signal?.aborted
              ? "cancelled by the user."
              : "request timed out; this is not a negative result."
            : String(e?.message || "request failed").slice(0, 240)) +
          "; this is not a negative result.";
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
          ctx.options?.log?.({ name: record.name, status: record.status });
        } catch (_) {}
      }
    });
  };

  __lattice_env.rdapIp = async function rdapIp(ctx, ip) {
    return __lattice_env.slot(ctx, async () => {
      const record = {
        name: "IP registry RDAP (all registries)",
        endpoint: "rdap.arin.net / rdap.db.ripe.net / rdap.apnic.net / rdap.lacnic.net / rdap.afrinic.net",
        requestedAt: __lattice_env.stamp(),
        status: "pending",
        httpStatus: null,
        data: null,
      };
      ctx.sources.push(record);
      if (ctx.options.localOnly) {
        record.status = "not_checked";
        record.message = "Skipped in Local-only mode; no outbound request was made.";
        record.completedAt = __lattice_env.stamp();
        return null;
      }
      const registries = [
        ["ARIN", "https://rdap.arin.net/registry/ip/"],
        ["RIPE NCC", "https://rdap.db.ripe.net/ip/"],
        ["APNIC", "https://rdap.apnic.net/ip/"],
        ["LACNIC", "https://rdap.lacnic.net/rdap/ip/"],
        ["AFRINIC", "https://rdap.afrinic.net/rdap/ip/"],
      ];
      const tried = [];
      try {
        for (const [label, base] of registries) {
          if (ctx.signal?.aborted) {
            record.status = "cancelled";
            record.message = "Scan cancelled by the user.";
            return null;
          }
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 12000);
          const cancel = () => ctrl.abort();
          ctx.signal?.addEventListener("abort", cancel, { once: true });
          let json = null;
          try {
            const r = await __lattice_env.transport(base + ip, {}, ctrl.signal);
            tried.push(label + ":" + r.status);
            if (r.status === 429) {
              record.status = "rate_limited";
              record.message =
                label + " rate limited the request. Retry later; this is not a negative result.";
              return null;
            }
            if (!r.ok) {
              ctx.signal?.removeEventListener("abort", cancel);
              clearTimeout(timer);
              continue;
            }
            record.httpStatus = r.status;
            json = JSON.parse(await r.text());
          } catch (_) {
            tried.push(label + ":error");
          } finally {
            clearTimeout(timer);
            ctx.signal?.removeEventListener("abort", cancel);
          }
          if (!json || (!json.handle && !json.startAddress)) continue;
          const ev = __lattice_env.rdapEvents(json);
          const abuse = __lattice_env.rdapEntitiesFlat(json).find((x) =>
            (x.roles || []).includes("abuse"),
          );
          record.status = "ok";
          record.data = __lattice_env.scrub({
            registry: label + " is the authoritative registry for this range",
            handle: json.handle,
            networkName: json.name,
            type: json.type,
            country: json.country,
            range:
              json.startAddress && json.endAddress
                ? json.startAddress + " – " + json.endAddress
                : null,
            registered: ev.registration || null,
            updated: ev["last changed"] || null,
            abuseContact:
              __lattice_env.vcardValue(abuse, "email") ||
              (abuse ? __lattice_env.vcardValue(abuse, "fn") : null),
            note: "Registry-sourced registration data; ranges can be reassigned and entries can be historical or privacy-redacted. Not an attribution of a person or device.",
          });
          return record.data;
        }
        record.status = "unavailable";
        record.message =
          "No regional registry returned a record for this address (" +
          tried.join(", ") +
          "); reserved, private or unallocated space is expected to return no record. This is not a negative result.";
        return null;
      } catch (e) {
        record.status = ctx.signal?.aborted ? "cancelled" : "unavailable";
        record.message =
          "Registry RDAP: " +
          (e?.name === "AbortError"
            ? ctx.signal?.aborted
              ? "cancelled by the user."
              : "request timed out; this is not a negative result."
            : String(e?.message || "request failed").slice(0, 240)) +
          "; this is not a negative result.";
        return null;
      } finally {
        record.completedAt = __lattice_env.stamp();
        record.durationMs = Math.max(
          0,
          Date.parse(record.completedAt) - Date.parse(record.requestedAt),
        );
        try {
          ctx.options?.log?.({ name: record.name, status: record.status });
        } catch (_) {}
      }
    });
  };

  __lattice_env.rdapEntitiesFlat = function rdapEntitiesFlat(d) {
    const flat = [];
    for (const x of d?.entities || []) {
      flat.push(x);
      for (const y of x.entities || []) flat.push(y);
    }
    return flat;
  };

  __lattice_env.vcardValue = function vcardValue(entity, kind) {
    const fields = entity?.vcardArray?.[1] || [];
    const hit = fields.find((v) => v && v[0] === kind);
    return hit && typeof hit[3] === "string" ? hit[3] : null;
  };

  __lattice_env.rdapEvents = function rdapEvents(d) {
    const ev = {};
    for (const x of d?.events || []) ev[x.eventAction] = x.eventDate;
    return ev;
  };

  __lattice_env.rdapDomainTransform = function rdapDomainTransform(d) {
    const ev = __lattice_env.rdapEvents(d);
    const registrar = __lattice_env.rdapEntitiesFlat(d).find((x) =>
      (x.roles || []).includes("registrar"),
    );
    return {
      domain: d.ldhName,
      registrar: __lattice_env.vcardValue(registrar, "fn"),
      registered: ev.registration || null,
      updated: ev["last changed"] || null,
      expires: ev.expiration || null,
      statuses: (d.status || []).slice(0, 8),
      nameservers: (d.nameservers || [])
        .map((n) => n.ldhName)
        .filter(Boolean)
        .slice(0, 12),
      note: "Registry-sourced registration data; may be privacy-redacted and does not prove current beneficial ownership.",
    };
  };

  // Universal domain RDAP.  With the local server, the TLD's service is
  // resolved from the shipped IANA bootstrap snapshot by the backend, so any
  // TLD with a published RDAP service can be queried; without it, the previous
  // direct .com/.net/.org path is kept as a fallback.
  __lattice_env.universalRdap = async function universalRdap(ctx, host) {
    const rec = {
      name: "Domain registry RDAP",
      endpoint: null,
      requestedAt: __lattice_env.stamp(),
      status: "pending",
      httpStatus: null,
      data: null,
    };
    ctx.sources.push(rec);
    if (ctx.options.localOnly) {
      rec.status = "not_checked";
      rec.message = "Skipped in Local-only mode; no outbound request was made.";
      rec.completedAt = __lattice_env.stamp();
      return;
    }
    if (__lattice_env.isLocalPage && window.OSINTv6.corsConfig.enabled) {
      const ctrl = new AbortController(),
        timer = setTimeout(() => ctrl.abort(), 22000),
        cancel = () => ctrl.abort();
      ctx.signal?.addEventListener("abort", cancel, { once: true });
      try {
        if (ctx.signal?.aborted)
          throw new DOMException("Cancelled", "AbortError");
        const r = await fetch("/rdap-domain", {
          method: "POST",
          credentials: "same-origin",
          signal: ctrl.signal,
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ domain: host }),
        });
        rec.httpStatus = r.status;
        const d = await r.json();
        if (!r.ok) {
          rec.status = r.status === 429 ? "rate_limited" : "unavailable";
          rec.message =
            d.error ||
            "RDAP route unavailable; this is not a negative result.";
          return;
        }
        if (!d.rdapService) {
          rec.status = "not_applicable";
          rec.message =
            d.note ||
            "No RDAP service is published for this TLD; registration data was not checked.";
          return;
        }
        rec.endpoint = __lattice_env.safeLink(d.rdapService + "domain/" + host) || null;
        if (d.status === 404) {
          rec.status = "not_found";
          rec.message =
            "The registry reports no current registration for this domain (RDAP 404).";
          return;
        }
        if (d.status === 200 && d.data && typeof d.data === "object" && (d.data.ldhName || d.data.objectClassName)) {
          rec.status = "ok";
          rec.data = __lattice_env.rdapDomainTransform(d.data);
          return;
        }
        rec.status = "unavailable";
        rec.message =
          "The registry's RDAP service returned an unrecognized response (HTTP " +
          d.status +
          "); this is not a negative result.";
      } catch (e) {
        rec.status = ctx.signal?.aborted ? "cancelled" : "unavailable";
        rec.message =
          e.name === "AbortError"
            ? "RDAP lookup timed out or was cancelled; no negative conclusion can be drawn."
            : "RDAP lookup could not be completed; no negative conclusion can be drawn.";
      } finally {
        clearTimeout(timer);
        ctx.signal?.removeEventListener("abort", cancel);
        rec.completedAt = __lattice_env.stamp();
      }
      return;
    }
    if (/\.(com|net)$/i.test(host))
      return __lattice_env.source(
        ctx,
        "Domain registry RDAP (.com/.net)",
        "https://rdap.verisign.com/" +
          host.split(".").pop().toLowerCase() +
          "/v1/domain/" +
          encodeURIComponent(host),
        {},
        __lattice_env.rdapDomainTransform,
      );
    if (/\.org$/i.test(host))
      return __lattice_env.source(
        ctx,
        "Domain registry RDAP (.org)",
        "https://rdap.publicinterestregistry.org/rdap/domain/" +
          encodeURIComponent(host),
        {},
        __lattice_env.rdapDomainTransform,
      );
    return __lattice_env.omitted(
      ctx,
      "Domain registry RDAP",
      "Universal registry lookup runs through the local server; start it to query any TLD with a published RDAP service.",
    );
  };

  // Opt-in bounded dictionary DNS enumeration.  A wildcard-DNS control query
  // runs first; if a random label resolves, the dictionary results would be
  // meaningless and the check reports not applicable instead of findings.
  __lattice_env.subdomainProbe = async function subdomainProbe(ctx, domain) {
    const rec = {
      name: "Subdomain wordlist DNS probe",
      endpoint: null,
      requestedAt: __lattice_env.stamp(),
      status: "pending",
      httpStatus: null,
      data: null,
    };
    ctx.sources.push(rec);
    const finish = (status, data, message) => {
      rec.status = status;
      if (data) rec.data = data;
      if (message) rec.message = message;
      rec.completedAt = __lattice_env.stamp();
    };
    if (ctx.options.localOnly) {
      return finish("not_checked", null, "Skipped in Local-only mode; no outbound request was made.");
    }
    const lookup = async (name) => {
      const r = await __lattice_env.transport(
        "https://dns.google/resolve?name=" + encodeURIComponent(name) + "&type=A",
        {},
        ctx.signal,
      );
      const d = await r.json().catch(() => null);
      if (!d) throw Error("DNS resolver returned an unreadable response");
      return d;
    };
    try {
      const controlLabel =
        "lattice-wildcard-" + Math.random().toString(36).slice(2, 10);
      const control = await lookup(controlLabel + "." + domain);
      const wildcard = control.Status === 0 && Array.isArray(control.Answer) && control.Answer.length > 0;
      const found = [];
      let tested = 0;
      const jobs = __lattice_env.SUBDOMAIN_WORDS.map((label) =>
        __lattice_env.probeSlot(ctx, async () => {
          if (ctx.signal?.aborted) return;
          tested++;
          ctx.options.log?.({ name: "Subdomain probe: " + label, status: "pending" });
          let d = null;
          try { d = await lookup(label + "." + domain); }
          finally { ctx.options.log?.({ name: "Subdomain probe: " + label, status: d && d.Status === 0 && Array.isArray(d.Answer) && d.Answer.length ? "ok" : "empty" }); }
          if (d.Status === 0 && Array.isArray(d.Answer) && d.Answer.length) {
            found.push({
              subdomain: label + "." + domain,
              records: d.Answer.map((a) => a.data).filter(Boolean).slice(0, 4),
            });
          }
        }),
      );
      await Promise.all(jobs);
      if (ctx.signal?.aborted) return finish("cancelled");
      rec.endpoint = "https://dns.google/resolve (wordlist of " + __lattice_env.SUBDOMAIN_WORDS.length + " common labels)";
      if (wildcard) {
        return finish(
          "not_applicable",
          { tested, wildcardDetected: true, note: "A control query for a random non-existent label resolved, which indicates wildcard DNS; dictionary results would be meaningless and are not reported." },
          "Wildcard DNS detected; results are inconclusive.",
        );
      }
      return finish(
        "ok",
        {
          tested,
          wildcardDetected: false,
          found: found.slice(0, 60),
          foundCount: found.length,
          note: "Dictionary probe over " + __lattice_env.SUBDOMAIN_WORDS.length + " common labels only; unqueried labels and other record types remain unknown. An empty result does not prove no subdomains exist.",
        },
      );
    } catch (e) {
      finish(
        ctx.signal?.aborted ? "cancelled" : "unavailable",
        null,
        e.name === "AbortError"
          ? "Subdomain probe timed out or was cancelled; no negative conclusion can be drawn."
          : "Subdomain probe could not be completed; no negative conclusion can be drawn.",
      );
    }
  };

  // ---- Input detection --------------------------------------------------
  // ICANN multi-label public suffixes common enough to matter for RDAP; the
  // registrable domain is one label more than the suffix.
  const MULTI_SUFFIX = new Set([
    "co.uk", "org.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk", "me.uk", "net.uk", "sch.uk", "nhs.uk",
    "com.au", "net.au", "org.au", "edu.au", "gov.au", "id.au", "co.nz", "org.nz", "net.nz", "govt.nz",
    "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp", "co.kr", "or.kr", "ac.kr", "com.br", "net.br", "org.br", "gov.br",
    "com.mx", "org.mx", "gob.mx", "com.ar", "com.co", "com.pe", "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn",
    "com.hk", "org.hk", "com.sg", "edu.sg", "gov.sg", "com.tw", "org.tw", "com.tr", "org.tr", "gov.tr",
    "co.in", "net.in", "org.in", "gov.in", "ac.in", "co.za", "org.za", "gov.za", "co.il", "org.il", "ac.il",
    "com.my", "com.ph", "com.pk", "com.ua", "co.id", "or.id", "ac.id", "com.vn", "com.sa", "com.eg", "com.ng",
    "co.ke", "co.th", "ac.th", "com.pl", "com.es", "co.at", "or.at", "com.ru", "com.gr",
  ]);
  // Shared hosting suffixes: each subdomain is a separate tenant, so
  // registration data describes the platform, not the tenant.
  const SHARED_PLATFORMS = new Set([
    "github.io", "gitlab.io", "blogspot.com", "herokuapp.com", "netlify.app", "vercel.app", "pages.dev",
    "workers.dev", "azurewebsites.net", "cloudfront.net", "appspot.com", "web.app", "firebaseapp.com",
    "wordpress.com", "wixsite.com", "s3.amazonaws.com", "onrender.com", "fly.dev", "glitch.me", "neocities.org",
  ]);

  __lattice_env.registrableDomain = function registrableDomain(host) {
    const labels = String(host || "").toLowerCase().split(".").filter(Boolean);
    if (labels.length <= 2) return labels.join(".");
    const last2 = labels.slice(-2).join(".");
    return MULTI_SUFFIX.has(last2) ? labels.slice(-3).join(".") : last2;
  };

  __lattice_env.sharedPlatformOf = function sharedPlatformOf(host) {
    const h = String(host || "").toLowerCase();
    for (const s of SHARED_PLATFORMS) if (h !== s && h.endsWith("." + s)) return s;
    return null;
  };

  __lattice_env.expandIpv6 = function expandIpv6(ip) {
    let x = String(ip).toLowerCase().split("%")[0];
    if (x.includes(".")) {
      const i = x.lastIndexOf(":"), v = x.slice(i + 1).split(".").map(Number);
      if (v.length !== 4 || v.some((n) => !(n >= 0 && n <= 255))) return null;
      x = x.slice(0, i + 1) + ((v[0] << 8) | v[1]).toString(16) + ":" + ((v[2] << 8) | v[3]).toString(16);
    }
    const halves = x.split("::");
    if (halves.length > 2) return null;
    const left = halves[0] ? halves[0].split(":") : [], right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
    const words = halves.length === 2 ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
    if (words.length !== 8 || words.some((w) => !/^[0-9a-f]{1,4}$/.test(w))) return null;
    return words.map((w) => w.padStart(4, "0"));
  };

  // Address scope of an IP literal. Non-public space has no public registry
  // or provider record to find.
  __lattice_env.ipScope = function ipScope(ip) {
    const v4 = (a) => {
      const [x, y, z] = a.split(".").map(Number);
      if (x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168)) return ["private", "Private network (RFC 1918)"];
      if (x === 127) return ["loopback", "Loopback"];
      if (x === 169 && y === 254) return ["link_local", "Link-local"];
      if (x === 100 && y >= 64 && y <= 127) return ["shared", "Carrier-grade NAT shared space (RFC 6598)"];
      if ((x === 192 && y === 0 && z === 2) || (x === 198 && y === 51 && z === 100) || (x === 203 && y === 0 && z === 113)) return ["documentation", "Documentation range (TEST-NET, RFC 5737)"];
      if (x === 198 && (y === 18 || y === 19)) return ["benchmarking", "Benchmarking range (RFC 2544)"];
      if (x === 0) return ["reserved", "\"This network\" (0.0.0.0/8)"];
      if (x === 192 && y === 0 && z === 0) return ["reserved", "IETF protocol assignments"];
      if (x >= 224 && x <= 239) return ["multicast", "Multicast"];
      if (x >= 240) return ["reserved", "Reserved / broadcast"];
      return ["public", "Public address"];
    };
    if (!String(ip).includes(":")) {
      const [scope, label] = v4(String(ip));
      return { scope, label, version: 4 };
    }
    const w = __lattice_env.expandIpv6(ip);
    if (!w) return { scope: "unknown", label: "Unparsed IPv6 address", version: 6 };
    const first = parseInt(w[0], 16);
    let r = ["public", "Public address"];
    if (w.every((x) => x === "0000")) r = ["reserved", "Unspecified address"];
    else if (w.slice(0, 7).every((x) => x === "0000") && w[7] === "0001") r = ["loopback", "Loopback"];
    else if (w.slice(0, 5).every((x) => x === "0000") && w[5] === "ffff") {
      const v = v4([parseInt(w[6].slice(0, 2), 16), parseInt(w[6].slice(2), 16), parseInt(w[7].slice(0, 2), 16), parseInt(w[7].slice(2), 16)].join("."));
      r = v[0] === "public" ? ["public", "IPv4-mapped public address"] : v;
    } else if ((first & 0xfe00) === 0xfc00) r = ["private", "Unique local address (fc00::/7)"];
    else if ((first & 0xffc0) === 0xfe80) r = ["link_local", "Link-local"];
    else if ((first & 0xff00) === 0xff00) r = ["multicast", "Multicast"];
    else if (w[0] === "2001" && w[1] === "0db8") r = ["documentation", "Documentation range (2001:db8::/32)"];
    else if ((first & 0xe000) !== 0x2000 && !(w[0] === "0064" && w[1] === "ff9b")) r = ["reserved", "Outside global unicast space"];
    return { scope: r[0], label: r[1], version: 6 };
  };

  // Accepts IPv4, IPv6 (bracketed or not, with port), CIDR, domain, URL
  // (with or without scheme), host:port, email address and defanged forms;
  // the final host is validated by parseNetwork.
  __lattice_env.parseNetworkInput = function parseNetworkInput(raw) {
    let q = __lattice_env.requireText(raw);
    const notes = [];
    let inputKind = null, cidr = null, inputUrl = null, emailInput = null;
    const refanged = q
      .replace(/\[\s*\.\s*\]|\(\s*\.\s*\)|\{\s*\.\s*\}|\[dot\]|\(dot\)/gi, ".")
      .replace(/\[\s*:\s*\]/g, ":")
      .replace(/\[@\]|\(at\)|\[at\]/gi, "@")
      .replace(/^hxxps?(?=:\/\/)/i, (m) => m.replace(/xx/i, "tt"));
    if (refanged !== q) notes.push("Defanged input restored to \u201c" + refanged.slice(0, 160) + "\u201d.");
    q = refanged.trim().replace(/^<|>$/g, "");
    let candidate = q;
    const email = q.match(/^(?:mailto:)?([^\s@<>"]+)@([^\s@<>"/]+)$/i);
    if (email) {
      emailInput = email[1] + "@" + email[2];
      candidate = email[2];
      inputKind = "email";
      notes.push("Email address input: only its domain (" + email[2].toLowerCase() + ") is checked; the mailbox itself is not.");
    }
    const c = !inputKind && q.match(/^\[?([0-9.]+|[0-9a-f:.]*:[0-9a-f:.]*)\]?\/(\d{1,3})$/i);
    if (c) {
      const base = __lattice_env.parseNetwork(c[1]);
      const len = Number(c[2]), v6 = base.host.includes(":");
      if (base.type !== "ip" || len > (v6 ? 128 : 32)) throw Error("Invalid CIDR prefix.");
      let network = base.host;
      if (!v6) {
        const n = base.host.split(".").reduce((a, o) => a * 256 + Number(o), 0);
        const net = n - (n % Math.pow(2, 32 - len));
        network = [24, 16, 8, 0].map((sh) => Math.floor(net / Math.pow(2, sh)) % 256).join(".");
      }
      cidr = network + "/" + len;
      if (network !== base.host) notes.push("CIDR normalized to its network address: " + cidr + ".");
      return { host: network, type: "ip", inputKind: "cidr", cidr, ipVersion: v6 ? 6 : 4, notes, inputUrl, emailInput };
    }
    if (!inputKind && /^[a-z][a-z0-9+.-]*:\/\//i.test(q)) {
      inputKind = "url";
      inputUrl = q;
    } else if (!inputKind && /^[^\s/?#]+[/?#]/.test(q) && !/^\[?[0-9a-f:.]+\]?\/\d{1,3}$/i.test(q)) {
      inputKind = "url";
      inputUrl = q;
      candidate = "https://" + q;
    }
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
      const v6port = candidate.match(/^\[([0-9a-f:.]+)\](?::\d{1,5})?$/i);
      if (v6port) candidate = v6port[1];
      else if (/^[^:\s]+:\d{1,5}$/.test(candidate)) {
        notes.push("Port " + candidate.split(":")[1] + " removed; ports are not part of the lookup.");
        candidate = candidate.split(":")[0];
      }
    }
    const parsed = __lattice_env.parseNetwork(candidate);
    if (inputKind === "url") notes.push("URL input: the host " + parsed.host + " is checked; the path and query are not sent.");
    if (!inputKind) inputKind = parsed.type === "ip" ? (parsed.host.includes(":") ? "ipv6" : "ipv4") : "domain";
    return {
      host: parsed.host,
      type: parsed.type,
      inputKind,
      cidr: null,
      ipVersion: parsed.type === "ip" ? (parsed.host.includes(":") ? 6 : 4) : null,
      notes,
      inputUrl,
      emailInput,
    };
  };

  __lattice_env.reverseDnsName = function reverseDnsName(ip) {
    if (!String(ip).includes(":")) return String(ip).split(".").reverse().join(".") + ".in-addr.arpa";
    const w = __lattice_env.expandIpv6(ip);
    return w ? w.join("").split("").reverse().join(".") + ".ip6.arpa" : null;
  };

  // DNS-over-HTTPS record transform shared by the extra queries.
  function dohRecords(d) {
    if (d.Status !== 0 && d.Status !== 3) throw Error("DNS resolver returned status " + d.Status);
    return {
      dnsStatus: d.Status,
      records: (d.Answer || []).map((a) => ({ name: a.name, type: a.type, ttl: a.TTL, data: a.data })),
      note: d.Status === 3 ? "NXDOMAIN from this resolver at the request time." : "An empty record list does not prove the record does not exist elsewhere.",
    };
  }

  // Not-applicable record for a source that cannot say anything about this target.
  function notApplicable(ctx, name, message) {
    ctx.sources.push({ name, status: "not_applicable", message, requestedAt: __lattice_env.stamp(), completedAt: __lattice_env.stamp(), data: null });
  }

  function sourceData(ctx, name) {
    const s = ctx.sources.find((x) => x.name === name);
    return s && s.status === "ok" && s.data ? s.data : null;
  }
  function sourceState(ctx, name) {
    const s = ctx.sources.find((x) => x.name === name);
    return s ? s.status : "not_checked";
  }
  const unq = (s) => String(s || "").replace(/^"|"$/g, "").replace(/"\s+"/g, "");
  const hostOf = (s) => String(s || "").trim().toLowerCase().replace(/\.$/, "");

  // Ranked, de-duplicated DNS picture of a domain from the resolver sources.
  __lattice_env.summarizeDomainDns = function summarizeDomainDns(ctx, host) {
    const recs = (name, type) => (sourceData(ctx, name)?.records || []).filter((r) => r && (type === undefined || Number(r.type) === type));
    const unknown = (name) => (["ok", "empty"].includes(sourceState(ctx, name)) ? [] : "unknown");
    const list = (name, type, map) => {
      const s = sourceState(ctx, name);
      if (s !== "ok") return unknown(name);
      return [...new Set(recs(name, type).map(map).filter(Boolean))];
    };
    const a = list("DNS A", 1, (r) => r.data);
    const cf = sourceData(ctx, "Cloudflare DNS A") ? recs("Cloudflare DNS A", 1).map((r) => r.data) : [];
    const aMerged = Array.isArray(a) ? [...new Set([...a, ...cf])] : cf.length ? [...new Set(cf)] : a;
    const mx = sourceState(ctx, "DNS MX") === "ok"
      ? recs("DNS MX", 15).map((r) => { const t = String(r.data).trim().split(/\s+/); return { priority: Number(t[0]), exchange: hostOf(t[1] || "") }; }).sort((x, y) => x.priority - y.priority)
      : unknown("DNS MX");
    const txt = sourceState(ctx, "DNS TXT") === "ok" ? recs("DNS TXT", 16).map((r) => unq(r.data)) : unknown("DNS TXT");
    const spfRec = Array.isArray(txt) ? txt.filter((t) => /^v=spf1(\s|$)/i.test(t)) : null;
    const dmarcTxt = sourceState(ctx, "DNS DMARC (_dmarc TXT)") === "ok" ? recs("DNS DMARC (_dmarc TXT)", 16).map((r) => unq(r.data)).filter((t) => /^v=DMARC1/i.test(t)) : null;
    const tag = (rec, k) => { const m = String(rec || "").match(new RegExp("(?:^|;)\\s*" + k + "\\s*=\\s*([^;]+)", "i")); return m ? m[1].trim() : null; };
    return {
      a: aMerged,
      aaaa: list("DNS AAAA", 28, (r) => String(r.data).toLowerCase()),
      cname: list("DNS CNAME", 5, (r) => hostOf(r.data)),
      mx,
      ns: list("DNS NS", 2, (r) => hostOf(r.data)),
      caa: list("DNS CAA", 257, (r) => r.data),
      soa: sourceState(ctx, "DNS SOA") === "ok" ? (recs("DNS SOA", 6)[0]?.data || null) : "unknown",
      txtCount: Array.isArray(txt) ? txt.length : "unknown",
      spf: spfRec === null
        ? "unknown"
        : spfRec.length
          ? { record: spfRec[0], multipleRecords: spfRec.length > 1, includes: (spfRec[0].match(/include:([^\s]+)/gi) || []).map((x) => x.slice(8)), all: (spfRec[0].match(/[~?+-]?all\b/i) || [null])[0] }
          : "No SPF record in the TXT answer",
      dmarc: dmarcTxt === null
        ? "unknown"
        : dmarcTxt.length
          ? { record: dmarcTxt[0], policy: tag(dmarcTxt[0], "p"), subdomainPolicy: tag(dmarcTxt[0], "sp"), reportTo: tag(dmarcTxt[0], "rua") }
          : "No DMARC record at _dmarc",
      note: "Resolver answers at request time from Google and Cloudflare DNS-over-HTTPS. \u201cunknown\u201d means the query did not complete; an empty list means the resolver returned no record of that type.",
    };
  };

  // Subdomains from every source that reported one, de-duplicated and ranked
  // by how many sources saw it, then certificate count, then recency.
  __lattice_env.rankSubdomains = function rankSubdomains(ctx, apex) {
    const map = new Map();
    const add = (name, source, extra = {}) => {
      name = hostOf(name).replace(/^\*\./, "");
      if (!name || name === apex || !name.endsWith("." + apex) || !/^[a-z0-9.-]+$/.test(name)) return;
      const cur = map.get(name) || { name, sources: [], certificates: 0, lastSeen: null, records: null };
      if (!cur.sources.includes(source)) cur.sources.push(source);
      if (extra.certificates) cur.certificates += extra.certificates;
      if (extra.lastSeen && (!cur.lastSeen || extra.lastSeen > cur.lastSeen)) cur.lastSeen = extra.lastSeen;
      if (extra.records) cur.records = extra.records;
      map.set(name, cur);
    };
    const ct = sourceData(ctx, "Certificate Transparency records");
    for (const x of ct?.subdomains || []) add(x.name, "Certificate Transparency", { certificates: x.certificates, lastSeen: x.lastSeen });
    if (ct && !ct.subdomains) for (const n of ct.names || []) add(n, "Certificate Transparency");
    for (const x of sourceData(ctx, "Subdomain wordlist DNS probe")?.found || []) add(x.subdomain, "Wordlist DNS probe", { records: x.records });
    const st = sourceData(ctx, "SecurityTrails");
    for (const n of Array.isArray(st?.subdomains) ? st.subdomains : []) add(n.includes(".") ? n : n + "." + apex, "SecurityTrails");
    const items = [...map.values()].sort((x, y) => y.sources.length - x.sources.length || y.certificates - x.certificates || String(y.lastSeen || "").localeCompare(String(x.lastSeen || "")) || x.name.localeCompare(y.name));
    return { count: items.length, items: items.slice(0, 150), note: "Observed names, not proof that a host is live today. Certificate names can be historical or internal." };
  };

  // Merge one network field reported by several providers.
  function mergeField(reports) {
    const list = reports.filter((r) => r.value !== null && r.value !== undefined && String(r.value).trim() !== "");
    if (!list.length) return { value: "unknown", reportedBy: [] };
    const distinct = [...new Map(list.map((r) => [String(r.value).trim().toLowerCase(), r])).values()];
    return { value: distinct.length === 1 ? distinct[0].value : distinct.map((r) => r.value + " (" + r.source + ")").join(" / "), conflict: distinct.length > 1, reportedBy: list.map((r) => ({ source: r.source, value: r.value })) };
  }
  const asnText = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const m = String(v).match(/(\d{1,10})/);
    return m ? "AS" + m[1] : null;
  };

  __lattice_env.summarizeIpNetwork = function summarizeIpNetwork(ctx, ip) {
    const who = sourceData(ctx, "IP geolocation (approximate)"), ripe = sourceData(ctx, "RIPEstat network information"),
      rdap = sourceData(ctx, "IP registry RDAP (all registries)"), sh = sourceData(ctx, "Shodan"), vt = sourceData(ctx, "VirusTotal")?.attributes,
      ptr = sourceData(ctx, "Reverse DNS (PTR)");
    const overviews = ctx.sources.filter((s) => /^RIPEstat AS overview/.test(s.name) && s.status === "ok" && s.data);
    const holder = (asn) => overviews.find((s) => asnText(s.data.asn) === asn)?.data?.holder || null;
    const asnReports = [
      { source: "IP geolocation (approximate)", value: asnText(who?.connection?.asn) },
      ...(Array.isArray(ripe?.asns) ? ripe.asns : []).map((a) => ({ source: "RIPEstat network information", value: asnText(a) })),
      { source: "Shodan", value: asnText(sh?.asn) },
      { source: "VirusTotal", value: asnText(vt?.asn) },
    ];
    const asn = mergeField(asnReports);
    const firstAsn = asn.reportedBy[0]?.value || null;
    const fields = {
      asn,
      asnHolder: mergeField([
        { source: "RIPEstat AS overview", value: firstAsn ? holder(firstAsn) : null },
        { source: "IP geolocation (approximate)", value: who?.connection?.org || who?.connection?.isp || null },
        { source: "VirusTotal", value: vt?.as_owner || null },
        { source: "Shodan", value: sh?.isp || null },
      ]),
      prefix: mergeField([{ source: "RIPEstat network information", value: ripe?.prefix || null }, { source: "VirusTotal", value: vt?.network || null }]),
      country: mergeField([{ source: "IP geolocation (approximate)", value: who?.country }, { source: "Shodan", value: sh?.country }, { source: "IP registry RDAP (all registries)", value: rdap?.country }]),
      region: mergeField([{ source: "IP geolocation (approximate)", value: who?.region }]),
      city: mergeField([{ source: "IP geolocation (approximate)", value: who?.city }, { source: "Shodan", value: sh?.city }]),
    };
    const by = (f) => (f.reportedBy.length ? [...new Set(f.reportedBy.map((r) => r.source))].join(", ") : null);
    const evidence = [];
    for (const [field, f] of Object.entries(fields)) for (const r of f.reportedBy) evidence.push({ field, source: r.source, value: r.value });
    // Holder names differ in format between sources (handle prefixes,
    // punctuation), so they are listed, not flagged as conflicting.
    const conflicts = Object.entries(fields).filter(([k, f]) => f.conflict && k !== "asnHolder").map(([k]) => k);
    const locParts = ["city", "region", "country"].map((k) => fields[k].reportedBy[0]?.value).filter(Boolean);
    return {
      address: ip,
      reverseDns: ptr ? (ptr.records || []).filter((r) => Number(r.type) === 12).map((r) => hostOf(r.data)) : sourceState(ctx, "Reverse DNS (PTR)") === "empty" ? [] : "unknown",
      asn: asn.value,
      asnReportedBy: by(asn),
      asnHolder: fields.asnHolder.reportedBy[0]?.value || "unknown",
      asnHolderReportedBy: by(fields.asnHolder),
      prefix: fields.prefix.value,
      registryNetwork: rdap ? { name: rdap.networkName || null, handle: rdap.handle || null, range: rdap.range || null, country: rdap.country || null } : "unknown",
      approximateLocation: locParts.length ? [...new Set(locParts.map(String))].join(", ") : "unknown",
      approximateLocationReportedBy: by(fields.city) || by(fields.country),
      approximateLocationNote: "Geo-IP and registry estimates of where the network is registered or routed; not the location of a device or person.",
      ...(conflicts.length ? { conflictingFields: conflicts } : {}),
      evidence,
    };
  };

  // Entity-graph links (read by LatticeGraph.fromRun once the shared graph
  // patch is applied). `from: null` is the run's root entity.
  function networkGraphLinks(ctx, type, host) {
    const L = [], local = ctx.local;
    const to = (t, value, props) => ({ type: t, value: String(value), ...(props ? { props } : {}) });
    if (type === "domain") {
      const d = local.dns || {};
      for (const ip of Array.isArray(d.a) ? d.a.slice(0, 12) : []) L.push({ from: null, to: to("ip", ip), label: "resolves to (A)", kind: "observed", source: "DNS A" });
      for (const ip of Array.isArray(d.aaaa) ? d.aaaa.slice(0, 12) : []) L.push({ from: null, to: to("ip", ip), label: "resolves to (AAAA)", kind: "observed", source: "DNS AAAA" });
      for (const c of Array.isArray(d.cname) ? d.cname.slice(0, 4) : []) L.push({ from: null, to: to("domain", c), label: "alias of (CNAME)", kind: "observed", source: "DNS CNAME" });
      for (const ns of Array.isArray(d.ns) ? d.ns.slice(0, 12) : []) L.push({ from: null, to: to("domain", ns, { role: "name server" }), label: "name server", kind: "observed", source: "DNS NS" });
      for (const mx of Array.isArray(d.mx) ? d.mx.slice(0, 12) : []) if (mx.exchange) L.push({ from: null, to: to("domain", mx.exchange, { role: "mail exchanger", priority: mx.priority }), label: "mail exchanger", kind: "observed", source: "DNS MX" });
      for (const s of (local.subdomains?.items || []).slice(0, 40)) L.push({ from: null, to: to("domain", s.name, { role: "subdomain" }), label: "subdomain", kind: "provider", source: s.sources.join(", ") });
      const reg = local.registration;
      if (reg && typeof reg === "object" && reg.registrar) L.push({ from: null, to: to("organization", reg.registrar, { role: "registrar" }), label: "registered via", kind: "provider", source: reg.source });
      for (const r of local.resolvedNetworks || []) if (r.asn) L.push({ from: { type: "ip", value: r.address }, to: to("asn", r.asn, { holder: r.holder || null }), label: "announced by", kind: "provider", source: "RIPEstat" });
    } else {
      const n = local.network || {};
      for (const p of Array.isArray(n.reverseDns) ? n.reverseDns.slice(0, 6) : []) L.push({ from: null, to: to("domain", p), label: "reverse DNS (PTR)", kind: "observed", source: "Reverse DNS (PTR)" });
      const ev = Array.isArray(n.evidence) ? n.evidence : [];
      const holderName = ev.find((x) => x.field === "asnHolder")?.value || null;
      for (const r of ev.filter((x) => x.field === "asn")) L.push({ from: null, to: to("asn", r.value, { holder: holderName }), label: "announced by", kind: "provider", source: r.source });
      if (n.approximateLocation && n.approximateLocation !== "unknown") L.push({ from: null, to: to("location", n.approximateLocation, { basis: "approximate geo-IP" }), label: "approximate network location", kind: "provider", source: n.approximateLocationReportedBy });
    }
    const seen = new Set();
    return L.filter((l) => { const k = (l.from ? l.from.value : "") + "|" + l.to.type + ":" + l.to.value.toLowerCase() + "|" + l.label; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 200);
  }

  __lattice_env.network = async function network(ctx) {
    const input = __lattice_env.parseNetworkInput(ctx.query);
    const { host, type } = input;
    ctx.query = host;
    const scope = type === "ip" ? __lattice_env.ipScope(host) : null;
    const apex = type === "domain" ? __lattice_env.registrableDomain(host) : null;
    ctx.local = {
      target: host,
      type,
      inputKind: input.inputKind,
      ...(input.ipVersion ? { ipVersion: input.ipVersion } : {}),
      ...(input.cidr ? { cidr: input.cidr } : {}),
      ...(input.inputUrl ? { inputUrl: input.inputUrl.slice(0, 300) } : {}),
      ...(scope ? { addressScope: scope.label, addressScopeType: scope.scope } : {}),
      ...(apex ? { registrableDomain: apex } : {}),
    };
    for (const n of input.notes) ctx.notes.push(n);
    const shared = type === "domain" ? __lattice_env.sharedPlatformOf(host) : null;
    if (shared) {
      ctx.local.sharedPlatform = shared;
      ctx.notes.push(host + " is a tenant of the shared platform " + shared + "; registration and DNS-zone data describe the platform, not the tenant.");
    }
    if (scope && scope.scope !== "public")
      ctx.notes.push(host + " is in " + scope.label.toLowerCase() + " space. Public registries, geolocation and reputation providers are not expected to hold records for it; empty results here say nothing about the device behind it.");
    const isCidr = !!input.cidr && !/\/(32|128)$/.test(input.cidr);
    const e = encodeURIComponent(host);
    if (type === "domain")
      await Promise.all([
        ...["A", "AAAA", "MX", "NS", "TXT", "CAA", "SOA", "CNAME"].map((t) =>
          __lattice_env.dnsQuery(ctx, host, t),
        ),
        __lattice_env.cloudflareDns(ctx, host, "A"),
        __lattice_env.source(
          ctx,
          "DNS DMARC (_dmarc TXT)",
          "https://dns.google/resolve?name=" + encodeURIComponent("_dmarc." + apex) + "&type=TXT",
          {},
          dohRecords,
        ),
      ]);
    else if (isCidr)
      notApplicable(ctx, "IP geolocation (approximate)", "Not run for a network range (" + input.cidr + "); geolocation describes single addresses.");
    else
      await __lattice_env.source(
        ctx,
        "IP geolocation (approximate)",
        "https://ipwho.is/" + e,
        {},
        (d) => ({
          ip: d.ip,
          country: d.country,
          region: d.region,
          city: d.city,
          latitude: d.latitude,
          longitude: d.longitude,
          connection: d.connection,
          timezone: d.timezone?.id,
          note: "Approximate network location, not a person or device location.",
        }),
      );
    const ptrName = type === "ip" && !isCidr ? __lattice_env.reverseDnsName(host) : null;
    await Promise.all([
      type === "ip"
        ? __lattice_env.source(
            ctx,
            "RIPEstat network information",
            "https://stat.ripe.net/data/network-info/data.json?resource=" + (isCidr ? encodeURIComponent(input.cidr) : e),
            {},
            (d) =>
              d?.data
                ? {
                    prefix: d.data.prefix,
                    asns: d.data.asns,
                    notice:
                      "Network allocation context; not a person or device location.",
                  }
                : null,
          )
        : Promise.resolve(),
      ptrName && scope?.scope === "public"
        ? __lattice_env.source(ctx, "Reverse DNS (PTR)", "https://dns.google/resolve?name=" + encodeURIComponent(ptrName) + "&type=PTR", {}, dohRecords)
        : Promise.resolve(),
      __lattice_env.optionalKeyHeaders(ctx, "urlscan", "API-Key").then((headers) => __lattice_env.source(
        ctx,
        "urlscan existing public records",
        "https://urlscan.io/api/v1/search/?q=" +
          encodeURIComponent((type === "ip" ? "ip:" : "domain:") + host) +
          "&size=10",
        { headers },
        (d) => ({
          total: d.total,
          results: (d.results || [])
            .slice(0, 10)
            .map((x) => ({
              url: x.page?.url,
              ip: x.page?.ip,
              country: x.page?.country,
              observedAt: x.task?.time,
              report: x.result,
            })),
        }),
      )),
      __lattice_env.optionalKeyHeaders(ctx, "otx", "X-OTX-API-KEY").then((headers) => __lattice_env.source(
        ctx,
        "AlienVault OTX public intelligence",
        "https://otx.alienvault.com/api/v1/indicators/" +
          (type === "ip" ? (host.includes(":") ? "IPv6/" : "IPv4/") : "domain/") +
          e +
          "/general",
        { headers },
        (d) => ({
          pulseCount: Number(d.pulse_info?.count || 0),
          reputation: d.reputation,
          validation: d.validation,
          sections: d.sections,
          note: "Public threat-intelligence context; an empty response is not a clean-security verdict.",
        }),
      )),
      type === "domain"
        ? __lattice_env.source(
            ctx,
            "Certificate Transparency records",
            "https://crt.sh/?q=%25." +
              encodeURIComponent(apex) +
              "&output=json",
            {},
            (d) => {
              const rows = Array.isArray(d) ? d : [];
              const seen = new Map();
              const now = new Date().toISOString();
              let active = 0;
              for (const x of rows) {
                if (x && x.not_after && String(x.not_after) > now) active++;
                const when = x && x.not_before ? String(x.not_before).slice(0, 10) : null;
                for (let n of new Set(String(x?.name_value || "").toLowerCase().split(/\s+/).filter(Boolean))) {
                  const wildcard = n.startsWith("*.");
                  n = n.replace(/^\*\./, "").replace(/\.$/, "");
                  if (!/^[a-z0-9.-]+$/.test(n) || !(n === apex || n.endsWith("." + apex))) continue;
                  const cur = seen.get(n) || { name: n, certificates: 0, firstSeen: when, lastSeen: when, wildcard: false };
                  cur.certificates++;
                  if (wildcard) cur.wildcard = true;
                  if (when && (!cur.firstSeen || when < cur.firstSeen)) cur.firstSeen = when;
                  if (when && (!cur.lastSeen || when > cur.lastSeen)) cur.lastSeen = when;
                  seen.set(n, cur);
                }
              }
              const ranked = [...seen.values()].sort((a, b) => b.certificates - a.certificates || String(b.lastSeen || "").localeCompare(String(a.lastSeen || "")) || a.name.localeCompare(b.name));
              const names = ranked.map((x) => x.name).slice(0, 60);
              return {
                total: rows.length,
                activeCertificates: active,
                names,
                subdomains: ranked.filter((x) => x.name !== apex).slice(0, 200),
                notice:
                  "Public certificate observations; names can be historical, wildcarded or unrelated to current service ownership.",
              };
            },
          )
        : Promise.resolve(),
      type === "domain" ? __lattice_env.waybackHistory(ctx, host) : Promise.resolve(),
      type === "ip" ? __lattice_env.rdapIp(ctx, isCidr ? input.cidr : e) : Promise.resolve(),
      type === "domain" ? __lattice_env.universalRdap(ctx, apex) : Promise.resolve(),
      type === "domain" && ctx.options.subdomainScan === true ? __lattice_env.subdomainProbe(ctx, host) : Promise.resolve(),
      type === "ip" && !isCidr
        ? __lattice_env.keyed(
            ctx,
            "shodan",
            "Shodan",
            (k) =>
              "https://api.shodan.io/shodan/host/" +
              e +
              "?key=" +
              encodeURIComponent(k),
            {},
            (d) => ({
              ip: d.ip_str,
              org: d.org,
              ports: d.ports,
              hostnames: d.hostnames,
              lastUpdate: d.last_update,
              asn: d.asn,
              isp: d.isp,
              country: d.country_name,
              city: d.city,
            }),
          )
        : Promise.resolve(),
      type === "ip" && !isCidr
        ? __lattice_env.keyed(
            ctx,
            "abuseipdb",
            "AbuseIPDB",
            "https://api.abuseipdb.com/api/v2/check?ipAddress=" +
              e +
              "&maxAgeInDays=90",
            (k) => ({ Key: k, Accept: "application/json" }),
            (d) => d.data,
          )
        : Promise.resolve(),
      type === "ip" && !isCidr
        ? __lattice_env.keyed(
            ctx,
            "ipinfo",
            "IPinfo",
            (k) => "https://ipinfo.io/" + e + "?token=" + encodeURIComponent(k),
            {},
            (d) => {
              if (!d || typeof d !== "object" || !d.ip) throw Error("Unexpected IPinfo response");
              return {
                ip: d.ip,
                hostname: d.hostname || null,
                city: d.city || null,
                region: d.region || null,
                country: d.country || null,
                org: d.org || null,
                timezone: d.timezone || null,
                anycast: d.anycast === true || d.is_anycast === true || undefined,
                privacy: d.privacy && typeof d.privacy === "object" ? d.privacy : undefined,
                notice: "Network geolocation describes where the network is registered or routed, not a person or device.",
              };
            },
          )
        : Promise.resolve(),
      type === "ip" && !isCidr
        ? __lattice_env.keyed(
            ctx,
            "greynoise",
            "GreyNoise",
            "https://api.greynoise.io/v3/community/" + e,
            (k) => ({ key: k }),
            (d) => {
              if (!d || typeof d !== "object" || !("noise" in d || "riot" in d)) throw Error("Unexpected GreyNoise response");
              return {
                noise: d.noise,
                riot: d.riot,
                classification: d.classification || null,
                name: d.name || null,
                lastSeen: d.last_seen || null,
                notice: "noise means the address was seen scanning the internet; riot means a known common business service. Neither identifies a person.",
              };
            },
          )
        : Promise.resolve(),
      type === "ip" && !isCidr
        ? __lattice_env.keyed(
            ctx,
            "ipqualityscore",
            "IPQualityScore IP reputation",
            (k) => "https://www.ipqualityscore.com/api/json/ip/" + encodeURIComponent(k) + "/" + e + "?strictness=0",
            {},
            (d) => {
              if (!d || d.success !== true) throw Error("IPQualityScore did not return a result");
              return {
                fraudScore: d.fraud_score,
                proxy: d.proxy,
                vpn: d.vpn,
                tor: d.tor,
                recentAbuse: d.recent_abuse,
                botStatus: d.bot_status,
                isp: d.ISP || null,
                asn: d.ASN || null,
                country: d.country_code || null,
                notice: "Heuristic IP reputation; shared, mobile and carrier-grade NAT addresses can score high without wrongdoing.",
              };
            },
          )
        : Promise.resolve(),
      isCidr
        ? Promise.resolve()
        : __lattice_env.keyed(
            ctx,
            "pulsedive",
            "Pulsedive",
            (k) => "https://pulsedive.com/api/info.php?indicator=" + e + "&key=" + encodeURIComponent(k),
            {},
            (d) => {
              if (!d || typeof d !== "object" || d.error || !("risk" in d)) throw Error("Unexpected Pulsedive response");
              return {
                risk: d.risk,
                riskRecommended: d.risk_recommended || null,
                threats: Array.isArray(d.threats) ? d.threats.map((t) => t && t.name).filter(Boolean).slice(0, 20) : [],
                feeds: Array.isArray(d.feeds) ? d.feeds.map((f) => f && f.name).filter(Boolean).slice(0, 20) : [],
                seen: d.stamp_seen || null,
                updated: d.stamp_updated || null,
                notice: "Community and feed-based risk context; not a verdict on the owner.",
              };
            },
          ),
      isCidr
        ? Promise.resolve()
        : __lattice_env.keyed(
            ctx,
            "virustotal",
            "VirusTotal",
            "https://www.virustotal.com/api/v3/" +
              (type === "ip" ? "ip_addresses/" : "domains/") +
              e,
            (k) => ({ "x-apikey": k }),
            (d) => ({ id: d.data?.id, attributes: d.data?.attributes }),
          ),
      type === "domain"
        ? __lattice_env.keyed(
            ctx,
            "securitytrails",
            "SecurityTrails",
            "https://api.securitytrails.com/v1/domain/" + e,
            (k) => ({ APIKEY: k }),
          )
        : Promise.resolve(),
    ]);
    if (isCidr)
      for (const n of ["Shodan", "AbuseIPDB", "VirusTotal", "IPinfo", "GreyNoise", "IPQualityScore IP reputation", "Pulsedive"])
        notApplicable(ctx, n, "Not run for a network range (" + input.cidr + "); this provider describes single addresses.");
    // Stage 3: ASN context. For a domain, the first public resolved IPv4
    // addresses; for an IP, the holder name of the announcing AS.
    if (type === "domain") {
      ctx.local.dns = __lattice_env.summarizeDomainDns(ctx, host);
      const ips = (Array.isArray(ctx.local.dns.a) ? ctx.local.dns.a : []).filter((ip) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && __lattice_env.ipScope(ip).scope === "public").slice(0, 3);
      const resolved = [];
      await Promise.all(ips.map(async (ip) => {
        const d = await __lattice_env.source(ctx, "RIPEstat prefix/ASN for resolved address " + ip, "https://stat.ripe.net/data/network-info/data.json?resource=" + encodeURIComponent(ip), {}, (x) => (x?.data ? { prefix: x.data.prefix, asns: x.data.asns, notice: "Routing context for an address this domain resolved to." } : null));
        if (d) resolved.push({ address: ip, prefix: d.prefix || null, asn: asnText((d.asns || [])[0]) });
      }));
      const asns = [...new Set(resolved.map((r) => r.asn).filter(Boolean))].slice(0, 3);
      await Promise.all(asns.map((a) => __lattice_env.source(ctx, "RIPEstat AS overview (" + a + ")", "https://stat.ripe.net/data/as-overview/data.json?resource=" + encodeURIComponent(a), {}, (x) => (x?.data ? { asn: a, holder: x.data.holder || null, announced: x.data.announced ?? null } : null))));
      for (const r of resolved) r.holder = ctx.sources.find((s) => s.name === "RIPEstat AS overview (" + r.asn + ")" && s.status === "ok")?.data?.holder || null;
      if (resolved.length) ctx.local.resolvedNetworks = resolved.sort((x, y) => ips.indexOf(x.address) - ips.indexOf(y.address));
      ctx.local.subdomains = __lattice_env.rankSubdomains(ctx, apex);
      const regSrc = ctx.sources.find((s) => /^Domain registry RDAP/.test(s.name) && s.status === "ok" && s.data);
      if (regSrc) {
        const r = regSrc.data, now = Date.now();
        const days = (iso) => (iso && !isNaN(Date.parse(iso)) ? Math.round((Date.parse(iso) - now) / 86400000) : null);
        ctx.local.registration = {
          domain: r.domain || apex,
          registrar: r.registrar || null,
          registered: r.registered || null,
          expires: r.expires || null,
          updated: r.updated || null,
          ageDays: r.registered ? -days(r.registered) : null,
          daysUntilExpiry: days(r.expires),
          statuses: r.statuses || [],
          nameservers: r.nameservers || [],
          source: regSrc.name,
        };
      } else {
        const st = ctx.sources.find((s) => /^Domain registry RDAP/.test(s.name));
        ctx.local.registration = st?.status === "not_found" ? "The registry reported no current registration (RDAP 404)." : "unknown";
      }
    } else {
      const asnPre = __lattice_env.summarizeIpNetwork(ctx, host);
      const firstAsn = asnPre.evidence.find((x) => x.field === "asn")?.value;
      if (firstAsn && scope?.scope === "public")
        await __lattice_env.source(ctx, "RIPEstat AS overview (" + firstAsn + ")", "https://stat.ripe.net/data/as-overview/data.json?resource=" + encodeURIComponent(firstAsn), {}, (x) => (x?.data ? { asn: firstAsn, holder: x.data.holder || null, announced: x.data.announced ?? null } : null));
      ctx.local.network = __lattice_env.summarizeIpNetwork(ctx, host);
    }
    ctx.local.entityLinks = networkGraphLinks(ctx, type, host);
    __lattice_env.link(ctx, "RIPEstat", "https://stat.ripe.net/app/launchpad?resource=" + e);
    __lattice_env.link(
      ctx,
      "VirusTotal",
      "https://www.virustotal.com/gui/" +
        (type === "ip" ? "ip-address/" : "domain/") +
        e,
    );
    __lattice_env.link(ctx, "Shodan", "https://www.shodan.io/search?query=" + e);
    if (type === "domain") __lattice_env.link(ctx, "crt.sh certificate search", "https://crt.sh/?q=" + encodeURIComponent(apex));
    ctx.notes.push(
      "Only existing public records are queried; this module does not actively scan the target. AlienVault OTX, urlscan and reputation providers may be incomplete or rate-limited. A provider error or empty result is not a clean-security verdict.",
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
