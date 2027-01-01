'use strict';
/*
 * Lattice source families: an independent-source score for every link and
 * finding.
 *
 * Sources that share upstream data are one family. Several breach indexes
 * resell or re-index the same dumps, so they are one family. Several username
 * catalogs (WhatsMyName, Maigret, Sherlock, the URL catalog) probe the same
 * site URL, so a hit on github.com is the GitHub family whichever catalog
 * reported it, and the GitHub API reports the same GitHub data. Google and
 * Cloudflare DNS answer from the same zone. Explorers read the same chain.
 *
 * The score counts distinct families that positively support a value. It is
 * descriptive only:
 *   - repeated payloads from one family never add (payload repetition is not
 *     corroboration);
 *   - unknown, unavailable, blocked or not-checked sources contribute nothing,
 *     and are never counted against a value;
 *   - your own input and Lattice-generated guesses are listed but never count;
 *   - nothing here promotes a candidate to identity or changes a
 *     classification. Callers display it; they do not act on it.
 *
 * Usable from Node and the browser (window.LatticeSourceFamilies). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeSourceFamilies = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  // counts:false families are shown for transparency but never add to the score.
  var FAMILIES = {
    'analyst-input': { label: 'Your input', upstream: 'The text, file or identifier you supplied, and values Lattice parsed from it on this device.', counts: false },
    'lattice-guess': { label: 'Lattice-generated guesses', upstream: 'Variants, permutations and pivots Lattice generated itself. A guess is not a report.', counts: false },
    'lattice-rule': { label: 'Lattice correlation rule', upstream: 'A Lattice rule inferred this link from other records; a rule is not a source.', counts: false },
    'lattice-note': { label: 'Lattice note', upstream: 'Coverage and status notes, not evidence.', counts: false },
    'unattributed': { label: 'Unattributed module link', upstream: 'A module emitted this link without naming a source.', counts: false },
    'lattice-reference': { label: 'Bundled reference data', upstream: 'Reference lists shipped with Lattice, such as the disposable-domain set.', counts: true },
    'username-catalogs': { label: 'Username site catalogs', upstream: 'WhatsMyName, Maigret, Sherlock and the URL catalog probe the same public profile URLs; together they are one family when the site is not known.', counts: true },
    'holehe': { label: 'Holehe registration checks', upstream: 'Holehe modules query each platform\u2019s signup or reset flow.', counts: true },
    'digital-footprint': { label: 'Digital Footprint', upstream: 'Digital Footprint registered-platform lookups.', counts: true },
    'profile-fingerprint': { label: 'Profile fingerprint comparison', upstream: 'Display names, avatar hashes and shared third-party links read from the public profiles and compared on this device.', counts: true },
    'self-asserted-links': { label: 'Self-asserted profile links', upstream: 'Links the account owner placed on their own profiles (rel="me", JSON-LD sameAs, API link fields) pointing at each other. Declared by whoever controls the accounts; not verified by any third party. A pair\u2019s declared links count once here, not again as a fingerprint shared link.', counts: true },
    'breach-corpus': { label: 'Breach indexes', upstream: 'HIBP, IntelBase.is, LeakCheck and XposedOrNot index overlapping breach dumps, so they are one family unless a named dataset separates them.', counts: true },
    'openpgp-keyservers': { label: 'OpenPGP keyservers', upstream: 'keys.openpgp.org and the Ubuntu keyserver publish key material uploaded by the key holder.', counts: true },
    'gravatar': { label: 'Gravatar', upstream: 'Gravatar public profile by email hash.', counts: true },
    'orcid': { label: 'ORCID', upstream: 'ORCID public researcher records.', counts: true },
    'emailrep': { label: 'EmailRep', upstream: 'EmailRep reputation context.', counts: true },
    'hunter': { label: 'Hunter', upstream: 'Hunter email verifier.', counts: true },
    'dns': { label: 'DNS', upstream: 'Google and Cloudflare resolvers answer from the same authoritative zone.', counts: true },
    'domain-registry': { label: 'Domain registry (RDAP)', upstream: 'Registry RDAP records for the domain.', counts: true },
    'ip-registry': { label: 'IP registries (RIR RDAP, RIPEstat)', upstream: 'Regional internet registry allocation data, read through RDAP or RIPEstat.', counts: true },
    'ip-geolocation': { label: 'IP geolocation', upstream: 'Approximate IP geolocation database.', counts: true },
    'ct-logs': { label: 'Certificate Transparency', upstream: 'Public CT logs.', counts: true },
    'urlscan': { label: 'urlscan', upstream: 'urlscan.io public scans.', counts: true },
    'alienvault-otx': { label: 'AlienVault OTX', upstream: 'OTX community pulses.', counts: true },
    'shodan': { label: 'Shodan', upstream: 'Shodan internet scans.', counts: true },
    'virustotal': { label: 'VirusTotal', upstream: 'VirusTotal aggregated scanner and passive DNS data.', counts: true },
    'abuseipdb': { label: 'AbuseIPDB', upstream: 'AbuseIPDB community reports.', counts: true },
    'ipinfo': { label: 'IPinfo', upstream: 'IPinfo network geolocation and ASN data.', counts: true },
    'greynoise': { label: 'GreyNoise', upstream: 'GreyNoise internet-scanner sensors.', counts: true },
    'ipqualityscore': { label: 'IPQualityScore', upstream: 'IPQualityScore IP reputation scoring.', counts: true },
    'pulsedive': { label: 'Pulsedive', upstream: 'Pulsedive community and feed indicators.', counts: true },
    'numlookup': { label: 'Numlookup API', upstream: 'Numlookup API number validation.', counts: true },
    'securitytrails': { label: 'SecurityTrails', upstream: 'SecurityTrails passive DNS and WHOIS history.', counts: true },
    'wayback': { label: 'Wayback Machine', upstream: 'Internet Archive captures.', counts: true },
    'blockchain-ledger': { label: 'Blockchain ledger', upstream: 'Explorers and public RPC nodes (Blockchair, Etherscan, Solana, TronGrid, XRPL, Nano, ENS data) read the same public chain.', counts: true },
    'numbering-plan': { label: 'Numbering plan', upstream: 'libphonenumber numbering-plan metadata and area-code tables.', counts: true },
    'veriphone': { label: 'Veriphone', upstream: 'Veriphone carrier and line-type validation.', counts: true },
    'numverify': { label: 'NumVerify / APILayer', upstream: 'NumVerify number validation.', counts: true },
    'abstract-phone': { label: 'Abstract phone validation', upstream: 'Abstract API phone validation.', counts: true },
    'ftc-reports': { label: 'FTC unwanted-call reports', upstream: 'FTC Do Not Call complaint data.', counts: true },
    'image-metadata': { label: 'Image file metadata', upstream: 'EXIF, XMP and IPTC fields read from the file by exifr or ExifTool; both parsers read the same bytes.', counts: true },
    'circl-hashlookup': { label: 'CIRCL hashlookup', upstream: 'CIRCL known-file hash database.', counts: true },
    'wikimedia-commons': { label: 'Wikimedia Commons', upstream: 'Wikimedia Commons file hashes.', counts: true },
    'openstreetmap': { label: 'OpenStreetMap', upstream: 'OpenStreetMap Nominatim geocoding.', counts: true },
    'web-search': { label: 'Web search', upstream: 'DuckDuckGo exact-phrase results.', counts: true },
    'manual-links': { label: 'Manual search links', upstream: 'Links Lattice built for you to open by hand; nothing was fetched.', counts: false },
    'nvidia-summary': { label: 'AI summary', upstream: 'A model summary of the scan; never evidence.', counts: false },
  };

  // Platform name or host label -> one site slug.
  var SITE_ALIASES = {
    x: 'twitter', xtwitter: 'twitter', twitterx: 'twitter', hn: 'hackernews', ycombinator: 'hackernews', chesscom: 'chess',
    dev: 'devto', devcommunity: 'devto', dockerhub: 'docker', mastodonsocial: 'mastodon', speedruncom: 'speedrun',
    wordpresscom: 'wordpress', bookingcom: 'booking', stackoverflow: 'stackexchange', stackexchangecom: 'stackexchange',
    youtu: 'youtube', bsky: 'bluesky', bskyapp: 'bluesky', bskysocial: 'bluesky', npmjs: 'npm', redditcom: 'reddit',
    githubcom: 'github', gitlabcom: 'gitlab', steamcommunity: 'steam', fb: 'facebook', tme: 'telegram', t: 'telegram',
  };
  var SITE_LABEL = {
    github: 'GitHub', gitlab: 'GitLab', reddit: 'Reddit', chess: 'Chess.com', hackernews: 'Hacker News', npm: 'npm', bluesky: 'Bluesky',
    devto: 'DEV Community', lichess: 'Lichess', codeberg: 'Codeberg', mastodon: 'Mastodon', keybase: 'Keybase', codewars: 'Codewars',
    wikipedia: 'Wikipedia', stackexchange: 'Stack Exchange', openalex: 'OpenAlex', docker: 'Docker Hub', roblox: 'Roblox',
    speedrun: 'Speedrun.com', twitter: 'X / Twitter', youtube: 'YouTube', telegram: 'Telegram', steam: 'Steam', facebook: 'Facebook',
  };
  // Keyless username APIs by display name: they read the platform's own data.
  var USERNAME_API_SITE = {
    'github': 'github', 'gitlab': 'gitlab', 'reddit': 'reddit', 'chess.com': 'chess', 'hacker news': 'hackernews',
    'npm maintainer search': 'npm', 'bluesky handle candidate': 'bluesky', 'dev community': 'devto', 'lichess': 'lichess',
    'codeberg': 'codeberg', 'mastodon.social candidate': 'mastodon', 'keybase': 'keybase', 'codewars': 'codewars',
    'wikipedia user': 'wikipedia', 'stack exchange display-name candidates': 'stackexchange', 'stack overflow display-name candidates': 'stackexchange',
    'openalex author candidates': 'openalex', 'docker hub public profile': 'docker', 'roblox username lookup': 'roblox',
    'speedrun.com runner lookup': 'speedrun',
  };
  // Settings provider switches ("module:id") and adapter ids.
  var PROVIDER_IDS = {
    'username:wmn': 'username-catalogs', 'username:maigret': 'username-catalogs', 'username:sherlock': 'username-catalogs',
    'username.url-status': 'username-catalogs', 'username.wmn': 'username-catalogs', 'username.maigret': 'username-catalogs', 'username.sherlock': 'username-catalogs',
    'username:github': 'site:github', 'username:footprint': 'digital-footprint',
    'email:holehe': 'holehe', 'email:hibp': 'breach-corpus', 'email:intelbase': 'breach-corpus', 'email:hunter': 'hunter',
    'email:github': 'site:github', 'email:footprint': 'digital-footprint',
    'phone:veriphone': 'veriphone', 'phone:numverify': 'numverify', 'phone:abstract': 'abstract-phone', 'phone:footprint': 'digital-footprint',
    'ip:shodan': 'shodan', 'ip:abuseipdb': 'abuseipdb', 'ip:virustotal': 'virustotal', 'ip:securitytrails': 'securitytrails',
    'ip:ipinfo': 'ipinfo', 'ip:greynoise': 'greynoise', 'ip:ipqualityscore': 'ipqualityscore', 'ip:pulsedive': 'pulsedive', 'phone:numlookup': 'numlookup',
    'crypto:etherscan': 'blockchain-ledger',
    // Server-side providers (server/providers.cjs exports).
    'server:ftcDailyCheck': 'ftc-reports', 'server:runExifTool': 'image-metadata', 'server:platformFootprint': 'digital-footprint',
    'server:nvidiaSummary': 'nvidia-summary', 'server:profileFingerprints': 'profile-fingerprint', 'server:profileBacklinks': 'self-asserted-links', 'server:usernameScan': 'username-catalogs',
    'server:canary': 'username-catalogs', 'server:wmn': 'username-catalogs', 'server:maigret': 'username-catalogs',
    'server:integratedCatalogs': 'username-catalogs', 'server:holehe': 'holehe',
  };

  // Ordered name rules (lowercased source name). First match wins.
  // site:true means a known site narrows the family to that site.
  var RULES = [
    [/^(?:pasted input|input target|input|your input|local entity extractor|text co-occurrence|url parse|address syntax|web crypto|analyst|linked run|case connection)/, 'analyst-input'],
    [/^rule:/, 'lattice-rule'],
    [/^module:\w+$/, 'unattributed'],
    // A run's own module name on a "searched" link: the value you looked up.
    [/^(?:email|username|phone|ip|crypto|text|image|deep)$/, 'analyst-input'],
    [/permutation candidates|variant checks|handle variants|name variants|handle guess|local generation|locally generated|email local part/, 'lattice-guess'],
    [/^(?:coverage|not present in extracted metadata)$/, 'lattice-note'],
    [/^\w+ module$/, 'unattributed'],
    [/ai summary|nvidia|nemotron/, 'nvidia-summary'],
    [/^manual |search-link generator/, 'manual-links'],
    [/profile backlink|self-asserted link/, 'self-asserted-links'],
    [/profile fingerprint/, 'profile-fingerprint'],
    [/whatsmyname|maigret|sherlock|url catalog|url-status catalog|catalog checks|catalog candidate|integrated catalog|username scan|canary/, 'username-catalogs', true],
    [/holehe/, 'holehe', true],
    [/digital footprint/, 'digital-footprint', true],
    [/have i been pwned|\bhibp\b|intelbase|leakcheck|xposedornot|breach/, 'breach-corpus'],
    [/keys\.openpgp\.org|keyserver|openpgp/, 'openpgp-keyservers'],
    [/gravatar/, 'gravatar'],
    [/orcid/, 'orcid'],
    [/emailrep/, 'emailrep'],
    [/hunter/, 'hunter'],
    [/github/, 'site:github'],
    [/certificate transparency|crt\.sh/, 'ct-logs'],
    [/urlscan/, 'urlscan'],
    [/alienvault|\botx\b/, 'alienvault-otx'],
    [/shodan/, 'shodan'],
    [/virustotal/, 'virustotal'],
    [/abuseipdb/, 'abuseipdb'],
    [/securitytrails/, 'securitytrails'],
    [/ipinfo/, 'ipinfo'],
    [/greynoise/, 'greynoise'],
    [/ipqualityscore/, 'ipqualityscore'],
    [/pulsedive/, 'pulsedive'],
    [/numlookup/, 'numlookup'],
    [/ip registry|ripestat|rir\b|ip rdap/, 'ip-registry'],
    [/domain registry|rdap|whois/, 'domain-registry'],
    [/ip geolocation/, 'ip-geolocation'],
    [/^dns\b|cloudflare dns|google dns|dns resolver|dmarc|mx\/spf|reverse dns|\bptr\b|subdomain/, 'dns'],
    [/wayback/, 'wayback'],
    [/blockchair|etherscan|solana|trongrid|xrp ledger|nano node|recent transactions|blockchain|explorer|mempool|blockstream|\bens\b/, 'blockchain-ledger'],
    [/libphonenumber|numbering/, 'numbering-plan'],
    [/veriphone/, 'veriphone'],
    [/numverify|apilayer/, 'numverify'],
    [/abstract/, 'abstract-phone'],
    [/\bftc\b|unwanted-call/, 'ftc-reports'],
    [/exif|image metadata|\bxmp\b|iptc|gpsdate|datetimeoriginal|creatortool|composite gps/, 'image-metadata'],
    [/circl|hashlookup/, 'circl-hashlookup'],
    [/wikimedia/, 'wikimedia-commons'],
    [/openstreetmap|nominatim/, 'openstreetmap'],
    [/duckduckgo|web exact-phrase|web search/, 'web-search'],
    [/local domain reference|disposable-domain|bundled/, 'lattice-reference'],
  ];

  // Statuses that never contribute (unknown is not negative, and not support).
  var NO_SUPPORT = /^(?:unknown|unavailable|error|failed|blocked|rate_limited|rate-limited|timeout|cancelled|canceled|skipped|not_checked|not-checked|not_configured|not_run|empty|negative|not_found|not-found|malformed|catch-all|catch_all|filtered|invalid_request|deleted|suspended)$/i;

  function slug(v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 60); }
  function siteSlugFromHost(host) {
    var parts = String(host || '').toLowerCase().replace(/^(?:www|m|mobile)\./, '').split('.').filter(Boolean);
    if (parts.length < 2) return parts[0] ? (SITE_ALIASES[slug(parts[0])] || slug(parts[0])) : '';
    var i = parts.length - 2;
    if (parts.length > 2 && /^(?:co|com|org|net|ac|gov|edu)$/.test(parts[i])) i--;
    var s = slug(parts[i]);
    return SITE_ALIASES[s] || s;
  }
  function siteSlug(site, url) {
    if (url) {
      try { var h = new URL(String(url)).hostname; var s = siteSlugFromHost(h); if (s) return s; } catch (_) {}
    }
    if (site == null || site === '') return '';
    var raw = String(site).trim();
    if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(raw)) return siteSlugFromHost(raw);
    var s2 = slug(raw);
    return SITE_ALIASES[s2] || s2;
  }
  // Site slugs named by a record's `sites` list (names, hosts, URLs or {site,url}).
  function sitesOf(list) {
    var out = [];
    (Array.isArray(list) ? list.slice(0, 200) : []).forEach(function (x) {
      var s = x && typeof x === 'object' ? siteSlug(x.site || x.platform || x.name, x.url || x.profileUrl) : /^https?:\/\//i.test(String(x || '')) ? siteSlug(null, x) : siteSlug(x, null);
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }
  var GENERIC_SITE_FAMILY = { 'username-catalogs': true, 'holehe': true, 'digital-footprint': true };
  function familyInfo(id, sourceName) {
    if (id.indexOf('site:') === 0) {
      var s = id.slice(5);
      return { id: id, label: (SITE_LABEL[s] || s) + ' (site data)', upstream: 'The platform\u2019s own public data, whether read through its API, its profile page or a catalog probe of that page.', counts: true, known: true };
    }
    if (id.indexOf('breach:') === 0) return { id: id, label: 'Breach dataset: ' + id.slice(7), upstream: 'One named breach dataset; indexes that carry the same dataset are one family.', counts: true, known: true };
    if (id.indexOf('source:') === 0) return { id: id, label: String(sourceName || id.slice(7)).slice(0, 80), upstream: 'Not in the family registry; counted as its own family.', counts: true, known: false };
    var f = FAMILIES[id];
    return f ? { id: id, label: f.label, upstream: f.upstream, counts: f.counts, known: true } : null;
  }

  /*
   * resolve(source) -> family {id, label, upstream, counts, known} or null.
   * source is a name string, or an object with any of name/source/provider/
   * method/module/providerId (adapter or "module:id"), site/platform, url/
   * profileUrl, dataset/breach, status/requestStatus, supports.
   */
  function resolve(src) {
    if (src == null) return null;
    var o = typeof src === 'object' ? src : { name: src };
    if (o.supports === false) return null;
    var status = o.status != null ? o.status : o.requestStatus;
    if (typeof status === 'string' && NO_SUPPORT.test(status.trim())) return null;
    var name = String(o.name || o.source || o.provider || o.method || '').trim();
    var pid = o.providerId ? String(o.providerId) : '';
    var site = o.site || o.platform || null, url = o.url || o.profileUrl || null;
    var fam = null, siteNarrows = false;
    if (pid) {
      if (PROVIDER_IDS[pid]) fam = PROVIDER_IDS[pid];
      else if (/^(?:username|profile)\.[a-z0-9-]+$/.test(pid)) fam = 'site:' + (SITE_ALIASES[slug(pid.split('.')[1])] || slug(pid.split('.')[1]));
    }
    var lower = name.toLowerCase();
    if (!fam && lower) {
      if (USERNAME_API_SITE[lower]) fam = 'site:' + USERNAME_API_SITE[lower];
      else {
        for (var i = 0; i < RULES.length; i++) {
          if (RULES[i][0].test(lower)) { fam = RULES[i][1]; siteNarrows = RULES[i][2] === true; break; }
        }
      }
    }
    if (fam && (fam === 'username-catalogs' || fam === 'holehe' || fam === 'digital-footprint')) siteNarrows = true;
    if (siteNarrows && (site || url)) {
      var s = siteSlug(site, url);
      if (s) fam = 'site:' + s;
    } else if (siteNarrows && Array.isArray(o.sites)) {
      // A catalog/Holehe record that names exactly one site is that site.
      var one = sitesOf(o.sites);
      if (one.length === 1) fam = 'site:' + one[0];
    }
    if (fam === 'breach-corpus' && (o.dataset || o.breach)) {
      var d = slug(o.dataset || o.breach);
      if (d) fam = 'breach:' + d;
    }
    if (!fam) {
      if (!lower) return null;
      fam = 'source:' + (slug(name) || 'unnamed');
    }
    return familyInfo(fam, name);
  }

  function strengthOf(n) { return n >= 3 ? 'three-plus' : n === 2 ? 'two' : n === 1 ? 'single' : 'none'; }
  function labelOf(n) { return n >= 2 ? n + ' independent sources' : n === 1 ? 'Single source' : 'No independent source'; }

  /*
   * score(sources) -> {count, strength, label, families:[{id,label,upstream,sources}],
   *                    excluded:[{id,label,sources}], descriptive:true}
   * sources: array of names or source objects (see resolve).
   */
  function score(sources) {
    var list = Array.isArray(sources) ? sources : sources == null ? [] : [sources];
    var fams = Object.create(null), order = [], excl = Object.create(null), exclOrder = [];
    var deferred = [];
    function add(f, nm) {
      var bucket = f.counts ? fams : excl, ord = f.counts ? order : exclOrder;
      if (!bucket[f.id]) { bucket[f.id] = { id: f.id, label: f.label, upstream: f.upstream, known: f.known, sources: [] }; ord.push(f.id); }
      if (nm && bucket[f.id].sources.indexOf(nm) < 0 && bucket[f.id].sources.length < 12) bucket[f.id].sources.push(nm);
    }
    list.forEach(function (s) {
      var f = resolve(s);
      if (!f) return;
      var nm = typeof s === 'object' && s ? String(s.name || s.source || s.provider || s.method || s.providerId || '') : String(s);
      nm = nm.trim().slice(0, 120);
      // A catalog/Holehe record naming several sites is held back: when every
      // site it names already has its own family here (say the GitHub API),
      // it repeats them and adds nothing; otherwise it is one more family.
      var ss = GENERIC_SITE_FAMILY[f.id] && typeof s === 'object' && Array.isArray(s.sites) ? sitesOf(s.sites) : [];
      if (ss.length > 1) { deferred.push({ f: f, nm: nm, sites: ss }); return; }
      add(f, nm);
    });
    deferred.forEach(function (d) {
      var covered = d.sites.every(function (x) { return fams['site:' + x]; });
      if (covered) { var host = fams['site:' + d.sites[0]]; if (d.nm && host.sources.indexOf(d.nm) < 0 && host.sources.length < 12) host.sources.push(d.nm); }
      else add(d.f, d.nm);
    });
    var n = order.length;
    return {
      count: n, strength: strengthOf(n), label: labelOf(n),
      families: order.map(function (id) { return fams[id]; }),
      excluded: exclOrder.map(function (id) { return excl[id]; }),
      descriptive: true,
    };
  }

  function familyList(sc) { return (sc && sc.families || []).map(function (f) { return f.label; }).join(', '); }
  // One line for a tooltip: "2 independent sources: GitHub (site data), Breach indexes".
  function summary(sc) {
    if (!sc) return '';
    var t = sc.label + (sc.count ? ': ' + familyList(sc) : '');
    if (sc.excluded && sc.excluded.length) t += ' (not counted: ' + sc.excluded.map(function (f) { return f.label; }).join(', ') + ')';
    // Username rarity weight (shared/username-rarity.js weigh()).
    if (sc.usernameRarity && sc.usernameRarity.note) t += ' \u00b7 ' + sc.usernameRarity.note;
    return t;
  }

  var NOTE = 'Sources that share upstream data count once. Unknown or unavailable sources add nothing. This describes the evidence; it never confirms identity.';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // HTML disclosure: chip summary plus the contributing families.
  function html(sc) {
    if (!sc) return '';
    var ur = sc.usernameRarity, weak = ur && (ur.id === 'common' || ur.id === 'moderate');
    var out = '<details class="lt-indep lt-indep-' + sc.strength + (weak ? ' lt-indep-weak-handle' : '') + '" data-independent-count="' + sc.count + '"' + (ur ? ' data-username-rarity="' + esc(ur.id) + '"' : '') + '><summary title="' + esc(summary(sc)) + '"><span class="lt-indep-chip">' + esc(sc.label) + (weak ? ' \u00b7 ' + esc(ur.short) + ' handle' : '') + '</span></summary><div class="lt-indep-pop"><ul>';
    sc.families.forEach(function (f) { out += '<li><b>' + esc(f.label) + '</b>' + (f.sources.length ? '<small>' + esc(f.sources.join(' \u00b7 ')) + '</small>' : '') + '</li>'; });
    if (!sc.families.length) out += '<li class="lt-indep-none">No external source supports this yet.</li>';
    sc.excluded.forEach(function (f) { out += '<li class="lt-indep-excl"><b>' + esc(f.label) + '</b><small>not counted</small></li>'; });
    if (ur) out += '<li class="lt-indep-rarity" data-rarity="' + esc(ur.id) + '"><b>' + esc(ur.label) + (ur.weight < 1 ? ' \u00b7 weight ' + esc(ur.weight) : '') + '</b><small>' + esc(ur.reason) + '. ' + esc(ur.note) + '</small></li>';
    return out + '</ul><p>' + esc(NOTE) + '</p></div></details>';
  }
  // DOM version of html() for code that builds elements.
  function element(sc, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !sc) return null;
    var t = d.createElement('template');
    t.innerHTML = html(sc);
    return t.content.firstElementChild;
  }

  function familyIds() { return Object.keys(FAMILIES); }
  function providerIdFamily(id) { return PROVIDER_IDS[id] || null; }

  return {
    FAMILIES: FAMILIES, PROVIDER_IDS: PROVIDER_IDS, NOTE: NOTE,
    resolve: resolve, score: score, summary: summary, html: html, element: element,
    siteSlug: siteSlug, familyIds: familyIds, providerIdFamily: providerIdFamily, labelOf: labelOf, strengthOf: strengthOf,
  };
});
