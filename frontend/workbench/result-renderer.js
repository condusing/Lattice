// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  __lattice_env.safeLink = function safeLink(href) {
    try {
      let u = new URL(href);
      return ["http:", "https:"].includes(u.protocol) &&
        !u.username &&
        !u.password
        ? u.href
        : null;
    } catch {
      return null;
    }
  };

  __lattice_env.textVal = function textVal(v) {
    if (v === null || v === undefined || v === "") return "Not available";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    return String(v);
  };

  __lattice_env.fieldLabel = function fieldLabel(k) {
    const names = {
      dnsStatus: "DNS status",
      ttl: "TTL (seconds)",
      ip: "IP address",
      url: "URL",
      asn: "ASN",
      mx: "MX",
      spf: "SPF",
      dmarc: "DMARC",
      gps: "GPS",
      httpStatus: "HTTP status",
    };
    return names[k] || __lattice_env.nice(k);
  };

  __lattice_env.appendScalar = function appendScalar(parent, v, key, owner) {
    if (key === "dnsStatus" && v === 0) {
      parent.textContent = "No error (0)";
      return;
    }
    if (
      key === "type" &&
      typeof v === "number" &&
      owner &&
      "ttl" in owner &&
      "name" in owner &&
      "data" in owner
    ) {
      const t = {
        1: "A",
        2: "NS",
        5: "CNAME",
        6: "SOA",
        12: "PTR",
        15: "MX",
        16: "TXT",
        28: "AAAA",
        257: "CAA",
      }[v];
      if (t) {
        parent.textContent = t + " (" + v + ")";
        return;
      }
    }
    const text = __lattice_env.textVal(v),
      url = typeof v === "string" ? __lattice_env.safeLink(v) : null;
    if (url) {
      const a = __lattice_env.node("a", "data-link", text);
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      parent.append(a);
    } else parent.textContent = text;
  };

  __lattice_env.table = function table(obj, depth = 0) {
    if (Array.isArray(obj)) return __lattice_env.structured(obj, "items", depth + 1);
    const wrapper = __lattice_env.node("div", "data-fields");
    if (!obj || typeof obj !== "object") {
      __lattice_env.appendScalar(wrapper, obj);
      return wrapper;
    }
    const entries = Object.entries(obj);
    if (!entries.length) {
      wrapper.append(__lattice_env.node("div", "empty-value", "No details returned"));
      return wrapper;
    }
    for (const [key, v] of entries) {
      if (v === null || v === undefined || v === "") continue;
      const complex = typeof v === "object";
      const row = __lattice_env.node("div", "field-row" + (complex ? " field-complex" : "")),
        label = __lattice_env.node("div", "field-name", __lattice_env.fieldLabel(key)),
        value = __lattice_env.node("div", "field-value");
      if (complex) value.append(__lattice_env.structured(v, key, depth + 1));
      else __lattice_env.appendScalar(value, v, key, obj);
      row.append(label, value);
      wrapper.append(row);
    }
    if (!wrapper.children.length)
      wrapper.append(__lattice_env.node("div", "empty-value", "No details returned"));
    return wrapper;
  };

  __lattice_env.structured = function structured(v, key, depth) {
    if (depth > 14)
      return __lattice_env.node(
        "div",
        "empty-value",
        "Nested details exceed display depth; see JSON export for complete data.",
      );
    if (!Array.isArray(v)) return __lattice_env.table(v, depth);
    if (!v.length) return __lattice_env.node("div", "empty-value", "No entries returned");
    const list = __lattice_env.node("div", "item-list"),
      labels = {
        records: "Record",
        answers: "Answer",
        results: "Result",
        users: "User",
        items: "Item",
        reports: "Report",
        aliases: "Alias",
      };
    v.forEach((item, i) => {
      if (item !== null && typeof item === "object") {
        const card = __lattice_env.node("div", "item-card");
        card.append(
          __lattice_env.node(
            "div",
            "item-title",
            (labels[key.toLowerCase()] || "Item") + " " + (i + 1),
          ),
        );
        card.append(
          Array.isArray(item)
            ? __lattice_env.structured(item, "items", depth + 1)
            : __lattice_env.table(item, depth + 1),
        );
        list.append(card);
      } else {
        const row = __lattice_env.node("div", "item-scalar");
        __lattice_env.appendScalar(row, item);
        list.append(row);
      }
    });
    return list;
  };

  __lattice_env.section = function section(title) {
    let e = __lattice_env.node("section", "result-section");
    e.append(__lattice_env.node("h3", null, title));
    return e;
  };

  __lattice_env.details = function details(title) {
    const d = __lattice_env.node("details", "detail-box"),
      s = __lattice_env.node("summary", null, title),
      b = __lattice_env.node("div", "detail-body");
    d.append(s, b);
    return [d, b];
  };

  __lattice_env.resultSummary = function resultSummary(r) {
    const sources = Array.isArray(r?.data?.sources) ? r.data.sources : [];
    const label = (value) => String(value ?? "").replace(/_/g, " ");
    if (r?.source === "username") {
      const scan = r.data?.local?.catalogScan || {};
      const candidates = Array.isArray(scan.candidateMatches) ? scan.candidateMatches.length : 0;
      const notFound = (Array.isArray(scan.likelyAbsent) ? scan.likelyAbsent.length : 0) +
        (Array.isArray(scan.softNegatives) ? scan.softNegatives.length : 0);
      return [
        ["Target", r.query || "—", "target"],
        ["Checked", Number(scan.sitesChecked ?? scan.sitesAttempted ?? 0), "checked"],
        ["Found", candidates, "found"],
        ["Not found", notFound, "not-found"],
      ];
    }
    if (r?.source === "email") {
      let reported = 0, unknown = 0, checked = 0;
      for (const source of sources) {
        if (!["pending", "not_checked"].includes(source.status)) checked += 1;
        if (source.status !== "ok") unknown += 1;
        const results = Array.isArray(source.data?.results) ? source.data.results : [];
        reported += results.filter((x) => x?.registered === true || x?.state === "reported").length;
        reported += Array.isArray(source.data?.registeredServices) ? source.data.registeredServices.length : 0;
      }
      return [
        ["Target", r.query || "—", "target"],
        ["Providers checked", checked, "checked"],
        ["Reported", reported, "found"],
        ["Unknown", unknown, "not-found"],
      ];
    }
    const groups = [["Data returned", "data"], ["No result", "empty"], ["Unavailable", "unavailable"], ["Not checked", "not_checked"]];
    return groups.map(([name, code]) => [name, sources.filter((x) => __lattice_env.group(x) === code).length, label(code)]);
  };

  function labelStatus(status) { return String(status || "in progress").replace(/_/g, " "); }

  // Keys that already have their own view (facts, primary list, graph) are
  // left out of "All returned fields" so nothing is shown twice on screen;
  // every value stays in the JSON and the other exports.
  const OWN_VIEW_KEYS = ["catalogScan", "investigation", "graph", "siteSummary", "registeredOn", "graphLinks", "entityLinks", "entities", "numberProfile", "numberingPlanLocation", "metadataSummary", "breachContext", "cooccurrenceLinks", "pivots"];

  __lattice_env.exportAs = function exportAs(fmt, r) {
    if (fmt === "redacted" && window.LatticeUI?.exportRedacted) return window.LatticeUI.exportRedacted(r);
    if (fmt === "csv") return __lattice_env.download("csv", __lattice_env.toCSV(r), "text/csv");
    if (fmt === "txt") return __lattice_env.download("txt", __lattice_env.prettyText(r), "text/plain");
    if (fmt === "md") return __lattice_env.download("md", __lattice_env.toMarkdown(r), "text/markdown");
    if (fmt === "html" && window.LatticeUI?.exportHtmlReport) return window.LatticeUI.exportHtmlReport(r);
    return __lattice_env.download("json", JSON.stringify(__lattice_env.exportWithWhy(r), null, 2), "application/json");
  };

  __lattice_env.renderResult = function renderResult(r) {
    __lattice_env.current = r;
    const root = __lattice_env.$("results");
    root.replaceChildren();
    root.classList.add("results-return-view", "rv");
    root.dataset.resultSource = r.source || "result";
    window.__latticeLatestResult = r;
    if (!r.data || typeof r.data !== "object") r.data = { sources: [], notes: [], links: [], local: {} };
    if (!Array.isArray(r.data.sources)) r.data.sources = [];
    // 1. Summary header: query, module, time, status, actions.
    const pinBtn = __lattice_env.node("button", "result-head-pin", "Pin");
    pinBtn.type = "button";
    pinBtn.setAttribute("aria-pressed", "false");
    pinBtn.title = "Pins persist separately on this device, may include GPS, and are not cleared with History.";
    pinBtn.onclick = () => window.LatticeUI?.togglePin?.(r, pinBtn);
    const newLookup = __lattice_env.node("button", "result-head-action", "New lookup");
    newLookup.type = "button";
    newLookup.title = "Return to the lookup form";
    newLookup.onclick = () => {
      const form = __lattice_env.$("search-panel"), input = __lattice_env.$("target-input");
      root.hidden = true;
      __lattice_env.expandSearch?.();
      if (form) form.hidden = false;
      __lattice_env.$("empty-state").hidden = true;
      form?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth", block: "start" });
      input?.focus({ preventScroll: true });
    };
    const exportBtn = __lattice_env.node("button", "result-head-action", "Export");
    exportBtn.type = "button";
    // Default export format from Settings > Search.
    const fmt = (__lattice_env.searchPrefs ? __lattice_env.searchPrefs().exportFormat : "json") || "json";
    const FORMAT_LABEL = { json: "JSON", redacted: "redacted JSON", csv: "CSV", txt: "plain text", md: "Markdown", html: "an HTML report" };
    exportBtn.title = "Export this result as " + (FORMAT_LABEL[fmt] || "JSON") + " (change the default in Settings > Search)";
    exportBtn.dataset.exportFormat = fmt;
    exportBtn.onclick = () => __lattice_env.exportAs(fmt, r);
    const headActions = __lattice_env.node("div", "result-head-actions");
    const caseBtn = __lattice_env.node("button", "result-head-action", "Add to case");
    caseBtn.type = "button";
    caseBtn.title = "Import this result into an investigation: entities, links, sources and an evidence snapshot";
    caseBtn.dataset.addToCase = "";
    caseBtn.onclick = () => window.LatticeWorkspace?.addResultToCase(r, caseBtn);
    if (!window.LatticeWorkspace) caseBtn.hidden = true;
    // Watch: re-check this subject while Lattice is open (Watchlist view).
    const watchBtn = __lattice_env.node("button", "result-head-action", "Watch");
    watchBtn.type = "button";
    watchBtn.dataset.watchResult = "";
    const WL = window.LatticeWatchlist, WMod = window.LatticeWatchlistModel;
    const canWatch = !!(WL && WMod && WMod.watchable(r.source) && r.query && r.status !== "cancelled" && r.status !== "invalid");
    const syncWatch = () => {
      const on = canWatch && WL.isWatched(r.source, r.query);
      watchBtn.textContent = on ? "Watching" : "Watch";
      watchBtn.setAttribute("aria-pressed", String(on));
      watchBtn.title = on ? "On your watchlist. Open the Watchlist to change how often it is checked." : "Re-check this subject daily, weekly or on demand. Checks run while Lattice is open.";
    };
    if (canWatch) syncWatch(); else watchBtn.hidden = true;
    watchBtn.onclick = () => {
      if (!canWatch) return;
      if (WL.isWatched(r.source, r.query)) { WL.open(); return; }
      const res = WL.add(r.source, r.query, r);
      window.LatticeUI?.toast?.(res.ok ? "Watching " + r.query + " weekly. Checks run while Lattice is open." : res.reason, !res.ok);
      syncWatch();
    };
    headActions.append(exportBtn, caseBtn, watchBtn, newLookup);
    __lattice_env.renderResultHead(root, r, [pinBtn, headActions]);
    __lattice_env.renderResultOverview(root, r);
    root.append(__lattice_env.node("p", "result-note rv-note", "Source results are leads, not identity verification. Blocked, limited or unavailable checks do not prove a record is absent or private."));
    if (r.error) root.append(__lattice_env.node("p", "error", r.error));
    // 2. Key facts for this module type.
    __lattice_env.renderResultFacts(root, r);
    // 3. The module's primary list, then sources with status.
    const local = r.data.local && typeof r.data.local === "object" ? r.data.local : {};
    if (r.source === "email") {
      window.LatticeEmailIntel?.renderRegisteredOn?.(root, r);
      window.LatticeFingerprints?.render?.(root, r, { listProfiles: true });
      const [pd, pb] = __lattice_env.resultDisclosure("Provider details", "email-providers", null, false);
      __lattice_env.renderFootprint(pb, r);
      __lattice_env.renderEmailAssociations(pb, r);
      if (pb.children.length) root.append(pd);
    }
    if (r.source === "username") {
      window.LatticeUsernameIntel?.renderSiteSummary?.(root, r);
      window.LatticeFingerprints?.render?.(root, r);
      const [cd, cb] = __lattice_env.resultDisclosure("Catalog details", "username-catalogs", null, false);
      cd.classList.add("rv-catalogs");
      if (
        r.source === "username" &&
        r.data.local?.catalogScan &&
        typeof r.data.local.catalogScan === "object" && r.data.local.catalogScan.mode !== "not_checked"
      )
        __lattice_env.renderCatalog(cb, r.data.local.catalogScan);
      __lattice_env.renderWmn(cb, r);
      __lattice_env.renderIntegratedCatalog(cb, r, "Maigret");
      __lattice_env.renderIntegratedCatalog(cb, r, "Sherlock");
      if (cb.children.length) root.append(cd);
    }
    if (r.source === "deep" && local.investigation) __lattice_env.renderDeep(root, r);
    if (r.source === "deep" && local.investigation) window.LatticeFingerprints?.render?.(root, r, { listProfiles: true });
    // Conflicts summary (shared/contradictions.js): self-reported values that
    // disagree across the accounts and findings this result links.
    if (r.source === "username" || r.source === "email" || r.source === "deep") {
      try { const CX = window.LatticeContradictions, cs = CX && CX.sectionElement(CX.forRun(r)); if (cs) root.append(cs); } catch (_) {}
    }
    // Key and ORCID IDs (shared/key-uids.js): names, addresses and IDs bound
    // to the same OpenPGP key or ORCID record (leads, never identity).
    if (r.source === "email") {
      try { const KU = window.LatticeKeyUids, ks = KU && KU.sectionElement(KU.forRun(r)); if (ks) root.append(ks); } catch (_) {}
    }
    // Archived copies (shared/wayback.js): gone profile pages with their
    // closest Internet Archive capture (history, never a live account).
    try { const WB = window.LatticeWayback, ws = WB && WB.sectionElement(WB.forRun(r)); if (ws) root.append(ws); } catch (_) {}
    // Timeline (shared/timeline.js): dated facts in order, impossible or odd
    // sequences flagged as cautions (never a score or identity change).
    if (r.source === "username" || r.source === "email" || r.source === "ip" || r.source === "deep") {
      try {
        const TL = window.LatticeTimeline, t = TL && TL.forRun(r), sec = t && TL.sectionElement(t);
        if (sec) {
          const SX = window.LatticeScoreExplain, why = SX && SX.fromTimeline && SX.element(SX.fromTimeline(t));
          if (why) sec.querySelector(".lt-timeline-sum")?.append(why);
          root.append(sec);
        }
      } catch (_) {}
    }
    // Provider agreement (shared/phone-agreement.js): each phone field across
    // the offline numbering plan and the keyed providers, side by side.
    if (r.source === "phone") {
      try {
        const PA = window.LatticePhoneAgreement, a = PA && PA.forRun(r), sec = a && PA.sectionElement(a);
        if (sec) {
          const SX = window.LatticeScoreExplain, why = SX && SX.element(SX.fromPhoneAgreement(a));
          if (why) sec.querySelector(".lt-agree-sum")?.append(why);
          root.append(sec);
        }
      } catch (_) {}
    }
    if (r.source === "text") window.LatticeUI?.mountEntitySection?.(root, r);
    if (r.source === "image" && local.metadataSummary && typeof local.metadataSummary === "object") {
      const md = local.metadataSummary;
      const [d, b] = __lattice_env.resultDisclosure("Image metadata", "image-metadata", Object.keys(md).length, true);
      const flat = {};
      // Field names read as metadata terms (GPS, ISO, UTC), not split camelCase.
      const metaLabel = (k) => __lattice_env.nice(k).replace(/\b(Gps|Iso|Utc|Iptc|Xmp|Exif)\b/g, (w) => w.toUpperCase()).replace(/\bIds\b/g, "IDs").replace(/\bF Number\b|\bFNumber\b/g, "F-number");
      for (const [k, v] of Object.entries(md)) flat[metaLabel(k)] = v && typeof v === "object" && "value" in v ? (v.value ?? "Not present") + (v.source ? " · " + v.source : "") : v;
      b.append(__lattice_env.table(flat));
      root.append(d);
    }
    // Module detail cards (IP / Domain): one disclosure each, closed, so the
    // facts stay the first thing read.
    if (r.source === "ip") {
      for (const [cardKey, cardTitle, count] of [
        ["dns", "DNS records", null],
        ["subdomains", "Subdomains seen", local.subdomains?.count],
        ["registration", "Registration (RDAP)", null],
        ["network", "Network and ASN", null],
      ]) {
        const v = local[cardKey];
        if (v === undefined || v === null || typeof v !== "object") continue;
        const [d, b] = __lattice_env.resultDisclosure(cardTitle, "ip-" + cardKey, count, false);
        d.dataset.resultCard = cardKey;
        b.append(__lattice_env.table(cardKey === "subdomains" && Array.isArray(v.items) ? { items: v.items, note: v.note } : v));
        root.append(d);
      }
    }
    __lattice_env.renderBreachContext(root, r);
    __lattice_env.renderSources(root, r);
    // 4. Graph, pivots and Add to case.
    window.LatticeUI?.mountEntityMap?.(root, r);
    __lattice_env.renderResultPivots(root, r);
    // Everything else the run returned, in one closed disclosure.
    const rest = { ...local };
    for (const k of OWN_VIEW_KEYS) delete rest[k];
    if (r.source === "ip") for (const k of ["dns", "subdomains", "registration", "network"]) delete rest[k];
    if (Object.keys(rest).length) {
      const [d, b] = __lattice_env.resultDisclosure("All returned fields", "fields-" + r.source, Object.keys(rest).length, false);
      d.dataset.resultFields = "";
      b.append(__lattice_env.table(rest));
      root.append(d);
    }
    if (r.data.notes?.length || r.data.links?.length) {
      const notes = __lattice_env.section("Context & research links");
      notes.classList.add("rv-context");
      if (r.data.notes?.length) {
        const [d, b] = __lattice_env.details(`Important notes (${r.data.notes.length})`);
        for (const n of r.data.notes) b.append(__lattice_env.node("p", null, n));
        notes.append(d);
      }
      if (r.data.links?.length) {
        const [d, b] = __lattice_env.details(
            `Manual research links · not checked (${r.data.links.length})`,
          ),
          ls = __lattice_env.node("div", "link-list");
        for (const l of r.data.links) {
          let u = __lattice_env.safeLink(l.url);
          if (u) {
            let a = __lattice_env.node("a", null, l.name + " ↗");
            a.href = u;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            ls.append(a);
          }
        }
        b.append(ls);
        notes.append(d);
      }
      root.append(notes);
    }
    // Local AI summary (frontend/features/local-ai.js): a model on this computer or network.
    try { window.LatticeLocalAI?.attachToResult?.(root, r); } catch (_) {}
    const ai = __lattice_env.section("Optional AI summary"),
      box = __lattice_env.node("div", "ai-panel");
    box.append(
      __lattice_env.node(
        "p",
        null,
        __lattice_env.isLocal
          ? "AI-generated; verify against source records. The target and a bounded structured scan summary will be sent only after you consent. Coordinates are excluded by default."
          : "Unavailable when this file is opened directly. AI summaries need the compatible local server; the provider key stays in tab memory.",
      ),
      ...(__lattice_env.isLocal
        ? [
            __lattice_env.node(
              "p",
              "ai-payload-note",
              "Payload review: when coordinates are unchecked, decimal-pair, labeled latitude/longitude, GPS/EXIF-key and DMS patterns are redacted before transmission. This cannot guarantee removal of arbitrary disguised or free-form sensitive text; review the source and the request policy before sending.",
            ),
          ]
        : []),
    );
    let coordinateToggle = null;
    const hasCoordinates =
      r.source === "image" &&
      Number.isFinite(r.data?.local?.metadataSummary?.latitude?.value) &&
      Number.isFinite(r.data?.local?.metadataSummary?.longitude?.value);
    if (hasCoordinates) {
      coordinateToggle = __lattice_env.node("input");
      coordinateToggle.type = "checkbox";
      coordinateToggle.id = "ai-include-coordinates";
      const coordinateLabel = __lattice_env.node("label", "ai-coordinate-option");
      coordinateLabel.htmlFor = coordinateToggle.id;
      coordinateLabel.append(
        coordinateToggle,
        __lattice_env.node("span", null, "Include image coordinates in this AI request"),
      );
      box.append(coordinateLabel);
    }
    let bt = __lattice_env.node("button", "secondary", "Generate AI summary");
    bt.type = "button";
    bt.disabled = !__lattice_env.isLocal;
    let out = __lattice_env.node("div", "ai-output");
    bt.onclick = () => __lattice_env.runAI(r, bt, out, coordinateToggle);
    box.append(bt, out);
    ai.append(box);
    root.append(ai);
    const actions = __lattice_env.node("div", "result-actions");
    for (const [label, fn] of [
      [
        "Export JSON",
        () => __lattice_env.download("json", JSON.stringify(__lattice_env.exportWithWhy(r), null, 2), "application/json"),
      ],
      ["Export redacted JSON", () => window.LatticeUI?.exportRedacted(r)],
      ["Export evidence bundle", () => window.LatticeUI?.exportEvidenceBundle(r)],
      ["Export CSV", () => __lattice_env.download("csv", __lattice_env.toCSV(r), "text/csv")],
      ["Export TXT", () => __lattice_env.download("txt", __lattice_env.prettyText(r), "text/plain")],
      [
        "Export Markdown",
        () => __lattice_env.download("md", __lattice_env.toMarkdown(r), "text/markdown"),
      ],
      [
        "Export HTML report",
        () =>
          window.LatticeUI?.exportHtmlReport
            ? window.LatticeUI.exportHtmlReport(r)
            : __lattice_env.download("md", __lattice_env.toMarkdown(r), "text/markdown"),
      ],
      ["Print / PDF", () => window.print()],
    ]) {
      const b = __lattice_env.node("button", "secondary", label);
      b.onclick = fn;
      actions.append(b);
    }
    root.append(actions);
    const exportNote = __lattice_env.node("p", "export-privacy-note", "Redacted JSON removes common coordinate patterns and credential fields only; review before sharing. Other exports may include unredacted result data. Evidence bundle checksums are not signatures or proof of source.");
    root.append(exportNote);
    window.LatticeUI?.enhanceCopyButtons?.(root);
    window.LatticeUI?.refreshPins?.();
    // First render of a new result: a short staggered entrance (no-op under reduced motion).
    try { __lattice_env.resultEntrance?.(root, r); } catch (_) {}
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
