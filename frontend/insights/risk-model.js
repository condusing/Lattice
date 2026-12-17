// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  __lattice_env.loadRiskRules = function loadRiskRules() {
    const out = {};
    __lattice_env.RULES.forEach((x) => (out[x.id] = { enabled: true, points: x.points }));
    try {
      const saved = JSON.parse((window.LatticeStore || window.localStorage).getItem(__lattice_env.RISK_STORE) || "{}");
      if (saved && typeof saved === "object")
        __lattice_env.RULES.forEach((x) => {
          if (!saved[x.id] || typeof saved[x.id] !== "object") return;
          if (typeof saved[x.id].enabled === "boolean")
            out[x.id].enabled = saved[x.id].enabled;
          const n = Number(saved[x.id].points);
          if (Number.isFinite(n))
            out[x.id].points = Math.max(0, Math.min(100, Math.round(n)));
        });
    } catch (_) {}
    return out;
  };

  __lattice_env.saveRiskRules = function saveRiskRules() {
    try {
      (window.LatticeStore || window.localStorage).setItem(__lattice_env.RISK_STORE, JSON.stringify(__lattice_env.riskRules));
    } catch (_) {}
  };

  __lattice_env.ruleState = function ruleState(rule) {
    return __lattice_env.riskRules[rule.id] || { enabled: true, points: rule.points };
  };

  __lattice_env.scoreSource = function scoreSource(raw, name) {
    return __lattice_env.findSource(raw, name);
  };

  __lattice_env.sourceReady = function sourceReady(s) {
    return __lattice_env.sourceData(s);
  };

  __lattice_env.exactType = function exactType(s) {
    const d = s?.data || {};
    return String(
      d.lineType ?? d.line_type ?? d.phone_type ?? d.type ?? "",
    ).toLowerCase();
  };

  __lattice_env.explicitNetworkType = function explicitNetworkType(s) {
    const d = s?.data || {},
      c = d.connection || {};
    const values = [
      d.networkType,
      d.usageType,
      d.proxyType,
      c.type,
      c.usageType,
      d.isProxy === true ? "proxy" : "",
      d.isVpn === true ? "vpn" : "",
      d.isTor === true ? "tor" : "",
    ];
    return (
      values
        .map((x) => String(x || "").toLowerCase())
        .find((x) =>
          /^(?:vpn|proxy|tor|datacenter|data center|hosting|hosted|fixed line|automated traffic)$/.test(
            x,
          ),
        ) || ""
    );
  };

  __lattice_env.ruleMatch = function ruleMatch(id, raw) {
    const local = raw?.data?.local || {},
      module = raw?.source,
      sources = __lattice_env.sourcesOf(raw);
    const hit = (source, observation) => ({ source, observation });
    if (id === "cross-module-breach" && module !== "email") {
      const s = sources.find(
        (x) =>
          x.crossModule === true && __lattice_env.positiveBreachEvidence(x),
      );
      if (s)
        return hit(
          s.name,
          "A breach provider returned indexed exposure context for " +
            (s.breachLookupEmail || "a discovered email address") +
            ".",
        );
    }
    if (
      id === "email-disposable" &&
      module === "email" &&
      local.disposableDomain === true
    )
      return hit(
        "Local domain reference",
        `Domain ${local.domain || "the queried domain"} is classified as disposable.`,
      );
    if (
      id === "email-no-mx" &&
      module === "email" &&
      (["null_mx", "nxdomain"].includes(local.mxStatus) || (local.mxStatus === "empty" && local.addressFallbackChecked === true && local.addressFallbackPossible !== true))
    )
      return hit(
        local.mxSource || "DNS resolver",
        `Normalized DNS status: ${local.mxStatus}.`,
      );
    if (id === "email-breach") {
      const s = __lattice_env.scoreSource(raw, "xposedornot");
      if (
        module === "email" &&
        __lattice_env.sourceReady(s) &&
        Array.isArray(s.data?.breachCategories) &&
        s.data.breachCategories.length
      )
        return hit(
          s.name,
          `${s.data.breachCategories.length} breach name${s.data.breachCategories.length === 1 ? "" : "s"} returned.`,
        );
    }
    if (id === "email-reputation") {
      const s = __lattice_env.scoreSource(raw, "emailrep"),
        rep = String(s?.data?.reputation || "").toLowerCase();
      if (
        module === "email" &&
        __lattice_env.sourceReady(s) &&
        s.data?.suspicious === true
      )
        return hit(
          s.name,
          `Provider field suspicious=true${rep ? `; reputation=${rep} is contextual only.` : "."}`,
        );
    }
    if (id === "email-hibp") {
      const s = __lattice_env.scoreSource(raw, "have i been pwned");
      if (
        module === "email" &&
        __lattice_env.sourceReady(s) &&
        Array.isArray(s.data?.breaches) &&
        s.data.breaches.length
      )
        return hit(
          s.name,
          `${s.data.breaches.length} indexed breach record${s.data.breaches.length === 1 ? "" : "s"} returned.`,
        );
    }
    if (id === "email-intelbase-exposure") {
      const s = __lattice_env.scoreSource(raw, "intelbase.is"),
        d = s?.data || {};
      if (
        module === "email" &&
        __lattice_env.sourceReady(s) &&
        (Number(d.dataBreachAmount) > 0 ||
          (Array.isArray(d.dataBreachRecords) && d.dataBreachRecords.length > 0) ||
          Number(d.stealerLogCount) > 0 ||
          d.stealerLogsCompromised === true)
      )
        return hit(
          s.name,
          `Breach amount=${d.dataBreachAmount ?? "unknown"}; stealer-log count=${d.stealerLogCount ?? "unknown"}; compromised=${d.stealerLogsCompromised === true ? "yes" : d.stealerLogsCompromised === false ? "no" : "unknown"}.`,
        );
    }
    if (id === "email-public-profile") {
      const gh = __lattice_env.scoreSource(raw, "github public email"),
        gr = __lattice_env.scoreSource(raw, "gravatar");
      if (module === "email" && __lattice_env.sourceReady(gh) && Number(gh.data?.total) > 0)
        return hit(
          gh.name,
          `GitHub returned ${gh.data.total} public profile match${Number(gh.data.total) === 1 ? "" : "es"}.`,
        );
      if (
        module === "email" &&
        __lattice_env.sourceReady(gr) &&
        (gr.data?.displayName || gr.data?.profile)
      )
        return hit(gr.name, "Gravatar returned an explicit profile field.");
    }
    if (
      id === "phone-invalid" &&
      module === "phone" &&
      local.validNumberingPlanRange === false
    )
      return hit("Local libphonenumber data", "validNumberingPlanRange=false.");
    if (id === "phone-provider-invalid" && module === "phone") {
      const s = sources.find(
        (x) => __lattice_env.phoneSourceHasMeaningfulData(x) && x?.data?.valid === false,
      );
      if (s) return hit(s.name, "Provider field valid=false.");
    }
    if (
      id === "phone-impossible" &&
      module === "phone" &&
      local.possibleLength === false
    )
      return hit("Local libphonenumber data", "possibleLength=false.");
    if (id === "phone-voip" && module === "phone") {
      const s = sources.find(
        (x) =>
          __lattice_env.sourceReady(x) &&
          ["voip", "fixedvoip", "virtual"].includes(__lattice_env.exactType(x)),
      );
      if (s) return hit(s.name, `Provider line type=${__lattice_env.exactType(s)}.`);
    }
    if (id === "phone-complaints") {
      const s = sources.find(
        (x) => __lattice_env.sourceReady(x) && /ftc/i.test(String(x.name)),
      );
      if (module === "phone" && s && Number(s.data?.matchCount) > 0)
        return hit(s.name, `FTC match count=${s.data.matchCount}.`);
    }
    if (id === "ip-abuse") {
      const s = __lattice_env.scoreSource(raw, "abuseipdb"),
        d = s?.data || {};
      if (
        (module === "ip" || module === "network") &&
        __lattice_env.sourceReady(s) &&
        (Number(d.abuseConfidenceScore) > 0 || Number(d.totalReports) > 0)
      )
        return hit(
          s.name,
          `Abuse confidence=${d.abuseConfidenceScore ?? 0}; reports=${d.totalReports ?? 0}.`,
        );
    }
    if (id === "ip-otx") {
      const s = __lattice_env.scoreSource(raw, "alienvault otx");
      if (
        (module === "ip" || module === "network") &&
        __lattice_env.sourceReady(s) &&
        Number(s.data?.pulseCount) > 0
      )
        return hit(s.name, `Pulse count=${s.data.pulseCount}.`);
    }
    if (id === "ip-network-type" && (module === "ip" || module === "network")) {
      const s = sources.find((x) => __lattice_env.sourceReady(x) && __lattice_env.explicitNetworkType(x));
      if (s)
        return hit(
          s.name,
          `Normalized network type=${__lattice_env.explicitNetworkType(s)}.`,
        );
    }
    if (id === "ip-exposed-services") {
      const s = __lattice_env.scoreSource(raw, "shodan");
      if (
        (module === "ip" || module === "network") &&
        __lattice_env.sourceReady(s) &&
        Array.isArray(s.data?.ports) &&
        s.data.ports.length
      )
        return hit(
          s.name,
          `${s.data.ports.length} public port${s.data.ports.length === 1 ? "" : "s"} observed.`,
        );
    }
    if (id === "ip-public-observation") {
      const s = __lattice_env.scoreSource(raw, "urlscan");
      if (
        (module === "ip" || module === "network") &&
        __lattice_env.sourceReady(s) &&
        (Number(s.data?.total) > 0 ||
          (Array.isArray(s.data?.results) && s.data.results.length))
      )
        return hit(
          s.name,
          `Public observation count=${s.data?.total ?? s.data.results.length}.`,
        );
    }
    if (id === "username-scholarly-candidate") {
      const s = __lattice_env.scoreSource(raw, "openalex");
      if (
        module === "username" &&
        __lattice_env.sourceReady(s) &&
        Array.isArray(s.data?.candidates) &&
        s.data.candidates.length
      )
        return hit(
          s.name,
          `${s.data.candidates.length} scholarly candidate${s.data.candidates.length === 1 ? "" : "s"} returned.`,
        );
    }
    if (id === "username-url-catalog-candidate" && module === "username") {
      const n = (local.catalogScan?.candidateMatches || []).length;
      if (n)
        return hit(
          "Username URL-status catalog",
          `${n} URL-status candidate${n === 1 ? "" : "s"} returned (unverified).`,
        );
    }
    if (id === "username-wmn-candidate") {
      const s = __lattice_env.scoreSource(raw, "whatsmyname content checks");
      const n = Array.isArray(s?.data?.results)
        ? s.data.results.filter((x) => x && x.status === "candidate").length
        : 0;
      if (module === "username" && __lattice_env.sourceReady(s) && n)
        return hit(s.name, `${n} content-marker candidate${n === 1 ? "" : "s"} matched (unverified).`);
    }
    if (id === "username-maigret-candidate" || id === "username-sherlock-candidate") {
      const s = __lattice_env.scoreSource(raw, id === "username-maigret-candidate" ? "maigret catalog checks" : "sherlock catalog checks");
      const n = Array.isArray(s?.data?.results)
        ? s.data.results.filter((x) => x && x.status === "candidate").length
        : 0;
      if (module === "username" && __lattice_env.sourceReady(s) && n)
        return hit(s.name, `${n} documented candidate signal${n === 1 ? "" : "s"} returned (unverified).`);
    }
    if (id === "email-holehe-signup") {
      const s = __lattice_env.scoreSource(raw, "holehe email checks");
      const n = Array.isArray(s?.data?.results)
        ? s.data.results.filter((x) => x && x.state === "reported").length
        : 0;
      if (module === "email" && __lattice_env.sourceReady(s) && n)
        return hit(s.name, `${n} provider module${n === 1 ? "" : "s"} reported signup indicators (unverified).`);
    }
    if (id === "image-gps") {
      const m = local.metadataSummary || {};
      if (
        module === "image" &&
        Number.isFinite(m.latitude?.value) &&
        Number.isFinite(m.longitude?.value)
      )
        return hit(
          "Local image metadata",
          "Valid latitude and longitude fields are present.",
        );
    }
    if (id === "image-device") {
      const m = local.metadataSummary || {};
      const k = ["cameraMake", "cameraModel", "lensModel", "software"].find(
        (x) => __lattice_env.nonBlank(m[x] && typeof m[x] === "object" && "value" in m[x] ? m[x].value : m[x]),
      );
      if (module === "image" && k)
        return hit("Local image metadata", `${__lattice_env.nice(k)} field is present.`);
    }
    if (id === "image-match") {
      const wm = __lattice_env.scoreSource(raw, "wikimedia commons exact"),
        ci = __lattice_env.scoreSource(raw, "circl hashlookup");
      if (
        module === "image" &&
        __lattice_env.sourceReady(wm) &&
        Array.isArray(wm.data?.matches) &&
        wm.data.matches.length
      )
        return hit(
          wm.name,
          `${wm.data.matches.length} exact-hash match${wm.data.matches.length === 1 ? "" : "es"} returned.`,
        );
      if (module === "image" && __lattice_env.sourceReady(ci) && ci.data?.knownFile === true)
        return hit(ci.name, "knownFile=true.");
    }
    return null;
  };

  __lattice_env.emailSourceHasMeaningfulEvidence = function emailSourceHasMeaningfulEvidence(source) {
    return __lattice_env.sourceHasMeaningfulEvidence(source, "email");
  };

  __lattice_env.localRiskEvidence = function localRiskEvidence(raw) {
    const l = raw?.data?.local || {};
    if (raw?.source === "email")
      return (
        (typeof l.disposableDomain === "boolean" && l.disposableDomain === true) ||
        (["null_mx", "nxdomain"].includes(l.mxStatus) || (l.mxStatus === "empty" && l.addressFallbackChecked === true && l.addressFallbackPossible !== true))
      );
    if (raw?.source === "phone")
      return l.validNumberingPlanRange === false || l.possibleLength === false;
    if (raw?.source === "image") {
      const m = l.metadataSummary || {};
      return ["latitude", "longitude", "cameraMake", "cameraModel", "lensModel", "software"].some((k) =>
        __lattice_env.nonBlank(m[k] && typeof m[k] === "object" && "value" in m[k] ? m[k].value : m[k]),
      );
    }
    return false;
  };

  __lattice_env.riskHasEvidence = function riskHasEvidence(raw) {
    if (!raw) return false;
    if (__lattice_env.sourcesOf(raw).some((source) => source.crossModule ? __lattice_env.positiveBreachEvidence(source) : __lattice_env.sourceHasMeaningfulEvidence(source, raw.source)))
      return true;
    return __lattice_env.localRiskEvidence(raw);
  };

  __lattice_env.evaluateRules = function evaluateRules(raw) {
    if (!__lattice_env.riskHasEvidence(raw)) return [];
    return __lattice_env.RULES.filter(
      (x) =>
        __lattice_env.ruleState(x).enabled &&
        (x.module === raw?.source || x.module === "all"),
    )
      .map((x) => {
        const match = __lattice_env.ruleMatch(x.id, raw);
        return match
          ? {
              id: x.id,
              title: x.title,
              points: __lattice_env.ruleState(x).points,
              condition: x.condition,
              source: match.source,
              observation: match.observation,
            }
          : null;
      })
      .filter(Boolean);
  };

  // Risk Intelligence: configurable tier thresholds, rule categories, scoring profiles.
  __lattice_env.RISK_TIER_STORE = "lattice.riskTiers.v1";
  __lattice_env.DEFAULT_TIERS = { moderate: 25, elevated: 50, high: 75 };
  __lattice_env.normalizeTiers = function normalizeTiers(t) {
    const d = __lattice_env.DEFAULT_TIERS, n = (v, f) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.max(1, Math.min(100, x)) : f; };
    let m = n(t?.moderate, d.moderate), e = n(t?.elevated, d.elevated), h = n(t?.high, d.high);
    if (e <= m) e = Math.min(100, m + 1);
    if (h <= e) h = Math.min(100, e + 1);
    if (e >= h) e = h - 1;
    if (m >= e) m = e - 1;
    return { moderate: m, elevated: e, high: h };
  };
  __lattice_env.loadRiskTiers = function loadRiskTiers() {
    try { return __lattice_env.normalizeTiers(JSON.parse((window.LatticeStore || window.localStorage).getItem(__lattice_env.RISK_TIER_STORE) || "{}")); }
    catch (_) { return { ...__lattice_env.DEFAULT_TIERS }; }
  };
  __lattice_env.saveRiskTiers = function saveRiskTiers() {
    try { (window.LatticeStore || window.localStorage).setItem(__lattice_env.RISK_TIER_STORE, JSON.stringify(__lattice_env.riskTiers)); } catch (_) {}
  };
  __lattice_env.tierFor = function tierFor(score) {
    const t = __lattice_env.riskTiers || __lattice_env.DEFAULT_TIERS;
    return score >= t.high ? "High" : score >= t.elevated ? "Elevated" : score >= t.moderate ? "Moderate" : "Low";
  };
  __lattice_env.RISK_CATEGORIES = [
    { id: "exposure", label: "Breach exposure", rules: ["cross-module-breach", "email-breach", "email-hibp", "email-intelbase-exposure"] },
    { id: "integrity", label: "Identifier integrity", rules: ["email-disposable", "email-no-mx", "email-reputation", "phone-invalid", "phone-provider-invalid", "phone-impossible", "phone-voip", "phone-complaints"] },
    { id: "infrastructure", label: "Network & infrastructure", rules: ["ip-abuse", "ip-otx", "ip-network-type", "ip-exposed-services", "ip-public-observation"] },
    { id: "footprint", label: "Public footprint", rules: ["email-public-profile", "username-scholarly-candidate", "username-url-catalog-candidate", "username-wmn-candidate", "username-maigret-candidate", "username-sherlock-candidate", "email-holehe-signup"] },
    { id: "media", label: "Media metadata", rules: ["image-gps", "image-device", "image-match"] },
  ];
  __lattice_env.categoryOf = function categoryOf(ruleId) {
    return __lattice_env.RISK_CATEGORIES.find((c) => c.rules.includes(ruleId)) || { id: "other", label: "Other" };
  };
  // Profiles multiply each rule's default weight per category. Unverified catalog candidates are the
  // weakest signals, so the Conservative profile zeroes them.
  __lattice_env.RISK_PROFILES = [
    { id: "balanced", label: "Balanced", note: "Shipped default weights.", weights: {} },
    { id: "exposure", label: "Exposure-weighted", note: "Breach exposure ×1.5, footprint ×0.5.", weights: { exposure: 1.5, footprint: 0.5 } },
    { id: "integrity", label: "Integrity-weighted", note: "Identifier integrity and network ×1.4.", weights: { integrity: 1.4, infrastructure: 1.4 } },
    { id: "conservative", label: "Conservative", note: "Unverified footprint candidates score 0.", weights: { footprint: 0 } },
  ];
  __lattice_env.applyRiskProfile = function applyRiskProfile(id) {
    const p = __lattice_env.RISK_PROFILES.find((x) => x.id === id);
    if (!p) return false;
    __lattice_env.RULES.forEach((r) => {
      const w = p.weights[__lattice_env.categoryOf(r.id).id];
      __lattice_env.riskRules[r.id] = { enabled: true, points: Math.max(0, Math.min(100, Math.round(r.points * (w === undefined ? 1 : w)))) };
    });
    __lattice_env.saveRiskRules();
    return true;
  };
  __lattice_env.activeRiskProfile = function activeRiskProfile() {
    return (__lattice_env.RISK_PROFILES.find((p) => __lattice_env.RULES.every((r) => {
      const st = __lattice_env.ruleState(r), w = p.weights[__lattice_env.categoryOf(r.id).id];
      return st.enabled && st.points === Math.max(0, Math.min(100, Math.round(r.points * (w === undefined ? 1 : w))));
    })) || { id: "custom", label: "Custom" });
  };

  __lattice_env.scoreRaw = function scoreRaw(raw) {
    if (!__lattice_env.riskHasEvidence(raw))
      return {
        scored: false,
        score: null,
        level: "Not scored — insufficient data",
        drivers: [],
        hits: [],
        reason:
          "No completed or meaningful local check supports a review-priority score.",
      };
    const hits = __lattice_env.evaluateRules(raw),
      score = Math.min(
        100,
        hits.reduce((sum, x) => sum + Number(x.points || 0), 0),
      );
    if (hits.length === 0) return {
      scored: false, score: null, level: "Not scored — no matched review signals", drivers: [], hits: [],
      reason: "No configured review signal matched. This is not proof of safety or absence of risk."
    };
    const level = __lattice_env.tierFor(score);
    const coverage = __lattice_env.sourcesOf(raw);
    const drivers = hits.map((x) => ({
      label: x.title,
      matchedRule: true,
      points: x.points,
      source: x.source,
      observation: x.observation,
      ruleId: x.id,
      category: __lattice_env.categoryOf(x.id).id,
    }));
    if (
      coverage.some((x) =>
        window.LatticeSourceGroup(x) === "unavailable",
      )
    )
      drivers.push({
        label: "Unavailable checks (not scored)",
        points: 0,
        source: "Coverage",
        observation:
          "Unavailable checks remain unknown and do not lower or raise the score.",
      });
    if (
      coverage.some((x) =>
        ["not_checked", "not_configured", "pending"].includes(x.status),
      )
    )
      drivers.push({
        label: "Not-run checks (not scored)",
        points: 0,
        source: "Coverage",
        observation:
          "Checks that did not run remain unknown and do not imply low risk.",
      });
    return {
      scored: true,
      score,
      level,
      drivers,
      hits,
      reason:
        "Configurable matched signals only; this is a review-priority indicator, not proof of identity or wrongdoing.",
    };
  };
    return function initializeSection() {

  __lattice_env.RISK_STORE = "lattice.riskRules.v1";

  __lattice_env.RULES = [
    {
      id: "cross-module-breach",
      module: "all",
      title: "Cross-module breach exposure context",
      condition:
        "A breach provider returned indexed exposure context for an email discovered during a non-email module.",
      points: 24,
    },
    {
      id: "email-disposable",
      module: "email",
      title: "Disposable email domain",
      condition:
        "The local domain reference explicitly classifies the domain as disposable.",
      points: 28,
    },
    {
      id: "email-no-mx",
      module: "email",
      title: "No usable MX records",
      condition:
        "DNS returned null MX or NXDOMAIN, or no MX and no A/AAAA fallback after both record types were checked.",
      points: 25,
    },
    {
      id: "email-breach",
      module: "email",
      title: "Provider-reported breach names returned",
      condition:
        "XposedOrNot returned one or more breach names.",
      points: 24,
    },
    {
      id: "email-reputation",
      module: "email",
      title: "Email reputation signal",
      condition:
        "EmailRep explicitly reports suspicious or high-risk reputation fields.",
      points: 18,
    },
    {
      id: "email-hibp",
      module: "email",
      title: "Indexed breach records returned",
      condition: "HIBP returned one or more normalized breach records.",
      points: 24,
    },
    {
      id: "email-intelbase-exposure",
      module: "email",
      title: "Email exposure context returned",
      condition: "IntelBase explicitly reports breach counts or named sources.",
      points: 24,
    },
    {
      id: "email-public-profile",
      module: "email",
      title: "Public profile candidate returned",
      condition:
        "GitHub or Gravatar returned an explicit profile count or profile field.",
      points: 8,
    },
    {
      id: "phone-invalid",
      module: "phone",
      title: "Numbering-plan validation failed",
      condition:
        "The local numbering-plan library explicitly marked the number invalid.",
      points: 24,
    },
    {
      id: "phone-provider-invalid",
      module: "phone",
      title: "Provider validation marked number invalid",
      condition:
        "An optional phone provider explicitly returned valid=false.",
      points: 24,
    },
    {
      id: "phone-impossible",
      module: "phone",
      title: "Number length is not possible",
      condition:
        "The local numbering-plan library explicitly rejected the number length.",
      points: 20,
    },
    {
      id: "phone-voip",
      module: "phone",
      title: "Virtual-line signal",
      condition:
        "A validation provider explicitly returned a VoIP, fixed-VoIP, or virtual line type.",
      points: 18,
    },
    {
      id: "phone-complaints",
      module: "phone",
      title: "Public reported-call data returned",
      condition: "The FTC response explicitly returned a positive match count.",
      points: 20,
    },
    {
      id: "ip-abuse",
      module: "ip",
      title: "Abuse-report context returned",
      condition:
        "AbuseIPDB explicitly returned a non-zero confidence score or report count.",
      points: 30,
    },
    {
      id: "ip-otx",
      module: "ip",
      title: "Threat-intelligence pulses found",
      condition: "AlienVault OTX explicitly returned a positive pulse count.",
      points: 20,
    },
    {
      id: "ip-network-type",
      module: "ip",
      title: "Network-type review signal",
      condition:
        "A normalized provider field explicitly identifies VPN, proxy, Tor, or datacenter hosting.",
      points: 18,
    },
    {
      id: "ip-exposed-services",
      module: "ip",
      title: "Public service ports observed",
      condition: "Shodan explicitly returned one or more ports.",
      points: 14,
    },
    {
      id: "ip-public-observation",
      module: "ip",
      title: "Public scan observation exists",
      condition:
        "urlscan explicitly returned a positive result count or result list.",
      points: 7,
    },
    {
      id: "username-scholarly-candidate",
      module: "username",
      title: "Scholarly-name candidate",
      condition: "OpenAlex explicitly returned one or more candidate records.",
      points: 6,
    },
    {
      id: "username-url-catalog-candidate",
      module: "username",
      title: "URL-status catalog candidate",
      condition:
        "The optional URL-status catalog returned an unverified candidate; this configurable review-priority rule defaults to 6 points, not proof of an account or identity.",
      points: 6,
    },
    {
      id: "username-wmn-candidate",
      module: "username",
      title: "WhatsMyName content-marker candidate",
      condition:
        "Community-supplied WhatsMyName page markers matched one or more sites.",
      points: 6,
    },
    {
      id: "username-maigret-candidate",
      module: "username",
      title: "Maigret catalog candidate",
      condition:
        "A supported Maigret rule returned a documented positive signal for one or more sites.",
      points: 6,
    },
    {
      id: "username-sherlock-candidate",
      module: "username",
      title: "Sherlock catalog candidate",
      condition:
        "A supported Sherlock rule returned a documented positive signal for one or more sites.",
      points: 6,
    },
    {
      id: "email-holehe-signup",
      module: "email",
      title: "Holehe signup-indicator candidate",
      condition:
        "One or more content-inspected Holehe modules reported a signup indicator (unverified).",
      points: 6,
    },
    {
      id: "image-gps",
      module: "image",
      title: "Embedded coordinates found",
      condition: "Local metadata contains valid latitude and longitude values.",
      points: 28,
    },
    {
      id: "image-device",
      module: "image",
      title: "Camera or device metadata found",
      condition:
        "Local metadata contains explicit camera, lens, or software fields.",
      points: 10,
    },
    {
      id: "image-match",
      module: "image",
      title: "Exact public file-hash match",
      condition:
        "A hash provider explicitly returned a match or known-file flag.",
      points: 18,
    },
  ];

  __lattice_env.riskRules = __lattice_env.loadRiskRules();
  __lattice_env.riskTiers = __lattice_env.loadRiskTiers();
    };
  });
})(window.__LatticeFrontend);
