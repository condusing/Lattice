// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  __lattice_env.hasMeaningfulObject = function hasMeaningfulObject(value) {
    if (Array.isArray(value)) return value.length > 0;
    if (!value || typeof value !== "object") return __lattice_env.nonBlank(value);
    return Object.entries(value).some(([k, v]) =>
      !["note", "notice", "message", "privacy", "caveat"].includes(
        String(k).toLowerCase(),
      ) &&
      (Array.isArray(v) ? v.length > 0 : __lattice_env.nonBlank(v)),
    );
  };

  __lattice_env.usernameSourceHasMeaningfulData = function usernameSourceHasMeaningfulData(source) {
    const d = source?.data, name = String(source?.name || "").toLowerCase();
    if (Array.isArray(d)) return d.length > 0;
    if (!d || typeof d !== "object") return false;
    if (name.includes("npm"))
      return Number(d.total) > 0 && Array.isArray(d.packages) && d.packages.length > 0;
    if (name.includes("stack overflow"))
      return Array.isArray(d.candidates) && d.candidates.length > 0;
    if (name.includes("openalex"))
      return Array.isArray(d.candidates) && d.candidates.length > 0;
    // Catalog-adapter records are meaningful ONLY when at least one entry is
    // a candidate. not_found / blocked / unavailable / not-checked results
    // are never treated as meaningful username evidence.
    if (name.includes("catalog checks") || name.includes("whatsmyname"))
      return Array.isArray(d.results) && d.results.some((x) => x && x.status === "candidate");
    return [
      "login",
      "username",
      "name",
      "id",
      "did",
      "handle",
      "profile",
      "url",
    ].some((key) => __lattice_env.nonBlank(d[key]));
  };

  __lattice_env.positiveBreachEvidence = function positiveBreachEvidence(source) {
    if (!__lattice_env.sourceData(source)) return false;
    const d = source.data || {};
    return (Array.isArray(d.breachCategories) && d.breachCategories.length > 0) ||
      (Array.isArray(d.breaches) && d.breaches.length > 0) ||
      (__lattice_env.hasNumericValue(d.dataBreachAmount) && Number(d.dataBreachAmount) > 0) ||
      (Array.isArray(d.dataBreachRecords) && d.dataBreachRecords.length > 0) ||
      (Array.isArray(d.records) && d.records.some(x => x && typeof x.breachName === "string" && x.breachName.trim())) ||
      (__lattice_env.hasNumericValue(d.stealerLogCount) && Number(d.stealerLogCount) > 0) || d.stealerLogsCompromised === true;
  };

  __lattice_env.phoneSourceHasMeaningfulData = function phoneSourceHasMeaningfulData(source) {
    const d = source?.data;
    if (!d || typeof d !== "object") return false;
    const name = String(source?.name || "").toLowerCase();
    if (name.includes("ftc"))
      return __lattice_env.hasNumericValue(d.matchCount) && __lattice_env.nonBlank(d.fetchedAt);
    return [
      "valid",
      "country",
      "countryCode",
      "region",
      "location",
      "city",
      "carrier",
      "lineType",
      "line_type",
      "phone_type",
    ].some((key) => __lattice_env.nonBlank(d[key]));
  };

  __lattice_env.ipSourceHasMeaningfulData = function ipSourceHasMeaningfulData(source) {
    const d = source?.data;
    if (!d || typeof d !== "object") return false;
    const name = String(source?.name || "").toLowerCase();
    if (name.includes("urlscan"))
      return __lattice_env.hasNumericValue(d.total) || (Array.isArray(d.results) && d.results.length > 0);
    if (name.includes("otx")) return __lattice_env.hasNumericValue(d.pulseCount);
    if (name.includes("certificate")) return __lattice_env.hasNumericValue(d.total) || (Array.isArray(d.names) && d.names.length > 0);
    return __lattice_env.hasMeaningfulObject(d);
  };

  __lattice_env.sourceHasMeaningfulEvidence = function sourceHasMeaningfulEvidence(source, module) {
    if (!__lattice_env.sourceData(source)) return false;
    if (module === "username") return __lattice_env.usernameSourceHasMeaningfulData(source);
    if (module === "phone") return __lattice_env.phoneSourceHasMeaningfulData(source);
    if (module === "ip" || module === "network") return __lattice_env.ipSourceHasMeaningfulData(source);
    if (module === "email") {
      const d = source.data || {}, name = String(source.name || "").toLowerCase();
      if (name.includes("emailrep"))
        return typeof d.suspicious === "boolean" || ["none", "low", "medium", "high"].includes(String(d.reputation || "").toLowerCase());
      if (name.includes("xposedornot")) return Array.isArray(d.breachCategories) && d.breachCategories.length > 0;
      if (name.includes("have i been pwned")) return Array.isArray(d.breaches) && d.breaches.length > 0;
      if (name.includes("gravatar")) return __lattice_env.nonBlank(d.displayName) || __lattice_env.nonBlank(d.profile);
      if (name.includes("github public email search")) return Array.isArray(d.users) && d.users.length > 0;
      if (name.includes("github public commit")) return Array.isArray(d.commits) && d.commits.length > 0;
      if (name.includes("holehe")) return Array.isArray(d.results) && d.results.some(x => x.state === "reported");
      return __lattice_env.hasMeaningfulObject(d);
    }
    return __lattice_env.hasMeaningfulObject(source.data);
  };

  __lattice_env.nice = function nice(value) {
    return String(value ?? "")
      .replace(/([a-z\d])([A-Z])/g, "$1 $2")
      .replace(/[_-]/g, " ")
      .replace(/^./, (c) => c.toUpperCase());
  };
    return function initializeSection() {

  __lattice_env.$ = (s) => document.querySelector(s);
  __lattice_env.$$ = (s) => Array.from(document.querySelectorAll(s));

  __lattice_env.content = __lattice_env.$(".main .content");
  __lattice_env.nav = __lattice_env.$("#module-nav");
  __lattice_env.results = __lattice_env.$("#results");

  if (!__lattice_env.content || !__lattice_env.nav || !__lattice_env.results) return false;

  __lattice_env.STORE = "lattice.analytics.v1";
  __lattice_env.SESSION_STORE = "lattice.analytics.session.v1";

  __lattice_env.PREFS = "lattice.historyPrefs.v1";

  __lattice_env.MODULES = [
    {
      id: "username",
      label: "Username",
      sources: [
        ["WhatsMyName", "Automatic content-marker adapter in local-server mode; 510 of 691 bundled definitions; unverified candidates", "https://github.com/WebBreacher/WhatsMyName"],
        ["Maigret definitions (adapter)", "Automatic full declarative catalog in local-server mode; runnable definitions use the bundled request plan, while upstream-disabled or non-HTTPS transports remain not checked", "https://github.com/soxoj/maigret"],
        ["Sherlock definitions (adapter)", "Automatic full declarative catalog in local-server mode; 474 of 481 bundled HTTPS definitions are queued through the bounded adapter", "https://github.com/sherlock-project/sherlock"],
        ["GitHub", "Public profile API", "https://github.com/"],
        ["GitLab", "Public profile API", "https://gitlab.com/"],
        ["Reddit", "Public profile API", "https://www.reddit.com/"],
        ["Chess.com", "Player profile API", "https://www.chess.com/"],
        ["Hacker News", "Public profile API", "https://news.ycombinator.com/"],
        ["npm", "Package maintainer index", "https://www.npmjs.com/"],
        ["Bluesky", "Public actor API", "https://bsky.app/"],
        ["DEV Community", "Public profile API", "https://dev.to/"],
        ["Lichess", "Player profile API", "https://lichess.org/"],
        ["Codeberg", "Public profile API", "https://codeberg.org/"],
        ["Mastodon", "Public profile API", "https://mastodon.social/"],
        ["Keybase", "Public profile API", "https://keybase.io/"],
        ["Codewars", "Public profile API", "https://www.codewars.com/"],
        ["Wikipedia", "Public user index", "https://www.wikipedia.org/"],
        ["Stack Exchange", "Public profile API", "https://stackexchange.com/"],
        ["OpenAlex", "Public scholarly author index", "https://openalex.org/"],
      ],
    },
    {
      id: "email",
      label: "Email",
      sources: [
        ["Holehe", "Automatic Holehe modules in local-server mode; unsupported and failed checks remain unknown", "https://github.com/megadose/holehe"],
        ["Google DNS", "MX / TXT / DMARC records", "https://dns.google/"],
        ["Cloudflare DNS", "MX fallback records", "https://1.1.1.1/"],
        ["XposedOrNot", "Provider-reported breach names", "https://xposedornot.com/"],
        ["Gravatar", "SHA-256 public profile lookup", "https://gravatar.com/"],
        ["GitHub", "Public profile search", "https://github.com/search"],
        ["Hunter", "Optional verifier", "https://hunter.io/"],
        [
          "Have I Been Pwned",
          "Optional local breach database query",
          "https://haveibeenpwned.com/",
        ],
        [
          "IntelBase.is",
          "Optional email intelligence and exposure query",
          "https://intelbase.is/",
        ],
        [
          "EmailRep",
          "Public reputation and exposure context",
          "https://emailrep.io/",
        ],
      ],
    },
    {
      id: "phone",
      label: "Phone",
      sources: [
        [
          "libphonenumber",
          "Local numbering-plan metadata",
          "https://github.com/google/libphonenumber",
        ],
        [
          "FTC",
          "Public reported-call data",
          "https://www.ftc.gov/policy-notices/open-government/data-sets/do-not-call-data",
        ],
        [
          "FCC Consumer Complaints",
          "Public complaint-data portal",
          "https://opendata.fcc.gov/",
        ],
        ["NANPA", "North American numbering plan", "https://www.nanpa.com/"],
        [
          "ITU",
          "International numbering resources",
          "https://www.itu.int/en/ITU-T/inr/Pages/default.aspx",
        ],
        [
          "Abstract API",
          "Optional validation",
          "https://www.abstractapi.com/phone-validation-api",
        ],
        ["NumVerify", "Optional validation", "https://numverify.com/"],
        ["Veriphone", "Optional static validation", "https://veriphone.io/"],
        [
          "FreeCarrierLookup",
          "Manual carrier reference",
          "https://freecarrierlookup.com/",
        ],
      ],
    },
    {
      id: "ip",
      label: "IP / Domain",
      sources: [
        [
          "Google DNS",
          "A / AAAA / MX / NS / TXT records",
          "https://dns.google/",
        ],
        ["Cloudflare DNS", "Public DNS fallback", "https://1.1.1.1/"],
        ["IPWho", "Approximate network context", "https://ipwho.is/"],
        ["RIPEstat", "Allocation and ASN context", "https://stat.ripe.net/"],
        ["urlscan.io", "Existing public observations", "https://urlscan.io/"],
        [
          "Certificate Transparency",
          "Public certificate records",
          "https://crt.sh/",
        ],
        [
          "VirusTotal",
          "Optional reputation context",
          "https://www.virustotal.com/",
        ],
        ["Shodan", "Optional host context", "https://www.shodan.io/"],
        ["AbuseIPDB", "Optional abuse reports", "https://www.abuseipdb.com/"],
        [
          "SecurityTrails",
          "Optional DNS history",
          "https://securitytrails.com/",
        ],
        [
          "AlienVault OTX",
          "Public threat-intelligence context",
          "https://otx.alienvault.com/",
        ],
      ],
    },
    {
      id: "image",
      label: "Image",
      sources: [
        [
          "exifr",
          "Local EXIF / IPTC / XMP parser",
          "https://github.com/MikeKovarik/exifr",
        ],
        [
          "SHA-256",
          "Local exact-file hash",
          "https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest",
        ],
        [
          "CIRCL Hashlookup",
          "Public exact-hash database",
          "https://hashlookup.circl.lu/",
        ],
        [
          "Wikimedia Commons",
          "Optional exact-hash lookup",
          "https://commons.wikimedia.org/",
        ],
        [
          "OpenStreetMap",
          "Optional GPS reverse geocode",
          "https://www.openstreetmap.org/",
        ],
        ["ExifTool", "Optional local parser", "https://exiftool.org/"],
        ["Google Lens", "Manual visual research", "https://lens.google.com/"],
        ["TinEye", "Manual visual research", "https://tineye.com/"],
      ],
    },
  ];

  __lattice_env.SHARED_SOURCES = [
    [
      "XposedOrNot",
      "Automatic bounded cross-module breach-name lookup",
      "https://xposedornot.com/",
    ],
    [
      "Have I Been Pwned",
      "Additional indexed breach records when a local HIBP key is configured",
      "https://haveibeenpwned.com/",
    ],
    [
      "IntelBase.is",
      "Additional summarized breach context when configured; stealer logs disabled",
      "https://intelbase.is/",
    ],
  ];

  // The disclosure list is derived from the same adapter source used by the
  // registry and username module.  Missing rows are added rather than
  // duplicating provider names by hand.
  __lattice_env.PROVIDER_ADAPTERS = window.LatticeProviderAdapters?.adapters || [];
  const usernameSources = __lattice_env.MODULES.find((m) => m.id === "username")?.sources;
  if (Array.isArray(usernameSources)) {
    const disclosed = new Set(usernameSources.map((x) => String(x[0]).toLowerCase()));
    for (const adapter of __lattice_env.PROVIDER_ADAPTERS) {
      if (adapter.module !== "username" || disclosed.has(String(adapter.name).toLowerCase())) continue;
      usernameSources.push([
        adapter.name,
        `${adapter.method} ${adapter.catalogMode} adapter; ${adapter.disclosure}`,
        adapter.sourceReference || adapter.endpoint,
      ]);
    }
  }

  __lattice_env.modulesById = Object.fromEntries([...__lattice_env.MODULES, {id:"crypto", label:"Crypto"}, {id:"text", label:"Text"}, {id:"deep", label:"Deep Dive"}].map((x) => [x.id, x]));

  __lattice_env.sourceData = (s) =>
    !!s &&
    ["ok", "data", "complete"].includes(String(s.status || "").toLowerCase()) &&
    s.data !== null &&
    s.data !== undefined;

  __lattice_env.nonBlank = (v) =>
    v !== null &&
    v !== undefined &&
    (typeof v !== "string" || v.trim() !== "");

  __lattice_env.hasNumericValue = v => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)));

  __lattice_env.sourcesOf = (r) =>
    Array.isArray(r?.data?.sources) ? r.data.sources : [];

  __lattice_env.findSource = (r, name) =>
    __lattice_env.sourcesOf(r).find((s) =>
      String(s.name || "")
        .toLowerCase()
        .includes(name),
    );

  __lattice_env.value = (o, ...keys) => {
    for (const k of keys) {
      if (o && o[k] !== undefined && o[k] !== null) return o[k];
    }
    return null;
  };

  __lattice_env.num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  __lattice_env.esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );

  __lattice_env.fmt = (n) => new Intl.NumberFormat().format(Number(n) || 0);
    };
  });
})(window.__LatticeFrontend);
