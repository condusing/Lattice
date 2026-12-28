'use strict';
/*
 * Settings > API keys > Test. One generic key check for every keyed
 * provider: the cheapest documented read-only call each provider offers
 * (account, quota or ping endpoints where they exist), classified into
 *   valid         the provider accepted the key
 *   invalid       the provider itself rejected the key
 *   rate_limited  the provider answered but is throttling this key
 *   unreachable   anything else: network, timeout, unexpected answer.
 *                 Unknown, never a verdict on the key.
 * The key is sent only to that provider's fixed host. It is never logged,
 * echoed in a message, or returned to the page.
 */
const { request } = require('./request.cjs');

const UNREACHABLE = 'Could not reach the provider or read its answer. This is not a verdict on the key; try again later.';
const text = (body) => { try { return Buffer.isBuffer(body) ? body.toString('utf8') : String(body ?? ''); } catch { return ''; } };
const parse = (body) => { try { return JSON.parse(text(body)); } catch { return null; } };
const enc = encodeURIComponent;
const isObj = (d) => d && typeof d === 'object' && !Array.isArray(d);

// Default classification by HTTP status: 2xx valid, 401/403 invalid, 429
// rate-limited, everything else unreachable.
function byStatus(status) {
  if (status >= 200 && status < 300) return 'valid';
  if (status === 401 || status === 403) return 'invalid';
  if (status === 429) return 'rate_limited';
  return null;
}

// Each provider: a display name, the request, an optional classifier and a
// note on what the test costs. classify returns a state or null (unreachable).
const PROVIDERS = {
  footprint: { name: 'Digital Footprint', cost: 'An empty lookup request; no lookup runs and no credit is used.',
    req: (k) => ({ url: 'https://api.digifootprint.dev/v2/lookup', method: 'POST', headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: '{}' }),
    // Auth is checked before the body: a validation error means the key passed.
    classify: (s) => (s === 400 || s === 422 ? 'valid' : byStatus(s)) },
  hibp: { name: 'Have I Been Pwned', cost: 'Subscription status; no breach search.',
    req: (k) => ({ url: 'https://haveibeenpwned.com/api/v3/subscription/status', headers: { 'hibp-api-key': k, 'user-agent': 'Lattice' } }) },
  intelbase: { name: 'IntelBase.is', cost: 'An empty lookup request; no lookup runs.',
    req: (k) => ({ url: 'https://api.intelbase.is/lookup/email', method: 'POST', headers: { 'x-api-key': k, 'content-type': 'application/json' }, body: '{}' }),
    classify: (s) => (s === 400 || s === 422 ? 'valid' : byStatus(s)) },
  github: { name: 'GitHub', cost: 'Rate-limit status; does not count against the limit.',
    req: (k) => ({ url: 'https://api.github.com/rate_limit', headers: { authorization: 'Bearer ' + k } }),
    classify: (s, d) => (s === 403 && isObj(d) && /rate limit/i.test(String(d.message || '')) ? 'rate_limited' : byStatus(s)) },
  hunter: { name: 'Hunter', cost: 'Account information; no verification credit.',
    req: (k) => ({ url: 'https://api.hunter.io/v2/account?api_key=' + enc(k) }) },
  abstract: { name: 'Abstract phone validation', cost: 'One validation of a public sample number (uses one request of your quota).',
    req: (k) => ({ url: 'https://phonevalidation.abstractapi.com/v1/?api_key=' + enc(k) + '&phone=14152007986' }) },
  numverify: { name: 'NumVerify / APILayer', cost: 'One validation of a public sample number (uses one request of your quota).',
    req: (k) => ({ url: 'https://apilayer.net/api/validate?access_key=' + enc(k) + '&number=14158586273' }),
    // APILayer answers errors in the body, often with HTTP 200.
    classify: (s, d) => {
      if (isObj(d) && d.success === false && isObj(d.error)) {
        const c = Number(d.error.code);
        if (c === 101 || c === 102) return 'invalid';
        if (c === 104 || c === 106) return 'rate_limited';
        if (c === 105) return 'valid';
        return null;
      }
      if (s === 200 && isObj(d) && 'valid' in d) return 'valid';
      return s === 429 ? 'rate_limited' : (s === 401 ? 'invalid' : null);
    },
    detail: (st, d) => (st === 'valid' && isObj(d) && Number(d.error?.code) === 105 ? 'Key accepted, but this plan does not allow HTTPS requests, so lookups may be refused.' : '') },
  veriphone: { name: 'Veriphone', cost: 'Credit balance; no lookup credit is used.',
    req: (k) => ({ url: 'https://api.veriphone.io/v3/credits', headers: { authorization: 'Bearer ' + k } }),
    classify: (s, d) => (s === 402 ? 'valid' : s === 200 && !(isObj(d) && ('active' in d || 'limit' in d || 'counter' in d)) ? null : byStatus(s)),
    detail: (st, d, s) => (s === 402 ? 'Key accepted, but no credits are left.' : st === 'valid' && isObj(d) && d.active === false ? 'Key recognised, but the account is inactive.' : '') },
  shodan: { name: 'Shodan', cost: 'API plan information; no query credit.',
    req: (k) => ({ url: 'https://api.shodan.io/api-info?key=' + enc(k) }) },
  abuseipdb: { name: 'AbuseIPDB', cost: 'One check of a public resolver address (uses one check of your daily quota).',
    req: (k) => ({ url: 'https://api.abuseipdb.com/api/v2/check?ipAddress=8.8.8.8&maxAgeInDays=1', headers: { key: k } }) },
  virustotal: { name: 'VirusTotal', cost: 'One public-resolver IP report (uses one request of your quota).',
    req: (k) => ({ url: 'https://www.virustotal.com/api/v3/ip_addresses/8.8.8.8', headers: { 'x-apikey': k } }) },
  securitytrails: { name: 'SecurityTrails', cost: 'Ping; no query credit.',
    req: (k) => ({ url: 'https://api.securitytrails.com/v1/ping', headers: { apikey: k } }) },
  etherscan: { name: 'Etherscan', cost: 'Current ETH price; no address lookup.',
    req: (k) => ({ url: 'https://api.etherscan.io/v2/api?chainid=1&module=stats&action=ethprice&apikey=' + enc(k) }),
    classify: (s, d) => {
      if (s !== 200 || !isObj(d)) return s === 429 ? 'rate_limited' : null;
      if (String(d.status) === '1') return 'valid';
      const r = String(d.result || '') + ' ' + String(d.message || '');
      if (/invalid api key|missing\/invalid/i.test(r)) return 'invalid';
      if (/rate limit/i.test(r)) return 'rate_limited';
      return null;
    } },
  ipinfo: { name: 'IPinfo', cost: 'Token information; no lookup.',
    req: (k) => ({ url: 'https://ipinfo.io/me?token=' + enc(k) }) },
  greynoise: { name: 'GreyNoise', cost: 'Ping; no lookup.',
    req: (k) => ({ url: 'https://api.greynoise.io/ping', headers: { key: k } }) },
  urlscan: { name: 'urlscan.io', cost: 'Quota status; no search or scan.',
    req: (k) => ({ url: 'https://urlscan.io/user/quotas/', headers: { 'api-key': k } }),
    classify: (s, d) => (s === 400 && isObj(d) && /api key/i.test(String(d.message || '')) ? 'invalid' : byStatus(s)) },
  otx: { name: 'AlienVault OTX', cost: 'Your OTX profile; no lookup.',
    req: (k) => ({ url: 'https://otx.alienvault.com/api/v1/user/me', headers: { 'x-otx-api-key': k } }) },
  emailrep: { name: 'EmailRep', cost: 'One reputation query for a public sample address (uses one query).',
    req: (k) => ({ url: 'https://emailrep.io/bill@microsoft.com', headers: { key: k } }) },
  // Hosts and attack surface.
  censys: { name: 'Censys', cost: 'Free-account credit balance; no search and no credit used.',
    req: (k) => ({ url: 'https://api.platform.censys.io/v3/accounts/users/credits', headers: { authorization: 'Bearer ' + k } }) },
  fullhunt: { name: 'FullHunt', cost: 'Key status; no search.',
    req: (k) => ({ url: 'https://fullhunt.io/api/v1/auth/status', headers: { 'x-api-key': k } }) },
  netlas: { name: 'Netlas', cost: 'Your Netlas profile; no request allowance or coins used.',
    req: (k) => ({ url: 'https://app.netlas.io/api/users/current/', headers: { authorization: 'Bearer ' + k } }) },
  criminalip: { name: 'Criminal IP', cost: 'Your account information; no search credit.',
    req: (k) => ({ url: 'https://api.criminalip.io/v1/user/me', method: 'POST', headers: { 'x-api-key': k, 'content-length': '0' }, body: '' }),
    // Criminal IP repeats the outcome in a JSON status field, sometimes under HTTP 200.
    classify: (s, d) => (isObj(d) && Number.isInteger(Number(d.status)) && Number(d.status) >= 200 ? byStatus(Number(d.status)) : byStatus(s)) },
  // Domains and DNS.
  whoisxml: { name: 'WhoisXML API', cost: 'Account balance; no lookup credit.',
    req: (k) => ({ url: 'https://user.whoisxmlapi.com/user-service/account-balance?apiKey=' + enc(k) }) },
  dnsdumpster: { name: 'DNSDumpster', cost: 'One domain query for example.com (uses one request of your quota).',
    req: (k) => ({ url: 'https://api.dnsdumpster.com/domain/example.com', headers: { 'x-api-key': k } }) },
  // IP reputation and geolocation.
  ipqualityscore: { name: 'IPQualityScore', cost: 'One IP reputation check of a public resolver address (uses one lookup of your quota).',
    req: (k) => ({ url: 'https://www.ipqualityscore.com/api/json/ip/' + enc(k) + '/8.8.8.8' }),
    // IPQS answers errors in the body with HTTP 200.
    classify: (s, d) => {
      if (s !== 200 || !isObj(d)) return byStatus(s);
      if (d.success === true) return 'valid';
      const m = String(d.message || '');
      if (/invalid|unauthori[sz]ed key/i.test(m)) return 'invalid';
      if (/exceeded|quota|credits|too many|limit/i.test(m)) return 'rate_limited';
      return null;
    } },
  ipgeolocation: { name: 'ipgeolocation.io', cost: 'One geolocation of a public resolver address (uses one request of your quota).',
    req: (k) => ({ url: 'https://api.ipgeolocation.io/ipgeo?apiKey=' + enc(k) + '&ip=8.8.8.8&fields=geo' }) },
  ipdata: { name: 'ipdata', cost: 'One lookup of a public resolver address, IP field only (uses one request of your quota).',
    req: (k) => ({ url: 'https://api.ipdata.co/8.8.8.8?api-key=' + enc(k) + '&fields=ip' }),
    // ipdata uses 403 for an exhausted quota.
    classify: (s, d) => (s === 403 && isObj(d) && /quota|exceeded/i.test(String(d.message || '')) ? 'rate_limited' : byStatus(s)) },
  // Threat intelligence.
  pulsedive: { name: 'Pulsedive', cost: 'One indicator read for pulsedive.com (uses one request of your quota).',
    req: (k) => ({ url: 'https://pulsedive.com/api/info.php?indicator=pulsedive.com&key=' + enc(k) }),
    classify: (s, d) => {
      const e = isObj(d) ? String(d.error || '') : '';
      if (/invalid api key/i.test(e)) return 'invalid';
      if (/rate limit/i.test(e)) return 'rate_limited';
      // "Indicator not found" is an answer to an accepted key.
      if (s === 404 && /not found/i.test(e)) return 'valid';
      return byStatus(s);
    } },
  abusech: { name: 'abuse.ch (ThreatFox, URLhaus, MalwareBazaar)', cost: 'One ThreatFox search for a public resolver address; no submission.',
    req: (k) => {
      const body = JSON.stringify({ query: 'search_ioc', search_term: '8.8.8.8' });
      return { url: 'https://threatfox-api.abuse.ch/api/v1/', method: 'POST', headers: { 'auth-key': k, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }, body };
    },
    classify: (s, d) => (s === 200 && !(isObj(d) && 'query_status' in d) ? null : byStatus(s)) },
  safebrowsing: { name: 'Google Safe Browsing', cost: 'One lookup of http://example.com/; no usage charge.',
    req: (k) => {
      const body = JSON.stringify({ client: { clientId: 'lattice', clientVersion: '1' }, threatInfo: { threatTypes: ['MALWARE'], platformTypes: ['ANY_PLATFORM'], threatEntryTypes: ['URL'], threatEntries: [{ url: 'http://example.com/' }] } });
      return { url: 'https://safebrowsing.googleapis.com/v4/threatMatches:find?key=' + enc(k), method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }, body };
    },
    // Google answers a bad key with 400 INVALID_ARGUMENT "API key not valid".
    classify: (s, d) => (s === 400 && /api key not valid|api_key_invalid/i.test(JSON.stringify(d || {})) ? 'invalid' : byStatus(s)),
    detail: (st, d, s) => (s === 403 ? 'Google refused the key for this API: it may be restricted, or the Safe Browsing API is not enabled for its project.' : '') },
  hybridanalysis: { name: 'Hybrid Analysis', cost: 'Key information; no search or submission.',
    req: (k) => ({ url: 'https://www.hybrid-analysis.com/api/v2/key/current', headers: { 'api-key': k, 'user-agent': 'Falcon Sandbox' } }) },
  // Email verification.
  zerobounce: { name: 'ZeroBounce', cost: 'Credit balance; no validation credit.',
    req: (k) => ({ url: 'https://api.zerobounce.net/v2/getcredits?api_key=' + enc(k) }),
    // An unknown key reads as Credits "-1" under HTTP 200.
    classify: (s, d) => {
      if (s === 200 && isObj(d) && 'Credits' in d) return Number(d.Credits) < 0 ? 'invalid' : 'valid';
      return s === 200 ? null : byStatus(s);
    } },
  neverbounce: { name: 'NeverBounce', cost: 'Account information; no verification credit.',
    req: (k) => ({ url: 'https://api.neverbounce.com/v4/account/info?key=' + enc(k) }),
    classify: (s, d) => {
      const st = isObj(d) ? String(d.status || '') : '';
      if (st === 'success') return 'valid';
      if (st === 'auth_failure') return 'invalid';
      if (st === 'throttle_triggered') return 'rate_limited';
      return s === 200 ? null : byStatus(s);
    } },
  kickbox: { name: 'Kickbox', cost: 'Credit balance; no verification credit.',
    req: (k) => ({ url: 'https://api.kickbox.com/v2/balance?apikey=' + enc(k) }),
    // Kickbox answers 403 for a bad key and for an empty balance; the message says which.
    classify: (s, d) => (s === 403 && /balance|credit/i.test(JSON.stringify(d || {})) ? 'valid' : byStatus(s)),
    detail: (st, d, s) => (st === 'valid' && s === 403 ? 'Key accepted, but no verification credits are left.' : '') },
  // Phone (carrier and line type only).
  numlookup: { name: 'Numlookup API', cost: 'Quota status; no lookup.',
    req: (k) => ({ url: 'https://api.numlookupapi.com/v1/status?apikey=' + enc(k) }) },
  twilio: { name: 'Twilio Lookup', cost: 'One basic Lookup of a public sample number (free; no line-type data requested).',
    // The key is "Account SID:Auth Token", sent as HTTP Basic credentials.
    req: (k) => ({ url: 'https://lookups.twilio.com/v2/PhoneNumbers/%2B14155552671', headers: { authorization: 'Basic ' + Buffer.from(k).toString('base64') } }) },
  // Blockchain.
  blockcypher: { name: 'BlockCypher', cost: 'Token usage and limits; no address lookup.',
    req: (k) => ({ url: 'https://api.blockcypher.com/v1/tokens/' + enc(k) }) },
  blockchair: { name: 'Blockchair', cost: 'Premium key usage stats; costs no request points.',
    req: (k) => ({ url: 'https://api.blockchair.com/premium/stats?key=' + enc(k) }),
    // Blockchair uses 402 both for an unknown key and for a spent limit, and 430-437 for blocks.
    classify: (s, d) => {
      const e = JSON.stringify(isObj(d) ? d.context || d : {});
      if (s === 402) return /invalid|unknown|not found/i.test(e) && /key|token/i.test(e) ? 'invalid' : 'rate_limited';
      if (s >= 430 && s <= 437) return 'rate_limited';
      return byStatus(s);
    } },
  nvidia: { name: 'NVIDIA AI summary', cost: 'A one-token request to the summary model.',
    req: (k) => {
      const body = JSON.stringify({ model: 'nvidia/nemotron-3.5-lightning-30b-a3b', messages: [{ role: 'user', content: 'ok' }], max_tokens: 1 });
      return { url: 'https://integrate.api.nvidia.com/v1/chat/completions', method: 'POST', headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }, body };
    },
    // A wrong model name or an unavailable model is not a key problem.
    classify: (s) => (s === 402 ? 'valid' : byStatus(s)) },
};

const HOSTS = new Set(Object.values(PROVIDERS).map((p) => new URL(p.req('x').url).hostname));
const LABELS = { valid: 'Valid', invalid: 'Invalid key', unreachable: "Couldn't reach", rate_limited: 'Rate-limited' };

function messageFor(p, state, status, extra) {
  const tail = extra ? ' ' + extra : '';
  if (state === 'valid') return p.name + ' accepted the key.' + tail;
  if (state === 'invalid') return p.name + ' rejected this key (HTTP ' + status + '). Check it where it was issued.' + tail;
  if (state === 'rate_limited') return p.name + ' is rate-limiting this key right now (HTTP ' + status + '). The key itself may be fine; try again later.';
  return (Number.isInteger(status) ? 'Unexpected answer from ' + p.name + ' (HTTP ' + status + '). ' : '') + UNREACHABLE;
}

async function testKey(provider, key, { requestImpl = request, timeoutMs = 12000, signal } = {}) {
  const id = String(provider || '');
  const p = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : null;
  if (!p) throw Object.assign(new Error('Unknown provider.'), { status: 400, code: 'UNKNOWN_PROVIDER' });
  const k = typeof key === 'string' ? key.trim() : '';
  if (!k || k.length > 400 || /[\s\r\n]/.test(k)) throw Object.assign(new Error('A key is required.'), { status: 400, code: 'KEY_REQUIRED' });
  const r = p.req(k);
  let status = null, data = null;
  try {
    const res = await requestImpl(r.url, { method: r.method || 'GET', headers: r.headers || {}, body: r.body || null, timeoutMs, signal, maxRedirects: 0, maxResponseBytes: 256 * 1024, allowHost: (h) => HOSTS.has(String(h).toLowerCase()) });
    status = Number(res && res.status) || null;
    data = parse(res && res.body);
  } catch (_) {
    // Network errors can carry the URL; nothing from them is passed on.
    return { provider: id, name: p.name, state: 'unreachable', label: LABELS.unreachable, httpStatus: null, message: messageFor(p, 'unreachable', null), cost: p.cost };
  }
  let state = (p.classify || byStatus)(status, data);
  if (!LABELS[state] || state === 'unreachable') state = 'unreachable';
  const extra = p.detail ? p.detail(state, data, status) : '';
  return { provider: id, name: p.name, state, label: LABELS[state], httpStatus: status, message: messageFor(p, state, status, extra), cost: p.cost };
}

/*
 * Plugins (server/plugins.cjs): a keyed plugin is tested here too, with the
 * read-only keyTest.url its manifest declares (on one of its own hosts,
 * https). The key goes in the header or query parameter the manifest names
 * and nowhere else; no redirects. A plugin without a keyTest is "untested".
 */
async function testPluginKey(manifest, key, { requestImpl = request, timeoutMs = 12000, signal } = {}) {
  const name = String(manifest && manifest.name || 'Plugin').slice(0, 60);
  const base = { provider: 'plugin.' + String(manifest && manifest.id || ''), name };
  const spec = manifest && manifest.needsKey;
  const hosts = new Set(Array.isArray(manifest && manifest.hosts) ? manifest.hosts : []);
  if (!spec) throw Object.assign(new Error('This plugin does not use a key.'), { status: 400, code: 'PLUGIN_NO_KEY' });
  const k = typeof key === 'string' ? key.trim() : '';
  if (!k || k.length > 400 || /[\s\r\n]/.test(k)) throw Object.assign(new Error('A key is required.'), { status: 400, code: 'KEY_REQUIRED' });
  if (!manifest.keyTest) return { ...base, state: 'untested', label: 'No key check', httpStatus: null, message: 'This plugin declares no key check. The key is used on its next lookup.', cost: 'None.' };
  let u;
  try { u = new URL(manifest.keyTest.url); } catch (_) { u = null; }
  if (!u || u.protocol !== 'https:' || u.username || u.password || u.port || !hosts.has(u.hostname)) throw Object.assign(new Error('The plugin key check is not on its own hosts.'), { status: 400, code: 'PLUGIN_KEYTEST' });
  const headers = {};
  if (spec.in === 'header') headers[spec.name] = k; else u.searchParams.set(spec.name, k);
  const p = { name };
  let status = null;
  try {
    const res = await requestImpl(u.href, { method: 'GET', headers, timeoutMs, signal, maxRedirects: 0, maxResponseBytes: 64 * 1024, allowHost: (h) => hosts.has(String(h).toLowerCase()), credentialHeaders: spec.in === 'header' ? new Set([spec.name]) : null });
    status = Number(res && res.status) || null;
  } catch (_) {
    return { ...base, state: 'unreachable', label: LABELS.unreachable, httpStatus: null, message: messageFor(p, 'unreachable', null), cost: 'One read-only request to the plugin\'s key check.' };
  }
  let state = byStatus(status);
  if (!LABELS[state]) state = 'unreachable';
  return { ...base, state, label: LABELS[state], httpStatus: status, message: messageFor(p, state, status), cost: 'One read-only request to the plugin\'s key check.' };
}

module.exports = { testKey, testPluginKey, PROVIDERS, HOSTS, LABELS, ids: Object.keys(PROVIDERS) };
