// Lattice email intelligence helpers. Pure functions (no network, no
// shared engine state) so the engine, the result view and offline tests can
// all use them. Breach handling is metadata only: names, dates and data
// classes. Credential contents are never read, kept or shown.
(function () {
  "use strict";
  const CONSUMER = {
    "gmail.com": "Gmail", "googlemail.com": "Gmail",
    "outlook.com": "Outlook.com", "hotmail.com": "Outlook.com", "live.com": "Outlook.com", "msn.com": "Outlook.com", "hotmail.co.uk": "Outlook.com", "outlook.fr": "Outlook.com", "live.co.uk": "Outlook.com",
    "yahoo.com": "Yahoo Mail", "ymail.com": "Yahoo Mail", "rocketmail.com": "Yahoo Mail", "yahoo.co.uk": "Yahoo Mail", "yahoo.fr": "Yahoo Mail",
    "icloud.com": "iCloud Mail", "me.com": "iCloud Mail", "mac.com": "iCloud Mail",
    "proton.me": "Proton Mail", "protonmail.com": "Proton Mail", "protonmail.ch": "Proton Mail", "pm.me": "Proton Mail",
    "aol.com": "AOL Mail", "gmx.com": "GMX", "gmx.de": "GMX", "gmx.net": "GMX", "web.de": "WEB.DE", "mail.ru": "Mail.ru", "yandex.ru": "Yandex Mail", "yandex.com": "Yandex Mail",
    "zoho.com": "Zoho Mail", "fastmail.com": "Fastmail", "tutanota.com": "Tuta", "tuta.io": "Tuta", "hey.com": "HEY",
  };
  // MX host suffix -> hosted mail service. Order matters: most specific first.
  const MX_RULES = [
    [/(^|\.)aspmx\.l\.google\.com$|(^|\.)googlemail\.com$|(^|\.)google\.com$|(^|\.)smtp\.google\.com$/, "google", "Google Workspace"],
    [/(^|\.)olc\.protection\.outlook\.com$/, "outlook", "Outlook.com"],
    [/(^|\.)mail\.protection\.outlook\.com$|(^|\.)protection\.outlook\.com$|(^|\.)outlook\.com$/, "microsoft", "Microsoft 365 (Exchange Online)"],
    [/(^|\.)protonmail\.ch$|(^|\.)proton\.me$/, "proton", "Proton Mail"],
    [/(^|\.)messagingengine\.com$/, "fastmail", "Fastmail"],
    [/(^|\.)zoho\.(com|eu|in)$|(^|\.)zohomail\.com$/, "zoho", "Zoho Mail"],
    [/(^|\.)yahoodns\.net$/, "yahoo", "Yahoo Mail"],
    [/(^|\.)icloud\.com$|(^|\.)mail\.me\.com$/, "icloud", "iCloud Mail"],
    [/(^|\.)mimecast\.com$/, "mimecast", "Mimecast (security gateway)"],
    [/(^|\.)pphosted\.com$|(^|\.)ppe-hosted\.com$/, "proofpoint", "Proofpoint (security gateway)"],
    [/(^|\.)barracudanetworks\.com$/, "barracuda", "Barracuda (security gateway)"],
    [/(^|\.)iphmx\.com$/, "cisco", "Cisco Secure Email (security gateway)"],
    [/(^|\.)mx\.cloudflare\.net$/, "cloudflare", "Cloudflare Email Routing (forwarding)"],
    [/(^|\.)improvmx\.com$/, "improvmx", "ImprovMX (forwarding)"],
    [/(^|\.)awsapps\.com$|(^|\.)amazonaws\.com$/, "aws", "Amazon WorkMail / SES"],
    [/(^|\.)secureserver\.net$/, "godaddy", "GoDaddy mail"],
    [/(^|\.)privateemail\.com$/, "namecheap", "Namecheap Private Email"],
    [/(^|\.)yandex\.(net|ru)$/, "yandex", "Yandex Mail"],
    [/(^|\.)mail\.ru$/, "mailru", "Mail.ru"],
    [/(^|\.)gmx\.net$|(^|\.)web\.de$|(^|\.)ionos\.(com|de)$|(^|\.)kundenserver\.de$/, "ionos", "IONOS / GMX / WEB.DE"],
    [/(^|\.)ovh\.net$/, "ovh", "OVHcloud mail"],
    [/(^|\.)tutanota\.de$/, "tuta", "Tuta"],
  ];
  const SPF_RULES = [
    [/^_spf\.google\.com$/, "google", "Google Workspace"],
    [/^spf\.protection\.outlook\.com$/, "microsoft", "Microsoft 365 (Exchange Online)"],
    [/^_spf\.protonmail\.ch$/, "proton", "Proton Mail"],
    [/^spf\.messagingengine\.com$/, "fastmail", "Fastmail"],
    [/zoho\.(com|eu)$/, "zoho", "Zoho Mail"],
  ];
  // Senders that only indicate a bulk/transactional mail service.
  const SPF_SENDERS = [[/sendgrid\.net$/, "SendGrid"], [/mailgun\.org$/, "Mailgun"], [/amazonses\.com$/, "Amazon SES"], [/mcsv\.net$|mailchimp/, "Mailchimp"], [/servers\.mcsv\.net$/, "Mailchimp"], [/spf\.mandrillapp\.com$/, "Mandrill"], [/salesforce\.com$/, "Salesforce"], [/zendesk\.com$/, "Zendesk"], [/hubspotemail\.net$|hubspot/, "HubSpot"], [/sparkpostmail\.com$/, "SparkPost"], [/postmarkapp\.com$|mtasv\.net$/, "Postmark"]];

  function normalizeAddress(input) {
    const address = String(input || "").trim();
    const at = address.lastIndexOf("@");
    if (at < 1) return null;
    const local = address.slice(0, at), domain = address.slice(at + 1).toLowerCase();
    const lower = local.toLowerCase();
    const plusAt = lower.indexOf("+");
    const plusTag = plusAt > 0 ? lower.slice(plusAt + 1) : null;
    let base = plusAt > 0 ? lower.slice(0, plusAt) : lower;
    const rules = [];
    let canonicalDomain = domain;
    const gmail = domain === "gmail.com" || domain === "googlemail.com";
    if (plusTag !== null) rules.push("plus-address tag “+" + plusTag + "” removed (most providers deliver it to the base mailbox)");
    if (gmail) {
      if (base.includes(".")) rules.push("dots removed (Gmail ignores dots in the local part)");
      base = base.replace(/\./g, "");
      if (domain === "googlemail.com") { canonicalDomain = "gmail.com"; rules.push("googlemail.com treated as gmail.com"); }
    }
    const canonical = base + "@" + canonicalDomain;
    const entered = lower + "@" + domain;
    return {
      entered,
      local,
      domain,
      plusTag,
      canonical,
      changed: canonical !== entered,
      rules,
      consumerProvider: CONSUMER[domain] || null,
      note: canonical !== entered
        ? "Canonical form is a delivery equivalence, not proof that both forms were used to register anywhere. Checks below ran against the address as entered."
        : "The entered address is already in canonical form.",
    };
  }

  function parseSpf(records) {
    const txt = (records || []).map((r) => String(r && typeof r === "object" ? r.data : r || "").replace(/^"|"$/g, "").replace(/"\s*"/g, "")).filter((t) => /^v=spf1\b/i.test(t.trim()));
    if (!txt.length) return { present: false, records: 0 };
    const t = txt[0].trim();
    const terms = t.split(/\s+/).slice(1);
    const includes = terms.filter((x) => /^[+~?-]?include:/i.test(x)).map((x) => x.replace(/^[+~?-]?include:/i, "").toLowerCase()).slice(0, 20);
    const all = terms.find((x) => /^[+~?-]?all$/i.test(x)) || null;
    const allPolicy = !all ? "none" : all[0] === "-" ? "fail (strict)" : all[0] === "~" ? "softfail" : all[0] === "?" ? "neutral" : "pass (permissive)";
    return { present: true, records: txt.length, multipleRecords: txt.length > 1, includes, allQualifier: all, allPolicy, lookupTerms: terms.filter((x) => /^[+~?-]?(include|a|mx|ptr|exists|redirect)[:=]?/i.test(x)).length };
  }

  function parseDmarc(records) {
    const txt = (records || []).map((r) => String(r && typeof r === "object" ? r.data : r || "").replace(/^"|"$/g, "").replace(/"\s*"/g, "")).filter((t) => /^v=DMARC1\b/i.test(t.trim()));
    if (!txt.length) return { present: false };
    const tags = {};
    for (const part of txt[0].split(";")) { const m = part.trim().match(/^([a-z]+)\s*=\s*(.*)$/i); if (m) tags[m[1].toLowerCase()] = m[2].trim(); }
    const domainsOf = (v) => String(v || "").split(",").map((x) => (x.trim().match(/@([^!\s]+)/) || [])[1]).filter(Boolean).map((x) => x.toLowerCase()).slice(0, 5);
    return { present: true, policy: tags.p || null, subdomainPolicy: tags.sp || null, pct: tags.pct ? Number(tags.pct) : 100, aggregateReportDomains: domainsOf(tags.rua), forensicReports: Boolean(tags.ruf), alignment: { dkim: tags.adkim || "r", spf: tags.aspf || "r" } };
  }

  function detectMailProvider(domain, mxHosts, spf) {
    const evidence = [];
    let id = null, label = null;
    for (const host of mxHosts || []) {
      const hit = MX_RULES.find(([re]) => re.test(String(host).toLowerCase()));
      if (hit) { if (!id) { id = hit[1]; label = hit[2]; } evidence.push("MX " + host + " → " + hit[2]); }
    }
    const gateway = /security gateway|forwarding/.test(label || "");
    for (const inc of spf?.includes || []) {
      const hit = SPF_RULES.find(([re]) => re.test(inc));
      if (hit) { evidence.push("SPF include " + inc + " → " + hit[2]); if (!id || gateway) { id = hit[1]; label = hit[2] + (gateway ? " (behind " + label + ")" : ""); } }
    }
    const senders = [...new Set((spf?.includes || []).flatMap((inc) => SPF_SENDERS.filter(([re]) => re.test(inc)).map(([, n]) => n)))];
    const consumer = CONSUMER[String(domain || "").toLowerCase()] || null;
    let kind = "unknown";
    if (consumer) { kind = "consumer"; label = consumer; if (!id) id = consumer.toLowerCase().replace(/[^a-z]/g, ""); }
    else if (id) kind = "organization";
    else if ((mxHosts || []).length) kind = "self-hosted or unrecognized";
    return {
      id, kind,
      label: consumer ? consumer + " (consumer mailbox)" : id ? label + (kind === "organization" ? " (organization-hosted domain)" : "") : (mxHosts || []).length ? "Unrecognized mail host" : "Unknown",
      evidence: evidence.slice(0, 8),
      bulkSenders: senders,
      note: "Derived from public MX and SPF records; it describes the domain's mail service, not who controls this mailbox.",
    };
  }

  const BREACH_SOURCES = ["XposedOrNot email exposure check", "Have I Been Pwned breach search", "IntelBase.is email intelligence", "LeakCheck public breach index"];
  // Metadata only. Field names are an allowlist; nothing else from the
  // provider payloads is copied.
  function summarizeBreaches(sources) {
    const byName = new Map(), providers = [];
    for (const s of sources || []) {
      if (!s || !BREACH_SOURCES.includes(s.name) || s.crossModule) continue;
      const recs = Array.isArray(s.data?.records) ? s.data.records : [];
      providers.push({ provider: s.name, status: s.status || "unknown", records: recs.length, exposureStatus: s.data?.exposureStatus || (s.status === "ok" ? "empty" : "unknown") });
      for (const r of recs.slice(0, 200)) {
        const name = typeof r?.breachName === "string" ? r.breachName.trim().slice(0, 120) : "";
        if (!name) continue;
        const k = name.toLowerCase();
        const row = byName.get(k) || { name, date: null, addedDate: null, dataClasses: [], providers: [] };
        if (!row.date && typeof r.breachDate === "string") row.date = r.breachDate.slice(0, 32);
        if (!row.addedDate && typeof r.addedDate === "string") row.addedDate = r.addedDate.slice(0, 32);
        for (const c of Array.isArray(r.exposedDataCategories) ? r.exposedDataCategories : []) if (typeof c === "string" && !row.dataClasses.includes(c) && row.dataClasses.length < 30) row.dataClasses.push(c.slice(0, 80));
        const p = String(r.provider || s.name).slice(0, 60);
        if (!row.providers.includes(p)) row.providers.push(p);
        byName.set(k, row);
      }
    }
    const breaches = [...byName.values()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || a.name.localeCompare(b.name));
    const classCounts = {};
    breaches.forEach((b) => b.dataClasses.forEach((c) => { classCounts[c] = (classCounts[c] || 0) + 1; }));
    const checked = providers.filter((p) => p.status === "ok" || p.status === "empty");
    return {
      breachCount: breaches.length,
      breaches: breaches.slice(0, 100),
      dataClassCounts: classCounts,
      providers,
      status: breaches.length ? "exposed" : checked.length ? "none_reported" : "unknown",
      note: "Exposure metadata only (breach name, date, data categories). Lattice never requests or displays passwords, hashes, session cookies or stealer-log contents. None reported is not proof of absence.",
    };
  }

  const HOLEHE_NAMES = { github: "GitHub", lastfm: "Last.fm", mail_ru: "Mail.ru", office365: "Office 365", wordpress: "WordPress", soundcloud: "SoundCloud", codepen: "CodePen", devrant: "devRant", ebay: "eBay", xnxx: "XNXX", xvideos: "XVideos", redtube: "RedTube", pornhub: "Pornhub", vsco: "VSCO", vrbo: "Vrbo", amocrm: "amoCRM", nocrm: "noCRM", hubspot: "HubSpot", lastpass: "LastPass", buymeacoffee: "Buy Me a Coffee", teamtreehouse: "Treehouse", rocketreach: "RocketReach", aboutme: "about.me", dominosfr: "Domino's (FR)", seoclerks: "SEOClerks", caringbridge: "CaringBridge", sevencups: "7 Cups", protonmail: "Proton Mail", bitmoji: "Bitmoji", myspace: "Myspace", anydo: "Any.do", cracked_to: "Cracked.to", mybb: "MyBB", koditv: "Kodi forum", nextpvr: "NextPVR", voxmedia: "Vox Media", eventbrite: "Eventbrite" };
  function displayName(platform) {
    const p = String(platform || "");
    return HOLEHE_NAMES[p] || p.split(/[_-]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }
  function categoryOf(raw, name) {
    const c = window.LatticeSiteCategories;
    return c ? c.normalize(raw, name) : { id: "other", label: "Other" };
  }
  function siteKey(name) { return window.LatticeSiteCategories ? window.LatticeSiteCategories.siteKey(name) : String(name || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  const RANK = { high: 3, medium: 2, low: 1 };
  const UNKNOWN_REASON = { rate_limited: "Rate-limited", blocked: "Blocked or errored", status_only: "Status-only module (not interpretable)", excluded: "Excluded (unreliable module)", ambiguous: "Ambiguous response", timeout: "Timed out", failed: "Check failed", not_checked: "Not checked" };
  function holeheReason(x) {
    if (x.reason && UNKNOWN_REASON[x.reason]) return x.reason;
    const m = String(x.method || "");
    if (x.attempted === false) return "not_checked";
    if (/status-only/i.test(m)) return "status_only";
    if (/excluded/i.test(m)) return "excluded";
    if (/rate-limit/i.test(m)) return "rate_limited";
    if (/blocked/i.test(m)) return "blocked";
    if (/timed out/i.test(m)) return "timeout";
    return "failed";
  }

  // One row per site across Holehe, Digital Footprint, IntelBase, Gravatar and
  // GitHub. A site is "registered" when at least one source reports a signup
  // indicator; unavailable checks are unknown, never negative.
  function buildRegistrations(sources, email) {
    const rows = new Map();
    const get = (name, extra) => {
      const k = siteKey(name) || String(name).toLowerCase();
      let row = rows.get(k);
      if (!row) { row = { site: name, key: k, domain: null, url: null, categoryRaw: null, state: "unknown", confidence: null, evidence: [], reasons: [] }; rows.set(k, row); }
      if (extra?.domain && !row.domain) row.domain = extra.domain;
      if (extra?.url && !row.url) row.url = extra.url;
      if (extra?.category && !row.categoryRaw) row.categoryRaw = extra.category;
      return row;
    };
    const add = (row, ev) => {
      const first = row.evidence.length === 0;
      row.evidence.push(ev);
      if (ev.state === "not_checked" && first) row.state = "not_checked";
      else if (ev.state === "unknown" && row.state === "not_checked") row.state = "unknown";
      if (ev.state === "reported") { row.state = "reported"; if (!row.confidence || RANK[ev.confidence] > RANK[row.confidence]) row.confidence = ev.confidence; }
      else if (ev.state === "negative" && row.state !== "reported") row.state = "negative";
      else if (ev.state === "unknown" && ev.reason && !row.reasons.includes(ev.reason)) row.reasons.push(ev.reason);
      else if (ev.state === "not_checked" && row.state === "unknown" && !row.reasons.includes("not_checked")) row.reasons.push("not_checked");
    };
    const find = (pred) => (sources || []).find((s) => s && !s.crossModule && pred(String(s.name || "")));
    const holehe = find((n) => n === "Holehe email checks");
    const holeheRows = Array.isArray(holehe?.data?.results) ? holehe.data.results : [];
    for (const x of holeheRows) {
      if (!x || typeof x.platform !== "string") continue;
      const row = get(displayName(x.platform), { domain: x.domain || null, category: x.category || null });
      const state = x.state === "reported" ? "reported" : x.state === "negative" ? "negative" : x.attempted === false ? "not_checked" : "unknown";
      add(row, { source: "Holehe", state, confidence: state === "reported" ? "high" : null, method: state === "reported" || state === "negative" ? "Content marker in the provider's signup/recovery response (Holehe module " + x.platform + ")" : (x.method || "Unknown"), reason: state === "unknown" ? holeheReason(x) : state === "not_checked" ? "not_checked" : null, attempted: x.attempted !== false });
    }
    const footprint = find((n) => n.toLowerCase().includes("digital footprint"));
    if (footprint?.status === "ok" && Array.isArray(footprint.data?.results))
      for (const item of footprint.data.results) {
        if (!item || typeof item.platform !== "string") continue;
        const state = item.registered === true ? "reported" : item.registered === false ? "negative" : "unknown";
        add(get(item.platform, { category: item.category || null }), { source: "Digital Footprint", state, confidence: state === "reported" ? "medium" : null, method: item.method ? "Provider report: " + item.method : "Provider report", reason: state === "unknown" ? "failed" : null, attempted: true });
      }
    const intel = find((n) => n.toLowerCase().includes("intelbase"));
    if (intel?.status === "ok" && Array.isArray(intel.data?.registeredServices))
      intel.data.registeredServices.filter((x) => typeof x === "string" && x.trim()).forEach((platform) =>
        add(get(platform.trim()), { source: "IntelBase.is", state: "reported", confidence: "medium", method: "Provider-reported registered service", attempted: true }));
    const grav = find((n) => n === "Gravatar public profile");
    if (grav && grav.status === "ok" && grav.data && (grav.data.profile || grav.data.displayName))
      add(get("Gravatar", { domain: "gravatar.com", url: typeof grav.data.profile === "string" && /^https:\/\//i.test(grav.data.profile) ? grav.data.profile : null, category: "social" }), { source: "Gravatar API", state: "reported", confidence: "high", method: "Public profile returned for the address hash", attempted: true });
    else if (grav && grav.status === "ok") add(get("Gravatar", { domain: "gravatar.com", category: "social" }), { source: "Gravatar API", state: "unknown", reason: "ambiguous", method: "No public profile (hidden profiles are possible)", attempted: true });
    // Public directories that list an address only after its owner
    // published it: a verified OpenPGP key, a key on the Ubuntu keyserver, a
    // public ORCID researcher record. A 404 or empty answer is a negative for
    // that directory only; errors stay unknown.
    for (const [name, site, domain, category, confidence, method] of [
      ["keys.openpgp.org verified key", "keys.openpgp.org", "keys.openpgp.org", "security", "high", "Directory lists a key for this address; the address was verified by its owner"],
      ["Ubuntu keyserver OpenPGP key", "Ubuntu keyserver", "keyserver.ubuntu.com", "security", "medium", "Keyserver lists a key whose user ID carries this address; keyserver user IDs are not verified"],
      ["ORCID public researcher record", "ORCID", "orcid.org", "education", "high", "Public ORCID record lists this address"],
    ]) {
      const s = find((n) => n === name);
      if (!s || s.status === "pending") continue;
      const hit = s.status === "ok" && s.data && Number(s.data.matches || 0) > 0;
      const state = hit ? "reported" : s.status === "empty" || s.status === "not_found" ? "negative" : s.status === "not_checked" ? "not_checked" : "unknown";
      add(get(site, { domain, url: hit && typeof s.data.url === "string" && /^https:\/\//i.test(s.data.url) ? s.data.url : null, category }), { source: name, state, confidence: hit ? confidence : null, method: hit ? method : state === "negative" ? "Directory returned no entry for this address" : "Check could not be interpreted", reason: state === "unknown" ? "failed" : undefined, attempted: state !== "not_checked" });
    }
    const ghSearch = find((n) => n === "GitHub public email search");
    const ghUsers = ghSearch?.status === "ok" && Array.isArray(ghSearch.data?.users) ? ghSearch.data.users : [];
    if (ghUsers.length) {
      const first = ghUsers.find((u) => typeof u?.profile === "string" && /^https:\/\/github\.com\//i.test(u.profile));
      add(get("GitHub", { domain: "github.com", url: first?.profile || null, category: "dev" }), { source: "GitHub search", state: "reported", confidence: "low", method: "Public-email search candidate" + (ghUsers.length > 1 ? " (" + ghUsers.length + " accounts)" : "") + "; not exact-verified", attempted: true });
    }
    const out = [...rows.values()].map((row) => {
      const cat = categoryOf(row.categoryRaw, row.site);
      return { site: row.site, domain: row.domain, url: row.url || (row.domain ? "https://" + row.domain + "/" : null), category: cat.id, categoryLabel: cat.label, state: row.state, confidence: row.state === "reported" ? row.confidence : null, agreeingSources: row.evidence.filter((e) => e.state === "reported").length, sources: [...new Set(row.evidence.map((e) => e.source))], method: (row.evidence.find((e) => e.state === row.state) || row.evidence[0] || {}).method || null, unknownReasons: row.state === "unknown" ? row.reasons : [], attempted: row.evidence.some((e) => e.attempted) };
    }).sort((a, b) => a.site.localeCompare(b.site));
    const registered = out.filter((x) => x.state === "reported");
    const groups = {};
    for (const x of registered) (groups[x.category] = groups[x.category] || { id: x.category, label: x.categoryLabel, sites: [] }).sites.push(x.site);
    const unknownByReason = {};
    out.filter((x) => x.state === "unknown").forEach((x) => { const r = x.unknownReasons[0] || "failed"; unknownByReason[r] = (unknownByReason[r] || 0) + 1; });
    const holeheState = !holehe ? "not_run" : holehe.status === "ok" ? "ok" : holehe.status === "pending" ? "pending" : holehe.status || "unavailable";
    return {
      email: email || null,
      counts: {
        checked: out.filter((x) => x.attempted).length,
        registered: registered.length,
        notRegistered: out.filter((x) => x.state === "negative").length,
        unknown: out.filter((x) => x.state === "unknown").length,
        notChecked: out.filter((x) => x.state === "not_checked").length,
        highConfidence: registered.filter((x) => x.confidence === "high").length,
      },
      groups: Object.values(groups).sort((a, b) => b.sites.length - a.sites.length || a.label.localeCompare(b.label)),
      unknownByReason,
      sites: out,
      holehe: { state: holeheState, message: holehe?.message || null, code: holehe?.code || null, setup: holehe?.setup || null, catalogCount: holehe?.data?.catalogCount ?? null },
      confidenceKey: { high: "Content marker in the provider's own response (or a profile API hit)", medium: "Reported by a third-party provider", low: "Search or status signal only; verify manually" },
      note: "A signup indicator is a lead, not proof that the person you are researching controls the account. Unknown means the check could not be interpreted, not that the address is unregistered.",
    };
  }

  // Typed links for the entity graph (email -> site accounts, breaches, the
  // mail domain and its hosting service). Shape: {from,to,label,kind,source}.
  function buildGraphLinks(email, parts) {
    const links = [], E = { type: "email", value: email };
    const push = (to, label, kind, source, props) => { if (to && to.value && links.length < 220) links.push({ from: E, to: { ...to, props: props || undefined }, label, kind, source }); };
    const domain = String(email || "").split("@")[1];
    if (domain) push({ type: "domain", value: domain }, "mail domain", "observed", "address syntax");
    if (parts.canonical && parts.canonical !== String(email).toLowerCase()) push({ type: "email", value: parts.canonical }, "canonical form", "observed", "local normalization");
    if (domain && parts.provider?.id && parts.provider.kind === "organization") links.push({ from: { type: "domain", value: domain }, to: { type: "organization", value: parts.provider.label.replace(/ \(.*$/, "") }, label: "mail hosted by", kind: "observed", source: "MX/SPF records" });
    for (const s of parts.registrations?.sites || []) if (s.state === "reported") push(s.domain ? { type: "domain", value: s.domain } : { type: "organization", value: s.site }, "registered on " + s.site, s.confidence === "high" ? "provider" : "candidate", s.sources.join(", "), { confidence: s.confidence, category: s.categoryLabel, site: s.site });
    for (const b of parts.breaches?.breaches || []) push({ type: "breach", value: b.name }, "exposed in", "provider", b.providers.join(", "), { breachDate: b.date, dataCategories: b.dataClasses.join(", ") });
    for (const u of (parts.profileUrls || []).slice(0, 20)) push({ type: "url", value: u }, "public profile", "provider", /gravatar/i.test(u) ? "Gravatar" : "GitHub");
    for (const hd of [...new Set(parts.handles || [])].slice(0, 20)) push({ type: "alias", value: hd }, "GitHub account (public metadata)", "candidate", "GitHub");
    return links;
  }

  function entitiesFrom(email, parts) {
    const ents = { emails: [], domains: [], urls: [], handles: [] };
    const add = (k, v) => { if (v && !ents[k].includes(v) && ents[k].length < 80) ents[k].push(v); };
    if (parts.canonical && parts.canonical !== String(email).toLowerCase()) add("emails", parts.canonical);
    const domain = String(email || "").split("@")[1];
    if (domain) add("domains", domain.toLowerCase());
    for (const s of parts.registrations?.sites || []) if (s.state === "reported") { if (s.domain) add("domains", s.domain); if (s.url && !/^https:\/\/[^/]+\/$/.test(s.url)) add("urls", s.url); }
    for (const u of parts.profileUrls || []) add("urls", u);
    for (const h of parts.handles || []) add("handles", h);
    return ents;
  }

  /* ---------- Result view (called by the workbench renderer) ---------- */
  function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function safeHref(u) { try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password ? x.href : null; } catch (_) { return null; } }
  function chip(label, value, key) { const c = h("span", "lr-count", null); c.dataset.count = key; c.append(h("strong", null, String(value)), document.createTextNode(" " + label)); return c; }

  function renderRegisteredOn(root, r) {
    if (!root || r?.source !== "email") return;
    const sources = r.data?.sources || [];
    const reg = r.data?.local?.registeredOn || buildRegistrations(sources, r.query);
    const sec = h("section", "result-section registered-on");
    sec.dataset.registeredOn = "true";
    sec.append(h("h3", null, "Registered on"));
    const c = reg.counts || {};
    const counts = h("div", "lr-counts");
    counts.append(chip("checked", c.checked || 0, "checked"), chip("registered", c.registered || 0, "registered"), chip("not registered", c.notRegistered || 0, "not-registered"), chip("unknown", c.unknown || 0, "unknown"));
    if (c.notChecked) counts.append(chip("not checked", c.notChecked, "not-checked"));
    sec.append(counts);
    const hh = reg.holehe || {};
    if (hh.state !== "ok") {
      const p = h("p", "result-note lr-holehe-status");
      p.dataset.holeheState = hh.state || "not_run";
      p.textContent = hh.state === "not_run"
        ? "Holehe did not run for this lookup (it needs the local server)."
        : "Holehe: " + (hh.message || "unavailable; no negative conclusion can be drawn.");
      sec.append(p);
      if (hh.setup) sec.append(h("p", "result-note lr-holehe-setup", hh.setup));
    }
    const registered = (reg.sites || []).filter((x) => x.state === "reported");
    const search = h("input", "source-search"); search.type = "search"; search.placeholder = "Filter sites…"; search.setAttribute("aria-label", "Filter registered sites");
    const confSel = h("select", "lr-confidence-filter"); confSel.setAttribute("aria-label", "Minimum confidence");
    [["all", "Any confidence"], ["medium", "Medium or high"], ["high", "High only"]].forEach(([v, l]) => { const o = h("option", null, l); o.value = v; confSel.append(o); });
    const tools = h("div", "source-tools"); tools.append(search, confSel);
    const list = h("div", "lr-groups");
    const refresh = () => {
      list.replaceChildren();
      const q = search.value.trim().toLowerCase(), min = confSel.value === "high" ? 3 : confSel.value === "medium" ? 2 : 0;
      const shown = registered.filter((x) => (x.site.toLowerCase().includes(q) || String(x.domain || "").includes(q) || x.categoryLabel.toLowerCase().includes(q)) && (RANK[x.confidence] || 0) >= min);
      const byCat = new Map();
      shown.forEach((x) => { if (!byCat.has(x.category)) byCat.set(x.category, { label: x.categoryLabel, rows: [] }); byCat.get(x.category).rows.push(x); });
      [...byCat.entries()].sort((a, b) => b[1].rows.length - a[1].rows.length || a[1].label.localeCompare(b[1].label)).forEach(([id, g]) => {
        const box = h("div", "lr-group"); box.dataset.category = id;
        box.append(h("h4", null, g.label + " · " + g.rows.length));
        const grid = h("ul", "ua-list");
        g.rows.forEach((x) => {
          const card = h("li", "ua-row"); card.dataset.confidence = x.confidence || "low"; card.dataset.site = x.site;
          const href = x.url && safeHref(x.url);
          const title = href ? h("a", "ua-site", x.site) : h("span", "ua-site", x.site);
          if (href) { title.href = href; title.target = "_blank"; title.rel = "noopener noreferrer"; }
          const main = h("div", "ua-main"); main.append(title); if (x.domain) main.append(h("small", "ua-url", x.domain));
          card.append(main, h("span", "ua-conf ua-conf-" + (x.confidence || "low"), (x.confidence || "low") + " confidence"), h("small", "ua-why", ["Method: " + (x.method || "unknown"), "Sources: " + x.sources.join(", ") + (x.agreeingSources > 1 ? " (" + x.agreeingSources + " agree)" : "")].join(" · ")));
          grid.append(card);
        });
        box.append(grid); list.append(box);
      });
      if (!shown.length) list.append(h("p", null, registered.length ? "No registered site matches this filter." : "No signup indicator was returned. This is not proof the address is unregistered: unknown and unchecked sites stay unknown."));
    };
    search.oninput = refresh; confSel.onchange = refresh;
    sec.append(tools, list);
    const neg = (reg.sites || []).filter((x) => x.state === "negative"), unk = (reg.sites || []).filter((x) => x.state === "unknown" || x.state === "not_checked");
    if (neg.length) { const d = h("details", "detail-box"); d.append(h("summary", null, "Reported not registered (" + neg.length + ")"), h("p", null, neg.map((x) => x.site).join(", "))); sec.append(d); }
    if (unk.length) {
      const d = h("details", "detail-box"); d.append(h("summary", null, "Unknown or not checked (" + unk.length + ")"));
      const by = {};
      unk.forEach((x) => { const k = x.state === "not_checked" ? "not_checked" : x.unknownReasons[0] || "failed"; (by[k] = by[k] || []).push(x.site); });
      Object.entries(by).forEach(([k, v]) => d.append(h("p", null, (UNKNOWN_REASON[k] || k) + " (" + v.length + "): " + v.join(", "))));
      sec.append(d);
    }
    sec.append(h("p", "result-note ua-key", "Confidence — high: " + reg.confidenceKey?.high + "; medium: " + reg.confidenceKey?.medium + "; low: " + reg.confidenceKey?.low + ". " + (reg.note || "")));
    root.append(sec);
    refresh();
    renderEmailContext(root, r, { breachesOnly: true });
  }

  // With breachesOnly (the shared result layout), the address and mail rows
  // are already in the key facts; only a reported breach list is added.
  function renderEmailContext(root, r, opts) {
    const l = r.data?.local || {};
    if (opts?.breachesOnly) {
      const b = l.breachExposure;
      if (!b || !Array.isArray(b.breaches) || !b.breaches.length) return;
      const sec = h("section", "result-section email-context"); sec.dataset.emailContext = "true";
      sec.append(h("h3", null, "Breach exposure · " + b.breachCount + " breach" + (b.breachCount === 1 ? "" : "es") + " reported"));
      const wrap = h("div", "rv-table-wrap"), t = h("table", "lr-breach-table"), head = h("tr");
      ["Breach", "Date", "Data categories", "Reported by"].forEach((x) => head.append(h("th", null, x)));
      t.append(head);
      b.breaches.slice(0, 60).forEach((x) => { const tr = h("tr"); [x.name, x.date || "—", (x.dataClasses || []).join(", ") || "—", (x.providers || []).join(", ")].forEach((v) => tr.append(h("td", null, v))); t.append(tr); });
      wrap.append(t); sec.append(wrap, h("p", "result-note", b.note));
      root.append(sec);
      return;
    }
    if (!l.addressNormalization && !l.mailProvider && !l.mailPolicy && !l.breachExposure) return;
    const sec = h("section", "result-section email-context"); sec.dataset.emailContext = "true";
    sec.append(h("h3", null, "Address, domain & exposure context"));
    const dl = h("dl", "lr-facts");
    const fact = (k, v) => { if (v == null || v === "") return; dl.append(h("dt", null, k), h("dd", null, String(v))); };
    const n = l.addressNormalization;
    if (n) { fact("Canonical address", n.canonical + (n.changed ? " (" + n.rules.join("; ") + ")" : "")); }
    const p = l.mailProvider;
    if (p) fact("Mail service", p.label + (p.evidence?.length ? " — " + p.evidence.slice(0, 3).join("; ") : ""));
    if (p?.bulkSenders?.length) fact("Authorized bulk senders", p.bulkSenders.join(", "));
    const m = l.mailPolicy;
    if (m) {
      fact("SPF", m.spf?.present ? "present, all=" + m.spf.allPolicy + (m.spf.includes.length ? "; includes " + m.spf.includes.slice(0, 6).join(", ") : "") + (m.spf.multipleRecords ? "; multiple SPF records (invalid)" : "") : m.status === "not_checked" ? "not checked" : "none found");
      fact("DMARC", m.dmarc?.present ? "p=" + (m.dmarc.policy || "none") + (m.dmarc.pct !== 100 ? ", pct=" + m.dmarc.pct : "") + (m.dmarc.aggregateReportDomains.length ? "; reports to " + m.dmarc.aggregateReportDomains.join(", ") : "") : m.status === "not_checked" ? "not checked" : "none found");
      if (m.spoofable != null) fact("Spoofing protection", m.spoofable ? "weak (no enforcing DMARC policy)" : "enforcing DMARC policy");
    }
    sec.append(dl);
    const b = l.breachExposure;
    if (b) {
      const box = h("div", "lr-breaches"); box.dataset.breachStatus = b.status;
      box.append(h("h4", null, "Breach exposure · " + (b.status === "exposed" ? b.breachCount + " breach" + (b.breachCount === 1 ? "" : "es") + " reported" : b.status === "none_reported" ? "none reported" : b.providers.length ? "unknown — no provider answered; no conclusion" : "not checked")));
      if (b.breaches.length) {
        const t = h("table", "lr-breach-table"), head = h("tr");
        ["Breach", "Date", "Data categories", "Reported by"].forEach((x) => head.append(h("th", null, x)));
        t.append(head);
        b.breaches.slice(0, 60).forEach((x) => { const tr = h("tr"); [x.name, x.date || "—", x.dataClasses.join(", ") || "—", x.providers.join(", ")].forEach((v) => tr.append(h("td", null, v))); t.append(tr); });
        box.append(t);
      }
      box.append(h("p", "result-note", b.note));
      sec.append(box);
    }
    root.append(sec);
  }

  window.LatticeEmailIntel = Object.freeze({ normalizeAddress, parseSpf, parseDmarc, detectMailProvider, summarizeBreaches, buildRegistrations, buildGraphLinks, entitiesFrom, displayName, renderRegisteredOn, renderEmailContext });
})();

// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  __lattice_env.gravatarCheck = async function gravatarCheck(ctx, email) {
    if (!globalThis.crypto?.subtle) {
      __lattice_env.omitted(
        ctx,
        "Gravatar public profile",
        "Not checked: browser SHA-256 unavailable.",
      );
      return null;
    }
    try {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(email.trim().toLowerCase()),
      );
      const hash = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      return await __lattice_env.source(
        ctx,
        "Gravatar public profile",
        "https://api.gravatar.com/v3/profiles/" + hash,
        {},
        (d) =>
          d.display_name || d.profile_url
            ? {
                displayName: d.display_name,
                profile: d.profile_url,
                location: d.location,
                description: d.description,
                notice:
                  "A public profile is a lead; a 404 does not exclude secondary addresses or hidden profiles.",
              }
            : null,
      );
    } catch (_) {
      __lattice_env.omitted(
        ctx,
        "Gravatar public profile",
        "Not checked: browser hashing was unavailable.",
      );
      return null;
    }
  };

  // OpenPGP HKP machine-readable index ("pub:" and "uid:" lines). Only keys
  // with a user ID carrying exactly this address count; fingerprints,
  // creation dates and user-ID names are public directory metadata.
  __lattice_env.parseHkpIndex = function parseHkpIndex(text, email, url) {
    const want = String(email || "").toLowerCase();
    const keys = [];
    let cur = null;
    for (const line of String(text || "").split(/\r?\n/).slice(0, 4000)) {
      const f = line.split(":");
      if (f[0] === "pub") { cur = { fingerprint: /^[0-9A-Fa-f]{16,64}$/.test(f[1] || "") ? f[1].toUpperCase() : null, algorithm: f[2] || null, bits: Number(f[3]) || null, created: /^\d{6,12}$/.test(f[4] || "") ? new Date(Number(f[4]) * 1000).toISOString().slice(0, 10) : null, revoked: /r/.test(f[6] || ""), uids: [], otherUids: [] }; keys.push(cur); continue; }
      if (f[0] === "uid" && cur) {
        let uid = f[1] || ""; try { uid = decodeURIComponent(uid); } catch (_) {}
        uid = uid.slice(0, 160);
        if (uid.toLowerCase().includes("<" + want + ">") || uid.toLowerCase() === want) cur.uids.push(uid);
        else if (uid.trim() && cur.otherUids.length < 10 && !cur.otherUids.includes(uid)) cur.otherUids.push(uid);
      }
    }
    // Other user IDs on a matching key are kept (shared/key-uids.js reads them
    // as names and addresses the key holder bound to the same key).
    const matching = keys.filter((k) => k.uids.length).slice(0, 10);
    if (!matching.length) return null;
    return { matches: matching.length, keys: matching, url: url || null, note: "Public key-directory metadata (fingerprint, creation date, user ID). A key shows someone published this address in a key, not that they still control it." };
  };
  __lattice_env.parseOrcidSearch = function parseOrcidSearch(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) throw Error("Unexpected ORCID schema");
    const rows = Array.isArray(d["expanded-result"]) ? d["expanded-result"] : [];
    const records = rows.slice(0, 10).map((x) => ({ orcid: typeof x?.["orcid-id"] === "string" && /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(x["orcid-id"]) ? x["orcid-id"] : null, name: [x?.["given-names"], x?.["family-names"]].filter((v) => typeof v === "string").join(" ").slice(0, 120) || null, institutions: Array.isArray(x?.["institution-name"]) ? x["institution-name"].filter((v) => typeof v === "string").slice(0, 5) : [], otherNames: Array.isArray(x?.["other-name"]) ? x["other-name"].filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim().slice(0, 120)).slice(0, 5) : [], emails: Array.isArray(x?.email) ? x.email.filter((v) => typeof v === "string" && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v)).map((v) => v.toLowerCase().slice(0, 160)).slice(0, 5) : [] })).filter((x) => x.orcid);
    if (!records.length) return null;
    return { matches: records.length, records, url: "https://orcid.org/" + records[0].orcid, note: "Public ORCID records whose owner made this address public. A record is a lead, not proof of identity." };
  };

  // Recomputes the merged "Registered on" view, the graph links and the
  // entity list from every source collected so far. Called at the end of the
  // email module and again after the Holehe pass (catalog-integrations.js).
  __lattice_env.finalizeEmailIntel = function finalizeEmailIntel(ctx) {
    const intel = window.LatticeEmailIntel;
    if (!intel || !ctx || !ctx.local || typeof ctx.local !== "object") return;
    const q = ctx.query;
    const registrations = intel.buildRegistrations(ctx.sources, q);
    const breaches = intel.summarizeBreaches(ctx.sources);
    const profileUrls = [], handles = [];
    for (const s of ctx.sources) {
      if (!s || s.status !== "ok" || !s.data) continue;
      if (s.name === "Gravatar public profile" && typeof s.data.profile === "string" && /^https:\/\//i.test(s.data.profile)) profileUrls.push(s.data.profile);
      if (s.name === "GitHub public email search" && Array.isArray(s.data.users)) s.data.users.slice(0, 10).forEach((u) => { if (typeof u?.profile === "string" && /^https:\/\/github\.com\//i.test(u.profile)) profileUrls.push(u.profile); if (typeof u?.login === "string") handles.push(u.login); });
      if (s.name === "GitHub public commit email associations" && Array.isArray(s.data.commits)) s.data.commits.forEach((c) => { if (typeof c?.githubAccount === "string") handles.push(c.githubAccount); });
    }
    const parts = { canonical: ctx.local.addressNormalization?.canonical, provider: ctx.local.mailProvider, registrations, breaches, profileUrls, handles };
    ctx.local.registeredOn = registrations;
    ctx.local.breachExposure = breaches;
    ctx.local.entities = intel.entitiesFrom(q, parts);
    ctx.local.graphLinks = intel.buildGraphLinks(q, parts);
  };

  __lattice_env.email = async function email(ctx) {
    const q = __lattice_env.emailQuery(ctx.query);
    ctx.query = q;
    const domain = q.split("@")[1];
    const normalization = window.LatticeEmailIntel ? window.LatticeEmailIntel.normalizeAddress(q) : null;
    // Local permutation generator: derives sibling-address candidates from the
    // entered address (first/last token combinations on the same domain).
    // Purely local; nothing is sent anywhere.  Candidates are NOT accounts.
    (function permutationCandidates() {
      const localPart = q.slice(0, q.lastIndexOf("@")).toLowerCase();
      const core = localPart.split("+")[0];
      const tokens = core
        .split(/[._\-]+/)
        .filter(Boolean)
        .map((t) => t.replace(/[^a-z0-9]/g, ""))
        .filter(Boolean);
      if (!tokens.length || tokens.length > 4) return;
      const [a, b] = tokens;
      const seen = new Set();
      const out = [];
      const add = (l) => {
        if (l && l.length >= 1 && l.length <= 64 && !seen.has(l)) {
          seen.add(l);
          out.push(l + "@" + domain);
        }
      };
      add(localPart);
      add(tokens.join(""));
      add(tokens.join("."));
      if (b) {
        add(a + b);
        add(a + "." + b);
        add(b + a);
        add(b + "." + a);
        add(a[0] + b);
        add(a + b[0]);
        add(a[0] + "." + b);
      }
      tokens.forEach((t) => add(t));
      if (out.length > 1)
        ctx.sources.push({
          name: "Local address permutation candidates",
          endpoint: "local generation; no request is made",
          requestedAt: __lattice_env.stamp(),
          completedAt: __lattice_env.stamp(),
          status: "ok",
          httpStatus: null,
          data: {
            about: q,
            candidates: out.slice(0, 24),
            note: "Locally generated sibling-address candidates from the entered address. These are unverified candidates, not accounts; each must be checked separately before any conclusion.",
          },
        });
    })();
    const DISPOSABLE = new Set([
      "mailinator.com",
      "guerrillamail.com",
      "yopmail.com",
      "sharklasers.com",
      "trashmail.com",
      "10minutemail.com",
      "dispostable.com",
      "maildrop.cc",
      "mailnesia.com",
      "temp-mail.org",
      "throwawaymail.com",
      "getnada.com",
      "inboxbear.com",
      "mohmal.com",
      "fakeinbox.com",
      "mytemp.email",
      "emailondeck.com",
      "spam4.me",
      "trbvm.com",
      "grr.la",
      "mailcatch.com",
      "mintemail.com",
      "tempinbox.com",
      "discard.email",
      "spambog.com",
      "tempmail.net",
    ]);
    const [googleMx, cloudflareMx, googleA, cloudflareA, googleAAAA, cloudflareAAAA] = await Promise.all([
      __lattice_env.dnsQuery(ctx, domain, "MX"),
      __lattice_env.cloudflareDns(ctx, domain, "MX"),
      __lattice_env.dnsQuery(ctx, domain, "A"),
      __lattice_env.cloudflareDns(ctx, domain, "A"),
      __lattice_env.dnsQuery(ctx, domain, "AAAA"),
      __lattice_env.cloudflareDns(ctx, domain, "AAAA"),
    ]);
    const mxChoices = [["Google DNS", googleMx], ["Cloudflare DNS", cloudflareMx]];
    // Prefer a successful response with records, then a successful empty response,
    // then an explicit NXDOMAIN. The label always belongs to the chosen response.
    const mxChoice = mxChoices.find(([, x]) => x && x.dnsStatus === 0 && Array.isArray(x.records) && x.records.length)
      || mxChoices.find(([, x]) => x && x.dnsStatus === 0)
      || mxChoices.find(([, x]) => x && x.dnsStatus === 3)
      || mxChoices.find(([, x]) => x);
    const mx = mxChoice?.[1] || null;
    const parseMx = (record) => {
      const tokens = String(record?.data || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
      const priority = tokens.length > 1 && /^\d+$/.test(tokens[0]) ? Number(tokens[0]) : null;
      const rawExchange = priority === null ? tokens.join(" ") : tokens.slice(1).join(" ");
      const isNullMx = priority === 0 && rawExchange === ".";
      const exchange = isNullMx ? "" : rawExchange.replace(/\.$/, "");
      return { priority, exchange, isNullMx, raw: String(record?.data || "") };
    };
    const mxRecords = (mx?.records || []).filter((r) => Number(r.type) === 15).map(parseMx);
    const mxHosts = mxRecords.map((r) => r.exchange).filter(Boolean);
    const nullMx = mxRecords.some((r) => r.isNullMx);
    const dnsStatus = mx?.dnsStatus ?? null;
    const mxStatus = ctx.options.localOnly ? "not_checked" : !mx ? "unavailable" : dnsStatus === 3 ? "nxdomain" : nullMx ? "null_mx" : mxHosts.length ? "returned" : "empty";
    const addressChoices = [["Google DNS A", googleA], ["Cloudflare DNS A", cloudflareA], ["Google DNS AAAA", googleAAAA], ["Cloudflare DNS AAAA", cloudflareAAAA]];
    const successfulAddress = addressChoices.filter(([, x]) => x && x.dnsStatus === 0);
    const addressRecordCount = successfulAddress.reduce((count, [, x]) => count + ((x.records || []).filter((r) => [1, 28].includes(Number(r.type))).length), 0);
    const addressSource = successfulAddress.map(([label]) => label).join(", ") || (ctx.options.localOnly ? "Not checked (Local-only mode)" : "Unavailable");
    const disposableDomain = DISPOSABLE.has(domain)
      ? true
      : mx
        ? mxHosts.some(
            (h) =>
              DISPOSABLE.has(h) ||
              [...DISPOSABLE].some((d) => h.endsWith("." + d)),
          )
        : null;
    ctx.local = {
      email: q,
      domain,
      mxStatus,
      dnsStatus,
      mxHosts,
      mxRecords,
      addressRecordCount,
      addressFallbackPossible: mxStatus === "empty" && addressRecordCount > 0,
      addressFallbackChecked: [googleA, cloudflareA].some(x => x?.dnsStatus === 0) && [googleAAAA, cloudflareAAAA].some(x => x?.dnsStatus === 0),
      mxSource: mxChoice?.[0] || (ctx.options.localOnly ? "Not checked (Local-only mode)" : "Unavailable"),
      addressSource,
      disposableDomain,
      addressNormalization: normalization,
      syntax:
        "Basic syntax accepted; mailbox existence and deliverability are unverified.",
      privacy:
        "The email is sent to XposedOrNot, LeakCheck, EmailRep, GitHub, keys.openpgp.org, the Ubuntu keyserver, ORCID and any optional keyed provider you enable, including IntelBase.is; a SHA-256 hash is sent to Gravatar. DNS providers receive the domain.",
    };
    const githubKey = __lattice_env.isLocalPage && ctx.options.useKeyed ? await ctx.key("github") : null;
    const githubOptions = githubKey
      ? { headers: { Authorization: "Bearer " + githubKey } }
      : {};
    const [txtRecords, dmarcRecords] = await Promise.all([
      __lattice_env.dnsQuery(ctx, domain, "TXT"),
      __lattice_env.dnsQuery(ctx, "_dmarc." + domain, "TXT"),
      __lattice_env.gravatarCheck(ctx, q),
      ...(ctx.options.suppressBreachProviders ? [] : [__lattice_env.source(
        ctx,
        "XposedOrNot email exposure check",
        "https://api.xposedornot.com/v1/check-email/" + encodeURIComponent(q),
        { cache: false },
        (d) => __lattice_env.parseXon(d, q),
      )]),
      ...(ctx.options.suppressBreachProviders ? [] : [__lattice_env.source(
        ctx,
        "LeakCheck public breach index",
        "https://leakcheck.io/api/public?check=" + encodeURIComponent(q),
        { cache: false },
        (d) => __lattice_env.parseLeakCheckPublic(d, q),
      )]),
      __lattice_env.source(
        ctx,
        "keys.openpgp.org verified key",
        "https://keys.openpgp.org/pks/lookup?op=index&options=mr&search=" + encodeURIComponent(q),
        { cache: false, text: true },
        (t) => __lattice_env.parseHkpIndex(t, q, "https://keys.openpgp.org/search?q=" + encodeURIComponent(q)),
      ),
      __lattice_env.source(
        ctx,
        "Ubuntu keyserver OpenPGP key",
        "https://keyserver.ubuntu.com/pks/lookup?op=index&options=mr&exact=on&search=" + encodeURIComponent(q),
        { cache: false, text: true },
        (t) => __lattice_env.parseHkpIndex(t, q, "https://keyserver.ubuntu.com/pks/lookup?op=index&search=" + encodeURIComponent(q)),
      ),
      __lattice_env.source(
        ctx,
        "ORCID public researcher record",
        "https://pub.orcid.org/v3.0/expanded-search/?rows=10&q=" + encodeURIComponent('email:"' + q + '"'),
        { cache: false },
        (d) => __lattice_env.parseOrcidSearch(d),
      ),
      __lattice_env.optionalKeyHeaders(ctx, "emailrep", "Key").then((headers) => __lattice_env.source(
        ctx,
        "EmailRep reputation context",
        "https://emailrep.io/" + encodeURIComponent(q),
        { cache: false, headers },
        (d) => ({
          reputation: d.reputation,
          suspicious: d.suspicious,
          references: d.references,
          details: d.details,
          note: "Third-party reputation and exposure signals; not proof of ownership or malicious intent.",
        }),
      )),
      __lattice_env.source(
        ctx,
        "GitHub public commit email associations",
        "https://api.github.com/search/commits?q=" + encodeURIComponent("author-email:" + q) + "&per_page=10",
        githubOptions,
        (d) => {
          const commits = (Array.isArray(d.items) ? d.items : []).filter(x => String(x?.commit?.author?.email || "").toLowerCase() === q.toLowerCase()).slice(0, 10).map(x => ({
            repository: x?.repository?.full_name || null,
            authorName: x?.commit?.author?.name || null,
            date: x?.commit?.author?.date || null,
            publicCommit: x?.html_url || null,
            githubAccount: x?.author?.login || null
          }));
          return commits.length ? { commits, searchIncomplete: d.incomplete_results === true, note: "Public commit metadata association only: author metadata can be edited or spoofed and does not verify account ownership or registration. GitHub search is incomplete and rate-limited." } : null;
        },
      ),
      __lattice_env.source(
        ctx,
        "GitHub public email search",
        "https://api.github.com/search/users?q=" + encodeURIComponent(q + " in:email"),
        githubOptions,
        (d) => ({
          total: d.total_count,
          users: (d.items || [])
            .slice(0, 10)
            .map((x) => ({
              login: x.login,
              profile: x.html_url,
              avatarUrl: x.avatar_url,
            })),
          note: "Search candidates for the public email qualifier; search matching is not exact-verified here and does not establish address ownership or registration. Results can be incomplete or rate-limited.",
        }),
      ),
      ...(ctx.options.suppressBreachProviders ? [] : [__lattice_env.keyed(
        ctx,
        "hibp",
        "Have I Been Pwned breach search",
        (k) =>
          "https://haveibeenpwned.com/api/v3/breachedaccount/" +
          encodeURIComponent(q) +
          "?truncateResponse=false",
        (k) => ({ "hibp-api-key": k, "user-agent": "Lattice local research" }),
        (d) => __lattice_env.parseHibp(d, q),
      ),
      __lattice_env.keyedPost(
        ctx,
        "intelbase",
        "IntelBase.is email intelligence",
        "https://api.intelbase.is/lookup/email",
        {
          email: q,
          timeout_ms: 10000,
          include_data_breaches: true,
          include_stealer_logs: false,
        },
        (d) => __lattice_env.parseIntelbase(d, q),
      )]),
      __lattice_env.keyed(
        ctx,
        "hunter",
        "Hunter verifier",
        (k) =>
          "https://api.hunter.io/v2/email-verifier?email=" +
          encodeURIComponent(q) +
          "&api_key=" +
          encodeURIComponent(k),
        {},
        (d) => d.data,
      ),
    ]);
    await __lattice_env.enrichProfileSources(ctx, {
      "GitHub public email search": [["users", "*", "profile"]],
    });
    // Domain mail context: SPF/DMARC parsing and hosted-provider
    // detection from MX + SPF. Public DNS only; describes the domain.
    if (window.LatticeEmailIntel) {
      const intel = window.LatticeEmailIntel;
      const spf = txtRecords ? intel.parseSpf(txtRecords.records) : null;
      const dmarc = dmarcRecords ? intel.parseDmarc(dmarcRecords.records) : null;
      ctx.local.mailPolicy = {
        status: ctx.options.localOnly ? "not_checked" : txtRecords || dmarcRecords ? "checked" : "unavailable",
        spf,
        dmarc,
        spoofable: dmarc ? !dmarc.present || !dmarc.policy || dmarc.policy.toLowerCase() === "none" : null,
        note: "SPF and DMARC describe how the domain authenticates outgoing mail; they say nothing about this mailbox's owner.",
      };
      ctx.local.mailProvider = intel.detectMailProvider(domain, mxHosts, spf);
      if (normalization?.changed)
        ctx.notes.push("Canonical form " + normalization.canonical + " (" + normalization.rules.join("; ") + "). Checks ran against the address as entered; the canonical form is offered as a pivot.");
      __lattice_env.finalizeEmailIntel(ctx);
    }
    __lattice_env.link(ctx, "Have I Been Pwned", "https://haveibeenpwned.com/");
    __lattice_env.link(ctx, "IntelBase.is", "https://intelbase.is/");
    __lattice_env.link(
      ctx,
      "Google Admin MX guidance",
      "https://support.google.com/a/answer/140034",
    );
    __lattice_env.link(
      ctx,
      "Search exact address",
      "https://www.google.com/search?q=" + encodeURIComponent('"' + q + '"'),
    );
    __lattice_env.link(
      ctx,
      "Hunter email verifier (manual)",
      "https://hunter.io/email-verifier/" + encodeURIComponent(q),
    );
    ctx.notes.push(
      "DNS records describe the email domain, not mailbox ownership. Gravatar receives a SHA-256 hash of the normalized email; EmailRep, XposedOrNot, LeakCheck, GitHub, keys.openpgp.org, the Ubuntu keyserver and ORCID receive the email; LeakCheck is used for breach names and dates only. IntelBase.is is optional, requires your own local-server API key, and is summarized without credential fields. HIBP is opt-in and local-server-only because its API key must not be exposed in browser mode. Empty or unavailable responses are not proof of absence or safety.",
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
