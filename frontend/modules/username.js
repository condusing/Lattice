// Lattice username intelligence helpers. Pure functions (no network, no
// shared engine state): variant generation, a cross-catalog merge that turns
// WhatsMyName / Maigret / Sherlock / URL-status / API results into one row per
// site with an agreeing-source count, and the merged result view.
(function () {
  "use strict";
  const VALID = /^[A-Za-z0-9_.-]{1,64}$/;
  function generateVariants(handle, opts) {
    const max = Math.max(0, Math.min(12, Number(opts?.max ?? 6)));
    const q = String(handle || "").trim();
    if (!VALID.test(q) || !max) return [];
    const out = [], seen = new Set([q.toLowerCase()]);
    const add = (v, kind) => { if (out.length < max && VALID.test(v) && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push({ username: v, kind }); } };
    const lower = q.toLowerCase();
    // Separator swaps: john.doe -> john_doe, john-doe, johndoe.
    const tokens = lower.split(/[._-]+/).filter(Boolean);
    const camel = q.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Za-z])(\d)/g, "$1 $2").toLowerCase().split(/\s+/).filter(Boolean);
    const parts = tokens.length > 1 ? tokens : camel.length > 1 ? camel : null;
    if (parts) { add(parts.join("_"), "separator"); add(parts.join("."), "separator"); add(parts.join(""), "separator"); add(parts.join("-"), "separator"); }
    const noDigits = lower.replace(/[._-]?\d+$/, "");
    if (noDigits && noDigits !== lower && noDigits.length >= 3) add(noDigits, "digits removed");
    if (lower !== q) add(lower, "lowercase");
    // A few common decorations. Weakest signal: a different person often holds them.
    add(lower + "_", "suffix"); add(lower + "1", "suffix"); add(lower + "official", "suffix"); add("real" + lower, "prefix"); add("the" + lower, "prefix");
    return out;
  }

  const API_SITES = { "GitHub": "GitHub", "GitLab": "GitLab", "Reddit": "Reddit", "Chess.com": "Chess.com", "Hacker News": "Hacker News", "Bluesky handle candidate": "Bluesky", "DEV Community": "DEV Community", "Lichess": "Lichess", "Codeberg": "Codeberg", "Mastodon.social candidate": "Mastodon.social", "Keybase": "Keybase", "Codewars": "Codewars", "Wikipedia user": "Wikipedia", "Docker Hub public profile": "Docker Hub", "Roblox username lookup": "Roblox", "Speedrun.com runner lookup": "Speedrun.com" };
  const EVIDENCE_SCORE = { api: 3, content_marker: 2, page_verified: 2, redirect: 1, status_only: 1, absence_marker: 1 };
  const EVIDENCE_LABEL = { api: "provider API", content_marker: "page content marker", page_verified: "page fetched and verified", redirect: "redirect rule only", status_only: "HTTP status only", absence_marker: "absence marker only" };
  const CATCH_ALL_TEXT = "site answers positively for any username";
  function key(name) { return window.LatticeSiteCategories ? window.LatticeSiteCategories.siteKey(name) : String(name || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function hostOf(u) { try { const h = new URL(u).hostname.toLowerCase().replace(/^www\./, ""); return /^api\.|^api-/.test(h) ? null : h; } catch (_) { return null; } }
  function profileUrlOf(d) { for (const k of ["url", "profile", "profileUrl", "html_url"]) if (typeof d?.[k] === "string" && /^https:\/\//i.test(d[k])) return d[k]; return null; }

  function mergeSites(input, opts) {
    const sources = Array.isArray(input?.sources) ? input.sources : [];
    const local = input?.local || {};
    const rows = new Map(), hostIndex = new Map();
    const row = (name, url, catRaw) => {
      let k = key(name) || String(name).toLowerCase();
      const host = url ? hostOf(url) : null;
      if (!rows.has(k) && host && hostIndex.has(host)) k = hostIndex.get(host);
      let r = rows.get(k);
      if (!r) { r = { site: name, key: k, url: null, host: null, categoryRaw: [], reports: [] }; rows.set(k, r); }
      if (url && !r.url && /^https:\/\//i.test(url)) { r.url = url; r.host = host; if (host && !hostIndex.has(host)) hostIndex.set(host, k); }
      if (catRaw != null) r.categoryRaw = r.categoryRaw.concat(catRaw);
      return r;
    };
    const report = (r, source, status, evidence, reason) => { if (!r.reports.some((x) => x.source === source)) r.reports.push(reason ? { source, status, evidence, reason } : { source, status, evidence }); };
    // Keyless provider APIs (exact-handle lookups).
    for (const s of sources) {
      const site = API_SITES[s?.name];
      if (!site) continue;
      const status = s.status === "ok" && s.data ? "found" : s.status === "empty" || s.status === "not_found" ? "not_found" : s.status === "not_checked" ? null : "unknown";
      if (!status) continue;
      report(row(site, status === "found" ? profileUrlOf(s.data) : null, null), "API", status, "api");
    }
    // URL-status catalog with page verification.
    const scan = local.catalogScan || {};
    for (const m of Array.isArray(scan.candidateMatches) ? scan.candidateMatches : []) if (m?.site) report(row(m.site, m.url, m.category), "URL catalog", "found", m.evidence ? "page_verified" : "status_only");
    for (const n of Array.isArray(scan.likelyAbsent) ? scan.likelyAbsent : []) if (typeof n === "string") report(row(n), "URL catalog", "not_found", "status_only");
    for (const n of Array.isArray(scan.softNegatives) ? scan.softNegatives : []) if (n?.site) report(row(n.site, n.url), "URL catalog", "not_found", "page_verified");
    // Declarative catalogs.
    const cat = (name, label, defaultEvidence) => {
      const s = sources.find((x) => x?.name === name);
      for (const x of Array.isArray(s?.data?.results) ? s.data.results : []) {
        if (!x || typeof x.name !== "string") continue;
        const status = x.status === "candidate" ? "found" : x.status === "not_found" ? "not_found" : ["blocked", "rate_limited", "inconclusive", "unavailable"].includes(x.status) ? "unknown" : null;
        if (!status) continue;
        // Canary calibration (server/canary.cjs): a site that also answered
        // positively for a random control handle is a catch-all; unknown.
        report(row(x.name, status === "found" ? (x.profileUrl || x.url) : null, x.tags || x.category || null), label, status, x.evidence || defaultEvidence, status === "unknown" && x.reason === "catch_all" ? "catch_all" : null);
      }
    };
    cat("WhatsMyName content checks", "WhatsMyName", "content_marker");
    cat("Maigret catalog checks", "Maigret", "status_only");
    cat("Sherlock catalog checks", "Sherlock", "status_only");
    const tiers = ["low", "medium", "high"];
    const out = [];
    for (const r of rows.values()) {
      const found = r.reports.filter((x) => x.status === "found"), neg = r.reports.filter((x) => x.status === "not_found");
      const status = found.length ? "found" : neg.length ? "not_found" : "unknown";
      let confidence = null, conflict = false, best = null;
      if (found.length) {
        best = found.map((x) => x.evidence).sort((a, b) => (EVIDENCE_SCORE[b] || 0) - (EVIDENCE_SCORE[a] || 0))[0];
        const sc = EVIDENCE_SCORE[best] || 1;
        let t = sc >= 3 || (sc === 2 && found.length >= 2) ? 2 : sc === 2 || found.length >= 2 ? 1 : 0;
        if (neg.length) { conflict = true; t = Math.max(0, t - 1); }
        confidence = tiers[t];
      }
      const c = window.LatticeSiteCategories ? window.LatticeSiteCategories.normalize(r.categoryRaw, r.site) : { id: "other", label: "Other" };
      const catchAll = status === "unknown" && r.reports.some((x) => x.reason === "catch_all");
      out.push({ site: r.site, url: r.url, ...(catchAll ? { catchAll: true, reason: CATCH_ALL_TEXT } : {}), category: c.id, categoryLabel: c.label, status, confidence, agreeingSources: found.length, disagreeingSources: neg.length, conflict, bestEvidence: best, evidenceLabel: best ? EVIDENCE_LABEL[best] || best : null, statusOnly: !!best && (EVIDENCE_SCORE[best] || 0) < 2, sources: r.reports.map((x) => (x.reason ? { source: x.source, status: x.status, evidence: x.evidence, reason: x.reason } : { source: x.source, status: x.status, evidence: x.evidence })) });
    }
    out.sort((a, b) => (b.status === "found") - (a.status === "found") || tiers.indexOf(b.confidence) - tiers.indexOf(a.confidence) || b.agreeingSources - a.agreeingSources || a.site.localeCompare(b.site));
    const found = out.filter((x) => x.status === "found");
    const variantSource = sources.find((x) => x?.name === "WhatsMyName variant checks");
    const variantHits = (Array.isArray(variantSource?.data?.results) ? variantSource.data.results : []).filter((x) => x && x.status === "candidate").slice(0, 200).map((x) => ({ site: x.name, username: x.username, url: x.profileUrl || x.url || null, category: window.LatticeSiteCategories ? window.LatticeSiteCategories.normalize(x.category, x.name).label : "Other" }));
    const groups = {};
    found.forEach((x) => { (groups[x.category] = groups[x.category] || { id: x.category, label: x.categoryLabel, count: 0 }).count++; });
    // Username rarity (shared/username-rarity.js): the handle itself plus the
    // share of checked sites that reported it. Unknown sites are left out.
    const RU = window.LatticeUsernameRarity;
    const rarity = RU && input?.query ? RU.brief(RU.score(input.query, { scan: { found: found.length, checked: found.length + out.filter((x) => x.status === "not_found").length } })) : null;
    return {
      handle: input?.query || null,
      rarity,
      counts: { sites: out.length, found: found.length, high: found.filter((x) => x.confidence === "high").length, medium: found.filter((x) => x.confidence === "medium").length, low: found.filter((x) => x.confidence === "low").length, statusOnly: found.filter((x) => x.statusOnly).length, conflicts: found.filter((x) => x.conflict).length, notFound: out.filter((x) => x.status === "not_found").length, unknown: out.filter((x) => x.status === "unknown").length, catchAll: out.filter((x) => x.catchAll).length, variantHits: variantHits.length },
      groups: Object.values(groups).sort((a, b) => b.count - a.count),
      // Found rows in full; unknown rows capped; not-found rows are counted only
      // (thousands of them would bloat saved history for no display value).
      sites: out.filter((x) => x.status === "found").concat(out.filter((x) => x.status === "unknown").slice(0, opts?.allRows ? Infinity : 300)).concat(opts?.allRows ? out.filter((x) => x.status === "not_found") : []),
      variantHits,
      confidenceKey: { high: "Provider API, or a content/page-verified match that another catalog agrees with", medium: "One content-marker or page-verified match, or two status-only catalogs agreeing", low: "HTTP status or redirect only, or catalogs disagree; verify manually" },
      note: "Rows merge the same site across catalogs; the agreeing-source count is how many independent catalog rules matched. Matching handles do not show the accounts belong to one person. Blocked and unavailable checks are unknown, not negative.",
    };
  }

  function buildGraphLinks(handle, summary) {
    const links = [], A = { type: "alias", value: handle };
    for (const x of summary?.sites || []) {
      if (x.status !== "found" || !x.url || links.length >= 150) continue;
      links.push({ from: A, to: { type: "url", value: x.url, props: { site: x.site, confidence: x.confidence, agreeingSources: x.agreeingSources, category: x.categoryLabel, ...(summary.rarity ? { handleRarity: summary.rarity.short } : {}) } }, label: "profile on " + x.site, kind: x.confidence === "high" ? "provider" : "candidate", source: x.sources.filter((s) => s.status === "found").map((s) => s.source).join(", ") });
    }
    return links;
  }

  function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function safeHref(u) { try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password ? x.href : null; } catch (_) { return null; } }
  // Accounts view: confirmed and likely accounts first, grouped by category;
  // weaker catalog candidates, unknown and not-found sites sit behind counts.
  // One filter searches every group, so every row stays reachable.
  function renderSiteSummary(root, r) {
    if (!root || r?.source !== "username") return;
    const saved = r.data?.local?.siteSummary;
    let sum = saved || mergeSites({ query: r.query, sources: r.data?.sources, local: r.data?.local });
    // Not-found rows are not kept in saved history; rebuild them for display
    // when the run's sources are still here.
    let all = sum.sites || [];
    try { const full = mergeSites({ query: r.query, sources: r.data?.sources, local: r.data?.local }, { allRows: true }); if ((full.sites || []).length >= all.length) all = full.sites; } catch (_) {}
    const sec = h("section", "result-section username-sites ua"); sec.dataset.usernameSites = "true";
    sec.append(h("h3", null, "Accounts"));
    const c = sum.counts || {};
    const rank = { high: 3, medium: 2, low: 1 };
    const strong = all.filter((x) => x.status === "found" && (rank[x.confidence] || 0) >= 2);
    const weak = all.filter((x) => x.status === "found" && (rank[x.confidence] || 0) < 2);
    const unknown = all.filter((x) => x.status === "unknown");
    const notFound = all.filter((x) => x.status === "not_found");
    const notFoundCount = Math.max(Number(c.notFound || 0), notFound.length);
    const counts = h("div", "lr-counts ua-counts");
    [["confirmed or likely", strong.length, "found"], ["low-confidence candidates", weak.length, "low"], ["unknown", Math.max(Number(c.unknown || 0), unknown.length), "unknown"], ["not found", notFoundCount, "not-found"]].forEach(([l, v, k]) => { const s = h("span", "lr-count"); s.dataset.count = k; s.append(h("strong", null, String(v || 0)), document.createTextNode(" " + l)); counts.append(s); });
    sec.append(counts);
    // Username rarity: how much a match on this handle means on its own.
    const RU = window.LatticeUsernameRarity;
    let rar = null;
    // Recomputed from the query (saved history may predate rarity); the scan
    // signal comes from the saved rarity, else the saved counts.
    try { rar = RU ? RU.score(r.query, { scan: sum.rarity ? sum.rarity.scan : sum }) : null; } catch (_) { rar = null; }
    const SX = window.LatticeScoreExplain;
    if (rar) { const rr = h("div", "ua-rarity"); rr.dataset.usernameRarity = rar.id; const chip = RU.element(rar); if (chip) rr.append(chip); const w = SX && SX.element(SX.fromRarity(rar)); if (w) rr.append(w); sec.append(rr); }
    const weakHandle = rar && (rar.id === "common" || rar.id === "moderate") ? (rar.id === "common" ? "common handle, weak on its own" : "fairly common handle") : null;
    // Canary calibration summary: catch-all sites are unknown, not hits.
    const catchAll = Math.max(Number(c.catchAll || 0), all.filter((x) => x.catchAll).length);
    if (catchAll > 0) { const n = h("p", "result-note ua-catch-all", catchAll + " catch-all site" + (catchAll === 1 ? "" : "s") + " set to unknown: " + (catchAll === 1 ? "it" : "each") + " also answered positively for a random control username, so a hit there proves nothing."); n.dataset.catchAll = String(catchAll); sec.append(n); }
    const tools = h("div", "source-tools ua-tools"), search = h("input", "source-search");
    search.type = "search"; search.placeholder = "Filter sites or categories…"; search.setAttribute("aria-label", "Filter account results");
    tools.append(search);
    const body = h("div", "ua-body");
    sec.append(tools, body);
    const note = h("p", "result-note ua-key", "High: a provider API, or a page-verified match another catalog agrees with. Medium: one content or page-verified match, or two status-only catalogs agreeing. Low: HTTP status or redirect only, or catalogs disagree. Matching handles do not show the accounts belong to one person.");
    function rowEl(x) {
      const li = h("li", "ua-row"); li.dataset.site = x.site; if (x.confidence) li.dataset.confidence = x.confidence; li.dataset.status = x.status;
      const href = x.url && safeHref(x.url), name = href ? h("a", "ua-site", x.site) : h("span", "ua-site", x.site);
      if (href) { name.href = href; name.target = "_blank"; name.rel = "noopener noreferrer"; name.title = href; }
      const main = h("div", "ua-main"); main.append(name);
      if (href) main.append(h("small", "ua-url", href.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")));
      li.append(main);
      if (x.status === "found") {
        const agree = (x.sources || []).filter((s) => s.status === "found").map((s) => s.source);
        li.append(h("span", "ua-conf ua-conf-" + (x.confidence || "low"), (x.confidence || "low") + (x.conflict ? " · disputed" : "")));
        li.append(h("small", "ua-why", agree.length + " source" + (agree.length === 1 ? "" : "s") + " (" + agree.join(", ") + ") · " + (x.evidenceLabel || "status only") + (weakHandle ? " · " + weakHandle : "")));
        if (weakHandle) li.dataset.weakHandle = rar.id;
        // Why? breakdown of this row's confidence tier (shared/score-explain.js).
        const w = SX && SX.element(SX.fromAccountRow(x, { rarity: rar }));
        if (w) li.append(w);
        // Public profile fingerprint (Settings > Search > Read public profile details on hits).
        const fpd = window.LatticeFingerprints?.rowDetail?.(r, x.url);
        if (fpd) { li.append(fpd); li.classList.add("ua-row-fp"); }
      } else {
        const why = (x.sources || []).map((s) => s.source + ": " + String(s.status).replace(/_/g, " ") + (s.reason === "catch_all" ? " (" + CATCH_ALL_TEXT + ")" : "")).join(" · ");
        if (x.catchAll) li.dataset.reason = "catch_all";
        li.append(h("small", "ua-why", why || (x.status === "unknown" ? "Check blocked or unavailable" : "Reported not found")));
        if (x.status === "unknown") { const w = SX && SX.element(SX.fromAccountRow(x)); if (w) li.append(w); }
      }
      return li;
    }
    function list(rows, cap) { const ul = h("ul", "ua-list"); rows.slice(0, cap || 400).forEach((x) => ul.append(rowEl(x))); if (rows.length > (cap || 400)) ul.append(h("li", "ua-more", (rows.length - (cap || 400)) + " more — export the result for the full list")); return ul; }
    const openState = {};
    function group(id, title, count, hint, open) {
      const d = h("details", "ua-group"); d.dataset.group = id;
      d.open = openState[id] !== undefined ? openState[id] : open;
      d.addEventListener("toggle", () => { openState[id] = d.open; });
      const s = h("summary"); s.append(h("span", null, title), h("small", "ua-group-count", String(count)));
      d.append(s);
      if (hint) d.append(h("p", "result-note", hint));
      return d;
    }
    // Settings > Search result view: minimum confidence and which groups to
    // list. Hidden rows keep their counts above; hiding never makes them
    // negatives.
    const SP = window.LatticeSearchPrefs;
    let view = null;
    try { view = SP ? SP.load(window.LatticeStore || window.localStorage) : null; } catch (_) { view = null; }
    const shows = (x) => !view || SP.siteVisible(view, x);
    const hiddenBySettings = view ? { found: strong.concat(weak).filter((x) => !shows(x)).length, unknown: Math.max(unknown.length, Number(c.unknown || 0)) > 0 && !shows({ status: "unknown" }), notFound: notFoundCount > 0 && !shows({ status: "not_found" }) } : null;
    if (hiddenBySettings) sec.dataset.resultView = view.resultView + ":" + view.minConfidence;
    const refresh = () => {
      body.replaceChildren();
      const q = search.value.trim().toLowerCase();
      const match = (x) => (!q || x.site.toLowerCase().includes(q) || String(x.categoryLabel || "").toLowerCase().includes(q)) && shows(x);
      const s1 = strong.filter(match), w1 = weak.filter(match), u1 = unknown.filter(match), n1 = notFound.filter(match);
      // Confirmed and likely accounts, grouped by category.
      const primary = h("div", "ua-primary");
      if (s1.length) {
        const by = new Map();
        s1.forEach((x) => { if (!by.has(x.category)) by.set(x.category, { label: x.categoryLabel || "Other", rows: [] }); by.get(x.category).rows.push(x); });
        [...by.entries()].sort((a, b) => b[1].rows.length - a[1].rows.length || a[1].label.localeCompare(b[1].label)).forEach(([id, g]) => {
          const box = h("div", "lr-group ua-cat"); box.dataset.category = id;
          box.append(h("h4", null, g.label + " · " + g.rows.length), list(g.rows));
          primary.append(box);
        });
      } else {
        primary.append(h("p", "ua-empty", q ? "No confirmed or likely account matches this filter." : Number(c.found || 0) ? "No match reached medium confidence. The low-confidence candidates below need checking by hand." : "No source confirmed an account for this handle. Unknown and blocked checks are not negatives."));
      }
      body.append(primary);
      if (w1.length || (!q && weak.filter(shows).length)) { const d = group("low", "Low-confidence candidates", w1.length, "HTTP status, redirect or disputed matches from catalogs. Open each one and verify it yourself; none is treated as an account.", !!q); d.append(list(w1)); body.append(d); }
      if (sum.variantHits?.length && (!q || sum.variantHits.some((x) => x.site.toLowerCase().includes(q)))) {
        const vh = sum.variantHits.filter((x) => !q || x.site.toLowerCase().includes(q));
        const d = group("variants", "Variant handles", vh.length, "Different handles (separators, digits, suffixes) that matched; the weakest signal.", false);
        const ul = h("ul", "ua-list");
        vh.forEach((x) => { const li = h("li", "ua-row"); const href = x.url && safeHref(x.url), t = href ? h("a", "ua-site", x.site) : h("span", "ua-site", x.site); if (href) { t.href = href; t.target = "_blank"; t.rel = "noopener noreferrer"; } const m = h("div", "ua-main"); m.append(t, h("small", "ua-url", x.username)); li.append(m, h("small", "ua-why", "Variant guess · " + x.category)); ul.append(li); });
        d.append(ul); body.append(d);
      }
      if (u1.length || (!q && Number(c.unknown || 0) && !(hiddenBySettings && hiddenBySettings.unknown))) { const d = group("unknown", "Unknown", q ? u1.length : Math.max(u1.length, Number(c.unknown || 0)), "Blocked, rate-limited, unavailable or catch-all checks. Unknown is not a negative.", !!q && u1.length > 0); d.append(u1.length ? list(u1) : h("p", "result-note", "Unknown sites are counted but not listed in this saved result.")); body.append(d); }
      if (n1.length || (!q && notFoundCount && !(hiddenBySettings && hiddenBySettings.notFound))) { const d = group("not-found", "Not found", q ? n1.length : notFoundCount, "Sites that answered with no account for this handle. Markers can be outdated, so a not-found can be wrong.", !!q && n1.length > 0); d.append(n1.length ? list(n1) : h("p", "result-note", "Not-found sites are counted only in saved history; open Catalog details on a fresh run for the list.")); body.append(d); }
      if (hiddenBySettings && (hiddenBySettings.found || hiddenBySettings.unknown || hiddenBySettings.notFound)) {
        const parts = [];
        if (hiddenBySettings.found) parts.push(hiddenBySettings.found + " match" + (hiddenBySettings.found === 1 ? "" : "es") + " below " + view.minConfidence + " confidence");
        if (hiddenBySettings.unknown) parts.push("unknown sites");
        if (hiddenBySettings.notFound) parts.push("not-found sites");
        const hn = h("p", "result-note ua-hidden-note", "Hidden by your result view in Settings > Search: " + parts.join(", ") + ". They are still counted above; hidden is not absent.");
        hn.dataset.hiddenBySettings = "true";
        body.append(hn);
      }
      body.append(note);
    };
    search.oninput = refresh;
    root.append(sec); refresh();
  }

  window.LatticeUsernameIntel = Object.freeze({ generateVariants, mergeSites, buildGraphLinks, renderSiteSummary });
})();

// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.isUsernameDnsLabel = function isUsernameDnsLabel(handle) {
    return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(String(handle || ""));
  };

  __lattice_env.usernameCatalogEligibility = function usernameCatalogEligibility(handle) {
    const catalog = (window.OSINT_SITES && window.OSINT_SITES.username) || [];
    const eligibleEntries = [];
    const unsupportedCatalogSites = [];
    const dnsLabel = __lattice_env.isUsernameDnsLabel(handle);
    for (const entry of catalog) {
      const [name, , template] = entry;
      if (__lattice_env.USERNAME_API_NAMES.has(name)) continue;
      if (/^https:\/\/\{u\}\./i.test(template) && !dnsLabel) {
        unsupportedCatalogSites.push(name);
      } else {
        eligibleEntries.push(entry);
      }
    }
    return {
      catalog,
      eligibleEntries,
      eligibleCatalogSites: eligibleEntries.length,
      unsupportedCatalogSites,
    };
  };


  // Merged one-row-per-site view across the API checks and every catalog,
  // plus graph links (username -> profile URL). Called at the end of the
  // username module and again after the catalog passes.
  __lattice_env.finalizeUsernameIntel = function finalizeUsernameIntel(ctx) {
    const intel = window.LatticeUsernameIntel;
    if (!intel || !ctx || !ctx.local || typeof ctx.local !== "object") return;
    const summary = intel.mergeSites({ query: ctx.query, sources: ctx.sources, local: ctx.local });
    ctx.local.siteSummary = summary;
    ctx.local.graphLinks = intel.buildGraphLinks(ctx.query, summary);
    // Profile fingerprint matches (observed evidence, never identity) survive
    // the rebuild after the deep tier.
    if (ctx.local.profileFingerprints && window.LatticeFingerprints) ctx.local.graphLinks = ctx.local.graphLinks.concat(window.LatticeFingerprints.graphLinks(ctx.local.profileFingerprints));
    const urls = summary.sites.filter((x) => x.status === "found" && x.url && x.confidence !== "low").map((x) => x.url).slice(0, 100);
    ctx.local.entities = { urls };
  };

  __lattice_env.username = async function username(ctx) {
    const q = __lattice_env.requireText(ctx.query).replace(/^@/, "");
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(q))
      throw Error(
        "Username must contain 1–64 letters, digits, underscores, dots, or hyphens.",
      );
    ctx.query = q;
    const variants = ctx.options.usernameVariants && window.LatticeUsernameIntel ? window.LatticeUsernameIntel.generateVariants(q, { max: 6 }) : [];
    const eligibility = __lattice_env.usernameCatalogEligibility(q);
    const { catalog, eligibleEntries, eligibleCatalogSites, unsupportedCatalogSites } = eligibility;
    const apiNames = __lattice_env.USERNAME_API_NAMES;
    if (ctx.options.localOnly) {
      ctx.local = {
        username: q,
        catalogScan: {
          mode: "not_checked",
          sitesInCatalog: catalog.length,
          eligibleCatalogSites,
          sitesChecked: 0,
          candidateMatches: [],
          likelyAbsent: [],
          blockedOrBotProtected: [],
          rateLimited: [],
          errorOrUnreachable: [],
          unsupportedCatalogSites,
          inconclusive: 0,
          inconclusiveSites: [],
          notCheckedSites: ["Public profile APIs", "Status catalog"],
          explanation: "Local-only mode; online username sources were not checked."
        },
        caveat: "No username candidate is confirmed; checks were intentionally not run."
      };
      if (variants.length) ctx.local.usernameVariants = { generated: variants, checked: false, note: "Generated locally; not checked in Local-only mode." };
      ctx.notes.push("Local-only mode prevented all outbound username requests. Manual links, if shown, require separate user review.");
      return;
    }
    const e = encodeURIComponent(q);
    const githubKey = __lattice_env.isLocalPage && ctx.options.useKeyed ? await ctx.key("github") : null;
    const githubOptions = githubKey
      ? { headers: { Authorization: "Bearer " + githubKey } }
      : {};
    await Promise.all([
      __lattice_env.source(
        ctx,
        "GitHub",
        "https://api.github.com/users/" + e,
        githubOptions,
        (d) => ({
          login: d.login,
          name: d.name,
          bio: d.bio,
          company: d.company,
          location: d.location,
          publicRepos: d.public_repos,
          followers: d.followers,
          createdAt: d.created_at,
          url: d.html_url,
        }),
      ),
      __lattice_env.source(
        ctx,
        "GitLab",
        "https://gitlab.com/api/v4/users?username=" + e,
        {},
        (d) =>
          Array.isArray(d)
            ? d
                .filter((x) => x.username?.toLowerCase() === q.toLowerCase())
                .map((x) => ({
                  username: x.username,
                  name: x.name,
                  url: x.web_url,
                }))
            : null,
      ),
      __lattice_env.source(
        ctx,
        "Reddit",
        window.LatticeProviderAdapters.buildReddit(q).url,
        { adapterId: "username.reddit", headers: window.LatticeProviderAdapters.buildReddit(q).headers },
      ),
      __lattice_env.source(
        ctx,
        "Chess.com",
        "https://api.chess.com/pub/player/" + e.toLowerCase(),
        {},
        (d) => ({
          username: d.username,
          name: d.name,
          joined: d.joined,
          url: d.url,
        }),
      ),
      __lattice_env.source(
        ctx,
        "Hacker News",
        "https://hacker-news.firebaseio.com/v0/user/" + e + ".json",
        {},
        (d) => ({
          id: d.id,
          karma: d.karma,
          created: d.created,
          about: String(d.about || "").replace(/<[^>]*>/g, ""),
        }),
      ),
      __lattice_env.source(
        ctx,
        "npm maintainer search",
        "https://registry.npmjs.org/-/v1/search?text=maintainer:" +
          e +
          "&size=10",
        {},
        (d) => ({
          total: d.total,
          packages: (d.objects || []).map((x) => ({
            name: x.package.name,
            url: x.package.links?.npm,
          })),
        }),
      ),
      __lattice_env.source(
        ctx,
        "Bluesky handle candidate",
        "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=" +
          e +
          ".bsky.social",
        {},
        (d) => ({
          did: d.did,
          handle: d.handle,
          displayName: d.displayName,
          description: d.description,
          followers: d.followersCount,
        }),
      ),
      __lattice_env.source(
        ctx,
        "DEV Community",
        "https://dev.to/api/users/by_username?url=" + e,
        {},
        (d) =>
          d.username
            ? {
                username: d.username,
                name: d.name,
                summary: d.summary,
                profile: "https://dev.to/" + encodeURIComponent(d.username),
              }
            : null,
      ),
      __lattice_env.source(ctx, "Lichess", "https://lichess.org/api/user/" + e, {}, (d) =>
        d.username
          ? {
              username: d.username,
              createdAt: d.createdAt
                ? new Date(d.createdAt).toISOString()
                : null,
              profile:
                "https://lichess.org/@/" + encodeURIComponent(d.username),
            }
          : null,
      ),
      __lattice_env.source(
        ctx,
        "Codeberg",
        "https://codeberg.org/api/v1/users/" + e,
        {},
        (d) =>
          d.login
            ? {
                username: d.login,
                name: d.full_name,
                profile: d.html_url,
                description: d.description,
                createdAt: d.created,
              }
            : null,
      ),
      __lattice_env.source(
        ctx,
        "Mastodon.social candidate",
        "https://mastodon.social/api/v1/accounts/lookup?acct=" + e,
        {},
        (d) => ({
          username: d.username,
          displayName: d.display_name,
          url: d.url,
          createdAt: d.created_at,
        }),
      ),
      __lattice_env.source(
        ctx,
        "Keybase",
        "https://keybase.io/_/api/1.0/user/lookup.json?username=" + e,
        {},
        (d) => {
          const t = d.them && d.them[0];
          return t
            ? {
                username: t.username,
                id: t.id,
                profile: "https://keybase.io/" + encodeURIComponent(t.username),
              }
            : null;
        },
      ),
      __lattice_env.source(
        ctx,
        "Codewars",
        "https://www.codewars.com/api/v1/users/" + e,
        {},
        (d) =>
          d.username
            ? {
                username: d.username,
                name: d.name,
                honor: d.honor,
                leaderboardPosition: d.leaderboardPosition,
                skills: (d.skills || []).slice(0, 10),
                profile: "https://www.codewars.com/users/" + e,
              }
            : null,
      ),
      __lattice_env.source(
        ctx,
        "Wikipedia user",
        "https://en.wikipedia.org/w/api.php?action=query&list=users&ususers=" +
          e +
          "&format=json&origin=*",
        {},
        (d) => {
          const u = d.query?.users?.[0];
          return u &&
            !Object.hasOwn(u, "missing") &&
            !Object.hasOwn(u, "invalid")
            ? {
                username: u.name,
                profile:
                  "https://en.wikipedia.org/wiki/User:" +
                  encodeURIComponent(u.name),
                notice:
                  "This is a Wikipedia username, not evidence of identity across services.",
              }
            : null;
        },
      ),
      __lattice_env.source(
        ctx,
        "Stack Overflow display-name candidates",
        "https://api.stackexchange.com/2.3/users?site=stackoverflow&inname=" +
          e +
          "&pagesize=15",
        {},
        (d) => {
          if (!Array.isArray(d.items))
            throw Error("Unexpected Stack Exchange response");
          const a = d.items
            .filter(
              (x) =>
                String(x.display_name || "").toLowerCase() === q.toLowerCase(),
            )
            .map((x) => ({
              displayName: x.display_name,
              reputation: x.reputation,
              profile: x.link,
            }));
          return a.length
            ? {
                candidates: a,
                notice:
                  "Exact display-name candidates; display names need not be unique and do not verify identity.",
              }
            : null;
        },
      ),
      __lattice_env.source(
        ctx,
        "OpenAlex author candidates",
        "https://api.openalex.org/authors?search=" + e + "&per-page=10",
        {},
        (d) => {
          const a = (d.results || [])
            .filter((x) =>
              String(x.display_name || "")
                .toLowerCase()
                .includes(q.toLowerCase()),
            )
            .slice(0, 10)
            .map((x) => ({
              name: x.display_name,
              worksCount: x.works_count,
              citedByCount: x.cited_by_count,
              orcid: x.orcid,
              profile: x.id,
            }));
          return a.length
            ? {
                candidates: a,
                notice:
                  "Name candidates from a public scholarly index; not identity verification.",
              }
            : null;
        },
      ),
      __lattice_env.source(
        ctx,
        "Docker Hub public profile",
        "https://hub.docker.com/v2/users/" + e + "/",
        {},
        (d) =>
          d.username
            ? {
                username: d.username,
                fullName: d.full_name,
                location: d.location,
                company: d.company,
                profile: "https://hub.docker.com/u/" + encodeURIComponent(d.username),
              }
            : null,
      ),
      __lattice_env.source(
        ctx,
        "Roblox username lookup",
        window.LatticeProviderAdapters.buildRoblox([q], true).url,
        { adapterId: "username.roblox", ...window.LatticeProviderAdapters.buildRoblox([q], true) },
      ),
      __lattice_env.source(
        ctx,
        "Speedrun.com runner lookup",
        "https://www.speedrun.com/api/v1/users?lookup=" + e,
        {},
        (d) => {
          const hit = (d.data || []).find((x) => String(x.names?.international || "").toLowerCase() === q.toLowerCase() || String(x.name || "").toLowerCase() === q.toLowerCase());
          return hit
            ? {
                runner: hit.names?.international || hit.name,
                country: hit.location?.country?.code,
                signup: hit.signup,
                profile: hit.weblink,
                note: "Lookup matches runner names and URLs as well as handles; a match is not identity proof.",
              }
            : null;
        },
      ),
    ]);
    await __lattice_env.enrichProfileSources(ctx, {
      "GitHub": [["url"], ["profile"]],
      "GitLab": [["url"], ["profile"], ["*", "url"]],
      "Reddit": [["profileUrl"], ["url"]],
      "CodePen": [["profile"], ["url"]],
      "Medium": [["profile"], ["url"]],
      "Quora": [["profile"], ["url"]],
      "Docker Hub public profile": [["profile"], ["url"]],
      "Codewars": [["profile"], ["url"]],
      "Wikipedia user": [["profile"], ["url"]],
      "Stack Overflow display-name candidates": [["candidates", "*", "profile"]],
      "Roblox username lookup": [["profileUrl"], ["url"]],
      "Speedrun.com runner lookup": [["profile"], ["url"]],
    });
    const findings = [],
      notFound = [],
      blocked = [],
      rateLimited = [],
      inconclusive = [],
      errors = [],
      softNegatives = [],
      parkedPages = [],
      loginWalls = [],
      challengePages = [],
      unsupported = [...unsupportedCatalogSites];
    const eligibleCatalog = eligibleCatalogSites;
    let probeSupported = __lattice_env.isLocalPage && ctx.options.usernameCatalog === true,
      checked = 0, attempted = 0;
    if (!__lattice_env.isLocalPage || !ctx.options.usernameCatalog)
      __lattice_env.omitted(
        ctx,
        "Username catalog URL checks",
        !__lattice_env.isLocalPage
          ? "Not checked in the browser-only edition. Use the manual links to inspect sites individually."
          : "Not checked: the large catalog was disabled for this run. No catalog hosts received the username.",
      );
    if (!ctx.options.usernameCatalog) {
      ctx.local = {
        handle: q,
        catalogScan: {
          mode: "not_checked",
          sitesInCatalog: catalog.length,
          eligibleCatalogSites: eligibleCatalog,
          sitesChecked: 0,
          candidateMatches: [],
          likelyAbsent: [],
          blockedOrBotProtected: [],
          rateLimited: [],
          errorOrUnreachable: [],
          softNegatives: [],
          parkedPages: [],
          loginWalls: [],
          challengePages: [],
          unsupportedCatalogSites: [],
          inconclusive: 0,
          inconclusiveSites: [],
          notCheckedSites: ["Username URL-status catalog"],
          caveat:
            "The large URL-status catalog was not selected. Its templates are not verified account integrations.",
        },
      };
      for (const [n, u] of (window.OSINT_SITES && window.OSINT_SITES.manual) ||
        [])
        __lattice_env.link(ctx, n, u.replace("{u}", e));
      __lattice_env.link(
        ctx,
        "Search exact handle",
        "https://www.google.com/search?q=" + encodeURIComponent('"' + q + '"'),
      );
      ctx.notes.push(
        "The large username URL-status catalog was not checked. API results and manual links remain separate; matching usernames do not establish identity.",
      );
      if (variants.length) ctx.local.usernameVariants = { generated: variants, checked: false, note: "Variant guesses are checked with WhatsMyName content markers only when that catalog runs." };
      __lattice_env.finalizeUsernameIntel(ctx);
      return;
    }
    let idx = 0;
    const workers = Array.from(
      { length: __lattice_env.isLocalPage && ctx.options.usernameCatalog ? 10 : 0 },
      async () => {
      while (idx < eligibleEntries.length) {
        if (ctx.signal?.aborted) break;
        const i = idx++;
        const entry = eligibleEntries[i];
        const [name, cat, tpl, found, nf] = entry;
        if (apiNames.has(name)) {
          continue;
        }
        const url = tpl.replace("{u}", e);
        await __lattice_env.probeSlot(ctx, async () => {
          if (ctx.signal?.aborted) return;
          try {
            let r;
            attempted++;
            let retried = false;
            while (true) {
              try {
                r = await __lattice_env.probeFetch(url, ctx.signal, ctx);
                break;
              } catch (err) {
                if (err.message === "probe_rate_limited" && !retried) {
                  retried = true;
                  await __lattice_env.pause(600);
                  continue;
                }
                throw err;
              }
            }
            checked++;
            const st = r.status;
            if (st === found) {
              // Candidate hit: verify with a bounded page fetch before it is
              // allowed to count. Soft-404/parked/login/challenge pages are
              // separated out instead of inflating the candidate list.
              let host = "";
              try {
                host = new URL(url).hostname.toLowerCase();
              } catch (_) {}
              let page = null;
              try {
                page = await __lattice_env.probePageFetch(url, ctx.signal, ctx);
              } catch (_) {
                page = null;
              }
              let cls = null;
              if (page && typeof page === "object" && page.status === st) {
                let base = null;
                if (host)
                  try {
                    base = await __lattice_env.negativeBaselineFor(host, tpl, ctx);
                  } catch (_) {
                    base = null;
                  }
                cls = __lattice_env.classifyCatalogPage(page, base);
              }
              if (cls?.verdict === "soft_404") {
                softNegatives.push({
                  site: name,
                  url,
                  reasons: cls.reasons,
                  checkedAt: __lattice_env.stamp(),
                });
              } else if (cls?.verdict === "parked") parkedPages.push(name);
              else if (cls?.verdict === "bot_block")
                challengePages.push(name);
              else if (cls?.verdict === "login_wall") loginWalls.push(name);
              else if (cls?.verdict === "inconclusive") inconclusive.push(name);
              else if (cls) {
                // Every candidate in the list carries page evidence and a
                // confidence tier; nothing is merged on a bare status.
                findings.push({
                  site: name,
                  category: cat,
                  url,
                  status: st,
                  confidence:
                    cls.confidence === "probable" ? "probable" : "candidate",
                  evidence: {
                    title: cls.parsed?.title || null,
                    description: cls.parsed?.description || null,
                    canonical: cls.parsed?.canonical || null,
                    excerpt: typeof page.excerpt === "string" ? page.excerpt.slice(0, 500) : null,
                    sha256: page.sha256 || null,
                    finalUrl: page.finalUrl || url,
                    capturedBytes: page.capturedBytes ?? null,
                    fetchedAt: __lattice_env.stamp(),
                    basis: cls.reasons.join("; "),
                  },
                });
              } else {
                // The HEAD status looked like a hit but the bounded GET
                // failed or returned a different status. A status we could
                // not verify is not a candidate; report it as inconclusive.
                inconclusive.push(name);
              }
            } else if (nf > 0 && st === nf) notFound.push(name);
            else if (st === 403 || st === 401) blocked.push(name);
            else if (st === 429) rateLimited.push(name);
            else inconclusive.push(name);
          } catch (err) {
            if (ctx.signal?.aborted) return;
            const msg = String(err.message || err);
            if (msg === "probes_unsupported") {
              probeSupported = false;
              return;
            }
            if (err.code === "CATALOG_HOST_UNSUPPORTED") unsupported.push(name);
            else if (msg === "probe_rate_limited" || /concurrency limit/i.test(msg))
              rateLimited.push(name);
            else if (/cross-origin redirect denied/i.test(msg))
              // The host redirected the profile URL somewhere off-site
              // (for example a geo-redirect); the status tells us nothing,
              // so this stays inconclusive rather than error or absent.
              inconclusive.push(name);
            else errors.push(name);
          } finally {
            if (ctx.log && attempted > 0 && attempted % 20 === 0)
              ctx.log(
                "Site catalog: " +
                  attempted +
                  " of " +
                  eligibleCatalog +
                  " started · " +
                  findings.length +
                  " candidate matches so far",
                "i",
              );
          }
        });
      }
      },
    );
    await Promise.all(workers);
    findings.sort((a, b) => a.site.localeCompare(b.site));
    ctx.local = {
      handle: q,
      catalogScan: probeSupported
        ? {
            mode: "HTTP status probe via the local server; candidate hits are verified with a bounded page fetch, soft-404 fingerprinting and page-metadata parsing",
            sitesInCatalog: catalog.length,
            eligibleCatalogSites: eligibleCatalog,
            sitesChecked: checked,
            sitesAttempted: attempted,
            pageFetchAttempts: ctx.probePageRequests || 0,
            notAttempted: Math.max(0, eligibleCatalog - attempted),
            candidateMatches: findings,
            likelyAbsent: notFound,
            blockedOrBotProtected: blocked,
            rateLimited,
            errorOrUnreachable: errors,
            softNegatives,
            parkedPages,
            loginWalls,
            challengePages,
            unsupportedCatalogSites: unsupported,
            inconclusive: inconclusive.length,
            inconclusiveSites: inconclusive,
            caveat:
              "An expected HTTP status alone is an unverified profile URL candidate. Candidate hits show a confidence tier and page evidence; pages matching the host's own not-found fingerprint are reported as soft 404s, parked, login-walled and challenge pages are separated out, and hits whose page could not be fetched back for verification stay inconclusive rather than becoming candidates. A candidate is not identity verification, not proof of activity, and not proof that accounts on different sites belong to the same person.",
          }
        : null,
    };
    for (const [n, u] of (window.OSINT_SITES && window.OSINT_SITES.manual) ||
      [])
      __lattice_env.link(ctx, n, u.replace("{u}", e));
    __lattice_env.link(
      ctx,
      "Search exact handle",
      "https://www.google.com/search?q=" + encodeURIComponent('"' + q + '"'),
    );
    if (variants.length) ctx.local.usernameVariants = { generated: variants, checked: false, note: "Variant guesses are checked with WhatsMyName content markers only when that catalog runs." };
    __lattice_env.finalizeUsernameIntel(ctx);
    ctx.notes.push(
      "Matching usernames across platforms do not establish that the accounts belong to the same person. OpenAlex results are name candidates, not identity matches. Manual links have not been checked. Catalog results depend on third-party sites not blocking automated requests and change without notice.",
    );
  };
    return function initializeSection() {

  __lattice_env.USERNAME_API_NAMES = window.LatticeProviderAdapters.usernameApiNames();
    };
  });
})(window.__LatticeFrontend);
