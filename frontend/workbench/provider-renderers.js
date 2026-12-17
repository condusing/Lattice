// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  __lattice_env.renderEmailAssociations = function renderEmailAssociations(root, r) {
    const sec = __lattice_env.section("Public email associations");
    sec.append(__lattice_env.node("p", "result-note", "Public profile and commit metadata are leads, not confirmed registrations or proof of ownership. GitHub searches may be incomplete or rate-limited."));
    const names = ["GitHub public email search", "GitHub public commit email associations", "Gravatar public profile", "XposedOrNot email exposure check", "EmailRep reputation context"];
    const sources = r.data?.sources || [];
    for (const name of names) {
      const source = sources.find(x => x.name === name);
      if (!source) continue;
      const [item, body] = __lattice_env.details(`${name} · ${source.status || "unknown"}`);
      if (source.status === "ok") {
        item.open = true;
        if (source.completedAt) body.append(__lattice_env.node("p", null, `Checked: ${source.completedAt}`));
        body.append(__lattice_env.table(source.data || {}));
        const pages = Array.isArray(source.data?.profilePages) ? source.data.profilePages : [];
        if (pages.length) {
          const [pageDetails, pageBody] = __lattice_env.details("Profile page content");
          pageDetails.open = true;
          pageBody.append(__lattice_env.node("p", "result-note", "Only explicit provider-returned profile URLs are fetched. The text below is a bounded sanitized excerpt, not a complete page copy."));
          pages.forEach((page) => pageBody.append(__lattice_env.table({
            site: page.site,
            url: page.url,
            title: page.title,
            canonical: page.canonical,
            "page content excerpt": page.pageExcerpt,
            status: page.status,
            capturedBytes: page.capturedBytes,
            fetchedAt: page.fetchedAt,
          })));
          body.append(pageDetails);
        }
      } else body.append(__lattice_env.node("p", null, source.message || "No result available; this is not proof of absence."));
      sec.append(item);
    }
    root.append(sec);
  };

  __lattice_env.renderFootprint = function renderFootprint(root, r) {
    if (r.source !== "email") return;
    const sec = __lattice_env.section("Registered platforms");
    const sources = r.data?.sources || [],
      footprint = sources.find((x) => String(x.name || "").toLowerCase().includes("digital footprint")),
      intel = sources.find((x) => String(x.name || "").toLowerCase().includes("intelbase")),
      holehe = sources.find((x) => x.name === "Holehe email checks"),
      rows = [];
    if (footprint?.status === "ok" && Array.isArray(footprint.data?.results)) {
      for (const item of footprint.data.results) {
        if (!item || typeof item.platform !== "string") continue;
        const state = item.registered === true ? "reported" : item.registered === false ? "negative" : "unknown";
        rows.push({ platform: item.platform, state, source: footprint.name, method: item.method, checkedAt: item.checkedAt, confidence: item.confidence || item.verification });
      }
    }
    if (intel?.status === "ok" && Array.isArray(intel.data?.registeredServices))
      intel.data.registeredServices.filter((x) => typeof x === "string" && x.trim()).forEach((platform) =>
        rows.push({ platform, state: "reported", source: intel.name, method: "Provider-reported registered service" }),
      );
    if (holehe && Array.isArray(holehe.data?.results)) for (const x of holehe.data.results) { if (!x || typeof x.platform !== "string") continue; rows.push({ platform: x.platform, state: x.state === "reported" ? "reported" : x.state === "negative" ? "negative" : x.attempted === false ? "not_checked" : "unknown", source: holehe.name, method: x.method, checkedAt: holehe.completedAt }); }
    if (!footprint && !intel && !holehe) {
      sec.append(
        __lattice_env.node("p", "result-note", "Not checked — no registered-platform provider was enabled for this run."),
        __lattice_env.node("p", null, "Configured provider checks are enabled by default when the local server is active; uncheck the form option to skip them for this run. Digital Footprint and IntelBase.is still require configured keys. DNS and EmailRep do not establish platform registration."),
      );
      root.append(sec);
      return;
    }
    const statusText = (s) =>
      s === "reported" ? "Reported registered" :
      s === "negative" ? "Reported not registered" :
      s === "not_checked" ? "Not checked" : "Unknown / unsupported";
    const found = rows.filter((x) => x.state === "reported"),
      negative = rows.filter((x) => x.state === "negative"),
      unknown = rows.filter((x) => x.state === "unknown"),
      notChecked = rows.filter((x) => x.state === "not_checked");
    sec.append(
      __lattice_env.node("p", null, `Provider-reported associations are the primary view: ${found.length} reported registered, ${negative.length} reported not registered, ${unknown.length} unknown or unsupported${notChecked.length ? `, ${notChecked.length} not checked` : ""}. A match is not proof of ownership or control.`),
    );
    if (footprint && footprint.status !== "ok")
      sec.append(__lattice_env.node("p", "result-note", "Digital Footprint: " + (footprint.message || "Unavailable or not checked; no negative conclusion can be drawn.")));
    if (holehe && holehe.status !== "ok") sec.append(__lattice_env.node("p", "result-note", "Holehe: " + (holehe.message || "Unavailable; no negative conclusion can be drawn.")));
    if (intel && intel.status !== "ok")
      sec.append(__lattice_env.node("p", "result-note", "IntelBase.is: " + (intel.message || "Unavailable or not checked; no negative conclusion can be drawn.")));
    if (footprint?.data?.complete === false || footprint?.data?.lockedPlatforms?.length)
      sec.append(__lattice_env.node("p", "result-note", "Coverage is incomplete. Missing, locked or unsupported platforms remain unknown, not not-registered."));
    const controls = __lattice_env.node("div", "source-tools"), list = __lattice_env.node("div", "footprint-grid email-return-grid"), search = __lattice_env.node("input", "source-search");
    let selectedStatus = "all";
    search.type = "search"; search.placeholder = "Search platforms…"; search.setAttribute("aria-label", "Search registered platforms");
    function refresh() {
      list.replaceChildren();
      const q = search.value.trim().toLowerCase(), shown = rows.filter((x) => (selectedStatus === "all" || x.state === selectedStatus) && x.platform.toLowerCase().includes(q));
      for (const x of shown) {
        const card = __lattice_env.node("div", "footprint-card return-card"), title = __lattice_env.node("div", "footprint-card-head");
        title.append(__lattice_env.node("strong", null, x.platform), __lattice_env.node("span", "footprint-status " + (x.state === "reported" ? "found" : x.state === "negative" ? "negative" : "unknown"), statusText(x.state)));
        card.append(title, __lattice_env.node("small", null, ["Source: " + x.source, x.method ? "Method: " + x.method : null, x.checkedAt ? "Checked: " + x.checkedAt : null, x.confidence ? "Confidence: " + x.confidence : null].filter(Boolean).join(" · ")));
        list.append(card);
      }
      if (!shown.length) list.append(__lattice_env.node("p", null, "No provider result in this view. Missing or unavailable platforms were not confirmed absent."));
    }
    for (const [label, val, count] of [["All", "all", rows.length], ["Reported registered", "reported", found.length], ["Reported not registered", "negative", negative.length], ["Unknown / unsupported", "unknown", unknown.length], ...((notChecked.length) ? [["Not checked", "not_checked", notChecked.length]] : [])]) {
      const bt = __lattice_env.node("button", "filter-btn", label + " " + count); bt.type = "button"; bt.setAttribute("aria-pressed", String(val === selectedStatus));
      bt.onclick = () => { selectedStatus = val; controls.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === bt))); refresh(); };
      controls.append(bt);
    }
    search.oninput = refresh; controls.append(search); sec.append(controls, list); root.append(sec); refresh();
  };

  __lattice_env.renderBreachContext = function renderBreachContext(root, r) {
    const sources = (r.data?.sources || []).filter((x) => x.crossModule === true);
    const context = r.data?.local?.breachContext;
    const candidates = Array.isArray(context?.candidates) ? context.candidates : [];
    // Nothing was selected and no breach provider ran: the pass has nothing to
    // report, and its "not checked" record is already in the source list.
    if (r.source === "email" || (!sources.length && !candidates.length)) return;
    const sec = __lattice_env.section("Automatic breach context");
    if (context) {
      sec.append(
        __lattice_env.node(
          "p",
          null,
          candidates.length && (context.approved || context.dispatchMode === "automatic")
            ? `${candidates.length} email-shaped value${candidates.length === 1 ? "" : "s"} selected for ${context.dispatchMode === "automatic" ? "automatic checking" : "checking after approval"} (limit ${context.candidateLimit || 8}); check each provider status below for completion.`
            : "No discovered addresses were available or selected for checking.",
        ),
        __lattice_env.node(
          "p",
          "result-note",
          "This pass is bounded and provider coverage is incomplete. IntelBase may return sensitive breach fields to the local server; Lattice filters them before the browser and discards them from results. Stealer-log retrieval is disabled.",
        ),
      );
    }
    if (context?.remainingNotSelected > 0) sec.append(__lattice_env.node("p", "result-note", `${context.remainingNotSelected} additional discovered address(es) were not selected or checked in this pass; keyed mode is limited to one per run.`));
    if (!sources.length) {
      sec.append(
        __lattice_env.node(
          "p",
          "result-note",
          r.data?.sources?.find((x) => x.name === "Automatic cross-module breach checks")?.message ||
            "No cross-module breach provider record was created.",
        ),
      );
      root.append(sec);
      return;
    }
    const byEmail = new Map();
    for (const s of sources) {
      const email = s.breachLookupEmail || "discovered email";
      if (!byEmail.has(email)) byEmail.set(email, []);
      byEmail.get(email).push(s);
    }
    for (const [email, records] of byEmail) {
      const [d, b] = __lattice_env.details(email);
      d.open = true;
      for (const record of records) {
        const label =
          record.name +
          " · " +
          String(record.status || "unknown").replace(/_/g, " ");
        b.append(
          __lattice_env.node(
            "p",
            null,
            label +
              (record.message
                ? " — " + record.message
                : record.status === "ok"
                  ? " — provider returned structured data; review the source card below."
                  : ""),
          ),
        );
      }
      sec.append(d);
    }
    root.append(sec);
  };

  // One vocabulary everywhere: Found / Not found / Unknown / Not checked.
  __lattice_env.SOURCE_GROUPS = [
    ["data", "Found"],
    ["empty", "Not found"],
    ["unavailable", "Unknown"],
    ["not_checked", "Not checked"],
  ];
  __lattice_env.sourceStatusLabel = function sourceStatusLabel(s) {
    const st = String(s?.status || "unknown");
    const g = __lattice_env.group(s);
    const base = { data: "Found", empty: "Not found", unavailable: "Unknown", not_checked: "Not checked" }[g] || "Unknown";
    const detail = st.replace(/_/g, " ");
    // Keep the provider's own status as a qualifier when it adds something
    // ("rate limited", "not configured"), not when it repeats the group.
    if (st === "not_configured") return "No key";
    if (st === "pending") return "No answer";
    return ["ok", "data", "complete", "empty", "not_found", "unavailable", "not_checked"].includes(st) ? base : base + " · " + detail;
  };

  __lattice_env.renderSources = function renderSources(root, r) {
    const all = Array.isArray(r.data?.sources) ? r.data.sources : [];
    const order = { data: 0, empty: 1, unavailable: 2, not_checked: 3 };
    let sec = __lattice_env.section("Sources");
    sec.classList.add("rv-sources");
    sec.dataset.resultSources = "";
    sec.append(
      __lattice_env.node(
        "p",
        "rv-caveat",
        "Every source this lookup asked, with what it answered. Open one for the response, timestamp and limitations. Unknown is not a negative.",
      ),
    );
    let tools = __lattice_env.node("div", "source-tools"),
      search = __lattice_env.node("input", "source-search");
    search.type = "search";
    search.placeholder = "Search sources…";
    search.setAttribute("aria-label", "Search sources");
    let list = __lattice_env.node("div", "source-grid rv-source-list");
    function refresh() {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren();
      const ss = all
        .map((s, i) => [s, i])
        .filter(
          ([s]) =>
            (__lattice_env.filter === "all" || __lattice_env.group(s) === __lattice_env.filter) &&
            String(s.name || "").toLowerCase().includes(q),
        )
        .sort((a, b) => (order[__lattice_env.group(a[0])] ?? 4) - (order[__lattice_env.group(b[0])] ?? 4) || a[1] - b[1])
        .map(([s]) => s);
      for (const s of ss) {
        const g = __lattice_env.group(s);
        const d = __lattice_env.node("details", "source-card rv-source rv-g-" + g),
          sum = __lattice_env.node("summary"),
          name = __lattice_env.node("span", "rv-source-name", s.name || "Source"),
          status = __lattice_env.node(
            "span",
            "source-state st-" +
              (s.status || "unknown") +
              (g === "unavailable" ? " warn" : ""),
            __lattice_env.sourceStatusLabel(s),
          );
        d.open = false;
        d.dataset.sourceGroup = g;
        sum.append(__lattice_env.node("i", "rv-dot", ""), name, status);
        const body = __lattice_env.node("div", "source-detail");
        if (s.message) body.append(__lattice_env.node("p", null, s.message));
        const meta = [];
        if (s.requestedAt) meta.push("Checked " + __lattice_env.fmt.dateTime(s.requestedAt));
        if (s.durationMs != null) meta.push(__lattice_env.fmt.count(s.durationMs) + " ms");
        if (s.httpStatus != null) meta.push("HTTP " + s.httpStatus);
        if (meta.length) body.append(__lattice_env.node("p", "rv-source-meta", meta.join(" · ")));
        if (s.endpoint) {
          const u = __lattice_env.safeLink(s.endpoint);
          // Only GET-able pages get a link. POST-only API endpoints answer a
          // browser's GET with an error (HTTP 405), so the endpoint is shown
          // as evidence text instead — never a link that cannot work.
          if (u && (s.method || "GET") === "GET") {
            let a = __lattice_env.node("a", null, "Open source ↗");
            a.href = u;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            body.append(a);
          } else if (u) {
            body.append(
              __lattice_env.node(
                "p",
                null,
                (s.method || "POST") +
                  "-only API endpoint — it cannot be opened as a page in a browser tab (the provider rejects plain visits, e.g. HTTP 405).",
              ),
            );
            body.append(__lattice_env.node("code", null, s.endpoint));
          }
        }
        if (s.data !== null && s.data !== undefined) {
          body.append(__lattice_env.table(s.data));
          const pages = Array.isArray(s.data?.profilePages) ? s.data.profilePages : [];
          if (pages.length && r.source !== "email") {
            const [pageDetails, pageBody] = __lattice_env.details("Profile page content");
            pageBody.append(__lattice_env.node("p", "result-note", "Bounded sanitized page-text excerpts from explicit provider-returned profile URLs; raw HTML is not returned."));
            pages.forEach((page) => pageBody.append(__lattice_env.table({
              site: page.site,
              url: page.url,
              title: page.title,
              canonical: page.canonical,
              "page content excerpt": page.pageExcerpt,
              status: page.status,
              capturedBytes: page.capturedBytes,
              fetchedAt: page.fetchedAt,
            })));
            body.append(pageDetails);
          }
        }
        // Response evidence: provenance for what this card claims. Unknown
        // fields stay null instead of being invented (browser-only edition
        // has no local-server digest).
        if (s.evidence && typeof s.evidence === "object") {
          const [ed, eb] = __lattice_env.details("Response evidence");
          ed.classList.add("evidence-box");
          eb.append(
            __lattice_env.table({
              "requested host": s.evidence.host,
              "final host": s.evidence.finalHost,
              method: s.evidence.method,
              "HTTP status": s.httpStatus ?? null,
              "response sha-256": s.evidence.sha256
                ? String(s.evidence.sha256).slice(0, 16) + "…"
                : null,
              "captured bytes": s.evidence.capturedBytes,
              "response time (ms)": s.evidence.durationMs,
              "fetched at": s.evidence.fetchedAt,
            }),
          );
          ed.open = false;
          body.append(ed);
        }
        d.append(sum, body);
        list.append(d);
      }
      if (!ss.length)
        list.append(__lattice_env.node("p", "rv-empty", "No sources match this filter."));
    }
    for (const [id, label] of [["all", "All"], ...__lattice_env.SOURCE_GROUPS]) {
      const n = id === "all" ? all.length : all.filter((s) => __lattice_env.group(s) === id).length;
      if (id !== "all" && !n) continue;
      let b = __lattice_env.node("button", "filter-btn");
      b.append(document.createTextNode(label + " "), __lattice_env.node("span", "rv-chip-count", __lattice_env.fmt.count(n)));
      b.type = "button";
      b.dataset.filter = id;
      b.setAttribute("aria-pressed", String(__lattice_env.filter === id));
      b.onclick = () => {
        __lattice_env.filter = id;
        tools
          .querySelectorAll("button")
          .forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        refresh();
      };
      tools.append(b);
    }
    if (__lattice_env.filter !== "all" && !tools.querySelector('[aria-pressed="true"]')) {
      __lattice_env.filter = "all";
      tools.querySelector('[data-filter="all"]')?.setAttribute("aria-pressed", "true");
    }
    search.oninput = refresh;
    if (all.length > 8) tools.append(search);
    sec.append(tools, list);
    root.append(sec);
    refresh();
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
