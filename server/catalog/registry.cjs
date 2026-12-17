'use strict';

const usernameCatalog = require('./username.cjs');
const integratedHosts = require('./integrated-hosts.cjs');
const providerAdapters = require('../../shared/provider-adapters.js');
// Fixed HTTPS hosts are derived from bundled templates; username subdomains use the separate suffix policy.
const probeHosts = [...new Set([...require('./url-status-hosts.cjs'), ...usernameCatalog.templates.filter(([, , url]) => !/^https:\/\/\{u\}\./i.test(url)).map(([, , url]) => new URL(url.replace('{u}', 'catalog-test')).hostname.toLowerCase())])];
const rdapServices = require('./rdap-services.cjs');

function entry(id, module, name, fields) {
  const adapter = fields.adapterId ? providerAdapters.get(fields.adapterId) : null;
  const adapterDefaults = adapter ? {
    adapterId: adapter.id,
    providerFamily: adapter.providerFamily,
    evidenceGroup: adapter.evidenceGroup,
    requestBuilder: adapter.requestBuilder,
    allowedHeaders: adapter.allowedHeaders,
    bodyFields: adapter.bodyFields,
    authentication: adapter.authentication,
    schemaValidator: adapter.schemaValidator,
    matchContract: adapter.matchContract,
    states: adapter.states,
    responseTransformer: adapter.responseTransformer,
    redactionRules: adapter.redactionRules,
    disclosure: adapter.disclosure,
    testFixtures: adapter.testFixtures,
    catalogMode: adapter.catalogMode,
    sourceReference: adapter.sourceReference,
  } : {};
  return {
    id, module, name,
    ...adapterDefaults,
    lookupType: fields.lookupType || 'structured provider response',
    method: fields.method || 'official/public HTTP API via local backend proxy',
    endpoint: fields.endpoint || null,
    hosts: fields.hosts || (fields.endpoint ? [new URL(fields.endpoint).hostname] : []),
    credential: fields.credential || 'none',
    optIn: fields.optIn ?? false,
    sends: fields.sends || 'The normalized lookup target described in the source request.',
    costs: fields.costs || 'Provider-controlled; verify current terms before use.',
    rateLimit: fields.rateLimit || 'Provider-controlled; 429 responses are preserved.',
    coverage: fields.coverage || 'Provider-specific; a returned response is not comprehensive proof.',
    limitations: fields.limitations || 'Unavailable, blocked, empty, or unsupported responses remain unknown.',
    testStatus: fields.testStatus || 'Route contract covered by mocked regression tests; live provider semantics not verified.',
    // These are intentionally separate.  An allowlisted host or an adapter
    // that has a mock fixture is not a live, verified account integration.
    implemented: fields.implemented ?? true,
    mockTested: fields.mockTested ?? true,
    liveTested: fields.liveTested ?? false,
    verifiedContract: fields.verifiedContract ?? false,
    currentlyAvailable: fields.currentlyAvailable || 'unknown',
    verifiedIntegration: fields.verifiedIntegration ?? false,
    allowlistedHosts: fields.allowlistedHosts ?? null,
    templateCount: fields.templateCount ?? null,
    eligibleTemplateCount: fields.eligibleTemplateCount ?? null,
    lastVerified: fields.lastVerified || null,
    verificationEvidence: fields.verificationEvidence || null,
  };
}

const entries = [
  // Shared cross-module breach context. These entries are returned for every
  // module by getCatalog(module) because the engine only sends bounded
  // email-shaped values discovered during that module.
  entry('all.xposedornot-breach', 'all', 'XposedOrNot cross-module breach context', {
    endpoint: 'https://api.xposedornot.com/v1/check-email/{email}',
    optIn: true,
    lookupType: 'bounded public breach-name context',
    sends: 'Up to eight email-shaped values only after explicit review and approval.',
    coverage: 'Breach names returned by XposedOrNot for the discovered email values.',
    limitations: 'This is not a complete breach database, and names do not prove current compromise, attribution, ownership or harm.',
  }),
  entry('all.hibp-breach', 'all', 'Have I Been Pwned cross-module breach context', {
    endpoint: 'https://haveibeenpwned.com/api/v3/breachedaccount/{email}',
    credential: 'HIBP API key',
    optIn: true,
    lookupType: 'bounded indexed breach-record context',
    sends: 'The first discovered email only after approval, when keyed checks and an HIBP key are configured.',
    coverage: 'Indexed breach records returned by HIBP for those values.',
    limitations: 'HIBP coverage is not universal; no record does not prove absence, and a record does not prove current access or harm.',
  }),
  entry('all.intelbase-breach', 'all', 'IntelBase.is cross-module breach context', {
    endpoint: 'https://api.intelbase.is/lookup/email',
    credential: 'IntelBase API key',
    optIn: true,
    lookupType: 'bounded summarized breach context',
    sends: 'The first discovered email only after approval, when keyed checks and an IntelBase key are configured.',
    coverage: 'Provider-reported and potentially redacted breach fields; stealer-log requests disabled.',
    limitations: 'Coverage, redaction and retention are provider-controlled; credential material is not displayed and no result proves current compromise.',
  }),
  // Username provider APIs.
  entry('username.github', 'username', 'GitHub', { adapterId: 'username.github', endpoint: 'https://api.github.com/users/{username}', credential: 'optional GitHub token', optIn: true, sends: 'Username; token only when configured and selected for this run.', coverage: 'Public GitHub user endpoint.', limitations: '404 and rate limits do not prove the handle is absent elsewhere.' }),
  entry('username.gitlab', 'username', 'GitLab', { adapterId: 'username.gitlab', endpoint: 'https://gitlab.com/api/v4/users?username={username}', coverage: 'GitLab username search response.', limitations: 'Provider response can be filtered, rate-limited, or unavailable.' }),
  entry('username.reddit', 'username', 'Reddit', { adapterId: 'username.reddit', endpoint: 'https://www.reddit.com/user/{username}/about.json', coverage: 'Public Reddit user endpoint when available.', limitations: 'Blocked, deleted, suspended, private or unavailable users remain unknown.' }),
  entry('username.chess', 'username', 'Chess.com', { adapterId: 'username.chess', endpoint: 'https://api.chess.com/pub/player/{username}', coverage: 'Chess.com public player endpoint.', limitations: 'A response identifies a public player record, not a person.' }),
  entry('username.hn', 'username', 'Hacker News', { adapterId: 'username.hn', endpoint: 'https://hacker-news.firebaseio.com/v0/user/{username}.json', coverage: 'Public Hacker News user record.' }),
  entry('username.npm', 'username', 'npm maintainer search', { adapterId: 'username.npm', endpoint: 'https://registry.npmjs.org/-/v1/search?text=maintainer:{username}', lookupType: 'maintainer/package index', coverage: 'Packages returned by npm’s search index.', limitations: 'total=0 and packages=[] are not a candidate finding.' }),
  entry('username.bluesky', 'username', 'Bluesky handle candidate', { adapterId: 'username.bluesky', endpoint: 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor={username}.bsky.social', coverage: 'Only the constructed .bsky.social handle is queried.', limitations: 'A failed or generic response does not establish an account.' }),
  entry('username.devto', 'username', 'DEV Community', { adapterId: 'username.devto', endpoint: 'https://dev.to/api/users/by_username?url={username}' }),
  entry('username.lichess', 'username', 'Lichess', { adapterId: 'username.lichess', endpoint: 'https://lichess.org/api/user/{username}' }),
  entry('username.codeberg', 'username', 'Codeberg', { adapterId: 'username.codeberg', endpoint: 'https://codeberg.org/api/v1/users/{username}' }),
  entry('username.mastodon', 'username', 'Mastodon.social candidate', { adapterId: 'username.mastodon', endpoint: 'https://mastodon.social/api/v1/accounts/lookup?acct={username}', limitations: 'Only Mastodon.social is queried; other instances are not covered.' }),
  entry('username.keybase', 'username', 'Keybase', { adapterId: 'username.keybase', endpoint: 'https://keybase.io/_/api/1.0/user/lookup.json?username={username}' }),
  entry('username.codewars', 'username', 'Codewars', { adapterId: 'username.codewars', endpoint: 'https://www.codewars.com/api/v1/users/{username}' }),
  entry('username.wikipedia', 'username', 'Wikipedia user', { adapterId: 'username.wikipedia', endpoint: 'https://en.wikipedia.org/w/api.php', lookupType: 'public user index', limitations: 'A Wikipedia username is not identity verification.' }),
  entry('username.stackexchange', 'username', 'Stack Exchange display-name candidates', { adapterId: 'username.stackexchange', endpoint: 'https://api.stackexchange.com/2.3/users', lookupType: 'exact display-name candidate search', limitations: 'Display names are not unique.' }),
  entry('username.openalex', 'username', 'OpenAlex author candidates', { adapterId: 'username.openalex', endpoint: 'https://api.openalex.org/authors', lookupType: 'scholarly name candidate search', limitations: 'Name candidates are not identity matches.' }),
  entry('username.docker', 'username', 'Docker Hub public profile', { adapterId: 'username.docker', endpoint: 'https://hub.docker.com/v2/users/{username}', coverage: 'Public Docker Hub user profile endpoint.', limitations: 'A profile response is a handle candidate, not a person.' }),
  entry('username.roblox', 'username', 'Roblox username lookup', { adapterId: 'username.roblox', endpoint: 'https://users.roblox.com/v1/usernames/users', lookupType: 'exact username lookup', coverage: 'Roblox official username resolution including canonical name, display name, id and verified badge.', limitations: 'Provider filtering, bans, and display-name changes remain unknown.' }),
  entry('username.speedrun', 'username', 'Speedrun.com runner lookup', { adapterId: 'username.speedrun', endpoint: 'https://www.speedrun.com/api/v1/users?lookup={username}', coverage: 'Speedrun.com public runner records.', limitations: 'Lookup matches names and URLs as well as handles; a match is not identity proof.' }),
  entry('username.url-status', 'username', 'Username URL-status catalog', { lookupType: 'URL-status probe with page verification', method: 'HEAD probe via local backend; candidate hits verified with a bounded GET, soft-404 fingerprinting and page-metadata parsing', hosts: probeHosts, sends: 'Constructed public profile URL; the backend HEAD-checks an explicitly approved exact-host or username-subdomain URL, and for expected-status hits fetches a capped page capture (title, Open Graph, canonical, SHA-256, short excerpt) to classify soft 404s, parked, login-walled and challenge pages.', allowlistedHosts: probeHosts.length, templateCount: usernameCatalog.templates.length, eligibleTemplateCount: usernameCatalog.eligibleTemplates.length, verifiedIntegration: false, currentlyAvailable: 'unknown', coverage: `${probeHosts.length} backend allowlisted hosts; ${usernameCatalog.templates.length} shipped username templates, ${usernameCatalog.eligibleTemplates.length} eligible after the current API exclusions. This is not a verified account integration.`, limitations: 'HTTP status is an unverified URL candidate; page verification adds a confidence tier and evidence but a probable candidate is still not account proof. Soft-404 detection compares against a cached per-host not-finding fingerprint and can miss hosts whose error pages vary. Redirects, generic pages, bot protection, and 200 responses are not account proof.', testStatus: 'Mocked status classification, page verification and cancellation coverage; no mass live probe.', rateLimit: 'Global and per-host backend limits; 429 is surfaced as rate-limited.' }),

  entry('username.wmn', 'username', 'WhatsMyName content checks', { method: 'GET page-marker checks through the local backend', lookupType: 'unverified profile candidates', hosts: [], sends: 'Username is sent automatically to each eligible static catalog host in the local-server Username module.', coverage: '691 catalog definitions; 510 supported by this adapter; entries may overlap other sources, and some destinations are adult or niche services.', limitations: 'Markers are not individually validated and do not establish identity or ownership.' }),

  entry('username.maigret', 'username', 'Maigret catalog checks', { method: 'automatic full declarative adapter over the bundled Maigret definition snapshot; not the Maigret engine', lookupType: 'unverified profile candidates', hosts: [], sends: 'Username is sent automatically to every runnable definition in the local-server Username module; upstream-disabled and non-HTTPS transports are listed as not checked.', coverage: '9,345 bundled definitions; 7,814 runnable through the declarative adapter (202 marker-only rules); 1,531 disabled, non-HTTPS or otherwise unsafe definitions are not checked and are never reported as not found; sites may overlap other catalogs and include sensitive or adult content.', limitations: 'Documented status, marker, challenge, response-URL, regex, request-method, header and payload rules are applied where present; blocked, rate-limited and unavailable checks stay unknown, not absent. Candidates are unverified leads.' }),
  entry('username.sherlock', 'username', 'Sherlock catalog checks', { method: 'automatic full declarative adapter over the bundled Sherlock definition snapshot; not the Sherlock engine', lookupType: 'unverified profile candidates', hosts: [], sends: 'Username is sent automatically to every bundled HTTPS definition in the local-server Username module.', coverage: '481 bundled definitions; 474 runnable through the declarative adapter (125 marker-only rules); sites may overlap other catalogs and include sensitive or adult content.', limitations: 'Documented status, marker, response-URL, regex, request-method, header and payload rules are applied where present; blocked, rate-limited and unavailable checks stay unknown, not absent. Candidates are unverified leads.' }),

  // Deep investigation person-mode pivots (Person mode). These run from the
  // Deep Dive module when the input classifies as a person or street-address
  // seed; they are lead generators, never identity proof.
  entry('deep.github-name', 'deep', 'GitHub name search', { endpoint: 'https://api.github.com/search/users?q={name}', lookupType: 'public-profile name candidate search', sends: 'The pasted person or organization name as a public search query.', coverage: 'Public GitHub accounts whose indexed name or login matches the exact phrase.', limitations: 'A name match is an unverified candidate; same-name accounts are not one person.' }),
  entry('deep.osm-address', 'deep', 'OpenStreetMap address geocoding', { endpoint: 'https://nominatim.openstreetmap.org/search', lookupType: 'forward geocoding (address to coordinates)', sends: 'The pasted street address for forward geocoding.', coverage: 'Nearest mapped feature: canonical display form, coordinates and feature type.', rateLimit: 'Usage policy asks for at most one request per second from an identified client; a single query runs per investigation.', limitations: 'A geocode match confirms a mapped place, not residence, ownership or occupancy.' }),
  entry('deep.web-phrase', 'deep', 'DuckDuckGo exact-phrase web search', { endpoint: 'https://lite.duckduckgo.com/lite/', lookupType: 'exact-phrase web result rows', method: 'HTML results page fetched via the local backend proxy and parsed locally', sends: 'The pasted name or identifier as an exact-phrase web search query.', coverage: 'Up to eight parsed result titles and target URLs.', limitations: 'Automated access is outside the search engine’s published terms of use; the feature is enabled by default at the operator’s explicit direction and each result is an unverified lead, never identity proof.' }),

  // Email.
  entry('email.holehe', 'email', 'Holehe email checks', { method: 'bundled automatic Holehe provider checks in the local-server Email module', lookupType: 'provider-reported registration candidates', hosts: [], sends: 'Email to supported Holehe provider endpoints; recovery requests may trigger notices.', coverage: 'All 123 discovered Holehe modules are listed; the pinned transport only permits static HTTPS hosts and unsupported destinations remain unknown.', limitations: 'Unverified, may be blocked or outdated, and does not prove ownership.' }),
  entry('email.google-dns', 'email', 'Google DNS', { endpoint: 'https://dns.google/resolve', lookupType: 'DNS resolver', sends: 'Email domain only.', coverage: 'MX, A, AAAA, TXT and DMARC resolver responses.', limitations: 'DNS describes a domain, not mailbox ownership or platform registration.' }),
  entry('email.cloudflare-dns', 'email', 'Cloudflare DNS', { endpoint: 'https://cloudflare-dns.com/dns-query', lookupType: 'DNS resolver', sends: 'Email domain only.', coverage: 'DNS-over-HTTPS records.', limitations: 'Empty DNS records do not prove absence or invalidity.' }),
  entry('email.digital-footprint', 'email', 'Digital Footprint platform lookup', { endpoint: 'https://api.digifootprint.dev/v2/lookup', lookupType: 'registered-platform provider response', credential: 'Digital Footprint API key', optIn: true, sends: 'Full selected identifier after explicit option and key.', coverage: 'Provider-reported platform checks only; verify current supported-platform list.', limitations: 'Missing, locked, unsupported, or unavailable sites remain unknown; provider result is not ownership proof.', costs: 'Provider advertises limited free lookups and paid plans; verify current pricing and terms.' }),
  entry('email.intelbase', 'email', 'IntelBase.is email intelligence', { endpoint: 'https://api.intelbase.is/lookup/email', lookupType: 'registered-service and public-association provider response', credential: 'IntelBase API key', optIn: true, sends: 'Full email when configured for the selected run.', coverage: 'Provider-reported registered services and summarized breach context.', limitations: 'Provider coverage, retention, redaction, and supported services can change; no credential material is displayed.' }),
  entry('email.emailrep', 'email', 'EmailRep reputation context', { endpoint: 'https://emailrep.io/{email}', lookupType: 'reputation context', sends: 'Full email.', coverage: 'Provider reputation fields such as reputation and suspicious.', limitations: 'Favorable reputation is not identity proof; unavailable is not a negative result.' }),
  entry('email.xposedornot', 'email', 'XposedOrNot email exposure check', { endpoint: 'https://api.xposedornot.com/v1/check-email/{email}', lookupType: 'public breach-name context', sends: 'Full email.', limitations: 'Provider-reported breach names are not a verified current compromise finding.' }),
  entry('email.github-commits', 'email', 'GitHub public commit email associations', { endpoint: 'https://api.github.com/search/commits', credential: 'optional GitHub token', lookupType: 'public commit metadata association', sends: 'Full email in a public commit search; optional token only when configured and selected for this run.', limitations: 'Author metadata can be edited or spoofed; not proof of account ownership or registration. GitHub search is rate-limited and incomplete.', testStatus: 'Live public sample and exact author-email filter; no proof of registration.' }),
  entry('email.github', 'email', 'GitHub public email search', { endpoint: 'https://api.github.com/search/users', credential: 'optional GitHub token', optIn: true, lookupType: 'public-profile association candidate', sends: 'Full email; optional token only when configured and selected for this run.', limitations: 'A public profile association is not proof of ownership.' }),
  entry('email.hibp', 'email', 'Have I Been Pwned breach search', { endpoint: 'https://haveibeenpwned.com/api/v3/breachedaccount/{email}', credential: 'HIBP API key', optIn: true, sends: 'Full email to HIBP when explicitly configured.', costs: 'Provider account/pricing and terms apply.', limitations: 'Breach-index presence does not prove current access, attribution, or harm.' }),
  entry('email.hunter', 'email', 'Hunter email verifier', { endpoint: 'https://api.hunter.io/v2/email-verifier', credential: 'Hunter API key', optIn: true, sends: 'Full email when configured and selected for this run.', lookupType: 'email deliverability context', limitations: 'Deliverability fields do not prove mailbox ownership.' }),
  entry('email.gravatar', 'email', 'Gravatar public profile', { endpoint: 'https://api.gravatar.com/v3/profiles/{sha256}', lookupType: 'hash-based public profile lookup', sends: 'SHA-256 hash of normalized email.', limitations: 'A hash-based profile is a lead; no result does not prove absence.' }),

  // Phone.
  entry('phone.local', 'phone', 'libphonenumber local parser', { method: 'local library', lookupType: 'numbering-plan parse and validation', sends: 'Number stays local.', coverage: 'Bundled numbering metadata for parsing, possible length, country and valid range.', limitations: 'Does not establish assignment, reachability, subscriber identity, or current location.' }),
  entry('phone.abstract', 'phone', 'Abstract phone validation', { endpoint: 'https://phonevalidation.abstractapi.com/v1/', credential: 'Abstract API key', optIn: true, sends: 'Full phone number when configured and selected for this run.', coverage: 'Provider documents broad international validation coverage.', limitations: 'Provider fields are validation context, not current location.' }),
  entry('phone.numverify', 'phone', 'NumVerify / APILayer', { endpoint: 'https://apilayer.net/api/validate', credential: 'APILayer access key', optIn: true, sends: 'Full phone number when configured and selected for this run.', lookupType: 'phone validation and allocation context' }),
  entry('phone.veriphone', 'phone', 'Veriphone', { endpoint: 'https://api.veriphone.io/v3/verify', credential: 'Veriphone API key', optIn: true, sends: 'Full phone number when configured and selected for this run.', lookupType: 'validation and carrier/allocation context', limitations: 'The shipped adapter requests documented static mode; allocation and current-carrier/porting modes differ, and no response is treated as a current location or subscriber identity.' }),
  entry('phone.ftc', 'phone', 'FTC public unwanted-call reports', { hosts: ['www.ftc.gov', 'ftc.gov'], method: 'backend bulk dataset lookup', lookupType: 'consumer-reported complaint dataset', sends: 'No phone number is sent to the bulk file source; the local server downloads and searches the dataset.', coverage: 'Only the configured FTC daily-file workflow.', limitations: 'Endpoint changes, blocking, or network failure remain unavailable; complaint data is not verified evidence.' }),
  entry('phone.digital-footprint', 'phone', 'Digital Footprint platform lookup', { endpoint: 'https://api.digifootprint.dev/v2/lookup', credential: 'Digital Footprint API key', optIn: true, sends: 'Full selected number after explicit option and key.', lookupType: 'registered-platform provider response', limitations: 'Provider-supported platforms and number coverage must be verified per response.' }),

  // IP / Domain.
  entry('network.google-dns', 'network', 'Google DNS', { endpoint: 'https://dns.google/resolve', lookupType: 'DNS resolver', sends: 'Domain only.', coverage: 'Domain records including A, AAAA, MX, NS, TXT, CAA, SOA and CNAME.' }),
  entry('network.cloudflare-dns', 'network', 'Cloudflare DNS', { endpoint: 'https://cloudflare-dns.com/dns-query', lookupType: 'DNS resolver', sends: 'Domain only.' }),
  entry('network.ipwhois', 'network', 'IP geolocation (approximate)', { endpoint: 'https://ipwho.is/{ip}', lookupType: 'approximate network geolocation', sends: 'IP address.', limitations: 'Network location is not a person or device location.' }),
  entry('network.ripestat', 'network', 'RIPEstat network information', { endpoint: 'https://stat.ripe.net/data/network-info/data.json', lookupType: 'network allocation context', sends: 'IP address.', limitations: 'Allocation context is not a person or device location.' }),
  entry('network.urlscan', 'network', 'urlscan existing public records', { endpoint: 'https://urlscan.io/api/v1/search/', lookupType: 'public scan record search', sends: 'IP or domain query.', limitations: 'Public scan counts and records are contextual, not proof of abuse or compromise.' }),
  entry('network.otx', 'network', 'AlienVault OTX public intelligence', { endpoint: 'https://otx.alienvault.com/api/v1/indicators/', lookupType: 'threat-intelligence context', sends: 'IP or domain.', limitations: 'Pulse count or reputation alone is not a clean-security or wrongdoing verdict.' }),
  entry('network.crtsh', 'network', 'Certificate Transparency records', { endpoint: 'https://crt.sh/', lookupType: 'public certificate observations', sends: 'Domain.', limitations: 'Names may be historical, wildcarded, or unrelated to current ownership.' }),
  entry('network.wayback', 'network', 'Internet Archive Wayback history', { endpoint: 'https://archive.org/wayback/available', hosts: ['archive.org', 'web.archive.org'], lookupType: 'historical capture metadata', sends: 'Domain only.', coverage: 'Closest, oldest and newest public captures recorded for the queried host.', limitations: 'Archived captures are historical observations; they do not prove current ownership or content, and an absence of captures is not evidence a site never existed.' }),
  entry('network.rdap-arin', 'network', 'IP registry RDAP (all registries)', { endpoint: 'https://rdap.arin.net/registry/ip/{ip}', hosts: ['rdap.arin.net', 'rdap.db.ripe.net', 'rdap.apnic.net', 'rdap.lacnic.net', 'rdap.afrinic.net'], lookupType: 'registry registration data', sends: 'IP address.', coverage: 'Registration handle, network name, type, range dates and published abuse contact, queried across ARIN, RIPE NCC, APNIC, LACNIC and AFRINIC until the authoritative registry answers.', limitations: 'Registry data can be historical, privacy-redacted, or reassigned; it is not an attribution of a person or device. Reserved, private or unallocated space is expected to return no record.', verifiedContract: true, lastVerified: '2026-11-10', verificationEvidence: 'All five RIR RDAP endpoints returned standard RDAP objects for live control addresses on 2026-11-10; ARIN answers non-ARIN space with a cross-registry redirect, so the adapter tries each registry in turn.' }),
  entry('network.rdap-verisign', 'network', 'Domain registry RDAP (.com/.net/.org)', { endpoint: 'https://rdap.verisign.com/com/v1/domain/{domain}', hosts: ['rdap.verisign.com', 'rdap.publicinterestregistry.org'], lookupType: 'registry registration data', sends: 'Domain only.', coverage: 'Registration, update and expiry dates, statuses, nameservers and registrar for .com and .net (Verisign) and .org (Public Interest Registry) domains; other TLDs are not checked.', limitations: 'Registration data is registry-sourced and may be privacy-redacted; it does not prove current beneficial ownership.', verifiedContract: true, lastVerified: '2026-11-10', verificationEvidence: 'Verisign and Public Interest Registry RDAP endpoints returned standard RDAP objects for live control domains on 2026-11-10.' }),
  entry('network.shodan', 'network', 'Shodan host context', { endpoint: 'https://api.shodan.io/shodan/host/{ip}', credential: 'Shodan API key', optIn: true, sends: 'IP address when configured and selected for this run.', lookupType: 'licensed host context', limitations: 'Provider coverage and currentness vary; observed services are not proof of compromise.' }),
  entry('network.abuseipdb', 'network', 'AbuseIPDB context', { endpoint: 'https://api.abuseipdb.com/api/v2/check', credential: 'AbuseIPDB API key', optIn: true, sends: 'IP address when configured and selected for this run.', lookupType: 'licensed reputation context', limitations: 'Reports and scores are contextual and can be stale or disputed.' }),
  entry('network.virustotal', 'network', 'VirusTotal domain/IP context', { endpoint: 'https://www.virustotal.com/api/v3/', credential: 'VirusTotal API key', optIn: true, sends: 'IP or domain when configured and selected for this run.', lookupType: 'licensed threat context', limitations: 'Provider terms, quotas, and verdict interpretation apply.' }),
  entry('network.securitytrails', 'network', 'SecurityTrails DNS history', { endpoint: 'https://api.securitytrails.com/v1/', credential: 'SecurityTrails API key', optIn: true, sends: 'Domain when configured and selected for this run.', lookupType: 'licensed DNS history context', limitations: 'History is not current ownership proof.' }),
  entry('network.rdap-universal', 'network', 'Domain registry RDAP (IANA bootstrap)', { method: 'local backend route resolving the TLD service from the shipped IANA bootstrap snapshot, then querying the published RDAP service', hosts: [], lookupType: 'registry registration data', sends: 'Domain only, to the registry-published RDAP service for its TLD.', coverage: `Registration data for any TLD with an RDAP service in the IANA bootstrap snapshot (publication ${rdapServices.snapshot.publication}; ${rdapServices.snapshot.tldCount} TLDs). TLDs without a published RDAP service are reported as unsupported, not absent.`, limitations: 'Registry data can be privacy-redacted or historical; it does not prove current beneficial ownership. http-only services are upgraded to https and may surface as unavailable.', allowlistedHosts: rdapServices.rdapHosts.size, testStatus: 'Route contract covered by mocked regression tests; snapshot structure and popular TLDs asserted.', verifiedContract: true, lastVerified: '2026-11-10', verificationEvidence: 'Snapshot generated from data.iana.org/rdap/dns.json on 2026-11-10; com/net/org service resolution and token guard asserted in tests.' }),
  entry('network.subdomains', 'network', 'Bounded subdomain wordlist DNS probe', { endpoint: 'https://dns.google/resolve', lookupType: 'dictionary DNS enumeration', optIn: true, sends: 'Candidate hostnames built from a shipped wordlist of common labels prefixed to the queried domain.', coverage: 'A bounded dictionary of common subdomain labels; brute-force and wildcard-aware enumeration are out of scope.', limitations: 'Only queried labels are covered; an empty result does not prove no subdomains exist.' }),
  entry('crypto.blockchair', 'crypto', 'Blockchair address summary', { endpoint: 'https://api.blockchair.com/{chain}/dashboards/address/{address}', lookupType: 'public on-chain address statistics', sends: 'The cryptocurrency address only.', coverage: 'Balance, transaction count, and first/last activity for supported chains (BTC, ETH, LTC, DOGE) via the keyless tier.', limitations: 'On-chain data describes an address, not a person; provider rate limits apply and unsupported chains are reported as not checked.' }),
  entry('crypto.esplora', 'crypto', 'Esplora address statistics (mempool.space, Blockstream, Litecoin Space)', { endpoint: 'https://mempool.space/api/address/{address}', hosts: ['mempool.space', 'blockstream.info', 'litecoinspace.org'], lookupType: 'public on-chain address statistics', sends: 'The Bitcoin or Litecoin address only.', coverage: 'Confirmed balance, received/spent totals, transaction count, and first/last confirmed activity from the first transaction page (BTC via mempool.space with Blockstream as fallback when unavailable; LTC via Litecoin Space).', limitations: 'On-chain data describes an address, not a person. First activity is unknown when history is longer than one page; unavailable or empty answers are not negative.' }),
  entry('crypto.ens', 'crypto', 'ENS reverse name (ENS data)', { endpoint: 'https://api.ensdata.net/{address}', lookupType: 'public ENS reverse resolution', sends: 'The Ethereum address only.', coverage: 'Primary ENS name and whether its forward record resolves back to the address.', limitations: 'An ENS name is self-chosen and does not identify a person; a name without a forward match stays a candidate.' }),
  entry('crypto.etherscan', 'crypto', 'Etherscan account activity (keyed)', { endpoint: 'https://api.etherscan.io/v2/api', credential: 'Etherscan API key', optIn: true, lookupType: 'licensed EVM explorer statistics', sends: 'The Ethereum address when a key is configured and keyed checks are selected for this run.', coverage: 'Balance at the latest block plus first and latest normal transaction (three requests).', limitations: 'Internal and token transfers are not included; provider quotas apply.' }),
  entry('crypto.solana-rpc', 'crypto', 'Solana public RPC', { endpoint: 'https://api.mainnet-beta.solana.com', method: 'JSON-RPC POST via local backend proxy', lookupType: 'public chain RPC', sends: 'The Solana address only.', coverage: 'Lamport balance and the most recent signature time (getBalance, getSignaturesForAddress limit 1).', limitations: 'Public endpoint is rate limited; transaction count is not reported.' }),
  entry('crypto.trongrid', 'crypto', 'TronGrid account summary', { endpoint: 'https://api.trongrid.io/v1/accounts/{address}', lookupType: 'public chain API', sends: 'The Tron address only.', coverage: 'TRX balance, account creation and latest operation time.', limitations: 'Keyless tier is rate limited; an empty answer can mean the account was never activated.' }),
  entry('crypto.xrpl', 'crypto', 'XRP Ledger account info', { endpoint: 'https://xrplcluster.com/', method: 'JSON-RPC POST via local backend proxy', lookupType: 'public ledger RPC', sends: 'The XRP address only.', coverage: 'Validated-ledger XRP balance and account sequence.', limitations: 'actNotFound is reported as empty (not activated), never as proof the address is unused elsewhere.' }),
  entry('crypto.manual', 'crypto', 'Manual block-explorer links', { method: 'manual link', lookupType: 'user-opened external search', sends: 'Nothing automatically; the user chooses whether to open the explorer.', coverage: 'Links to public block explorers only.', limitations: 'Lattice does not claim coverage or results from manual services.' }),

  // Text.
  entry('text.extractor', 'text', 'Local entity extractor', { method: 'local library', lookupType: 'pattern-based entity extraction', sends: 'Pasted text stays local; nothing is transmitted.', coverage: 'Emails, phone numbers (with country hint), IPv4/IPv6, domains, URLs (defanged forms refanged), social handles, dates, platform names, checksum-validated Bitcoin/Ethereum/Litecoin/Dogecoin/Tron/XRP addresses plus Solana and Monero (format only), hashes, UUIDs, MAC addresses, IBANs, coordinates (decimal and DMS), and long base64 blobs.', limitations: 'Pattern matches are candidates, not verified entities; false positives and disguised references are expected.' }),
  entry('text.dorks', 'text', 'Manual search-link generator', { method: 'manual link', lookupType: 'user-opened external search', sends: 'Nothing automatically; links are generated locally and opened by the user.', coverage: 'Search-engine queries built from extracted identifiers.', limitations: 'Lattice does not claim coverage or results from manual services.' }),

  // Image.
  entry('image.local-exif', 'image', 'Local image metadata parser', { method: 'local library', lookupType: 'local EXIF/XMP metadata', sends: 'Image bytes stay local.', coverage: 'Metadata available to the bundled parser.', limitations: 'Metadata can be missing, edited, or inherited from software.' }),
  entry('image.exiftool', 'image', 'ExifTool (local optional)', { method: 'local executable', lookupType: 'local metadata extraction', sends: 'Image bytes to the local process only.', coverage: 'Requires ExifTool installed on the Windows machine.', limitations: 'No public upload; tool availability and output vary by file.' }),
  entry('image.osm', 'image', 'OpenStreetMap approximate reverse geocoding', { endpoint: 'https://nominatim.openstreetmap.org/reverse', lookupType: 'coordinate-to-nearby-feature lookup', credential: 'none', optIn: true, sends: 'Embedded coordinates only after explicit reverse-geocode opt-in.', limitations: 'Nearest mapped feature is not a verified address or current location.' }),
  entry('image.commons', 'image', 'Wikimedia Commons exact SHA-1 search', { endpoint: 'https://commons.wikimedia.org/w/api.php', lookupType: 'exact file-hash search', optIn: true, sends: 'SHA-1 hash only after explicit option.', limitations: 'Exact indexed file match is not visual similarity or proof of provenance.' }),
  entry('image.hashlookup', 'image', 'CIRCL Hashlookup exact SHA-1 search', { endpoint: 'https://hashlookup.circl.lu/lookup/sha1/', lookupType: 'exact file-hash search', optIn: true, sends: 'SHA-1 hash only after explicit option.', limitations: 'Corpus match does not prove malware, provenance, authorship, or intent.' }),
  entry('image.manual-reverse', 'image', 'Manual reverse-image search links', { method: 'manual link', lookupType: 'user-opened external search', sends: 'Nothing automatically; user chooses whether to upload or share.', coverage: 'Links to public search services only.', limitations: 'Lattice does not claim coverage or results from manual services.' }),
  entry('ai.nvidia', 'all', 'NVIDIA AI summary', { endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions', credential: 'NVIDIA API key', optIn: true, lookupType: 'optional bounded summary', sends: 'Bounded scan summary; coordinates excluded unless separately confirmed.', coverage: 'Uses the provider chat model nvidia/nemotron-3.5-lightning-30b-a3b by default; a different provider chat model id can be entered in Settings.', limitations: 'AI output is a review aid and must be checked against source records; model availability, quotas and terms are provider-controlled.', verifiedContract: true, lastVerified: '2026-11-09', verificationEvidence: 'Default model id, OpenAI-compatible chat completions shape and enable_thinking parameter checked against the provider model page on 2026-11-09; no live response was exercised.' }),
];

const byId = new Map(entries.map((item) => [item.id, item]));
// A site added for HEAD-only catalog probes must not become a general proxy destination.
const hosts = new Set(entries.filter((item) => item.id !== 'username.url-status').flatMap((item) => item.hosts).filter(Boolean));
const probeHostSet = new Set(probeHosts);
function isAllowedProbeHost(host) {
  const value = String(host || '').toLowerCase().replace(/\.$/, '');
  return hosts.has(value) || probeHostSet.has(value) || usernameCatalog.isUsernameSubdomainHost(value) || integratedHosts.isAllowed(value);
}
const catalog = entries.map((item) => ({ ...item, hosts: [...item.hosts] }));
function getCatalog(module) { return module ? catalog.filter((item) => item.module === module || item.module === 'all') : catalog; }
function isAllowedHost(host) { return hosts.has(String(host || '').toLowerCase()); }
function getEntry(id) { return byId.get(id) || null; }
module.exports = { catalog, getCatalog, getEntry, isAllowedHost, isAllowedProbeHost, hosts, probeHosts, usernameCatalog, providerAdapters };
