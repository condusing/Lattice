// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  __lattice_env.genericLimit = function genericLimit() {
    return "A source response is a lead, not identity verification. Coverage, account ownership and current accuracy remain uncertain.";
  };

  __lattice_env.truncateRawData = function truncateRawData(value, depth = 0) {
    if (depth > 4) return "[nested data omitted]";
    if (typeof value === "string")
      return value.length > 600 ? value.slice(0, 600) + "… [truncated]" : value;
    if (Array.isArray(value))
      return value.slice(0, 20).map((x) => __lattice_env.truncateRawData(x, depth + 1));
    if (value && typeof value === "object") {
      const out = {};
      Object.entries(value)
        .slice(0, 40)
        .forEach(([k, v]) => (out[k] = __lattice_env.truncateRawData(v, depth + 1)));
      if (Object.keys(value).length > 40)
        out._truncated = `${Object.keys(value).length - 40} fields omitted`;
      return out;
    }
    return value;
  };

  __lattice_env.summaryValue = function summaryValue(value, depth = 0) {
    if (value === null || value === undefined || value === "")
      return "Not available";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (typeof value !== "object") return String(value);
    if (Array.isArray(value)) {
      if (!value.length) return "No entries returned";
      const preview = value
        .slice(0, 3)
        .map((x) => __lattice_env.summaryValue(x, depth + 1))
        .join(", ");
      return `${value.length} entr${value.length === 1 ? "y" : "ies"}${preview ? ` — ${preview}` : ""}`;
    }
    if (depth > 1) return `${Object.keys(value).length} fields`;
    return Object.entries(value)
      .slice(0, 5)
      .map(([k, v]) => `${__lattice_env.nice(k)}: ${__lattice_env.summaryValue(v, depth + 1)}`)
      .join("; ");
  };

  __lattice_env.summarizeData = function summarizeData(value) {
    if (value === null || value === undefined)
      return "No structured data returned.";
    if (typeof value !== "object")
      return `Returned value: ${__lattice_env.summaryValue(value)}`;
    const entries = Object.entries(value);
    if (!entries.length)
      return "The source completed but returned no populated fields.";
    return (
      "Returned fields — " +
      entries
        .slice(0, 7)
        .map(([k, v]) => `${__lattice_env.nice(k)}: ${__lattice_env.summaryValue(v)}`)
        .join("; ") +
      (entries.length > 7 ? "; additional fields available below." : ".")
    ).replace(/([.!?…])\.$/, "$1"); // a value that already ends a sentence gets no second period
  };

  __lattice_env.finding = function finding(
    category,
    title,
    source,
    reason,
    observation,
    limitations,
    at,
    rawData,
  ) {
    const out = {
      category,
      title,
      source,
      reason,
      observation,
      limitations,
      observedAt: at || null,
    };
    if (rawData !== undefined) out.rawData = __lattice_env.truncateRawData(rawData);
    return out;
  };

  __lattice_env.buildFindings = function buildFindings(raw) {
    const local = raw?.data?.local || {},
      ss = __lattice_env.sourcesOf(raw),
      observed = [],
      exposure = [],
      candidates = [];
    // Catalog-adapter records and Holehe get dedicated, attributed finding
    // branches below; keeping them out of the generic "structured result"
    // branch prevents the same run from being counted twice (fix spec §3).
    const DEDICATED_SOURCES = /(?:maigret|sherlock) catalog checks|whatsmyname content checks|holehe email checks/i;
    ss
      .filter(
        (s) =>
          s.crossModule === true &&
          __lattice_env.positiveBreachEvidence(s),
      )
      .forEach((s) =>
        exposure.push(
          __lattice_env.finding(
            "exposure",
            "Cross-module breach exposure context returned",
            s.name,
            "A breach provider reported indexed exposure context for " + (s.breachLookupEmail || "an email discovered during this module") + ".",
            __lattice_env.summarizeData(s.data),
            "Provider coverage is incomplete and provider-reported exposure does not prove current compromise, attribution, ownership or harm.",
            s.completedAt || s.requestedAt || raw.completedAt,
            s.data,
          ),
        ),
      );
    ss.filter((s) => __lattice_env.sourceHasMeaningfulEvidence(s, raw?.source) && !s.crossModule && !DEDICATED_SOURCES.test(String(s.name || ""))).forEach((s) =>
      observed.push(
        __lattice_env.finding(
          "observed",
          "Structured result returned",
          s.name,
          "The normalized response contained a provider-specific field or nonempty result that can be reviewed.",
          __lattice_env.summarizeData(s.data),
          __lattice_env.genericLimit(),
          s.completedAt || s.requestedAt || raw.completedAt,
          s.data,
        ),
      ),
    );
    const add = (arr, title, source, reason, observation, limitations, evidence) => {
      // Group-label sources ("Public profile APIs", "Hash lookup provider")
      // match no single record; those callers pass explicit evidence so the
      // finding still carries reviewable raw data (fix spec §3).
      const provider = evidence === undefined ? __lattice_env.findSource(raw, String(source).toLowerCase()) : null;
      const out = __lattice_env.finding(
        arr === exposure ? "exposure" : arr === observed ? "observed" : "candidate",
        title,
        source,
        reason,
        observation,
        limitations || __lattice_env.genericLimit(),
        provider?.completedAt || raw.completedAt,
        evidence !== undefined ? evidence : provider?.data,
      );
      arr.push(out);
      return out;
    };
    // Text extraction: the identifiers found in the pasted text are saved
    // with the run so Leads can list them. They are pattern candidates from
    // the user's own text, not provider reports, and not verified.
    if (raw?.source === "text" && local.entities && typeof local.entities === "object") {
      const ENTITY_KEYS = ["emails", "phones", "handles", "domains", "ipv4", "ipv6", "bitcoin", "ethereum", "litecoin", "dogecoin", "monero", "nano", "solana", "tron", "ripple"];
      const extracted = {};
      let count = 0;
      ENTITY_KEYS.forEach((k) => {
        const list = Array.isArray(local.entities[k]) ? local.entities[k].filter((v) => typeof v === "string" && v.trim()).slice(0, 20) : [];
        if (list.length) { extracted[k] = list; count += list.length; }
      });
      // Handles are saved as @name so Leads reads them as handles, and the
      // host of each extracted URL is kept as a domain.
      if (extracted.handles) extracted.handles = extracted.handles.map((h) => "@" + h.replace(/^@+/, ""));
      const hosts = (Array.isArray(local.entities.urls) ? local.entities.urls : []).map((u) => { try { return new URL(String(u)).hostname.toLowerCase().replace(/^www\./, ""); } catch (_) { return ""; } }).filter(Boolean);
      const domains = [...new Set((extracted.domains || []).concat(hosts))].slice(0, 20);
      if (domains.length) { count += domains.length - (extracted.domains || []).length; extracted.domains = domains; }
      if (count)
        add(
          candidates,
          "Identifiers extracted from the pasted text",
          "Local entity extractor",
          "Pattern matches found on this device in the text that was pasted.",
          Object.entries(extracted).map(([k, v]) => __lattice_env.nice(k) + ": " + v.length).join("; "),
          "Pattern matches are unverified candidates. A matched value is not proof it belongs to any person.",
          extracted,
        );
    }
    if (raw?.source === "email") {
      if (local.disposableDomain === true)
        add(
          exposure,
          "Disposable-domain signal",
          "Local domain reference",
          "The domain is listed in the bundled disposable-domain set.",
          String(local.domain),
          "A domain classification does not prove how an address was used or who controls it.",
        );
      if (local.mxStatus === "empty")
        add(
          observed,
          "No MX records returned",
          "DNS resolver",
          "The completed DNS response contained no MX records.",
          "MX empty; address records: " + (local.addressRecordCount || 0),
          "An empty MX response alone does not prove a domain cannot receive mail; address-record fallback and provider routing may still matter.",
        );
      if (local.mxStatus === "null_mx")
        add(
          exposure,
          "Explicit null MX returned",
          "DNS resolver",
          "The completed DNS response returned an explicit null MX record.",
          "Null MX (.)",
          "This describes domain mail policy at lookup time; it is not proof about a specific mailbox.",
        );
      if (local.mxStatus === "nxdomain")
        add(
          exposure,
          "Domain returned NXDOMAIN",
          "DNS resolver",
          "The resolver reported that the domain did not exist at the request time.",
          "NXDOMAIN",
          "Resolver view and timing can change; this is not an identity or mailbox conclusion.",
        );
      const x = __lattice_env.findSource(raw, "xposedornot"),
        hibp = __lattice_env.findSource(raw, "have i been pwned"),
        intel = __lattice_env.findSource(raw, "intelbase.is");
      if (
        __lattice_env.sourceData(x) &&
        Array.isArray(x.data?.breachCategories) &&
        x.data.breachCategories.length
      )
        add(
          exposure,
          "Provider-reported breach names returned",
          "XposedOrNot",
          "The provider returned one or more breach names.",
          x.data.breachCategories.slice(0, 12).join(", "),
          "These are provider-reported names and do not prove current access, attribution or harm.",
        );
      if (
        __lattice_env.sourceData(hibp) &&
        Array.isArray(hibp.data?.breaches) &&
        hibp.data.breaches.length
      )
        add(
          exposure,
          "Indexed breach records returned",
          "Have I Been Pwned",
          "The optional breach lookup returned indexed records.",
          hibp.data.breaches
            .slice(0, 8)
            .map((x) => x.name || x.title)
            .filter(Boolean)
            .join(", "),
          "A breach index does not prove current compromise or ownership.",
        );
      if (
        __lattice_env.sourceData(intel) &&
        (__lattice_env.num(intel.data?.dataBreachAmount) > 0 ||
          (Array.isArray(intel.data?.dataBreachRecords) && intel.data.dataBreachRecords.length > 0) ||
          __lattice_env.num(intel.data?.stealerLogCount) > 0 ||
          intel.data?.stealerLogsCompromised === true)
      )
        add(
          exposure,
          "Provider exposure context returned",
          "IntelBase.is",
          "The optional provider returned breach exposure fields.",
          __lattice_env.summarizeData({
            dataBreachAmount: intel.data?.dataBreachAmount,
            stealerLogCount: intel.data?.stealerLogCount,
            compromised: intel.data?.stealerLogsCompromised,
          }),
          "Provider-reported context is incomplete and intentionally redacted; it is not proof of a person’s conduct or current compromise.",
        );
      const gh = __lattice_env.findSource(raw, "github public email"),
        gr = __lattice_env.findSource(raw, "gravatar");
      if (__lattice_env.sourceData(gh) && __lattice_env.num(gh.data?.total) > 0)
        add(
          candidates,
          "Public profile candidate returned",
          "GitHub",
          "GitHub returned one or more public profile matches for the address.",
          __lattice_env.summarizeData(gh.data),
          "A public profile match is not proof of ownership or identity.",
        );
      if (__lattice_env.sourceData(gr) && Object.keys(gr.data || {}).length)
        add(
          candidates,
          "Public avatar/profile candidate returned",
          "Gravatar",
          "A hash-based public profile response was returned.",
          __lattice_env.summarizeData(gr.data),
          "A hash match can be shared or stale and does not establish who controls the address.",
        );
      const hh = __lattice_env.findSource(raw, "holehe email checks");
      const hhReported = Array.isArray(hh?.data?.results)
        ? hh.data.results.filter((x) => x && x.state === "reported")
        : [];
      if (hhReported.length)
        add(
          candidates,
          "Unverified signup-indicator candidates returned",
          "Holehe email checks",
          "Content-inspected provider modules reported signup or recovery indicators for this address.",
          hhReported.slice(0, 12).map((x) => x.platform).join(", ") +
            (hhReported.length > 12 ? ` (+${hhReported.length - 12} more)` : ""),
          "Signup indicators are unverified leads: a match is not proof of ownership, and failed or unknown checks are not proof of absence. Recovery requests may generate notices.",
        );
    }
    if (raw?.source === "phone") {
      const line = [__lattice_env.value(...[]), ""];
      const validation = ss.find(
        (s) =>
          __lattice_env.sourceData(s) &&
          [
            "abstract phone validation",
            "numverify / apilayer number verification",
            "veriphone validation (static)",
          ].some((n) => String(s.name).toLowerCase() === n),
      );
      const lt = String(
        __lattice_env.value(validation?.data || {}, "lineType", "line_type", "type") || "",
      ).toLowerCase();
      if (["voip", "fixedvoip", "virtual"].includes(lt))
        add(
          exposure,
          "Virtual-line signal",
          "Phone validation provider",
          "A provider explicitly classified the line type as virtual/VoIP.",
          lt,
          "Provider classification may be stale or reflect numbering allocation rather than current service.",
          validation?.data,
        );
      if (local.validNumberingPlanRange === false)
        add(
          exposure,
          "Numbering-plan validation failed",
          "Local libphonenumber data",
          "The bundled numbering-plan library marked the number invalid.",
          String(local.numberingPlanCountry || local.number || "unknown"),
          "This is a format/assignment signal, not evidence about a person or intent.",
        );
      const geo = ss.find((s) => {
        if (!__lattice_env.phoneSourceHasMeaningfulData(s)) return false;
        const d = s.data || {};
        return __lattice_env.nonBlank(d.city) || __lattice_env.nonBlank(d.region) || __lattice_env.nonBlank(d.phone_region) || __lattice_env.nonBlank(d.location);
      });
      if (geo) {
        const d = geo.data || {}, city = __lattice_env.value(d, "city", "location"), region = __lattice_env.value(d, "region", "phone_region", "state");
        add(
          observed,
          "Provider-reported numbering region",
          geo.name,
          "The provider returned a geographic or numbering-plan field.",
          [city ? "City/area: " + city : null, region ? "Region: " + region : null, d.lineType || d.line_type || d.phone_type ? "Line type: " + (d.lineType || d.line_type || d.phone_type) : null].filter(Boolean).join("; "),
          "A range or allocation region is not the person’s current location. Mobile, ported, VoIP and non-geographic numbers may not map to a city.",
        );
      }
    }
    if (raw?.source === "ip") {
      const abuse = __lattice_env.findSource(raw, "abuseipdb"),
        otx = __lattice_env.findSource(raw, "alienvault otx"),
        shodan = __lattice_env.findSource(raw, "shodan"),
        scan = __lattice_env.findSource(raw, "urlscan");
      if (
        __lattice_env.sourceData(abuse) &&
        (__lattice_env.num(abuse.data?.abuseConfidenceScore) > 0 ||
          __lattice_env.num(abuse.data?.totalReports) > 0)
      )
        add(
          exposure,
          "Public abuse-report context returned",
          "AbuseIPDB",
          "The provider returned a non-zero abuse or report field.",
          __lattice_env.summarizeData({
            abuseConfidenceScore: abuse.data?.abuseConfidenceScore,
            totalReports: abuse.data?.totalReports,
          }),
          "Community reports are not proof of current behavior, attribution or malicious intent.",
        );
      if (__lattice_env.sourceData(otx) && __lattice_env.num(otx.data?.pulseCount) > 0)
        add(
          exposure,
          "Threat-intelligence pulse references returned",
          "AlienVault OTX",
          "The provider returned one or more public pulse references.",
          String(otx.data.pulseCount),
          "Pulse references can be stale, duplicated or unrelated to the current operator.",
        );
      if (
        __lattice_env.sourceData(shodan) &&
        Array.isArray(shodan.data?.ports) &&
        shodan.data.ports.length
      )
        add(
          exposure,
          "Public service ports observed",
          "Shodan",
          "The provider returned one or more observed ports.",
          shodan.data.ports.slice(0, 20).join(", "),
          "Observations are time-bound and do not establish vulnerability, ownership or intent.",
        );
      if (__lattice_env.sourceData(scan) && ((__lattice_env.hasNumericValue(scan.data?.total) && Number(scan.data.total) > 0) || (Array.isArray(scan.data?.results) && scan.data.results.length > 0)))
        add(
          observed,
          "Public scan observation returned",
          "urlscan.io",
          "The source returned a public observation record.",
          __lattice_env.summarizeData(scan.data),
          "Public observations may be stale or incomplete.",
        );
    }
    if (raw?.source === "username") {
      const rows = local.catalogScan?.candidateMatches || [];
      if (rows.length) {
        const fd = add(
          candidates,
          "Unverified profile candidates returned",
          "Username URL-status catalog",
          "Catalog URLs returned their expected candidate status.",
          rows
            .slice(0, 12)
            .map((x) => x.site)
            .join(", ") + (rows.length > 12 ? ` (+${rows.length - 12} more)` : ""),
          "HTTP status, redirects and generic pages can be misleading; candidates are not confirmed accounts and must not be merged automatically.",
        );
        fd.links = rows.slice(0, 12).filter((x) => x.site && x.url).map((x) => ({ label: String(x.site), url: x.url }));
      }
      const wmn = __lattice_env.findSource(raw, "whatsmyname content checks");
      const wmnCandidates = Array.isArray(wmn?.data?.results) ? wmn.data.results.filter(x => x.status === "candidate") : [];
      if (wmnCandidates.length) {
        const fd = add(candidates, "Unverified content-marker candidates", "WhatsMyName content checks", "Community-supplied page markers matched.",
          wmnCandidates.slice(0, 12).map(x => x.name).join(", ") + (wmnCandidates.length > 12 ? ` (+${wmnCandidates.length - 12} more)` : ""),
          "Markers can be generic or outdated; candidates do not prove account ownership or identity.");
        fd.links = wmnCandidates.slice(0, 12).filter((x) => x.name && x.url).map((x) => ({ label: String(x.name), url: x.url }));
      }
      for (const [kind, label] of [["maigret", "Maigret catalog checks"], ["sherlock", "Sherlock catalog checks"]]) {
        const cat = __lattice_env.findSource(raw, kind + " catalog checks");
        const cands = Array.isArray(cat?.data?.results) ? cat.data.results.filter((x) => x && x.status === "candidate") : [];
        if (cands.length) {
          const fd = add(
            candidates,
            "Unverified catalog candidates returned",
            label,
            "Supported catalog entries returned a documented positive signal (page marker or documented status contract).",
            cands.slice(0, 12).map((x) => x.name).join(", ") + (cands.length > 12 ? ` (+${cands.length - 12} more)` : ""),
            "Status and page markers can be misleading or stale; candidates are not confirmed accounts and must not be merged automatically.",
          );
          fd.links = cands.slice(0, 12).filter((x) => x.name && x.url).map((x) => ({ label: String(x.name), url: x.url }));
        }
      }
      const api = ss.filter((s) => !DEDICATED_SOURCES.test(String(s.name || "")) && __lattice_env.usernameSourceHasMeaningfulData(s));
      if (api.length)
        add(
          candidates,
          "Public profile matches returned",
          "Public profile APIs",
          "One or more provider adapters returned an explicit profile, handle, login, or nonempty candidate list.",
          api.map((x) => x.name).join(", "),
          "Usernames are not unique; cross-site similarity does not establish one person. Empty arrays and npm total=0 are not matches.",
          api.map((x) => ({ name: x.name, data: x.data })),
        );
      const oa = __lattice_env.findSource(raw, "openalex");
      if (
        __lattice_env.sourceData(oa) &&
        Array.isArray(oa.data?.candidates) &&
        oa.data.candidates.length
      )
        add(
          candidates,
          "Scholarly-name candidates returned",
          "OpenAlex",
          "The scholarly index returned name candidates.",
          oa.data.candidates.slice(0, 12).map((x) => x.name).join(", ") +
            (oa.data.candidates.length > 12 ? ` (+${oa.data.candidates.length - 12} more)` : ""),
          "A matching display name is not identity verification.",
        );
    }
    if (raw?.source === "image") {
      const m = local.metadataSummary || {};
      if (
        Number.isFinite(m.latitude?.value) &&
        Number.isFinite(m.longitude?.value)
      )
        add(
          exposure,
          "GPS coordinates found",
          "Local image metadata",
          "The image metadata contained latitude and longitude.",
          String(m.latitude.value) + ", " + String(m.longitude.value),
          "Coordinates can reveal a place connected to the file; treat them as sensitive and verify their provenance.",
        );
      const deviceFields = Object.entries(m).filter(([k, v]) =>
        ["cameraMake", "cameraModel", "lensModel", "software"].includes(k) &&
        __lattice_env.nonBlank(v && typeof v === "object" && "value" in v ? v.value : v),
      );
      if (deviceFields.length)
        add(
          exposure,
          "Device metadata found",
          "Local image metadata",
          "Camera, lens or software metadata was extracted locally.",
          deviceFields
            .map(([k, v]) => k + ": " + (v && typeof v === "object" && "value" in v ? v.value : v))
            .join("; "),
          "Metadata may be missing, edited or inherited from software.",
        );
      const wm = __lattice_env.findSource(raw, "wikimedia commons exact"),
        ci = __lattice_env.findSource(raw, "circl hashlookup");
      if (
        (__lattice_env.sourceData(wm) &&
          Array.isArray(wm.data?.matches) &&
          wm.data.matches.length) ||
        (__lattice_env.sourceData(ci) && ci.data?.knownFile === true)
      )
        add(
          observed,
          "Exact public file-hash match returned",
          "Hash lookup provider",
          "An optional exact-hash source returned a match.",
          __lattice_env.summarizeData((wm || ci)?.data),
          "A hash match identifies a file record, not provenance, authorship, malware or intent.",
          (wm || ci)?.data,
        );
    }
    const coverage = {
      succeeded: __lattice_env.sourcesOf(raw).filter((s) => window.LatticeSourceGroup(s) === "data").length,
      failed: __lattice_env.sourcesOf(raw).filter((s) => window.LatticeSourceGroup(s) === "unavailable").length,
      notRun: __lattice_env.sourcesOf(raw).filter((s) => window.LatticeSourceGroup(s) === "not_checked").length,
      empty: __lattice_env.sourcesOf(raw).filter((s) => window.LatticeSourceGroup(s) === "empty").length,
      catalogChecks: raw?.source === "username" ? {
        urlStatusAttempted: __lattice_env.hasNumericValue(local.catalogScan?.sitesAttempted) ? Number(local.catalogScan?.sitesAttempted) : null,
        urlStatusCompleted: __lattice_env.hasNumericValue(local.catalogScan?.sitesChecked) ? Number(local.catalogScan?.sitesChecked) : null,
        wmnAttempted: __lattice_env.hasNumericValue(__lattice_env.findSource(raw, "whatsmyname content checks")?.data?.attempted) ? Number(__lattice_env.findSource(raw, "whatsmyname content checks")?.data?.attempted) : null,
        wmnCompleted: __lattice_env.hasNumericValue(__lattice_env.findSource(raw, "whatsmyname content checks")?.data?.completed) ? Number(__lattice_env.findSource(raw, "whatsmyname content checks")?.data?.completed) : null,
        maigretAttempted: __lattice_env.hasNumericValue(__lattice_env.findSource(raw, "maigret catalog checks")?.data?.attempted) ? Number(__lattice_env.findSource(raw, "maigret catalog checks")?.data?.attempted) : null,
        maigretCompleted: __lattice_env.hasNumericValue(__lattice_env.findSource(raw, "maigret catalog checks")?.data?.completed) ? Number(__lattice_env.findSource(raw, "maigret catalog checks")?.data?.completed) : null,
        sherlockAttempted: __lattice_env.hasNumericValue(__lattice_env.findSource(raw, "sherlock catalog checks")?.data?.attempted) ? Number(__lattice_env.findSource(raw, "sherlock catalog checks")?.data?.attempted) : null,
        sherlockCompleted: __lattice_env.hasNumericValue(__lattice_env.findSource(raw, "sherlock catalog checks")?.data?.completed) ? Number(__lattice_env.findSource(raw, "sherlock catalog checks")?.data?.completed) : null,
      } : raw?.source === "email" ? (() => {
        const hd = __lattice_env.findSource(raw, "holehe email checks")?.data,
          hhr = Array.isArray(hd?.results) ? hd.results : [];
        return {
          holeheCatalog: __lattice_env.hasNumericValue(hd?.catalogCount) ? Number(hd.catalogCount) : (Array.isArray(hd?.results) ? hhr.length : null),
          holeheAttempted: Array.isArray(hd?.results) ? hhr.filter((x) => x && x.attempted !== false).length : null,
          holeheReported: Array.isArray(hd?.results) ? hhr.filter((x) => x && x.state === "reported").length : null,
          holeheNegative: Array.isArray(hd?.results) ? hhr.filter((x) => x && x.state === "negative").length : null,
        };
      })() : null,
      total: __lattice_env.sourcesOf(raw).length,
      skippedGroups: raw?.source === "username" && raw?.localOnly === true ? ["Public profile APIs", "URL-status catalog"] : [],
      localOnly: raw?.localOnly === true,
    };
    return { observed, exposure, candidates, coverage };
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
