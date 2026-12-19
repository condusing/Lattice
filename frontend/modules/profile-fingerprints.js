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
  const RANK = { high: 3, medium: 2, low: 1 };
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
      const a = node(byId.get(m.a)), b = node(byId.get(m.b));
      if (!a || !b) continue;
      const cand = !!(byId.get(m.a)?.candidate || byId.get(m.b)?.candidate);
      out.push({ from: a, to: b, label: "fingerprint: " + m.signals.map((s) => s.label).join(", "), kind: cand ? "candidate" : "observed", source: SOURCE, strength: m.strength });
    }
    return out;
  }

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
  function rowDetail(r, url) {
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
    [["profile read", "profiles read", c.read], ["avatar compared", "avatars compared", c.avatars], ["default avatar ignored", "default avatars ignored", c.defaultAvatars], ["unknown", "unknown", c.unknown], ["match", "matches", c.matches]].forEach(([one, many, v]) => { const n = Number(v) || 0; const s = h("span", "lr-count"); s.append(h("strong", null, String(n)), document.createTextNode(" " + (n === 1 ? one : many))); counts.append(s); });
    sec.append(counts);
    const notes = [];
    if (fp.capped > 0) notes.push(fp.capped + " lower-confidence hit" + (fp.capped === 1 ? " was" : "s were") + " not read (cap of " + ((fp.limits && fp.limits.maxProfiles) || 40) + " per lookup).");
    if (fp.timedOut) notes.push("The time budget ran out; profiles not read are unknown.");
    if (notes.length) sec.append(h("p", "result-note fp-cap", notes.join(" ")));
    const byId = new Map(fp.profiles.map((p) => [p.id, p]));
    const label = (p) => (p ? (p.kind === "email" ? "Gravatar · " + (p.email || "") : p.site) : "?");
    const mh = h("h4", "fp-subhead", "Matches"); sec.append(mh);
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
        for (const s of m.signals) { const chip = h("span", "fp-reason", s.label + (s.type === "avatar" ? " (" + s.distance + "/64 bits)" : s.type === "shared_link" && s.links && s.links[0] ? " · " + s.links[0].replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : s.type === "display_name" ? " · " + snippet(s.detail, 60) : "")); chip.dataset.signal = s.type; why.append(chip); }
        li.append(why);
        ul.append(li);
      }
      sec.append(ul);
    } else {
      sec.append(h("p", "ua-empty fp-empty", c.read >= 2 ? "No fingerprint matches between the profiles read. No match does not mean the accounts are unrelated." : "Fewer than two profiles could be read, so there was nothing to compare."));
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
          const d = rowDetail({ data: { local: { profileFingerprints: fp } } }, p.url) || detailForEmail(p);
          if (d) li.append(d);
          ul.append(li);
        }
        sec.append(ul);
      }
    }
    sec.append(h("p", "result-note fp-note", "Read from public profile pages or documented public APIs without signing in. Same avatar: perceptual hash within " + ((fp.limits && fp.limits.avatarHamming) || 6) + " of 64 bits; default and blank avatars are ignored. Display names that only repeat the searched handle are not compared. A match is evidence to review, never proof that the accounts belong to one person."));
    root.append(sec);
  }
  function detailForEmail(p) {
    if (!p || p.kind !== "email") return null;
    const fake = { data: { local: { profileFingerprints: { profiles: [{ ...p, url: "email:" + p.email }] } } } };
    return rowDetail(fake, "email:" + p.email);
  }

  window.LatticeFingerprints = Object.freeze({ SOURCE, hitsFromSummary, graphLinks, rowDetail, render });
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
      ctx.log?.("Profile fingerprints: " + (fp.counts?.read || 0) + " read, " + (fp.counts?.matches || 0) + " match" + ((fp.counts?.matches || 0) === 1 ? "" : "es") + ".");
      return fp;
    } catch (_) { return null; }
  };
    return function initializeSection() {
    };
  });
})(window.__LatticeFrontend);
