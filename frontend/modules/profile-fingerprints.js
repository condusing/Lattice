// Lattice profile fingerprints (frontend half). The local server reads the
// public profile of each hit once (server/profile-fingerprint.cjs) and
// returns display names, bio snippets, declared links, avatar hashes with a
// re-encoded thumbnail, and pairwise matches. This file asks for them after
// a lookup, keeps them in result.data.local.profileFingerprints, turns
// matches into "observed" graph edges from "profile fingerprint" (never into
// identity) and renders the Fingerprint details and the Matches list.
(function () {
  "use strict";
  const SOURCE = "profile fingerprint";
  // Backlinks (server/profile-backlinks.cjs) are their own source and family
  // ("Self-asserted profile links"), never folded into the fingerprint edge.
  const BACKLINK_SOURCE = "profile backlink";
  const BACKLINK_TYPES = { mutual_backlink: "Mutual backlink", claimed_link: "Claims link" };
  const RANK = { high: 3, medium: 2, low: 1 };
  const RANK_S = { strong: 3, medium: 2, weak: 1 };
  const STRENGTH_TEXT = { strong: "strong", medium: "medium", weak: "weak" };
  const REASON_TEXT = { timeout: "timed out", time_budget: "time budget used up", host_not_allowed: "page host not readable here", not_html: "not a web page", unreadable: "unreadable answer", error: "request failed", cancelled: "cancelled" };

  // Hits worth reading: found rows with a profile URL, strongest first.
  function hitsFromSummary(summary, cap) {
    const rows = (summary && Array.isArray(summary.sites) ? summary.sites : []).filter((x) => x && x.status === "found" && typeof x.url === "string" && /^https:\/\//i.test(x.url) && !x.catchAll);
    rows.sort((a, b) => (RANK[b.confidence] || 0) - (RANK[a.confidence] || 0) || (b.agreeingSources || 0) - (a.agreeingSources || 0));
    return rows.slice(0, cap || 40).map((x) => ({ site: x.site, url: x.url, confidence: x.confidence || null, agreeingSources: x.agreeingSources || 0, status: "found" }));
  }

  // Graph links: one edge per matching pair, labelled with its reasons. A
  // pair that involves an unverified catalog candidate stays a candidate edge.
  function graphLinks(fp) {
    const out = [];
    if (!fp || !Array.isArray(fp.matches) || !Array.isArray(fp.profiles)) return out;
    const byId = new Map(fp.profiles.map((p) => [p.id, p]));
    const node = (p) => (p && p.url ? { type: "url", value: p.url, props: { site: p.site } } : p && p.email ? { type: "email", value: p.email } : null);
    for (const m of fp.matches.slice(0, 100)) {
      const pa = byId.get(m.a), pb = byId.get(m.b), a = node(pa), b = node(pb);
      if (!a || !b) continue;
      const cand = !!(pa?.candidate || pb?.candidate);
      const sigs = Array.isArray(m.signals) ? m.signals : [];
      // Backlink edge: "Mutual backlink" (self-asserted) or "Claims link"
      // drawn from the profile that declares it.
      const bl = sigs.find((s) => BACKLINK_TYPES[s.type]);
      if (bl) {
        const fromA = bl.type !== "claimed_link" || bl.from !== m.b;
        out.push({ from: fromA ? a : b, to: fromA ? b : a, label: BACKLINK_TYPES[bl.type], kind: cand ? "candidate" : "observed", source: BACKLINK_SOURCE, relation: bl.relation, strength: bl.strength });
      }
      // Fingerprint edge from the signals still counted (a shared link the
      // backlink already counts is not counted twice).
      const fpSigs = sigs.filter((s) => !BACKLINK_TYPES[s.type] && !s.subsumed);
      if (fpSigs.length) out.push({ from: a, to: b, label: "fingerprint: " + fpSigs.map((s) => s.label).join(", "), kind: cand ? "candidate" : "observed", source: SOURCE, strength: fpStrength(fpSigs) });
    }
    // Claims to found hits that were not read as profiles (the way back is
    // unknown): drawn from the declaring profile to the hit's own URL node.
    for (const c of (Array.isArray(fp.hitClaims) ? fp.hitClaims : []).slice(0, 40)) {
      const p = c ? byId.get(c.from) : null, a = node(p), href = safeHref(c && c.url);
      if (!a || !href || href === a.value) continue;
      out.push({ from: a, to: { type: "url", value: c.url, props: { site: String(c.site || "").slice(0, 80) } }, label: "Claims link", kind: p.candidate ? "candidate" : "observed", source: BACKLINK_SOURCE, relation: "claims", strength: "medium" });
    }
    // Candidate leads: declared links to sites the lookup did not find.
    for (const l of (Array.isArray(fp.leads) ? fp.leads : []).slice(0, 20)) {
      const href = safeHref(l && l.url);
      const p = l && Array.isArray(l.from) ? byId.get(l.from[0]) : null, a = node(p);
      if (!href || !a) continue;
      out.push({ from: a, to: { type: "url", value: href, props: { lead: true } }, label: "declares link (lead)", kind: "candidate", source: BACKLINK_SOURCE, relation: "claims" });
    }
    return out;
  }

  // Strength of the fingerprint signals alone (the backlink is its own edge).
  function fpStrength(sigs) {
    // Same corroboration rules as the server (server/profile-backlinks.cjs
    // strengthOf): weak signals reach medium only when two kinds agree.
    sigs = sigs.filter((s) => s && !s.context);
    if (!sigs.length) return "weak";
    const kinds = (list) => new Set(list.map((s, i) => s.type || "#" + i)).size;
    if (sigs.some((s) => s.strength === "strong")) return "strong";
    const med = kinds(sigs.filter((s) => s.strength === "medium"));
    if (med >= 2) return "strong";
    if (med === 1) return "medium";
    return kinds(sigs) >= 2 ? "medium" : "weak";
  }
  // Lead text: host as the URL parser gives it (punycode, so a look-alike
  // Unicode host cannot pose as a familiar one), path and query.
  function leadText(u) { try { const x = new URL(u); return (x.host.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search); } catch (_) { return String(u || ""); } }
  function webUrl(u) { try { const x = new URL(u); return (x.protocol === "https:" || x.protocol === "http:") && !x.username && !x.password ? x : null; } catch (_) { return null; } }
  function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function safeHref(u) { try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password ? x.href : null; } catch (_) { return null; } }
  // Only thumbnails the local server re-encoded (PNG data URIs) are shown;
  // nothing is loaded from the profile site.
  function thumbEl(p, cls) {
    const t = p && p.avatar && p.avatar.status === "hashed" && typeof p.avatar.thumb === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.avatar.thumb) ? p.avatar.thumb : null;
    if (!t) { const s = h("span", (cls || "fp-thumb") + " fp-thumb-none"); s.setAttribute("aria-hidden", "true"); return s; }
    const img = h("img", cls || "fp-thumb"); img.src = t; img.alt = ""; img.width = 32; img.height = 32; img.decoding = "async"; img.setAttribute("referrerpolicy", "no-referrer");
    return img;
  }
  const fpOf = (r) => { const fp = r && r.data && r.data.local && r.data.local.profileFingerprints; return fp && typeof fp === "object" && Array.isArray(fp.profiles) ? fp : null; };
  const snippet = (s, n) => { s = String(s || "").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
  function avatarText(a) {
    if (!a) return "no avatar on the profile";
    if (a.status === "hashed") return "avatar hashed";
    if (a.status === "default") return a.reason === "shared_by_unrelated_searches" ? "default avatar (shared by unrelated searches), ignored" : a.reason === "blank_image" ? "blank avatar, ignored" : "default avatar, ignored";
    if (a.status === "none") return "no Gravatar for this address";
    return "avatar not readable (unknown)";
  }

  // Per-account Fingerprint detail for the Accounts list.
  function rowDetail(r, url, conflictRun) {
    const fp = fpOf(r);
    if (!fp || !url) return null;
    const p = fp.profiles.find((x) => x.url === url);
    if (!p) return null;
    const box = h("div", "ua-fp"); box.dataset.fingerprint = p.status;
    if (p.status !== "read") { box.append(h("small", "fp-meta", "Fingerprint: profile not read (" + (REASON_TEXT[p.reason] || String(p.reason || "unknown").replace(/_/g, " ")) + "). Unknown, not negative.")); return box; }
    box.append(thumbEl(p));
    const text = h("div", "fp-text");
    const line = h("div", "fp-line");
    line.append(h("span", "fp-label", "Fingerprint"));
    if (p.displayName) { const n = h("span", "fp-name", snippet(p.displayName, 60)); if (p.nameIsHandle) n.title = "Display name repeats the searched handle; not used for matching"; line.append(n); }
    text.append(line);
    if (p.bio) text.append(h("small", "fp-bio", snippet(p.bio, 140)));
    const meta = [avatarText(p.avatar)];
    if (p.links && p.links.length) meta.push(p.links.length + " declared link" + (p.links.length === 1 ? "" : "s"));
    if (p.via && p.via.length) meta.push("via " + p.via.join(", "));
    text.append(h("small", "fp-meta", meta.join(" · ")));
    // Fields the profile itself declares (never inferred).
    const d = p.declared && typeof p.declared === "object" ? p.declared : null;
    const dl = d ? [["Location (self-reported)", d.location], ["Languages", Array.isArray(d.languages) ? d.languages.join(", ") : null], ["Pronouns", d.pronouns], ["Gender (stated)", d.gender]].filter((x) => typeof x[1] === "string" && x[1]) : [];
    if (dl.length) text.append(h("small", "fp-meta fp-declared", dl.map((x) => x[0] + ": " + snippet(x[1], 60)).join(" · ")));
    // Contradiction flags (shared/contradictions.js) touching this profile.
    const CX = window.LatticeContradictions;
    const cr = conflictRun || r;
    if (CX && cr && cr.data) { const cb = CX.element(CX.forRef(CX.forRun(cr), "profile:" + p.id)); if (cb) { text.append(cb); box.dataset.conflict = "true"; } }
    box.append(text);
    return box;
  }

  // "Profile fingerprints" section: summary, Matches list and, when there is
  // no Accounts list to carry them (email, Deep Dive), the profiles read.
  function render(root, r, opts) {
    const fp = fpOf(r);
    if (!root || !fp) return;
    const sec = h("section", "result-section fp-section"); sec.dataset.fingerprints = "true";
    sec.append(h("h3", null, "Profile fingerprints"));
    const c = fp.counts || {};
    const counts = h("div", "lr-counts ua-counts fp-counts");
    [["profile read", "profiles read", c.read], ["avatar compared", "avatars compared", c.avatars], ["default avatar ignored", "default avatars ignored", c.defaultAvatars], ["unknown", "unknown", c.unknown], ["match", "matches", c.matches], ["mutual backlink", "mutual backlinks", c.mutualBacklinks], ["candidate lead", "candidate leads", c.leads]].filter((x, i) => i < 5 || Number(x[2]) > 0).forEach(([one, many, v]) => { const n = Number(v) || 0; const s = h("span", "lr-count"); s.append(h("strong", null, String(n)), document.createTextNode(" " + (n === 1 ? one : many))); counts.append(s); });
    sec.append(counts);
    const notes = [];
    if (fp.capped > 0) notes.push(fp.capped + " lower-confidence hit" + (fp.capped === 1 ? " was" : "s were") + " not read (cap of " + ((fp.limits && fp.limits.maxProfiles) || 40) + " per lookup).");
    if (fp.timedOut) notes.push("The time budget ran out; profiles not read are unknown.");
    if (notes.length) sec.append(h("p", "result-note fp-cap", notes.join(" ")));
    const byId = new Map(fp.profiles.map((p) => [p.id, p]));
    const label = (p) => (p ? (p.kind === "email" ? "Gravatar · " + (p.email || "") : p.site) : "?");
    const mh = h("h4", "fp-subhead", "Matches"); sec.append(mh);
    let crun = null; try { crun = window.LatticeContradictions ? window.LatticeContradictions.forRun(r) : null; } catch (_) { crun = null; }
    if (fp.matches && fp.matches.length) {
      const ul = h("ul", "fp-matches");
      for (const m of fp.matches) {
        const a = byId.get(m.a), b = byId.get(m.b);
        const li = h("li", "fp-match"); li.dataset.strength = m.strength;
        const pair = h("div", "fp-pair");
        const side = (p) => { const s = h("span", "fp-side"); s.append(thumbEl(p, "fp-thumb fp-thumb-sm")); const href = p && p.url && safeHref(p.url); const t = href ? h("a", "fp-site", label(p)) : h("span", "fp-site", label(p)); if (href) { t.href = href; t.target = "_blank"; t.rel = "noopener noreferrer"; t.title = href; } s.append(t); return s; };
        pair.append(side(a), h("span", "fp-and", "and"), side(b));
        li.append(pair, h("span", "ua-conf fp-strength fp-strength-" + m.strength, STRENGTH_TEXT[m.strength] || m.strength));
        const why = h("div", "fp-reasons");
        for (const s of m.signals) {
          const text = BACKLINK_TYPES[s.type] ? BACKLINK_TYPES[s.type] + (s.type === "claimed_link" ? " · " + label(byId.get(s.from)) + " → " + label(byId.get(s.to)) : "") : s.label + (s.type === "avatar" ? " (" + s.distance + "/64 bits)" : s.type === "shared_link" && s.links && s.links[0] ? " · " + s.links[0].replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") + (s.context ? " (shared site, context only)" : "") : s.type === "display_name" ? " · " + snippet(s.detail, 60) : "");
          const chip = h("span", "fp-reason" + (BACKLINK_TYPES[s.type] ? " fp-backlink fp-backlink-" + (s.type === "mutual_backlink" ? "mutual" : "claims") : "") + (s.subsumed ? " fp-reason-subsumed" : ""), text);
          chip.dataset.signal = s.type;
          if (s.subsumed) chip.title = "Counted once, in the backlink: the same owner declared these links";
          else if (BACKLINK_TYPES[s.type]) chip.title = s.detail || "";
          why.append(chip);
        }
        li.append(why);
        const bl = m.signals.find((s) => BACKLINK_TYPES[s.type]);
        if (bl) li.append(h("small", "fp-backlink-note", bl.detail + (bl.alias ? " (" + bl.alias + ")" : "")));
        // Why? breakdown of the match strength (shared/score-explain.js).
        // Contradiction flags on this pair: a Conflict badge with the values
        // side by side, and a caution in Why? (the strength is unchanged).
        const CX = window.LatticeContradictions, mc = CX ? CX.forMatch(crun, m) : [];
        if (mc.length) { const cb = CX.element(mc); if (cb) { li.append(cb); li.dataset.conflict = "true"; } }
        const SX = window.LatticeScoreExplain, w = SX && SX.element(SX.fromFingerprintMatch(m, { labelOf: (id) => label(byId.get(id)), conflicts: mc }));
        if (w) li.append(w);
        ul.append(li);
      }
      sec.append(ul);
    } else {
      sec.append(h("p", "ua-empty fp-empty", c.read >= 2 ? "No fingerprint matches between the profiles read. No match does not mean the accounts are unrelated." : "Fewer than two profiles could be read, so there was nothing to compare."));
    }
    // https leads are links; plain-http leads are shown as text, never opened.
    const leads = (Array.isArray(fp.leads) ? fp.leads : []).filter((l) => l && webUrl(l.url));
    if (leads.length) {
      sec.append(h("h4", "fp-subhead", "Candidate leads"));
      const ul = h("ul", "fp-leads"); ul.dataset.leads = String(leads.length);
      for (const l of leads.slice(0, 20)) {
        const li = h("li", "fp-lead"); li.dataset.leadKind = l.kind === "account" ? "account" : "website";
        const href = safeHref(l.url), text = snippet(leadText(l.url), 70);
        const a = href ? h("a", "fp-lead-url", text) : h("span", "fp-lead-url fp-lead-text", text);
        if (href) { a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = href; }
        else { a.title = "Plain http link, shown as text and not opened: " + webUrl(l.url).href; li.dataset.leadPlain = "http"; }
        li.append(a, h("span", "ua-conf fp-lead-chip", "candidate"));
        const by = (l.from || []).map((id) => label(byId.get(id))).filter((x) => x && x !== "?");
        li.append(h("small", "fp-meta", (l.kind === "account" ? "Account link" + (l.handle ? " (@" + snippet(l.handle, 40) + ")" : "") : "Website link") + (by.length ? " declared on " + by.join(", ") : "") + ". Not checked: a lead to look at, not a found account." + (href ? "" : " Plain http link, shown as text.")));
        ul.append(li);
      }
      sec.append(ul);
    }
    if (opts && opts.listProfiles) {
      const read = fp.profiles.filter((p) => p.status === "read");
      if (read.length) {
        sec.append(h("h4", "fp-subhead", "Profiles read"));
        const ul = h("ul", "ua-list fp-profiles");
        for (const p of read.slice(0, 60)) {
          const li = h("li", "ua-row fp-profile-row");
          const main = h("div", "ua-main"); const href = p.url && safeHref(p.url);
          const t = href ? h("a", "ua-site", label(p)) : h("span", "ua-site", label(p)); if (href) { t.href = href; t.target = "_blank"; t.rel = "noopener noreferrer"; }
          main.append(t); li.append(main);
          const d = rowDetail(r, p.url) || detailForEmail(p, r);
          if (d) li.append(d);
          ul.append(li);
        }
        sec.append(ul);
      }
    }
    sec.append(h("p", "result-note fp-note", "Read from public profile pages or documented public APIs without signing in. Same avatar: perceptual hash within " + ((fp.limits && fp.limits.avatarHamming) || 6) + " of 64 bits; default and blank avatars are ignored. Display names that only repeat the searched handle are not compared. Mutual backlink: both profiles link to each other (self-asserted by the account owner(s)); claims link: one profile links to the other. A shared link is a third-party link both declare, and counts once when the pair also has a backlink. A match is evidence to review, never proof that the accounts belong to one person."));
    root.append(sec);
  }
  function detailForEmail(p, r) {
    if (!p || p.kind !== "email") return null;
    const fake = { data: { local: { profileFingerprints: { profiles: [{ ...p, url: "email:" + p.email }] } } } };
    return rowDetail(fake, "email:" + p.email, r);
  }

  window.LatticeFingerprints = Object.freeze({ SOURCE, BACKLINK_SOURCE, hitsFromSummary, graphLinks, rowDetail, render });
})();

// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  // Reads public profile details for `input.hits` (and Gravatar for
  // `input.emails`) through the local server. Off when Settings > Search >
  // "Read public profile details on hits" is off, in Local-only mode, in
  // browser mode (no local server) and when there is nothing to read.
  // Never throws: a failure leaves no fingerprint data, which is unknown.
  __lattice_env.profileFingerprints = async function profileFingerprints(ctx, input) {
    const o = (ctx && ctx.options) || {};
    if (o.readProfiles === false || o.localOnly || !__lattice_env.isLocalPage || ctx.signal?.aborted) return null;
    const hits = Array.isArray(input?.hits) ? input.hits.slice(0, 200) : [];
    const emails = Array.isArray(input?.emails) ? input.emails.slice(0, 3) : [];
    if (!hits.length && !emails.length) return null;
    ctx.log?.("Reading public profile details for " + Math.min(hits.length, 40) + (hits.length ? " hit" + (hits.length === 1 ? "" : "s") : "") + (emails.length ? (hits.length ? " and " : "") + "Gravatar" : "") + "…");
    try {
      const r = await fetch("/profile-fingerprints", { method: "POST", credentials: "same-origin", signal: ctx.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hits, emails, usernames: (input.usernames || []).slice(0, 8), timeoutMs: Number(o.usernameTimeoutMs) > 0 ? Math.max(2000, Math.min(10000, Number(o.usernameTimeoutMs))) : 5000 }) });
      if (!r.ok) return null;
      const fp = await r.json();
      if (!fp || !Array.isArray(fp.profiles)) return null;
      if (ctx.local && typeof ctx.local === "object") {
        ctx.local.profileFingerprints = fp;
        const links = window.LatticeFingerprints ? window.LatticeFingerprints.graphLinks(fp) : [];
        if (links.length && input.graph !== false) ctx.local.graphLinks = (Array.isArray(ctx.local.graphLinks) ? ctx.local.graphLinks.filter((l) => l && l.source !== "profile fingerprint") : []).concat(links);
      }
      // Archive snapshots (shared/wayback.js): profile pages that now answer
      // 404/410 get the Internet Archive's closest capture (unknown on failure).
      try {
        const WB = window.LatticeWayback, gone = WB ? WB.goneLinks({ data: { local: { profileFingerprints: fp } } }) : [];
        if (gone.length && ctx.local && typeof ctx.local === "object" && !ctx.signal?.aborted) {
          ctx.log?.("Looking up archived copies of " + gone.length + " gone link" + (gone.length === 1 ? "" : "s") + "…");
          ctx.local.waybackSnapshots = await WB.lookup(gone, (u, init) => __lattice_env.transport(u, {}, init && init.signal), { signal: ctx.signal, now: __lattice_env.stamp ? __lattice_env.stamp() : null });
        }
      } catch (_) {}
      ctx.log?.("Profile fingerprints: " + (fp.counts?.read || 0) + " read, " + (fp.counts?.matches || 0) + " match" + ((fp.counts?.matches || 0) === 1 ? "" : "es") + ".");
      return fp;
    } catch (_) { return null; }
  };
    return function initializeSection() {
    };
  });
})(window.__LatticeFrontend);
