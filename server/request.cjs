'use strict';
const https = require('node:https');
const zlib = require('node:zlib');
const dns = require('node:dns').promises;
const net = require('node:net');
const tls = require('node:tls');
const anonymity = require('./anonymity.cjs');
const { URL } = require('node:url');
const { ProviderPool } = require('./concurrency.cjs');
const { isAllowedHost, isAllowedProbeHost } = require('./catalog/registry.cjs');
const { isRdapServiceHost } = require('./catalog/rdap-services.cjs');
const MAX_RESPONSE = 6 * 1024 * 1024;
const pool = new ProviderPool(8, 2);
// Username catalog scans get their own lane: many hosts, one or two short
// requests each. A bounded global pool with the same two-per-host ceiling
// keeps any single site from seeing more than two requests at a time.
const SCAN_CONCURRENCY = Math.max(8, Math.min(256, Number(process.env.LATTICE_SCAN_CONCURRENCY) || 96));
const scanPool = new ProviderPool(SCAN_CONCURRENCY, 2, 100000);
const SAFE_HEADERS = new Set(['accept','accept-encoding','content-length','content-type','user-agent']);
// Credential headers are deliberately host-scoped.  A caller can still use
// query-string credentials for providers whose documented contract requires
// them, but a credential header must never become an unrestricted proxy.
const CREDENTIAL_HEADERS = new Map([
  ['api.abuseipdb.com', new Set(['key'])],
  ['api.securitytrails.com', new Set(['apikey'])],
  ['www.virustotal.com', new Set(['x-apikey'])],
  ['api.github.com', new Set(['authorization'])],
  ['api.digifootprint.dev', new Set(['authorization'])],
  ['api.intelbase.is', new Set(['x-api-key'])],
  ['haveibeenpwned.com', new Set(['hibp-api-key'])],
  ['api.veriphone.io', new Set(['authorization'])],
  ['integrate.api.nvidia.com', new Set(['authorization'])],
  ['api.greynoise.io', new Set(['key'])],
  ['urlscan.io', new Set(['api-key'])],
  ['otx.alienvault.com', new Set(['x-otx-api-key'])],
  ['emailrep.io', new Set(['key'])],
  ['api.platform.censys.io', new Set(['authorization'])],
  ['fullhunt.io', new Set(['x-api-key'])],
  ['app.netlas.io', new Set(['authorization'])],
  ['api.criminalip.io', new Set(['x-api-key'])],
  ['api.dnsdumpster.com', new Set(['x-api-key'])],
  ['threatfox-api.abuse.ch', new Set(['auth-key'])],
  ['www.hybrid-analysis.com', new Set(['api-key'])],
  ['lookups.twilio.com', new Set(['authorization'])],
]);
const blockedNames = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa|.*\.lan)$/i;
function ipv6Words(ip) {
  let x = String(ip).toLowerCase().split('%')[0];
  if (x.includes('.')) {
    const i=x.lastIndexOf(':'); const v=x.slice(i+1).split('.').map(Number);
    if (v.length!==4 || v.some(n=>!Number.isInteger(n)||n<0||n>255)) return null;
    x=x.slice(0,i+1)+((v[0]<<8|v[1]).toString(16))+':'+((v[2]<<8|v[3]).toString(16));
  }
  const halves=x.split('::'); if (halves.length>2) return null;
  const left=halves[0]?halves[0].split(':').filter(Boolean):[];
  const right=halves[1]?halves[1].split(':').filter(Boolean):[];
  if (!halves[0] && !halves[1]) return null;
  const words=halves.length===2 ? [...left,...Array(8-left.length-right.length).fill('0'),...right] : [...left,...right];
  if(words.length!==8 || words.some(w=>!/^[0-9a-f]{1,4}$/.test(w))) return null;
  return words.map(w=>parseInt(w,16));
}
function isPrivate(ip) {
  if (net.isIPv4(ip)) { const [a,b,c] = ip.split('.').map(Number); return a===0 || a===10 || a===127 || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&(b===168 || (b===0&&(c===0||c===2)) || (b===88&&c===99))) || (a===100&&b>=64&&b<=127) || (a===198&&(b===18||b===19||(b===51&&c===100))) || (a===203&&b===0&&c===113) || a>=224; }
  if (net.isIPv6(ip)) {
    const w=ipv6Words(ip); if(!w) return true;
    if(w.slice(0,5).every(n=>n===0) && w[5]===0xffff) {
      const v=[w[6]>>8,w[6]&255,w[7]>>8,w[7]&255].join('.'); return isPrivate(v);
    }
    const first=w[0];
    // 6to4 (2002::/16) embeds an IPv4 address; deny it when that address is private.
    if(first===0x2002 && isPrivate([w[1]>>8,w[1]&255,w[2]>>8,w[2]&255].join('.'))) return true;
    return (first & 0xe000)!==0x2000 || (first===0x2001 && w[1]<0x0200) || w.every(n=>n===0) || (w[0]===0&&w[1]===0&&w[2]===0&&w[3]===0&&w[4]===0&&w[5]===0&&w[6]===0&&w[7]===1) || (first&0xfe00)===0xfc00 || (first&0xffc0)===0xfe80 || (first&0xff00)===0xff00 || (first===0x2001&&w[1]===0x0db8);
  }
  return true;
}
async function publicLookup(host, signal, timeoutMs=10000) {
  if (blockedNames.test(host)) throw new Error('Private hostname denied');
  if (net.isIP(host)) { if (isPrivate(host)) throw new Error('Private address denied'); return host; }
  if (signal?.aborted) throw Object.assign(new Error('Cancelled'),{code:'ABORT_ERR'});
  const records = await new Promise((resolve,reject)=>{
    let settled=false; const finish=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);err?reject(err):resolve(value);};
    const abort=()=>finish(Object.assign(new Error('Cancelled'),{code:'ABORT_ERR'}));
    const timer=setTimeout(()=>finish(Object.assign(new Error('DNS lookup timeout'),{code:'ETIMEDOUT'})),Math.max(1,Math.min(timeoutMs,10000)));
    signal?.addEventListener('abort',abort,{once:true});
    dns.lookup(host,{all:true,verbatim:true}).then(x=>finish(null,x),finish);
  });
  if (!records.length || records.some((r) => isPrivate(r.address))) throw new Error('Private or unresolved upstream denied');
  return records[0].address;
}
// Scan-lane resolver: c-ares queries (no libuv thread pool, so a hundred
// concurrent lookups do not queue behind four threads) with a short cache.
// Every returned address is still checked against the private ranges.
const resolver = new (require('node:dns').promises.Resolver)({ timeout: 3000, tries: 1 });
const dnsCache = new Map();
async function scanLookup(host, signal, timeoutMs=6000) {
  if (blockedNames.test(host)) throw new Error('Private hostname denied');
  if (net.isIP(host)) { if (isPrivate(host)) throw new Error('Private address denied'); return host; }
  const hit = dnsCache.get(host);
  if (hit && hit.expires > Date.now()) { if (hit.error) throw new Error(hit.error); return hit.address; }
  let addresses = [];
  try { addresses = await resolver.resolve4(host); } catch (_) { addresses = []; }
  if (!addresses.length) { try { addresses = await resolver.resolve6(host); } catch (_) { addresses = []; } }
  if (!addresses.length) {
    // Fall back to the system resolver (hosts file, split DNS, search domains).
    try { const a = await publicLookup(host, signal, timeoutMs); dnsCache.set(host, { address: a, expires: Date.now() + 300000 }); return a; }
    catch (e) { if (dnsCache.size > 20000) dnsCache.clear(); dnsCache.set(host, { error: 'Private or unresolved upstream denied', expires: Date.now() + 60000 }); throw e; }
  }
  if (addresses.some(isPrivate)) { dnsCache.set(host, { error: 'Private or unresolved upstream denied', expires: Date.now() + 300000 }); throw new Error('Private or unresolved upstream denied'); }
  if (dnsCache.size > 20000) dnsCache.clear();
  dnsCache.set(host, { address: addresses[0], expires: Date.now() + 300000 });
  return addresses[0];
}
function safeUrl(raw, { probe = false, rdap = false, allowHost = null } = {}) {
  const u = new URL(String(raw));
  if (u.protocol !== 'https:') throw new Error('Only HTTPS upstreams are allowed');
  if (u.username || u.password || u.port) throw new Error('Upstream credentials or non-default ports are denied');
  const host = u.hostname.toLowerCase();
  if (!hostAllowed(host, { probe, rdap, allowHost })) throw new Error('Upstream host is not in the source catalog');
  return u;
}
// Single egress gate shared by the initial request and every redirect hop.
// probe:true routes are the username URL-status catalog hosts; rdap:true adds
// the IANA bootstrap snapshot services. allowHost is a caller predicate for
// one narrow extra set (profile fingerprints: avatar image CDNs and the
// profile site's own domain); it is never fed from request input directly.
function hostAllowed(host, { probe = false, rdap = false, allowHost = null } = {}) {
  return isAllowedHost(host) || (probe && isAllowedProbeHost(host)) || (rdap && isRdapServiceHost(host)) || (typeof allowHost === 'function' && allowHost(host) === true);
}
// Cross-origin redirects are denied, even to other allowlisted providers or
// subdomains. Hosted tenants and provider credentials are origin-scoped.
function approxSameSite(hostA, hostB) {
  return String(hostA || '').toLowerCase().replace(/\.$/, '') === String(hostB || '').toLowerCase().replace(/\.$/, '');
}
// Decode an upstream body according to its Content-Encoding. HEAD responses
// (and empty 204/304-style replies) legally carry the encoding header with no
// payload: an empty body is returned as-is instead of failing the whole probe.
function decodeBody(raw, enc, maxResponseBytes) {
  enc = String(enc || '').trim().toLowerCase();
  if (!enc || enc === 'identity') return raw;
  if (!raw || raw.length === 0) return raw;
  let decoded;
  try {
    if (enc === 'gzip') decoded = zlib.gunzipSync(raw, {maxOutputLength: maxResponseBytes});
    else if (enc === 'deflate') { try { decoded = zlib.inflateSync(raw, {maxOutputLength: maxResponseBytes}); } catch (e) { if (e.code === 'ERR_BUFFER_TOO_LARGE') throw e; decoded = zlib.inflateRawSync(raw, {maxOutputLength: maxResponseBytes}); } }
    else if (enc === 'br') decoded = zlib.brotliDecompressSync(raw, {maxOutputLength: maxResponseBytes});
    else throw new Error('Unsupported upstream content-encoding: ' + enc);
  } catch (e) {
    if (e.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('Upstream response exceeds the configured limit');
    if (String(e.message || '').startsWith('Unsupported upstream content-encoding')) throw e;
    throw new Error('Failed to decompress upstream response');
  }
  if (decoded.length > maxResponseBytes) throw new Error('Upstream response exceeds the configured limit');
  return decoded;
}
async function decodeBodyAsync(raw, enc, maxResponseBytes) {
  enc = String(enc || '').trim().toLowerCase();
  if (!enc || enc === 'identity' || !raw.length) return raw;
  const run = fn => new Promise((resolve, reject) => fn(raw, {maxOutputLength: maxResponseBytes}, (err, out) => err ? reject(err) : resolve(out)));
  try {
    if (enc === 'gzip') return await run(zlib.gunzip);
    if (enc === 'br') return await run(zlib.brotliDecompress);
    if (enc === 'deflate') {
      try { return await run(zlib.inflate); }
      catch (e) { if (e.code === 'ERR_BUFFER_TOO_LARGE') throw e; return await run(zlib.inflateRaw); }
    }
    throw new Error('Unsupported upstream content-encoding: ' + enc);
  } catch (e) {
    if (e.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('Upstream response exceeds the configured limit');
    if (String(e.message || '').startsWith('Unsupported upstream content-encoding')) throw e;
    throw new Error('Failed to decompress upstream response');
  }
}
// Provider CDNs (Cloudflare, Akamai, ...) commonly reject obvious
// non-browser API clients with HTTP 403 even when the credential is valid.
// Outbound requests therefore carry a conventional browser-style header set;
// callers can still override user-agent/accept/accept-encoding per request.
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// Plugins (server/plugins.cjs): a plugin's key header is not in the static
// map above, because plugins are added without core edits. The plugin host
// passes it per request as credentialHeaders (one header name, for that
// plugin's own manifest hosts only). It is a server-side option: no route
// forwards it from request input, so /proxy callers can never widen the map.
function headersFor(input = {}, hostname = '', credentialHeaders = null) {
  const anon = anonymity.shared().enabled();
  const out = { 'user-agent': anon ? anonymity.GENERIC_USER_AGENT : DEFAULT_USER_AGENT, accept: 'application/json', 'accept-encoding': 'gzip, deflate' };
  const allowedCredentials = new Set(CREDENTIAL_HEADERS.get(String(hostname || '').toLowerCase()) || []);
  if (credentialHeaders instanceof Set) for (const h of credentialHeaders) if (typeof h === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(h)) allowedCredentials.add(h);
  for (const [k, v] of Object.entries(input)) {
    const lower = k.toLowerCase();
    const allowed = SAFE_HEADERS.has(lower) || allowedCredentials.has(lower);
    // Anonymity on: one fixed User-Agent for every provider (no per-caller value).
    if (anon && lower === 'user-agent') continue;
    if (allowed && typeof v === 'string' && !/[\r\n]/.test(v))
      out[lower] = v.slice(0, 2048);
  }
  return out;
}
async function requestOnce(u, method, headers, body, timeoutMs, signal, { readBody=true, maxResponseBytes=MAX_RESPONSE, headersOnly=false, lane='default', deadline=0 }={}) {
  const started = Date.now();
  // Anonymity: a tunnel through Tor or the user's proxy, connected by host
  // name so DNS is resolved by the proxy (no local lookup). With the kill
  // switch on, a proxy failure throws instead of going out directly.
  const route = await anonymity.shared().open(u.hostname.replace(/^\[|\]$/g, ''), Number(u.port) || 443, { timeoutMs, signal });
  const address = route.socket ? null : lane === 'scan' ? await scanLookup(u.hostname, signal, timeoutMs) : await publicLookup(u.hostname, signal, timeoutMs);
  // One time budget for DNS, connect and response on the scan lane.
  if (deadline) timeoutMs = Math.max(1, Math.min(timeoutMs, deadline - Date.now()));
  else if (lane === 'scan') timeoutMs = Math.max(1, timeoutMs - (Date.now() - started));
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { route.socket?.destroy(); return reject(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })); }
    let settled = false, timer;
    const finish = (err, value) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); err ? reject(err) : resolve(value); };
    const onAbort = () => { req?.destroy(); finish(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })); };
    const connection = route.socket
      ? { defaultPort: 443, createConnection: () => tls.connect({ socket: route.socket, servername: net.isIP(u.hostname) ? undefined : u.hostname, ALPNProtocols: ['http/1.1'] }) }
      : { lookup: (_h, opts, cb) => opts?.all ? cb(null, [{ address, family: net.isIP(address) }]) : cb(null, address, net.isIP(address)) };
    const req = https.request(u, { method, headers, servername: u.hostname, ...connection, timeout: timeoutMs }, (res) => {
      // Early abort: a status-only check needs the status line and headers,
      // never the page, so the socket is closed as soon as they arrive.
      if (headersOnly) { finish(null,{status:res.statusCode||0,headers:res.headers,body:Buffer.alloc(0)}); res.destroy(); return; }
      const chunks=[]; let size=0; res.on('data',(chunk)=>{ if(!readBody){ return; } size+=chunk.length; if(size>maxResponseBytes){res.destroy(new Error('Upstream response exceeds the configured limit')); return;} chunks.push(chunk); }); res.on('end',async()=>{ try { const body=await decodeBodyAsync(Buffer.concat(chunks),res.headers['content-encoding'],maxResponseBytes); finish(null,{status:res.statusCode||0,headers:res.headers,body}); } catch(e) { finish(e); } }); res.on('error',finish);
    });
    timer=setTimeout(()=>{req.destroy();finish(new Error('Upstream timeout'));},timeoutMs); req.on('timeout',()=>{req.destroy();finish(new Error('Upstream timeout'));}); req.on('error',finish); signal?.addEventListener('abort',onAbort,{once:true}); if(body) req.write(body); req.end();
  });
}
async function request(url, { method='GET', headers={}, body=null, timeoutMs=30000, signal, maxRedirects=3, probe=false, rdap=false, allowHost=null, readBody=true, maxResponseBytes=MAX_RESPONSE, headersOnly=false, lane='default', credentialHeaders=null }={}) {
  const u = safeUrl(url, { probe, rdap, allowHost });
  const lanePool = lane === 'scan' ? scanPool : pool;
  return lanePool.run(u.hostname, async () => {
    let current=u, currentMethod=String(method).toUpperCase(), currentBody=body, currentHeaders={...headers};
    // The scan lane's timeout covers the whole exchange, redirects included.
    const deadline = lane === 'scan' ? Date.now() + timeoutMs : 0;
    for (let i=0;i<=maxRedirects;i++) {
      if (deadline && Date.now() >= deadline) throw new Error('Upstream timeout');
      const result=await requestOnce(current, currentMethod, headersFor(currentHeaders, current.hostname, credentialHeaders), currentBody, timeoutMs, signal, {readBody, maxResponseBytes, headersOnly, lane, deadline});
      if (![301,302,303,307,308].includes(result.status) || !result.headers.location) return {...result, finalUrl:current.href};
      const next=new URL(result.headers.location,current);
      if(next.protocol!=='https:') throw new Error('Only HTTPS upstreams are allowed');
      if(next.username||next.password||next.port) throw new Error('Upstream credentials or non-default ports are denied');
      // No cross-origin exception is configured: never forward a body, URL
      // query or credential to another origin, even an allowlisted one.
      if(next.origin!==u.origin) throw new Error('Cross-origin redirect denied');
      if ((result.status===303 && currentMethod!=='HEAD') || ((result.status===301 || result.status===302) && currentMethod==='POST')) {
        currentMethod='GET'; currentBody=null;
        currentHeaders=Object.fromEntries(Object.entries(currentHeaders).filter(([k])=>!['content-length','content-type'].includes(k.toLowerCase())));
      }
      current=next;
    }
    throw new Error('Too many redirects');
  }, signal);
}
async function json(url, opts={}) { const r=await request(url,opts); let data; try{data=JSON.parse(r.body.toString('utf8'));}catch{data=null;} return {...r,data}; }
module.exports={isPrivate,blockedNames,request,json,safeUrl,publicLookup,scanLookup,headersFor,pool,scanPool,SCAN_CONCURRENCY,MAX_RESPONSE,decodeBody,decodeBodyAsync,approxSameSite,hostAllowed};
