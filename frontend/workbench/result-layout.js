// Lattice workbench section. Private shared state is supplied at initialization.
//
// One result layout for every module. Each lookup result renders the same
// four blocks in the same order:
//   1. summary header: query, module, time, status and the found / not found /
//      unknown / not checked counts with a coverage bar;
//   2. key facts: the handful of values that matter for this module type;
//   3. the module's primary list and the source list with status;
//   4. pivots and Add to case.
// Modules fill the blocks through resultModel(); nothing here makes a request.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

    const E = __lattice_env;
    const nf = (() => { try { return new Intl.NumberFormat(undefined); } catch (_) { return null; } })();

    /* ---------------- Formatting ---------------- */
    function fmtCount(n) {
      const v = Number(n);
      if (!Number.isFinite(v)) return "—";
      return nf ? nf.format(v) : String(v);
    }
    // ISO timestamps become a short local date and time; strings that are
    // already human-readable (provider-formatted dates) are kept as given.
    function fmtDateTime(v, withTime = true) {
      if (v === null || v === undefined || v === "") return "";
      const s = String(v);
      if (!/^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) return s;
      const d = new Date(s.length === 10 ? s + "T00:00:00Z" : s.replace(" ", "T"));
      if (Number.isNaN(d.getTime())) return s;
      try {
        return withTime && s.length > 10
          ? d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
          : d.toLocaleDateString(undefined, { dateStyle: "medium", timeZone: s.length === 10 ? "UTC" : undefined });
      } catch (_) { return d.toISOString().slice(0, withTime ? 16 : 10).replace("T", " "); }
    }
    function known(v) {
      if (v === null || v === undefined) return false;
      const s = String(v).trim().toLowerCase();
      return s !== "" && s !== "unknown" && s !== "not available" && s !== "null" && s !== "undefined";
    }
    function plural(n, one, many) { return fmtCount(n) + " " + (Number(n) === 1 ? one : (many || one + "s")); }
    E.fmt = Object.freeze({ count: fmtCount, dateTime: fmtDateTime, date: (v) => fmtDateTime(v, false), known, plural });

    /* ---------------- Counts ---------------- */
    const MODULE_UNIT = { username: ["site", "sites"] };
    function sourceCounts(r) {
      const out = { found: 0, notFound: 0, unknown: 0, notChecked: 0, total: 0 };
      for (const s of Array.isArray(r?.data?.sources) ? r.data.sources : []) {
        const g = E.group(s);
        out.total += 1;
        if (g === "data") out.found += 1;
        else if (g === "empty") out.notFound += 1;
        else if (g === "unavailable") out.unknown += 1;
        else out.notChecked += 1;
      }
      return out;
    }
    E.resultCounts = function resultCounts(r) {
      const src = sourceCounts(r);
      if (r?.source === "username") {
        const sum = usernameSummary(r);
        const c = sum?.counts || {};
        if (Number(c.sites) > 0) {
          // Username results are about sites, not about the API calls that
          // reached them: one site can be confirmed by several catalogs.
          const total = Number(c.found || 0) + Number(c.notFound || 0) + Number(c.unknown || 0);
          return { unit: MODULE_UNIT.username, found: Number(c.found || 0), notFound: Number(c.notFound || 0), unknown: Number(c.unknown || 0), notChecked: src.notChecked, total: total + src.notChecked, sources: src };
        }
      }
      return { unit: ["source", "sources"], ...src, sources: src };
    };
    E.resultCoverage = function resultCoverage(counts) {
      const attempted = counts.total - counts.notChecked, answered = counts.found + counts.notFound;
      return { attempted, answered, pct: attempted > 0 ? Math.round((answered / attempted) * 100) : 0 };
    };

    function usernameSummary(r) {
      return r?.data?.local?.siteSummary || (window.LatticeUsernameIntel ? window.LatticeUsernameIntel.mergeSites({ query: r.query, sources: r.data?.sources, local: r.data?.local }) : null);
    }

    /* ---------------- Key facts per module ---------------- */
    // Each row: [label, value, { note, mono, tone, wide }]. A value that is
    // unknown is shown as "Unknown" with the note explaining what would
    // resolve it; unknown never reads as a negative.
    function row(label, value, opts) { return [label, value, opts || {}]; }
    function lineTypeLabel(t) {
      return ({ FIXED_LINE_OR_MOBILE: "Fixed line or mobile", MOBILE: "Mobile", FIXED_LINE: "Fixed line", TOLL_FREE: "Toll-free", PREMIUM_RATE: "Premium rate", SHARED_COST: "Shared cost", VOIP: "VoIP", PERSONAL_NUMBER: "Personal number", PAGER: "Pager", UAN: "Universal access", VOICEMAIL: "Voicemail" })[String(t || "")] || (t ? E.nice(String(t).toLowerCase()) : "");
    }
    const FACTS = {
      phone(r) {
        const l = r.data?.local || {}, p = l.numberProfile || {}, g = l.numberingPlanLocation || {};
        const geo = typeof g === "object" ? g : { description: g };
        const lt = Array.isArray(geo.localTimes) && geo.localTimes[0];
        const providerType = known(p.lineType) ? E.nice(String(p.lineType)) : "";
        return {
          title: "Number",
          caveat: "The numbering-plan area is where the number range was allocated, not where the person using the number is. Numbers can be ported, so the carrier may be the original range holder.",
          rows: [
            row("Number", l.internationalFormat || l.number || r.query, { mono: true }),
            row("National format", l.nationalFormat, { mono: true }),
            row("Country", l.numberingPlanCountryName ? l.numberingPlanCountryName + (l.numberingPlanCountry ? " (" + l.numberingPlanCountry + ", +" + (l.countryCallingCode || "") + ")" : "") : geo.countryName),
            row("Numbering-plan area", geo.description, { note: "Allocation area, not live location" }),
            row("Carrier", p.carrier, { note: known(p.carrier) ? "Range holder reported by " + (p.carrierReportedBy || "a provider") + "; may differ after porting" : "Needs a keyed provider (NumVerify, Veriphone or Abstract)" }),
            row("Line type", providerType || lineTypeLabel(l.numberingPlanType), { note: providerType ? "Reported by " + (p.lineTypeReportedBy || "a provider") : l.numberingPlanType === "FIXED_LINE_OR_MOBILE" ? "This plan does not separate mobile from fixed ranges" : "From the offline numbering plan" }),
            row("Time zone", (Array.isArray(geo.timeZones) ? geo.timeZones.join(", ") : "") + (lt?.localTime ? " · " + String(lt.localTime).replace(/^.*?(\d{1,2}:\d{2}\s?[AP]M)$/i, "$1") + (lt.abbreviation ? " " + lt.abbreviation : "") : "")),
            row("Valid range", l.validNumberingPlanRange === true ? "Yes" : l.validNumberingPlanRange === false ? "No" : "", { tone: l.validNumberingPlanRange === false ? "warn" : "" }),
          ],
        };
      },
      email(r) {
        const l = r.data?.local || {}, reg = l.registeredOn?.counts || {}, br = l.breachExposure || {}, pol = l.mailPolicy || {};
        const auth = pol.status === "checked" ? [pol.spf?.present ? "SPF " + (pol.spf.allPolicy || pol.spf.allQualifier || "present") : "No SPF", pol.dmarc?.present ? "DMARC " + (pol.dmarc.policy || "present") : "No DMARC"].join(" · ") : "";
        return {
          title: "Address",
          caveat: "Mail records describe the domain's mail service, not who controls this mailbox. A signup indicator is a lead, not proof of ownership.",
          rows: [
            row("Address", l.email || r.query, { mono: true }),
            row("Canonical form", l.addressNormalization?.changed ? l.addressNormalization.canonical : "", { mono: true }),
            row("Mail provider", l.mailProvider?.label ? l.mailProvider.label + (l.mailProvider.kind && l.mailProvider.kind !== l.mailProvider.label ? " · " + l.mailProvider.kind : "") : ""),
            row("Mail servers", Array.isArray(l.mxHosts) && l.mxHosts.length ? l.mxHosts.slice(0, 3).join(", ") + (l.mxHosts.length > 3 ? " +" + (l.mxHosts.length - 3) : "") : l.mxStatus === "nxdomain" ? "Domain does not exist" : "", { mono: true }),
            row("Mail authentication", auth),
            row("Disposable domain", l.disposableDomain === true ? "Yes" : l.disposableDomain === false ? "No" : "", { tone: l.disposableDomain === true ? "warn" : "" }),
            row("Registered on", Number(reg.checked) > 0 ? plural(reg.registered || 0, "site") + " of " + fmtCount(reg.checked) + " checked" : "", { note: Number(reg.checked) > 0 ? (reg.unknown ? fmtCount(reg.unknown) + " unknown" : "") : "Signup checks need the local server" }),
            row("Breach exposure", br.status === "unknown" && !br.breachCount ? "" : br.breachCount ? plural(br.breachCount, "breach", "breaches") + " reported" : "None reported", { tone: br.breachCount ? "warn" : "", note: br.breachCount ? "" : br.status === "unknown" ? "No breach provider answered" : "Not proof of absence" }),
          ],
        };
      },
      username(r) {
        const sum = usernameSummary(r) || {}, c = sum.counts || {}, scan = r.data?.local?.catalogScan || {};
        const top = (sum.groups || []).slice(0, 3).map((g) => g.label + " " + g.count).join(" · ");
        return {
          title: "Handle",
          caveat: "Matching handles do not show that the accounts belong to one person. Blocked and unavailable checks are unknown, not negative.",
          rows: [
            row("Handle", sum.handle || r.query, { mono: true }),
            row("Accounts found", Number(c.found) ? plural(c.found, "site") : "None confirmed", { note: Number(c.found) ? [c.high ? c.high + " high" : "", c.medium ? c.medium + " medium" : "", c.low ? c.low + " low" : ""].filter(Boolean).join(" · ") + " confidence" : "" }),
            row("Top categories", top),
            row("Catalog coverage", Number(scan.sitesChecked) > 0 ? fmtCount(scan.sitesChecked) + " of " + fmtCount(scan.eligibleCatalogSites || scan.sitesAttempted) + " eligible sites answered" : "", { note: Number(scan.sitesChecked) > 0 ? "" : "Catalog checks need the local server" }),
            row("Variant matches", Number(c.variantHits) ? plural(c.variantHits, "different handle") : ""),
          ],
        };
      },
      ip(r) {
        const l = r.data?.local || {};
        if (l.type === "domain" || l.registration || l.dns) {
          const d = l.dns || {}, reg = l.registration || {};
          return {
            title: "Domain",
            caveat: "Resolver answers and registry data at request time. Observed subdomains are not proof that a host is live today.",
            rows: [
              row("Domain", l.target || r.query, { mono: true }),
              row("Registrable domain", l.registrableDomain && l.registrableDomain !== l.target ? l.registrableDomain : "", { mono: true }),
              row("Registrar", reg.registrar),
              row("Registered", fmtDateTime(reg.registered, false), { note: Number.isFinite(reg.ageDays) ? fmtCount(Math.floor(reg.ageDays / 365.25)) + " years ago" : "" }),
              row("Expires", fmtDateTime(reg.expires, false), { note: Number.isFinite(reg.daysUntilExpiry) ? "in " + plural(reg.daysUntilExpiry, "day") : "", tone: Number(reg.daysUntilExpiry) >= 0 && Number(reg.daysUntilExpiry) < 30 ? "warn" : "" }),
              row("Name servers", (reg.nameservers || d.ns || []).map((x) => String(x).toLowerCase()).slice(0, 3).join(", "), { mono: true }),
              row("Addresses", [...(d.a || []), ...(d.aaaa || [])].slice(0, 4).join(", "), { mono: true }),
              row("Mail servers", (d.mx || []).map((m) => m.exchange || m).slice(0, 3).join(", "), { mono: true }),
              row("SPF · DMARC", [d.spf?.record ? "SPF " + (d.spf.all || "set") : d.spf === null ? "No SPF" : "", d.dmarc?.policy ? "DMARC " + d.dmarc.policy : ""].filter(Boolean).join(" · ")),
              row("Subdomains seen", Number.isFinite(l.subdomains?.count) ? fmtCount(l.subdomains.count) : ""),
            ],
          };
        }
        const n = l.network || {};
        return {
          title: "Address",
          caveat: "Geo-IP and registry estimates describe where a network is registered or routed, not where a device or person is.",
          rows: [
            row("Address", l.target || r.query, { mono: true }),
            row("Scope", l.addressScope),
            row("Network", known(n.asn) ? n.asn + (known(n.asnHolder) ? " · " + n.asnHolder : "") : ""),
            row("Prefix", n.prefix, { mono: true }),
            row("Reverse DNS", n.reverseDns, { mono: true }),
            row("Approximate network location", n.approximateLocation, { note: "Network registration area, not a device location" }),
          ],
        };
      },
      crypto(r) {
        const l = r.data?.local || {}, v = l.validation || {}, s = l.onChainSummary || {};
        const ens = (r.data?.sources || []).find((x) => /ENS/i.test(x.name || "") && x.status === "ok");
        const val = (x) => (x && typeof x === "object" && "value" in x ? x.value : x);
        return {
          title: "Address",
          caveat: l.note || "On-chain statistics describe an address, not a person or entity.",
          rows: [
            row("Address", l.address || r.query, { mono: true }),
            row("Chain", l.chainLabel || l.chain),
            row("Validation", v.valid === true ? "Valid" + (v.checksum && v.checksum !== "none" ? " · " + v.checksum + " checksum" : "") : v.valid === false ? "Invalid" : "", { tone: v.valid === false ? "warn" : "", note: v.addressType || "" }),
            row("Balance", val(s.balance)),
            row("Transactions", Number.isFinite(Number(val(s.transactionCount))) && val(s.transactionCount) !== null && val(s.transactionCount) !== undefined ? fmtCount(val(s.transactionCount)) : ""),
            row("First seen", fmtDateTime(val(s.firstSeen))),
            row("Last seen", fmtDateTime(val(s.lastSeen))),
            row("ENS name", ens?.data?.ens || ens?.data?.name || ""),
          ],
        };
      },
      text(r) {
        const l = r.data?.local || {}, t = l.entityTotals || {};
        const labels = { emails: "emails", phones: "phones", handles: "handles", domains: "domains", urls: "URLs", ipv4: "IPv4", ipv6: "IPv6", bitcoin: "Bitcoin", ethereum: "Ethereum", sha256: "SHA-256", md5: "MD5", sha1: "SHA-1", coordinates: "coordinates", ibans: "IBANs" };
        const breakdown = Object.keys(labels).filter((k) => Number(t[k]) > 0).map((k) => t[k] + " " + labels[k]).join(" · ");
        const defanged = Object.values(l.defanged || {}).reduce((n, x) => n + (Array.isArray(x) ? x.length : 0), 0);
        return {
          title: "Text",
          caveat: l.caveat || "Pattern matches are candidates, not verified entities.",
          rows: [
            row("Length", Number.isFinite(l.characters) ? plural(l.characters, "character") + (Number.isFinite(l.words) ? " · " + plural(l.words, "word") : "") : ""),
            row("Identifiers found", Number.isFinite(t.total) ? fmtCount(t.total) : ""),
            row("Breakdown", breakdown, { wide: true }),
            row("Defanged forms", defanged ? plural(defanged, "value") + " also matched" : ""),
            row("Pivots available", Array.isArray(l.pivots) ? fmtCount(l.pivots.length) : ""),
          ],
        };
      },
      image(r) {
        const l = r.data?.local || {}, m = l.metadataSummary || {};
        const v = (k) => (m[k] && typeof m[k] === "object" && "value" in m[k] ? m[k].value : m[k]);
        const lat = v("latitude"), lon = v("longitude");
        const camera = [v("cameraMake"), v("cameraModel")].filter(known).join(" ");
        return {
          title: "Image",
          caveat: "Metadata can be edited or stripped. GPS coordinates, when present, are where the device recorded the photo, not proof of who took it.",
          rows: [
            row("File", l.name || l.fileName || r.query, { mono: true, note: [l.mime, Number.isFinite(l.sizeBytes) ? plural(l.sizeBytes, "byte") : ""].filter(Boolean).join(" · ") }),
            row("Dimensions", l.dimensions?.width && l.dimensions?.height ? l.dimensions.width + " × " + l.dimensions.height + " px" : v("width") && v("height") ? v("width") + " × " + v("height") + " px" : ""),
            row("Camera", camera),
            row("Taken", fmtDateTime(v("dateTaken") || v("dateTimeOriginal") || v("createDate"))),
            row("Software", v("software")),
            row("SHA-256", l.sha256 ? String(l.sha256).slice(0, 16) + "…" : "", { mono: true, note: l.sha256 ? "Exact-file fingerprint" : "" }),
            row("GPS", Number.isFinite(lat) && Number.isFinite(lon) ? lat.toFixed(5) + ", " + lon.toFixed(5) : "Not present", { tone: Number.isFinite(lat) ? "warn" : "", note: Number.isFinite(lat) ? "Embedded in the file" : "" }),
          ],
        };
      },
      deep(r) {
        const inv = r.data?.local?.investigation || {}, b = inv.budget || {}, rounds = inv.rounds || {};
        return {
          title: "Investigation",
          caveat: inv.honesty || "Chained identifiers are research candidates with their discovery path recorded.",
          rows: [
            row("Starting points", Array.isArray(inv.seeds) ? fmtCount(inv.seeds.length) : ""),
            row("Identifiers found", Array.isArray(inv.findings) ? fmtCount(Math.max(0, inv.findings.length - (inv.seeds || []).length)) : ""),
            row("Rounds", rounds.executed != null ? fmtCount(rounds.executed) + " of " + fmtCount(rounds.configured) : ""),
            row("Source records", b.used != null ? fmtCount(b.used) + (b.cap ? " (soft limit " + fmtCount(b.cap) + ")" : "") : ""),
            row("Stopped", inv.stoppedReason ? E.nice(String(inv.stoppedReason)) : ""),
          ],
        };
      },
    };
    E.resultFacts = function resultFacts(r) {
      const f = FACTS[r?.source];
      if (!f) return null;
      try { return f(r); } catch (_) { return null; }
    };

    /* ---------------- Rendering ---------------- */
    const N = (tag, cls, text) => E.node(tag, cls, text);

    E.renderResultHead = function renderResultHead(root, r, actions) {
      const head = N("div", "result-head rv-head");
      const title = N("div", "rv-title");
      const mod = E.mods.find((x) => x.id === r.source);
      const when = fmtDateTime(r.completedAt);
      title.append(
        N("div", "section-kicker", (mod?.label || "Lookup") + " result"),
        Object.assign(N("h2", "rv-query", r.query || mod?.label || "Result"), r.query ? { title: String(r.query).slice(0, 2000) } : {}),
        N("div", "result-sub", [mod?.label, when].filter(Boolean).join(" · ")),
      );
      const warn = ["partial", "unavailable", "invalid", "cancelled"].includes(r.status);
      const pill = N("span", "pill rv-status" + (warn ? " warning" : ""), String(r.status || "done").replace(/_/g, " "));
      pill.dataset.status = r.status || "";
      const tools = N("div", "result-head-tools");
      tools.append(pill, ...actions);
      head.append(title, tools);
      root.append(head);
      return head;
    };

    E.renderResultOverview = function renderResultOverview(root, r) {
      const c = E.resultCounts(r), cov = E.resultCoverage(c);
      const wrap = N("section", "rv-overview");
      wrap.dataset.resultOverview = "";
      const stats = N("div", "stats result-stats rv-counts");
      const unit = c.unit[1];
      for (const [key, label, value, hint] of [
        ["found", "Found", c.found, c.unit[0] === "site" ? "Sites with a match" : "Sources that returned data"],
        ["not-found", "Not found", c.notFound, "Answered with no record"],
        ["unknown", "Unknown", c.unknown, "Blocked, limited or unavailable; not a negative"],
        ["not-checked", "Not checked", c.notChecked, "Skipped: needs a key, the local server or an option"],
      ]) {
        const s = N("div", "stat rv-count stat-" + key);
        s.dataset.count = key;
        s.title = hint;
        s.append(N("b", null, fmtCount(value)), N("span", null, label));
        stats.append(s);
      }
      const bar = N("div", "rv-coverage");
      const label = N("div", "rv-coverage-label");
      label.append(
        N("span", null, "Coverage"),
        N("b", null, cov.attempted ? cov.pct + "%" : "—"),
        N("small", null, cov.attempted
          ? fmtCount(cov.answered) + " of " + fmtCount(cov.attempted) + " " + (cov.attempted === 1 ? c.unit[0] : unit) + " checked gave a definite answer" + (c.notChecked ? " \u00b7 " + fmtCount(c.notChecked) + " not checked" : "")
          : c.total ? "Nothing was checked online; " + plural(c.notChecked, c.unit[0], unit) + " not checked" : "No sources ran"),
      );
      // The bar shows the checked sources only, so its filled share matches
      // the coverage percentage; skipped sources are counted in the label.
      const track = N("div", "rv-coverage-track");
      track.setAttribute("role", "img");
      track.setAttribute("aria-label", `${c.found} found, ${c.notFound} not found, ${c.unknown} unknown of ${cov.attempted} checked; ${c.notChecked} not checked of ${c.total} ${unit}`);
      for (const [key, value] of [["found", c.found], ["not-found", c.notFound], ["unknown", c.unknown]]) {
        if (!value) continue;
        const seg = N("i", "rv-seg rv-seg-" + key);
        seg.style.flexGrow = String(value);
        track.append(seg);
      }
      bar.append(label, track);
      wrap.append(stats, bar);
      root.append(wrap);
      return wrap;
    };

    E.renderResultFacts = function renderResultFacts(root, r) {
      const f = E.resultFacts(r);
      if (!f) return null;
      const rows = f.rows.filter(([, v, o]) => known(v) || o.note);
      if (!rows.length) return null;
      const sec = N("section", "result-section rv-facts");
      sec.dataset.resultFacts = r.source;
      sec.append(N("h3", null, f.title));
      const dl = N("dl", "rv-fact-grid");
      for (const [label, value, o] of rows) {
        const item = N("div", "rv-fact" + (o.wide ? " rv-fact-wide" : "") + (o.tone ? " rv-tone-" + o.tone : ""));
        const dd = N("dd", known(value) ? (o.mono ? "rv-mono" : null) : "rv-unknown", known(value) ? String(value) : "Unknown");
        item.append(N("dt", null, label), dd);
        if (o.note) item.append(N("small", null, o.note));
        dl.append(item);
      }
      sec.append(dl);
      if (f.caveat) sec.append(N("p", "rv-caveat", f.caveat));
      root.append(sec);
      return sec;
    };

    // Pivots: identifiers this result surfaced that another module can look
    // up. A pivot only loads the value into the form; nothing is sent.
    E.resultPivots = function resultPivots(r) {
      const G = window.LatticeGraph;
      if (!G || !r) return [];
      let g;
      try { g = G.fromRun(r); } catch (_) { return []; }
      const out = [], seen = new Set();
      for (const n of g.nodes) {
        if (n.root) continue;
        // URL hosts are usually the provider's own site, not a lead.
        if (n.type === "url") continue;
        const tr = G.transformsFor(n.type).filter((t) => t[0] !== "deep");
        if (!tr.length) continue;
        let value = n.label;
        if (n.type === "url") { try { value = new URL(n.label).hostname; } catch (_) { continue; } }
        const key = tr[0][0] + ":" + String(value).toLowerCase();
        if (seen.has(key) || String(value).toLowerCase() === String(r.query || "").toLowerCase()) continue;
        seen.add(key);
        out.push({ module: tr[0][0], type: n.type, typeLabel: G.typeMeta(n.type).label, value });
        if (out.length >= 24) break;
      }
      return out;
    };

    E.renderResultPivots = function renderResultPivots(root, r) {
      const sec = N("section", "result-section rv-next");
      sec.dataset.resultPivots = "";
      sec.append(N("h3", null, "Pivots"));
      const pivots = E.resultPivots(r);
      if (pivots.length) {
        sec.append(N("p", "rv-caveat", "Identifiers this result surfaced. Choosing one loads it into that lookup; nothing is sent until you run it."));
        const list = N("div", "rv-pivots");
        for (const p of pivots) {
          const b = N("button", "rv-pivot");
          b.type = "button";
          b.append(N("small", null, p.typeLabel), N("span", null, p.value));
          b.title = "Load into the " + (E.mods.find((m) => m.id === p.module)?.label || p.module) + " lookup";
          b.onclick = () => window.LatticeUI?.pivotTo?.(p.module, p.value);
          list.append(b);
        }
        sec.append(list);
      } else sec.append(N("p", "rv-caveat", "This result did not surface other identifiers to pivot to."));
      const add = N("button", "secondary rv-add-case", "Add to case");
      add.type = "button";
      add.title = "Import this result into an investigation: entities, links, sources and an evidence snapshot";
      add.onclick = () => window.LatticeWorkspace?.addResultToCase(r, add);
      if (!window.LatticeWorkspace) add.hidden = true;
      sec.append(add);
      root.append(sec);
      return sec;
    };

    // A collapsible block for secondary detail. Opening state is remembered
    // per module for the session so a reviewer's choice sticks between runs.
    const openState = new Map();
    E.resultDisclosure = function resultDisclosure(title, id, count, openByDefault) {
      const d = N("details", "rv-more");
      d.dataset.resultMore = id;
      const s = N("summary");
      s.append(N("span", null, title));
      if (count !== undefined && count !== null) s.append(N("small", "rv-more-count", typeof count === "number" ? fmtCount(count) : String(count)));
      const body = N("div", "rv-more-body");
      d.append(s, body);
      d.open = openState.has(id) ? openState.get(id) : !!openByDefault;
      d.addEventListener("toggle", () => openState.set(id, d.open));
      return [d, body];
    };

    /* ---------------- Live lookup progress ---------------- */
    // Progress is measured from the engine's own events: a source reports
    // when it is queued (phase "queued"/"start") and when it settles, and
    // catalog passes log "N of M started". Until anything is counted the bar
    // is indeterminate; it never moves backwards and only reaches 100% when
    // the run has returned.
    E.createRunProgress = function createRunProgress(box) {
      let wrap = box.querySelector(".run-progress");
      if (!wrap) {
        wrap = N("div", "run-progress");
        wrap.setAttribute("role", "progressbar");
        wrap.setAttribute("aria-label", "Lookup progress");
        wrap.setAttribute("aria-valuemin", "0");
        wrap.setAttribute("aria-valuemax", "100");
        wrap.append(N("span", "run-progress-bar"));
        const count = N("span", "run-progress-count");
        count.setAttribute("aria-hidden", "true");
        const text = box.querySelector("div") || box;
        text.append(wrap, count);
      }
      const bar = wrap.querySelector(".run-progress-bar"), count = box.querySelector(".run-progress-count");
      const sources = new Map(), passes = new Map();
      let shown = 0, raf = 0, done = false;
      function totals() {
        // Several sources can share a name (two TXT lookups), so each name
        // keeps a queued and a settled count.
        let finished = 0, total = 0;
        for (const v of sources.values()) { total += Math.max(v.queued, v.settled); finished += Math.min(v.queued || v.settled, v.settled); }
        for (const p of passes.values()) { total += p.total; finished += Math.min(p.done, p.total); }
        return { finished, total };
      }
      function paint() {
        raf = 0;
        const t = totals();
        if (done) {
          shown = 100;
        } else if (t.total > 0) {
          // Totals grow while modules queue more work, so cap at 99% and
          // never move backwards.
          shown = Math.max(shown, Math.min(99, Math.floor((t.finished / t.total) * 100)));
        }
        const indeterminate = !done && t.total === 0;
        wrap.classList.toggle("is-indeterminate", indeterminate);
        wrap.classList.toggle("is-done", done);
        bar.style.width = indeterminate ? "" : shown + "%";
        if (indeterminate) wrap.removeAttribute("aria-valuenow"); else wrap.setAttribute("aria-valuenow", String(shown));
        wrap.setAttribute("aria-valuetext", done ? "Complete" : indeterminate ? "Starting" : t.finished + " of " + t.total + " checks finished");
        if (count) count.textContent = done ? "Done" : indeterminate ? "Starting…" : fmtCount(t.finished) + " / " + fmtCount(t.total);
      }
      function schedule() { if (!raf) raf = (window.requestAnimationFrame || ((f) => setTimeout(f, 16)))(paint); }
      paint();
      return {
        event(ev) {
          if (!ev || !ev.name) return null;
          const name = String(ev.name);
          const entry = sources.get(name) || { queued: 0, settled: 0 };
          if (ev.status === "pending") entry.queued += ev.phase === "queued" || !entry.queued ? 1 : 0;
          else entry.settled += 1;
          sources.set(name, entry);
          schedule();
          return { name, status: ev.status, settled: ev.status !== "pending", ...totals() };
        },
        message(text) {
          const m = /^(.+?):\s*(\d+)\s*(?:of|\/)\s*(\d+)\s+started/i.exec(String(text || ""));
          if (m) {
            const prev = passes.get(m[1]) || { done: 0, total: 0 };
            passes.set(m[1], { done: Math.max(prev.done, Number(m[2])), total: Math.max(prev.total, Number(m[3])) });
            schedule();
          }
        },
        finish() { done = true; paint(); },
        reset() { sources.clear(); passes.clear(); shown = 0; done = false; paint(); },
        snapshot() { return { shown, done, ...totals() }; },
      };
    };

    /* ---------------- Live username hits ---------------- */
    // Candidates from the streamed catalog scan appear here as they arrive,
    // before the run returns. They are unverified leads, labelled as such;
    // the full merged view replaces this list when the run finishes.
    E.createLiveHits = function createLiveHits(box) {
      let wrap = box.querySelector(".run-live");
      if (!wrap) {
        wrap = N("div", "run-live");
        wrap.setAttribute("aria-live", "off");
        const head = N("p", "run-live-head");
        const list = N("ul", "run-live-list");
        wrap.append(head, list);
        (box.querySelector("div") || box).append(wrap);
      }
      const head = wrap.querySelector(".run-live-head"), list = wrap.querySelector(".run-live-list");
      let hits = 0, shown = 0, raf = 0, pending = [];
      const MAX = 24;
      function paint() {
        raf = 0;
        for (const ev of pending.splice(0)) {
          hits++;
          if (shown >= MAX) continue;
          shown++;
          const li = N("li", "run-live-item");
          let href = null;
          try { const u = new URL(ev.url); if (u.protocol === "https:" && !u.username && !u.password) href = u.href; } catch (_) {}
          const a = N(href ? "a" : "span", "run-live-site", String(ev.site || "Site").slice(0, 60) + (ev.username ? " · " + String(ev.username).slice(0, 40) : ""));
          if (href) { a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; }
          li.append(a);
          list.append(li);
        }
        wrap.hidden = hits === 0;
        head.textContent = hits + " unverified candidate" + (hits === 1 ? "" : "s") + " so far" + (hits > shown ? " (first " + shown + " shown)" : "") + " · open each to verify";
      }
      return {
        event(ev) {
          if (!ev || ev.type !== "hit") return;
          pending.push(ev);
          if (!raf) raf = (window.requestAnimationFrame || ((f) => setTimeout(f, 16)))(paint);
        },
        reset() { hits = 0; shown = 0; pending = []; list.textContent = ""; head.textContent = ""; wrap.hidden = true; },
        count() { return hits + pending.length; },
      };
    };

    return function initializeSection() {};
  });
})(window.__LatticeFrontend);
