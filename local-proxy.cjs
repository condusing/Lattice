'use strict';
const { sanitizeIntelbase } = require('./server/breach-redaction.cjs');
/**
 * Lattice local backend.
 *
 * This file deliberately contains routing only. Source metadata lives in
 * server/catalog/registry.cjs; outbound transport and limits live in
 * server/request.cjs; provider-specific adapters live in server/providers.cjs.
 * The server binds 127.0.0.1 unless LATTICE_HOST opts in to more (server/exposure.cjs:
 * then every request needs the access token) and never logs identifiers, request bodies, or keys.
 */
const storage = require('./server/local-storage.cjs');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { request } = require('./server/request.cjs');
const wmn = require('./server/wmn.cjs');
const integratedCatalogs = require('./server/integrated-catalogs.cjs');
const usernameScan = require('./server/username-scan.cjs');
const profileFingerprint = require('./server/profile-fingerprint.cjs');
const { holeheCheck } = require('./server/holehe.cjs');
const { catalog, getCatalog, isAllowedHost, isAllowedProbeHost, probeHosts, usernameCatalog } = require('./server/catalog/registry.cjs');
const { serviceForTld, snapshot: rdapSnapshot } = require('./server/catalog/rdap-services.cjs');
const keyTest = require('./server/key-test.cjs');
const anonymity = require('./server/anonymity.cjs');
const localAI = require('./server/local-ai.cjs');
const { ftcDailyCheck, runExifTool, platformFootprint, nvidiaSummary } = require('./server/providers.cjs');

const FRONTEND_ASSETS = require('./server/frontend-assets.cjs');
const security = require('./server/security.cjs');
const exposure = require('./server/exposure.cjs');
const { ProviderHealth } = require('./server/provider-health.cjs');
const execution = require('./server/execution.cjs');
const { CredentialStore } = require('./server/credential-store.cjs');
// Reliability and security state for this launch: provider health metrics,
// circuit breakers per provider, the OS-backed key store, and a random local
// API token that only documents served by this process carry.
const API_TOKEN = security.createToken();
const health = new ProviderHealth();
const breakers = new execution.BreakerRegistry({ threshold: 5, cooldownMs: 30000 });
const credentials = new CredentialStore({ dataDir: storage.dataDir });
// Plugins (server/plugins.cjs): one sandboxed file per extra provider, all
// disabled until enabled in Settings > Plugins. Their ctx.fetch goes through
// request.cjs inside guardedRequest (retries, timeouts, circuit breakers).
const plugins = require('./server/plugins.cjs').create({ dataDir: storage.dataDir, appDir: __dirname, credentials, guard: (provider, host, method, fn, signal) => guardedRequest(provider, host, method, fn, signal) });
const BUILD = require('./build-version.json');
const RELEASE_VERSION = BUILD.version;
const RELEASE_DATE = BUILD.releaseDate;
const PORT = Number(process.env.PORT || 3000);
// Bind address and access rules: 127.0.0.1 by default; LATTICE_HOST is an explicit opt-in.
const EXPOSE = exposure.config(process.env, PORT);
const appHtml = fs.readFileSync(path.join(__dirname,'lattice.html'), 'utf8');
// The marker is injected only by the real local proxy. Static fixture servers
// serve the unmarked document and therefore use browser localStorage.
const servedOrigins = EXPOSE.exposed ? '<meta name="lattice-served-origins" content="' + [...EXPOSE.origins].join(' ').replace(/[^A-Za-z0-9:/.\[\] _-]/g, '') + '">' : '';
const localAppHtml = security.injectToken(appHtml.replace('<head>', '<head><meta name="lattice-local-backend" content="state-json">' + servedOrigins), API_TOKEN);
const providerName = security.providerIndex(catalog);
const CSP = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`;
const MAX_BODY = 64 * 1024;
const LOCAL_AI_BODY = 512 * 1024;
const MAX_IMAGE_BODY = 25 * 1024 * 1024;
const PROBE_PAGE_MAX = 256 * 1024;

// Minimal HTML metadata extraction for /probe-page. Deliberately regex-based
// and conservative: these fields feed soft-404 fingerprinting and candidate
// evidence, so a missed field degrades to "unknown" instead of guessing.
const NAMED_ENTITIES={middot:'·',mdash:'—',ndash:'–',hellip:'…',bull:'•',deg:'°',copy:'©',reg:'®',trade:'™',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',sbquo:'‚',bdquo:'„',dagger:'†',prime:'′',nbsp:' ',apos:"'",quot:'"',lt:'<',gt:'>',amp:'&'};
function decodeEntities(s){return String(s||'').replace(/&#x([0-9a-f]+);/gi,(_,h)=>{try{return String.fromCodePoint(parseInt(h,16));}catch(_){return '';}}).replace(/&#(\d+);/g,(_,d)=>{try{return String.fromCodePoint(Number(d));}catch(_){return '';}}).replace(/&([a-z]+);/gi,(m,name)=>{const v=NAMED_ENTITIES[String(name).toLowerCase()];return v===undefined?m:v;});}
function titleText(text){const m=String(text||'').match(/<title[^>]*>([\s\S]{0,600}?)<\/title>/i);return m?decodeEntities(m[1]).replace(/\s+/g,' ').trim().slice(0,300):null;}
function metaProperty(text,prop){const re=new RegExp("<meta[^>]+(?:property|name)\\s*=\\s*[\"']"+prop+"[\"'][^>]*>","i");const m=String(text||'').match(re);if(!m)return null;const c=m[0].match(/content\s*=\s*["']([^"']*)["']/i);return c?decodeEntities(c[1]).trim().slice(0,400)||null:null;}
function canonicalLink(text){const m=String(text||'').match(/<link[^>]+rel\s*=\s*["']canonical["'][^>]*>/i);if(!m)return null;const h=m[0].match(/href\s*=\s*["']([^"']*)["']/i);return h?decodeEntities(h[1]).trim().slice(0,400):null;}
function excerptOf(text){return decodeEntities(String(text||'').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()).slice(0,500)||null;}
const allowedOrigins = EXPOSE.origins;

function json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)); }
function fail(status, message, code) { const error = new Error(message); error.status = status; if (code) error.code = code; return error; }
function assertLoopback(req) { exposure.assertHost(req, EXPOSE); }
// The page, its scripts and styles, and icons: gated by the access session only.
function isDocument(req, pathname) { return req.method === 'GET' && (pathname === '/' || pathname === '/lattice.html' || pathname === '/index.html' || pathname === '/favicon.ico' || pathname.startsWith('/branding/') || Object.hasOwn(FRONTEND_ASSETS, pathname)); }
function assertSameOrigin(req) {
  if (!allowedOrigins.has(String(req.headers.origin || ''))) throw fail(403, 'Same-origin request required.');
  const site = String(req.headers['sec-fetch-site'] || '');
  if (site && !['same-origin', 'same-site', 'none'].includes(site)) throw fail(403, 'Same-origin request required.');
}
function clientSignal(req,res) { const ac=new AbortController(); const abort=()=>{ if(!res.writableEnded) ac.abort(); }; req.on('aborted',abort); res.on('close',abort); return ac.signal; }
function body(req, limit=MAX_BODY, signal) { return new Promise((resolve, reject) => { const chunks=[]; let size=0, settled=false; const finish=(err,value)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',onAbort);err?reject(err):resolve(value);}; const onAbort=()=>finish(Object.assign(new Error('Cancelled'),{code:'ABORT_ERR'})); signal?.addEventListener('abort',onAbort,{once:true}); req.on('data',(chunk)=>{size+=chunk.length;if(size>limit){finish(fail(413,`Request body exceeds ${Math.round(limit/1024/1024)} MiB limit`));req.resume();}else if(!settled)chunks.push(chunk);}); req.on('end',()=>finish(null,Buffer.concat(chunks))); req.on('error',finish); }); }
async function jsonBody(req, signal) { const raw=await body(req,MAX_BODY,signal); if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json')) throw fail(415,'JSON required'); try{return JSON.parse(raw.toString('utf8'));}catch{throw fail(400,'Invalid JSON');} }
function validateTarget(url, method='GET') { let u; try{u=new URL(String(url));}catch{throw fail(400,'Invalid upstream URL');} if(u.protocol!=='https:')throw fail(400,'Only HTTPS upstreams are allowed');if(u.username||u.password||u.port)throw fail(403,'Upstream credentials or non-default ports are denied');if(!isAllowedHost(u.hostname.toLowerCase()))throw fail(403,'Upstream host is not in the source catalog');if(!['GET','POST'].includes(method))throw fail(405,'Only GET and POST are supported');return u; }
function usernameCatalogSummary() { return { templateCount: usernameCatalog.templates.length, eligibleTemplateCount: usernameCatalog.eligibleTemplates.length, allowlistedHosts: probeHosts.length, approvedUsernameSubdomainSuffixes: usernameCatalog.usernameSubdomainSuffixes.size }; }
function publicCatalog() { return { releaseVersion:RELEASE_VERSION, version:RELEASE_VERSION, generatedAt:RELEASE_DATE, implementedSources:catalog.length, urlStatusHosts:probeHosts.length, usernameCatalog:usernameCatalogSummary(), sources:catalog }; }
function errorBody(error) {
  const body={error:safeError(error)};
  const code = error?.providerCode || error?.code;
  if (typeof code === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(code)) body.code = code;
  if (typeof error?.provider === 'string' && /^[A-Za-z0-9_. -]{1,80}$/.test(error.provider)) body.provider = error.provider;
  if (Number.isInteger(error?.upstreamStatus) && error.upstreamStatus >= 400 && error.upstreamStatus <= 599) body.upstreamStatus = error.upstreamStatus;
  return body;
}
function safeError(e) {
  if(e?.code==='ABORT_ERR')return 'Request cancelled.';
  return security.redactString(String(e?.publicMessage || e?.message || 'Request failed.')
    .replace(/[\u0000-\u001f\u007f]/g,' ')
    .replace(/\bdfp_[A-Za-z0-9_-]+\b/gi,'[redacted key]'))
    .replace(/\s+/g,' ')
    .trim()
    .slice(0,240) || 'Request failed.';
}

function outcomeOf(status, bytes) { return status === 404 || status === 410 || (status === 200 && bytes <= 2) ? 'empty' : status >= 200 && status < 300 ? 'data' : 'error'; }
// Record one upstream exchange for provider health. Host and provider name only.
function track(provider, host, started, result) {
  try {
    if (result instanceof Error || (result && result.error)) { const e = result.error || result; health.record({ provider, host, ok: false, latencyMs: Date.now() - started, errorClass: execution.classifyError(e), status: Number.isInteger(e.status) ? e.status : undefined }); return; }
    const status = result?.status, bytes = result?.bytes ?? 0, ok = status != null && status < 500 && status !== 429 && status !== 401 && status !== 403;
    health.record({ provider, host, ok, status, latencyMs: Date.now() - started, bytes, outcome: ok ? outcomeOf(status, bytes) : 'error', errorClass: ok ? null : execution.classifyStatus(status), rateLimited: status === 429, retryAfterMs: execution.parseRetryAfter(result?.retryAfter) ?? undefined });
  } catch {}
}
async function tracked(provider, host, fn) {
  const started = Date.now();
  try { const r = await fn(); track(provider, host, started, { status: r?.status ?? 200, bytes: r?.body?.length ?? 3, retryAfter: r?.headers?.['retry-after'] }); return r; }
  catch (e) { if (e?.code !== 'ABORT_ERR') track(provider, host, started, e); throw e; }
}
// Upstream call with retries (idempotent methods only), timeouts, a circuit
// breaker per provider and a health sample per attempt.
async function guardedRequest(provider, host, method, fn, signal) {
  let lastError = null;
  const idempotent = method === 'GET' || method === 'HEAD';
  const r = await execution.withRetry(async (attemptSignal) => {
    const started = Date.now();
    const both = AbortSignal.any ? AbortSignal.any([signal, attemptSignal].filter(Boolean)) : signal;
    try { const up = await fn(both); track(provider, host, started, { status: up.status, bytes: up.body ? up.body.length : 0, retryAfter: up.headers?.['retry-after'] }); return up; }
    catch (e) { lastError = e; if (e?.code !== 'ABORT_ERR' || attemptSignal.aborted && !signal?.aborted) track(provider, host, started, e); throw e; }
  }, { retries: idempotent ? 2 : 0, baseMs: 300, maxMs: 2000, timeoutMs: 33000, signal, breaker: breakers.get(provider), maxRetryAfterMs: 3000, isFailure: (v) => v.status === 429 || v.status >= 500 });
  if (r.ok) return r.value;
  if (r.error?.class === 'circuit_open') throw Object.assign(fail(503, `${provider} is temporarily skipped after repeated failures; its results are unknown, not negative.`, 'CIRCUIT_OPEN'), { provider: String(provider).replace(/[^A-Za-z0-9_. -]/g, '').slice(0, 80) });
  if (r.value) return r.value;
  if (r.error?.class === 'cancelled' && signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' });
  throw lastError || fail(502, 'Provider request failed.');
}

// Fallback per-site catalog passes ask for the deduplicated site list with an
// X-Lattice-Dedupe header ("url", "api"): sites another catalog already checks
// in the same lookup are left out and counted, so no site is checked twice.
let activeUsernameScan=null;
// Canary calibration for the per-site fallback routes (/integrated-probe,
// /wmn-probe), same verdict cache and rule as the streamed scan: a hit whose
// site also answers positively for a random control handle becomes unknown
// (catch_all). A failed control keeps the hit.
const calibrateProbe=(out,def,label,signal,on)=>on===false||out.status!=='candidate'?out:usernameScan.calibrate(out,def,(u,o)=>tracked(label,null,()=>request(u,o)),signal,{timeoutMs:9000,bodyBytes:512*1024}).catch(()=>out);
function dedupedSummary(source,summary,req){
  const h=String(req.headers['x-lattice-dedupe']||''); if(!h||!summary||!Array.isArray(summary.sites)) return summary;
  const flags=new Set(h.split(',').map(x=>x.trim()));
  const p=usernameScan.plan({sources:usernameScan.SOURCES,withUrlCatalog:flags.has('url'),withApi:flags.has('api')});
  const keep=new Set(p.jobs.filter(j=>j.source===source).map(j=>j.id));
  const sites=summary.sites.filter(x=>keep.has(x.id));
  return {...summary,sites,deduplicated:summary.sites.length-sites.length,duplicateOf:p.stats[source]?.duplicateOf||{}};
}
const server = http.createServer(async (req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('X-Frame-Options','DENY'); res.setHeader('Referrer-Policy','no-referrer'); res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  try {
    assertLoopback(req);
    const reqUrl = new URL(req.url, `http://127.0.0.1:${PORT}`), pathname = reqUrl.pathname;
    const denied = exposure.gate(req, EXPOSE, { pathname, searchParams: reqUrl.searchParams, document: isDocument(req, pathname), apiToken: API_TOKEN, tokenMatches: security.tokenMatches });
    if (denied) { res.writeHead(denied.status, denied.headers); return res.end(denied.body); }
    if(req.method==='GET' && pathname==='/health' && EXPOSE.exposed && !exposure.hasSession(req, EXPOSE)) return json(res,200,{service:'lattice-local',releaseVersion:RELEASE_VERSION,version:RELEASE_VERSION,status:'ok'});
    if(req.method==='GET' && pathname==='/health') return json(res,200,{service:'lattice-local',releaseVersion:RELEASE_VERSION,version:RELEASE_VERSION,buildId:BUILD.buildId,status:'ok',launchId:process.env.LATTICE_LAUNCH_ID||null,storageMode:'local-file',legacyAccountArtifact:{present:fs.existsSync(path.join(storage.dataDir,'account.json')),status:'inactive-compatibility-artifact'},implementedSources:catalog.length,urlStatusHosts:probeHosts.length,usernameCatalog:usernameCatalogSummary()});
    if(req.method==='GET' && (pathname==='/'||pathname==='/lattice.html')) { res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':anonymity.shared().enabled()?CSP.replace(" https:;",";"):CSP}); return res.end(localAppHtml); }
    // The app page was index.html before 0.1.1; old bookmarks redirect to it (query kept, the browser keeps the #fragment).
    if(req.method==='GET' && pathname==='/index.html') { res.writeHead(301,{'Location':'/lattice.html'+new URL(req.url,`http://127.0.0.1:${PORT}`).search,'Cache-Control':'no-store'}); return res.end(); }
    if(req.method==='GET' && Object.hasOwn(FRONTEND_ASSETS,pathname)) { const rel=FRONTEND_ASSETS[pathname], file=path.join(__dirname,rel); if(!fs.existsSync(file)) return json(res,404,{error:'Asset not found'}); res.writeHead(200,{'Content-Type':rel.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'}); return fs.createReadStream(file).pipe(res); }
    if(req.method==='GET' && pathname==='/local/storage') { const key=new URL(req.url,`http://127.0.0.1:${PORT}`).searchParams.get('key');return json(res,200,{value:storage.get(key)}); }
    if(req.method==='POST' && pathname==='/local/storage') { assertSameOrigin(req);if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))throw fail(415,'JSON required');let d;try{d=JSON.parse((await body(req,34*1024*1024,clientSignal(req,res))).toString('utf8'));}catch(e){if(e.status)throw e;throw fail(400,'Invalid JSON');}storage.put(d.key,d.value);return json(res,200,{ok:true});}

    if(req.method==='GET' && pathname==='/provider-health') return json(res,200,health.snapshot(breakers.snapshot()));
    if(req.method==='POST' && pathname==='/provider-health/reset') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); health.reset(); return json(res,200,{reset:true}); }
    if(req.method==='GET' && pathname==='/credentials') { security.assertToken(req,API_TOKEN); return json(res,200,{store:credentials.status(),credentials:credentials.list()}); }
    // Plugin keys (plugin.<id>) are used by the server only: never read back by the page, set only through /plugins/key.
    if(req.method==='GET' && pathname.startsWith('/credentials/')) { security.assertToken(req,API_TOKEN); const provider=decodeURIComponent(pathname.slice(13)); if(provider.startsWith('plugin.')) throw fail(403,'Plugin keys are not readable.'); const key=await credentials.get(provider); return key==null?json(res,404,{error:'No stored key for this provider.'}):json(res,200,{provider,key}); }
    if(req.method==='POST' && pathname==='/credentials') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); const d=await jsonBody(req,signal); if(String(d.provider||'').startsWith('plugin.')) throw fail(403,'Use Settings > Plugins for plugin keys.'); if(d.key==null){await credentials.remove(String(d.provider||''));return json(res,200,{removed:true});} const saved=await credentials.set(String(d.provider||''),d.key); return json(res,200,{saved,store:credentials.status()}); }
    // Settings > Plugins (server/plugins.cjs). Every route needs the API token; changes need same origin too.
    if(req.method==='GET' && pathname==='/plugins') { security.assertToken(req,API_TOKEN); return json(res,200,await plugins.list()); }
    if(req.method==='POST' && pathname==='/plugins') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const d=await jsonBody(req,clientSignal(req,res)); return json(res,200,await plugins.setEnabled(String(d.id||''),d.enabled===true)); }
    if(req.method==='POST' && pathname==='/plugins/key') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const d=await jsonBody(req,clientSignal(req,res)); await plugins.setKey(String(d.id||''),d.key==null?null:d.key); return json(res,200,await plugins.list()); }
    if(req.method==='POST' && pathname==='/plugins/key-test') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); const d=await jsonBody(req,signal); return json(res,200,await plugins.keyTest(String(d.id||''),{signal,test:keyTest.testPluginKey})); }
    if(req.method==='POST' && pathname==='/plugins/run') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); const d=await jsonBody(req,signal); return json(res,200,await plugins.run(String(d.id||''),String(d.module||''),typeof d.query==='string'?d.query:'',{signal})); }
    if(req.method==='GET' && (pathname==='/catalog'||pathname==='/source-catalog')) { const moduleName=new URL(req.url,`http://127.0.0.1:${PORT}`).searchParams.get('module'); let pluginSources=[]; try{pluginSources=await plugins.catalogEntries(moduleName||undefined);}catch{} return json(res,200,{...publicCatalog(),sources:[...getCatalog(moduleName||undefined),...pluginSources],plugins:pluginSources.length}); }
    if(req.method==='GET' && (pathname==='/favicon.ico' || pathname.startsWith('/branding/'))) {
      const rel=pathname==='/favicon.ico' ? 'branding/Lattice-icon.ico' : pathname.slice(1);
      if(!/^branding\/(?:Lattice-icon(?:-dark)?\.(?:png|ico|svg)|Lattice-logo-reveal\.mp4)$/.test(rel)) return json(res,404,{error:'Asset not included in this release'});
      const file=path.join(__dirname,rel); if(!fs.existsSync(file)) return json(res,404,{error:'Asset not found'});
      const types={png:'image/png',ico:'image/x-icon',mp4:'video/mp4'}; res.writeHead(200,{'Content-Type':types[rel.split('.').pop()]||'application/octet-stream','Cache-Control':'no-store'}); return fs.createReadStream(file).pipe(res);
    }
    if(req.method==='POST' && pathname==='/stop'){ assertSameOrigin(req); const launch=process.env.LATTICE_LAUNCH_ID; if(!launch)throw fail(403,'Stop endpoint unavailable'); json(res,200,{stopping:true}); setTimeout(()=>process.exit(0),150); return; }
    // Settings > API keys > Test: one cheap read-only call to the provider; the key is never logged or returned.
    // Settings > Privacy > Anonymity: route lookups through Tor or your proxy (server/anonymity.cjs).
    if(req.method==='GET' && pathname==='/anonymity') { security.assertToken(req,API_TOKEN); return json(res,200,anonymity.shared().status()); }
    if(req.method==='POST' && pathname==='/anonymity') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); const d=await jsonBody(req,signal); try{return json(res,200,anonymity.shared().update(d&&typeof d==='object'?d:{}));}catch(e){return json(res,e.status||400,errorBody(e));} }
    if(req.method==='POST' && pathname==='/anonymity/detect-tor') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); return json(res,200,await anonymity.shared().detectTor()); }
    if(req.method==='POST' && pathname==='/anonymity/exit-check') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); try{return json(res,200,await anonymity.shared().checkExit({signal}));}catch(e){if(signal.aborted)throw e;return json(res,e.status||502,errorBody(e));} }
    if(req.method==='POST' && pathname==='/key-test') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); const d=await jsonBody(req,signal); return json(res,200,await keyTest.testKey(d.provider,d.key,{signal})); }
    if(req.method==='POST' && pathname==='/platform-footprint') { assertSameOrigin(req); const signal=clientSignal(req,res); const data=await jsonBody(req,signal); try{return json(res,200,await tracked('Digital Footprint','api.digifootprint.dev',()=>platformFootprint({...data,signal})));}catch(e){return json(res,e.status||502,errorBody(e));} }
    if(req.method==='POST' && pathname==='/ftc-check') { assertSameOrigin(req); const signal=clientSignal(req,res); const data=await jsonBody(req,signal); if(typeof data.number!=='string'||!/^\+1[2-9]\d{9}$/.test(data.number))throw fail(400,'A +1 North American number is required'); try{return json(res,200,await ftcDailyCheck(data.number,signal));}catch(e){return json(res,e.status||502,errorBody(e));} }
    if(req.method==='POST' && pathname==='/exiftool') { assertSameOrigin(req); const signal=clientSignal(req,res); if(!String(req.headers['content-type']||'').startsWith('application/octet-stream'))throw fail(415,'Binary image required'); try{return json(res,200,{metadata:await runExifTool(await body(req,MAX_IMAGE_BODY,signal),signal)});}catch(e){return json(res,e.status||502,errorBody(e));} }
    // Settings > Local AI and local AI summaries (server/local-ai.cjs): a model on this computer or
    // your private network only, never through the anonymity proxy. Off by default.
    if(req.method==='GET' && pathname==='/local-ai') { security.assertToken(req,API_TOKEN); return json(res,200,localAI.shared().status()); }
    if(req.method==='POST' && pathname==='/local-ai') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const d=await jsonBody(req,clientSignal(req,res)); try{return json(res,200,localAI.shared().update(d&&typeof d==='object'?d:{}));}catch(e){return json(res,e.status||400,errorBody(e));} }
    if(req.method==='POST' && pathname==='/local-ai/models') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); const d=await jsonBody(req,signal); try{return json(res,200,await localAI.shared().models(d&&typeof d==='object'?d:{},{signal}));}catch(e){if(signal.aborted)throw e;return json(res,e.status||502,errorBody(e));} }
    if(req.method==='POST' && pathname==='/local-ai/summary') { assertSameOrigin(req); security.assertToken(req,API_TOKEN); const signal=clientSignal(req,res); const raw=await body(req,LOCAL_AI_BODY,signal); if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))throw fail(415,'JSON required'); let d; try{d=JSON.parse(raw.toString('utf8'));}catch{throw fail(400,'Invalid JSON');} try{return json(res,200,await localAI.shared().summary(d&&typeof d==='object'?d:{},{signal}));}catch(e){if(signal.aborted)throw e;return json(res,e.status||502,errorBody(e));} }
    if(req.method==='POST' && pathname==='/nvidia-summary') { assertSameOrigin(req); const signal=clientSignal(req,res); const data=await jsonBody(req,signal); try{return json(res,200,await tracked('NVIDIA AI summary','integrate.api.nvidia.com',()=>nvidiaSummary({...data,signal})));}catch(e){return json(res,e.status||502,errorBody(e));} }
    if(req.method==='POST' && pathname==='/rdap-domain') {
      // Universal domain RDAP: the TLD's service is resolved from the shipped
      // IANA bootstrap snapshot, never from caller input.  The upstream host is
      // therefore registry-published data, validated again inside request.cjs.
      assertSameOrigin(req); const signal=clientSignal(req,res); const data=await jsonBody(req,signal);
      const domain=String(data.domain||'').trim().toLowerCase().replace(/^\.+|\.+$/g,'');
      if(!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain)) throw fail(400,'A valid domain is required');
      const tld=domain.split('.').pop(); const service=serviceForTld(tld);
      if(!service) return json(res,200,{rdapService:null,tld,note:`No RDAP service is published for .${tld} in the IANA bootstrap snapshot (${rdapSnapshot.publication}).`});
      try {
        const upstream=await tracked('RDAP',(()=>{try{return new URL(service).hostname}catch{return 'rdap'}})(),()=>request(`${service}domain/${domain}`,{method:'GET',rdap:true,timeoutMs:20000,signal}));
        let parsed=null; try{parsed=JSON.parse(upstream.body.toString('utf8'));}catch{}
        return json(res,200,{rdapService:service,tld,status:upstream.status,data:parsed});
      } catch(e) { return json(res,e.status||502,errorBody(e)); }
    }
    if(req.method==='GET' && pathname==='/integrated-catalog') { const source=new URL(req.url,`http://127.0.0.1:${PORT}`).searchParams.get('source'); return json(res,200,dedupedSummary(source,integratedCatalogs.summary(source),req)); }
    if(req.method==='POST' && pathname==='/username-scan') {
      // One streamed scan over every username catalog, one check per site
      // (server/username-scan.cjs). A new scan cancels the one before it; a
      // closed connection cancels this one. Lines are newline-delimited JSON.
      assertSameOrigin(req); const signal=clientSignal(req,res); const d=await jsonBody(req,signal);
      if(typeof d.username!=='string'||!/^[A-Za-z0-9_.-]{1,64}$/.test(d.username)) throw fail(400,'A valid username is required');
      if(activeUsernameScan) activeUsernameScan.abort();
      const ac=new AbortController(); activeUsernameScan=ac; signal.addEventListener('abort',()=>ac.abort(),{once:true});
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      const emit=(line)=>{ if(!res.writableEnded&&!res.destroyed) res.write(JSON.stringify(line)+'\n'); };
      const send=(url,opts)=>tracked('Username catalogs (scan)',null,()=>request(url,opts));
      try { await usernameScan.scan({ username:d.username, sources:d.sources, withUrlCatalog:d.withUrlCatalog===true, withApi:d.withApi===true, variants:d.variants, calibrate:d.calibrate!==false, quickOnly:d.quickOnly===true, concurrency:Math.max(8,Math.min(128,Number(d.concurrency)||128)), timeoutMs:Math.max(2000,Math.min(10000,Number(d.timeoutMs)||5000)), signal:ac.signal, send, emit }); }
      catch(e){ if(!ac.signal.aborted) emit({type:'error',message:'Scan failed; unfinished sites stay unknown.'}); }
      finally { if(activeUsernameScan===ac) activeUsernameScan=null; if(ac.signal.aborted) emit({type:'cancelled'}); if(!res.writableEnded) res.end(); }
      return;
    }
    if(req.method==='POST' && pathname==='/profile-fingerprints') {
      // Public profile fingerprints for hits a lookup already found
      // (server/profile-fingerprint.cjs): one profile page or documented
      // public API per hit plus its avatar, no sign-in, capped and time
      // bounded. Avatars come back hashed with a re-encoded thumbnail; the
      // original image bytes are not kept or forwarded.
      assertSameOrigin(req); const signal=clientSignal(req,res); const d=await jsonBody(req,signal);
      if(!Array.isArray(d.hits)&&!Array.isArray(d.emails)) throw fail(400,'hits or emails required');
      if((Array.isArray(d.hits)&&d.hits.length>500)||(Array.isArray(d.emails)&&d.emails.length>20)) throw fail(413,'Too many hits');
      const send=(url,opts)=>tracked('Profile fingerprints',null,()=>request(url,opts));
      try { return json(res,200,await profileFingerprint.fingerprints({ hits:d.hits, emails:d.emails, usernames:d.usernames, timeoutMs:d.timeoutMs, send, signal, cache:profileFingerprint.sharedCache })); }
      catch(e){ if(signal.aborted) throw e; return json(res,e.status||502,errorBody(e)); }
    }
    if(req.method==='POST' && pathname==='/integrated-probe') {
      assertSameOrigin(req); const signal=clientSignal(req,res),d=await jsonBody(req,signal),plan=integratedCatalogs.build(d.source,d.id,d.username);
      if (plan.skipped) return json(res,200,{id:plan.entry.id,name:plan.entry.name,status:'not_checked',reason:plan.reason});
      try {
        const label='Username catalogs ('+String(d.source||'integrated').replace(/[^a-z]/gi,'').slice(0,20)+')';
        const up=await tracked(label,null,()=>request(plan.url,{method:plan.method,headers:plan.headers,body:plan.body,probe:true,timeoutMs:9000,maxRedirects:3,maxResponseBytes:512*1024,signal}));
        const out={id:plan.entry.id,name:plan.entry.name,status:integratedCatalogs.classify(plan.entry,up.status,up.body.toString('utf8'),up.finalUrl,{plain404:usernameScan.PLAIN_404_RESULT}),url:plan.url,method:plan.method};
        return json(res,200,await calibrateProbe(out,{source:d.source,id:plan.entry.id,name:plan.entry.name},label,signal,d.calibrate));
      }
      catch(e){if(signal.aborted)throw e;return json(res,200,{id:plan.entry.id,name:plan.entry.name,status:'unavailable',url:plan.url,method:plan.method});}
    }
    if(req.method==='GET' && pathname==='/wmn-catalog') return json(res,200,dedupedSummary('wmn',{totalDefinitions:require('./server/catalog/whatsmyname.json').sites.length,sites:wmn.sites.map(s=>({id:s.id,name:s.name,category:s.cat}))},req));
    if(req.method==='POST' && pathname==='/wmn-probe') {
      assertSameOrigin(req); const signal=clientSignal(req,res);const d=await jsonBody(req,signal); const {site,url}=wmn.buildUrl(d.id,d.username);
      try {const up=await tracked('WhatsMyName catalog',null,()=>request(url,{method:'GET',probe:true,timeoutMs:9000,maxRedirects:0,maxResponseBytes:512*1024,signal}));const out={id:site.id,name:site.name,category:site.cat,status:wmn.classify(site,up.status,up.body.toString('utf8')),httpStatus:up.status,url,profileUrl:wmn.profileUrl(site.id,d.username)};return json(res,200,await calibrateProbe(out,{source:'wmn',id:site.id,name:site.name,category:site.cat},'WhatsMyName catalog',signal,d.calibrate));}
      catch(e){ if(signal.aborted)throw e;return json(res,200,{id:site.id,name:site.name,category:site.cat,status:'unavailable',url}); }
    }
    if(req.method==='GET' && pathname==='/holehe-status') return json(res,200,require('./server/holehe.cjs').holeheStatus());
    if(req.method==='POST' && pathname==='/holehe-check') { assertSameOrigin(req);const signal=clientSignal(req,res);const d=await jsonBody(req,signal);try{return json(res,200,await tracked('Holehe','local process',()=>holeheCheck(d.email,signal)));}catch(e){return json(res,e.status||502,errorBody(e));} }
    if(req.method==='POST' && pathname==='/probe') {
      assertSameOrigin(req); const signal=clientSignal(req,res); const data=await jsonBody(req,signal); let u; try{u=new URL(String(data.url));}catch{throw fail(400,'Invalid probe URL');}
      if(u.protocol!=='https:'||u.username||u.password||u.port||!isAllowedProbeHost(u.hostname.toLowerCase()))throw fail(403,'Local catalog validation rejected this generated host; no provider request was made.','CATALOG_HOST_UNSUPPORTED');
      const upstream=await tracked('URL-status catalog',null,()=>request(u.href,{method:'HEAD',probe:true,timeoutMs:14000,readBody:false,maxResponseBytes:0,signal})); return json(res,200,{status:upstream.status,location:upstream.headers.location||null});
    }
    if(req.method==='POST' && pathname==='/probe-page') {
      // Bounded page verification for candidate hits in the username
      // URL-status catalog. Same host gate as /probe (catalog probe hosts
      // only, HTTPS only, no credentials or non-default ports). The GET body
      // is capped at PROBE_PAGE_MAX and reduced to
      // parse metadata (title, Open Graph, canonical), a SHA-256 over the
      // captured bytes and a short text excerpt before anything reaches the
      // page; the raw body never leaves this process. No cookies or
      // credentials are attached.
      assertSameOrigin(req); const signal=clientSignal(req,res); const data=await jsonBody(req,signal); let u; try{u=new URL(String(data.url));}catch{throw fail(400,'Invalid probe URL');}
      if(u.protocol!=='https:'||u.username||u.password||u.port||!isAllowedProbeHost(u.hostname.toLowerCase()))throw fail(403,'Local catalog validation rejected this generated host; no provider request was made.','CATALOG_HOST_UNSUPPORTED');
      const upstream=await tracked('URL-status catalog',null,()=>request(u.href,{method:'GET',probe:true,timeoutMs:14000,maxResponseBytes:PROBE_PAGE_MAX,signal}));
      const body=upstream.body||Buffer.alloc(0); const text=body.toString('utf8');
      return json(res,200,{status:upstream.status,finalUrl:upstream.finalUrl||u.href,contentType:String(upstream.headers['content-type']||''),capturedBytes:body.length,sha256:crypto.createHash('sha256').update(body).digest('hex'),title:titleText(text),ogTitle:metaProperty(text,'og:title'),ogDescription:metaProperty(text,'og:description'),canonical:canonicalLink(text),excerpt:excerptOf(text)});
    }
    if(req.method==='POST' && pathname==='/proxy') {
      assertSameOrigin(req); const signal=clientSignal(req,res); const data=await jsonBody(req,signal); const method=String(data.method||'GET').toUpperCase(); const u=validateTarget(data.url,method); const rawBody=data.body==null?null:Buffer.from(String(data.body)); if(rawBody&&rawBody.length>MAX_BODY)throw fail(413,'Proxy body too large');
      // Header values are filtered again by request.cjs. Keys are never logged.
      // Response provenance (final host after redirects, digest, size, latency,
      // timestamp) rides on X-Lattice-* headers so the body pipe stays
      // transparent; no query values, bodies or credentials are echoed.
      const t0=Date.now(); const upstream=await guardedRequest(providerName(u.hostname),u.hostname,method,(s)=>request(u.href,{method,headers:data.headers||{},body:rawBody,timeoutMs:30000,signal:s}),signal); const ct=String(upstream.headers['content-type']||''); let finalHost=u.hostname.toLowerCase(); try{finalHost=new URL(upstream.finalUrl||u.href).hostname.toLowerCase();}catch{}
      const bodyBuf=upstream.body||Buffer.alloc(0);
      const intelbaseLookup = u.hostname.toLowerCase()==='api.intelbase.is' && u.pathname==='/lookup/email' && method==='POST';
      const outputBody = intelbaseLookup ? (upstream.status===200 ? sanitizeIntelbase(bodyBuf) : Buffer.from('{}')) : bodyBuf;
      const retryAfter=String(upstream.headers['retry-after']||'').slice(0,100);
      res.writeHead(upstream.status,{...(retryAfter && !/[\r\n]/.test(retryAfter) ? {'Retry-After':retryAfter} : {}),'Content-Type':ct.includes('json')?'application/json; charset=utf-8':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Lattice-Final-Host':finalHost,'X-Lattice-Sha256':crypto.createHash('sha256').update(bodyBuf).digest('hex'),'X-Lattice-Bytes':String(bodyBuf.length),'X-Lattice-Duration-Ms':String(Date.now()-t0),'X-Lattice-Fetched-At':new Date().toISOString()}); return res.end(outputBody);
    }
    if(req.method==='GET' && pathname.startsWith('/assets/')) return json(res,404,{error:'Asset not included in this release'});
    return json(res,404,{error:'Route not found'});
  } catch(e) { return json(res,e.status||500,errorBody(e)); }
});
server.requestTimeout=45000; server.headersTimeout=50000; server.timeout=0;
if(require.main===module) server.listen(PORT,EXPOSE.host,()=>{console.log(EXPOSE.exposed?`Lattice ${RELEASE_VERSION} backend listening on ${EXPOSE.host}:${PORT} — catalog ${catalog.length} sources, ${probeHosts.length} URL-status hosts`:`Lattice ${RELEASE_VERSION} local backend on http://127.0.0.1:${PORT}/ — catalog ${catalog.length} sources, ${probeHosts.length} URL-status hosts`);
  if(EXPOSE.exposed) console.log(exposure.startupWarning(EXPOSE));
  // Prepare the large username catalogs shortly after start, off the first lookup's path.
  setTimeout(()=>{try{usernameScan.catalogIndex();isAllowedProbeHost('warm.invalid');}catch{}},300).unref();});
module.exports={server,catalog,probeHosts,usernameCatalog,RELEASE_VERSION,EXPOSE,plugins};
