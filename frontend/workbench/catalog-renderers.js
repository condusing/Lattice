// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  __lattice_env.renderCatalog = function renderCatalog(root, c) {
    const sec = __lattice_env.section("Username URL checks"),
      softNegatives = (c.softNegatives || []).map((x) => ({
        site: typeof x === "string" ? x : x.site,
        url: x.url,
        reasons: x.reasons || [],
        status: "Soft 404",
      })),
      unsupported = (c.unsupportedCatalogSites || []).map((site) => ({
        site,
        status: "Local validation rejected",
      })),
      hiddenStates = [
        ...(c.parkedPages || []).map((site) => ({ site, status: "Parked page" })),
        ...(c.loginWalls || []).map((site) => ({ site, status: "Login wall" })),
        ...(c.challengePages || []).map((site) => ({
          site,
          status: "Challenge page",
        })),
      ],
      providerStatuses = [
        ...c.blockedOrBotProtected.map((site) => ({ site, status: "Blocked" })),
        ...c.rateLimited.map((site) => ({ site, status: "Rate limited" })),
        ...c.errorOrUnreachable.map((site) => ({
          site,
          status: "Unavailable",
        })),
        ...(c.inconclusiveSites || []).map((site) => ({
          site,
          status: "Inconclusive",
        })),
      ],
      statusTone = (s) =>
        s === "Candidate"
          ? "found"
          : s === "Soft 404" || s === "Missing status"
            ? "negative"
            : "warn",
      rows = [
        ...c.candidateMatches.map((x) => ({ ...x, status: "Candidate" })),
        ...softNegatives,
        ...c.likelyAbsent.map((site) => ({ site, status: "Missing status" })),
        ...hiddenStates,
        ...unsupported,
        ...providerStatuses,
      ];
    sec.append(
      __lattice_env.node(
        "p",
        null,
        `${c.sitesInCatalog} catalog templates · ${c.eligibleCatalogSites} eligible for this handle · ${c.sitesAttempted ?? c.sitesChecked} attempted · ${c.sitesChecked} responses · ${c.notAttempted ?? 0} not attempted · ${c.candidateMatches.length} candidate URLs (page-verified where evidence is shown) · ${softNegatives.length} soft 404s (page matched the host's not-found fingerprint) · ${c.likelyAbsent.length} returned an expected missing status · ${hiddenStates.length} parked/login-walled/challenge pages · ${unsupported.length} locally rejected/not checked before any provider request · ${providerStatuses.length} provider blocked, unavailable or inconclusive. These are unverified URL-status results, not confirmed accounts.`,
      ),
    );
    sec.append(
      __lattice_env.node(
        "p",
        null,
        "A soft 404 means the site returned an expected status for the handle but the page content is the site's own not-found page — it is a negative, not a candidate. Login walls, challenge pages and blocks mean unknown, not absent. Open candidates and verify them yourself.",
      ),
    );
    const controls = __lattice_env.node("div", "source-tools"),
      list = __lattice_env.node("div", "footprint-grid username-return-grid"),
      search = __lattice_env.node("input", "source-search"),
      sourceFilter = __lattice_env.node("select", "source-search"),
      importedNames = new Set(((window.OSINT_SITES && window.OSINT_SITES.username) || [])
        .filter((entry) => String(entry[1] || "").startsWith("Maigret ·"))
        .map((entry) => entry[0]));
    sourceFilter.setAttribute("aria-label", "Filter username catalog source");
    for (const [value, label] of [["all", "All catalog sources"], ["maigret", "Maigret additions"], ["earlier", "Earlier catalog"]]) {
      const option = __lattice_env.node("option", null, label);
      option.value = value;
      sourceFilter.append(option);
    }
    search.type = "search";
    search.placeholder = "Search sites…";
    search.setAttribute("aria-label", "Search username sites");
    let group = "candidate";
    function refresh() {
      list.replaceChildren();
      const q = search.value.trim().toLowerCase();
      const a = rows.filter(
        (x) =>
          (group === "all" ||
            (group === "candidate"
              ? x.status === "Candidate"
              : group === "soft404"
                ? x.status === "Soft 404"
                : group === "missing"
                  ? x.status === "Missing status"
                  : group === "hidden"
                    ? ["Parked page", "Login wall", "Challenge page"].includes(x.status)
                    : group === "unsupported"
                      ? x.status === "Local validation rejected"
                      : group === "provider"
                        ? ["Blocked", "Rate limited", "Unavailable", "Inconclusive"].includes(x.status)
                        : true)) &&
          x.site.toLowerCase().includes(q) &&
          (sourceFilter.value === "all" || (sourceFilter.value === "maigret" ? importedNames.has(x.site) : !importedNames.has(x.site))),
      );
      for (const x of a) {
        const card = __lattice_env.node("div", "footprint-card return-card"),
          head = __lattice_env.node("div", "footprint-card-head");
        head.append(
          __lattice_env.node("strong", null, x.site),
          __lattice_env.node(
            "span",
            "footprint-status " + statusTone(x.status),
            x.status,
          ),
        );
        card.append(head);
        if (x.category) card.append(__lattice_env.node("small", null, x.category));
        if (x.status === "Candidate") {
          card.append(
            __lattice_env.node(
              "small",
              null,
              "HEAD 200 URL response · unverified candidate" +
                (x.evidence?.basis ? " · " + x.evidence.basis : ""),
            ),
          );
          if (x.confidence) {
            const conf = __lattice_env.node(
              "span",
              "cat-conf cat-conf-" + x.confidence,
              x.confidence,
            );
            conf.title =
              x.confidence === "probable"
                ? "Distinctive page metadata (title/Open Graph) parsed from a real page behind this URL"
                : "Page fetched and verified to load, but without distinctive metadata tying it to this handle";
            card.append(conf);
          }
        }
        if (x.status === "Soft 404" && x.reasons?.length)
          card.append(
            __lattice_env.node(
              "small",
              null,
              x.reasons.join("; ") + ". Counted as not found here, not as an account.",
            ),
          );
        if (x.status === "Candidate" && x.evidence) {
          const [d, b] = __lattice_env.details("Page evidence");
          if (x.evidence.note) b.append(__lattice_env.node("p", null, x.evidence.note));
          const fields = {
            title: x.evidence.title,
            description: x.evidence.description,
            canonical: x.evidence.canonical,
            "page content excerpt": x.evidence.excerpt,
            "page sha-256": x.evidence.sha256
              ? String(x.evidence.sha256).slice(0, 16) + "…"
              : null,
            "final URL": x.evidence.finalUrl,
            basis: x.evidence.basis,
            fetchedAt: x.evidence.fetchedAt,
          };
          b.append(__lattice_env.table(fields));
          d.open = false;
          card.append(d);
        }
        const url = __lattice_env.safeLink(x.url);
        if (url) {
          let link = __lattice_env.node("a", "data-link return-url", x.url);
          link.href = url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.title = "Open candidate URL in a new tab";
          link.setAttribute("aria-label", "Open " + x.site + " candidate URL in a new tab");
          card.append(link);
        }
        list.append(card);
      }
      if (!a.length) list.append(__lattice_env.node("p", null, "No sites in this view."));
    }
    for (const [label, id, count] of [
      ["Candidates", "candidate", c.candidateMatches.length],
      ["Soft 404s", "soft404", softNegatives.length],
      ["Missing status", "missing", c.likelyAbsent.length],
      ["Hidden pages", "hidden", hiddenStates.length],
      ["Local validation", "unsupported", unsupported.length],
      ["Provider status", "provider", providerStatuses.length],
      ["All", "all", rows.length],
    ]) {
      let bt = __lattice_env.node("button", "filter-btn", label + " " + count);
      bt.type = "button";
      bt.setAttribute("aria-pressed", String(group === id));
      bt.onclick = () => {
        group = id;
        controls
          .querySelectorAll("button")
          .forEach((x) => x.setAttribute("aria-pressed", String(bt === x)));
        refresh();
      };
      controls.append(bt);
    }
    search.oninput = refresh;
    sourceFilter.onchange = refresh;
    controls.append(sourceFilter, search);
    sec.append(controls, list);
    root.append(sec);
    refresh();
  };

  __lattice_env.renderIntegratedCatalog = function renderIntegratedCatalog(root,r,kind) {
    const s=(r.data?.sources||[]).find(x=>x.name===kind+" catalog checks");if(!s)return;
    const sec=__lattice_env.section(kind+" catalog checks"),d=s.data;if(!d){sec.append(__lattice_env.node("p","result-note",s.message||"Unavailable."));root.append(sec);return;}
    const candidates=(d.results||[]).filter(x=>x.status==="candidate");const cnt=st=>(d.results||[]).filter(x=>x.status===st).length;const limitedNote=typeof d.limited==="number"&&d.limited>0?` ${d.limited} marker-only rules can report not-found, but a generic page without markers stays inconclusive, never a candidate.`:"";const notRunnable=Array.isArray(d.notRunnable)?d.notRunnable.length:Number(d.unsupported||0);sec.append(__lattice_env.node("p",null,`${d.completed} completed / ${d.attempted} attempted / ${d.eligible} runnable of ${d.totalDefinitions} definitions; ${notRunnable} upstream-disabled or transport-incompatible definitions were not queued. ${candidates.length} unverified candidates, ${cnt("not_found")} documented not-found, ${cnt("blocked")} blocked, ${cnt("rate_limited")} rate-limited, ${cnt("inconclusive")} inconclusive, ${cnt("not_checked")} source-rule skips, ${cnt("unavailable")} unavailable.${limitedNote}`),__lattice_env.node("p","result-note","The full bundled declarative catalog was checked through Lattice’s bounded adapter; it is not the upstream CLI engine. Unavailable and not-checked entries remain unknown. Candidates do not prove an account or identity. Blocked, rate-limited and unavailable checks are unknown, not absent."));
    const grid=__lattice_env.node("div","footprint-grid");for(const x of candidates.slice(0,500)){const c=__lattice_env.node("div","footprint-card"),link=__lattice_env.node("a",null,x.name);link.href=x.url;link.target="_blank";link.rel="noopener noreferrer";c.append(link,__lattice_env.node("small",null,"Unverified candidate"));grid.append(c);}if(!candidates.length)grid.append(__lattice_env.node("p",null,"No candidate matches in completed checks."));if(candidates.length>500)grid.append(__lattice_env.node("p",null,"Only the first 500 candidates are displayed; export results for the rest."));sec.append(grid);root.append(sec);
  };

  __lattice_env.renderWmn = function renderWmn(root,r) {
    const s=(r.data?.sources||[]).find(x=>x.name==="WhatsMyName content checks");if(!s)return;
    const sec=__lattice_env.section("WhatsMyName username checks"), d=s.data;
    if(!d){sec.append(__lattice_env.node("p","result-note",s.message||"Checks unavailable."));root.append(sec);return;}
    const a=d.results||[], candidates=a.filter(x=>x.status==="candidate"), count=state=>a.filter(x=>x.status===state).length;
    sec.append(__lattice_env.node("p",null,`${d.completed} completed / ${d.attempted} attempted / ${d.eligible} eligible (${d.totalDefinitions} catalog definitions). ${candidates.length} candidates, ${count("not_found")} marker-based negatives, ${count("blocked")} blocked, ${count("rate_limited")} rate-limited, ${count("inconclusive")} inconclusive, ${count("unavailable")} unavailable.`),__lattice_env.node("p","result-note","Candidates are unverified page-marker matches, not proof of an account or identity. Markers may be outdated and negatives may be wrong."));
    const grid=__lattice_env.node("div","footprint-grid");for(const x of candidates){const c=__lattice_env.node("div","footprint-card"),link=__lattice_env.node("a",null,x.name);link.href=x.url;link.target="_blank";link.rel="noopener noreferrer";c.append(link,__lattice_env.node("small",null,"Candidate · " +(x.category||"public site")));grid.append(c);}if(!candidates.length)grid.append(__lattice_env.node("p",null,"No candidate matches in completed checks."));sec.append(grid);root.append(sec);
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
