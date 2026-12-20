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
  if (state === 'invalid') return p.name + ' rejected this key (HTTP ' + status + '). Check it where it was issued.';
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

module.exports = { testKey, PROVIDERS, HOSTS, LABELS, ids: Object.keys(PROVIDERS) };
