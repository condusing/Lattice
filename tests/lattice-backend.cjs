'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs=require('node:fs'),os=require('node:os');
const accountDir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-backend-test-'));
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const { Limiter, ProviderPool } = require('../server/concurrency.cjs');
const { safeUrl, publicLookup, decodeBody, approxSameSite } = require('../server/request.cjs');

let port;
async function freePort(){const s=net.createServer();await new Promise(r=>s.listen(0,"127.0.0.1",r));const p=s.address().port;s.close();return p;}
let child;
async function waitForHealth() {
  for (let i=0;i<40;i++) { try { const r=await fetch(`http://127.0.0.1:${port}/health`); if(r.ok){ const body=await r.json(); assert.equal('launchId' in body,true); return; } } catch {} await new Promise((r)=>setTimeout(r,50)); }
  throw new Error('backend did not start');
}
test.before(async()=>{ port=await freePort(); child=spawn(process.execPath,[path.join(__dirname,'..','local-proxy.cjs')],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:String(port),LATTICE_DATA_DIR:accountDir},stdio:['ignore','pipe','pipe']}); await waitForHealth(); });
test.after(async()=>{if(child){child.kill();await new Promise(r=>child.once('exit',r));}fs.rmSync(accountDir,{recursive:true,force:true});});

test('catalog exposes the 0.1.2 release identity without credential values',async()=>{const health=await (await fetch(`http://127.0.0.1:${port}/health`)).json();assert.equal(health.releaseVersion,'0.1.2');assert.equal(health.version,'0.1.2');assert.match(health.buildId,/^0\.1\.2$/);assert.ok(health.usernameCatalog.eligibleTemplateCount > 0);assert.ok(health.usernameCatalog.eligibleTemplateCount <= health.usernameCatalog.templateCount);const r=await fetch(`http://127.0.0.1:${port}/catalog`);assert.equal(r.status,200);const c=await r.json();assert.equal(c.releaseVersion,'0.1.2');assert.equal(c.version,'0.1.2');assert.ok(c.implementedSources>=40);assert.ok(c.urlStatusHosts>=250);assert.ok(c.usernameCatalog.eligibleTemplateCount > 0);assert.ok(c.usernameCatalog.eligibleTemplateCount <= c.usernameCatalog.templateCount);assert.equal(c.sources.find(s=>s.id==='username.url-status').allowlistedHosts,c.urlStatusHosts);assert.equal(c.sources.find(s=>s.id==='username.url-status').templateCount,c.usernameCatalog.templateCount);assert.equal(c.sources.find(s=>s.id==='username.url-status').eligibleTemplateCount,c.usernameCatalog.eligibleTemplateCount);assert.equal(c.sources.find(s=>s.id==='username.url-status').verifiedIntegration,false);assert.equal(c.sources.find(s=>s.id==='username.url-status').method,'HEAD probe via local backend; candidate hits verified with a bounded GET, soft-404 fingerprinting and page-metadata parsing');for(const m of ['username','email','phone','network','image'])assert.ok(c.sources.some((s)=>s.module===m),m);assert.ok(c.sources.every((s)=>s.id&&s.name&&s.lookupType&&s.method&&s.coverage&&s.limitations&&s.testStatus));assert.doesNotMatch(JSON.stringify(c),/dfp_[A-Za-z0-9]{8,}|nvapi-[A-Za-z0-9]{8,}|(?:api[_-]?key|secret)[=:]\s*["'][^"']+/i);const email=await (await fetch(`http://127.0.0.1:${port}/catalog?module=email`)).json();assert.ok(email.sources.every((s)=>s.module==='email'||s.module==='all'));});
test('state-changing routes require the exact origin and same-site Fetch Metadata',async()=>{const jsonHeaders={ 'content-type':'application/json', origin:`http://127.0.0.1:${port}` };const r=await fetch(`http://127.0.0.1:${port}/proxy`,{method:'POST',headers:jsonHeaders,body:JSON.stringify({url:'https://127.0.0.1/private',method:'GET'})});assert.equal(r.status,403);for(const headers of [{ 'content-type':'application/json' },{...jsonHeaders,origin:`http://evil.test:${port}`},{...jsonHeaders,'sec-fetch-site':'cross-site'}]){const denied=await fetch(`http://127.0.0.1:${port}/probe`,{method:'POST',headers,body:JSON.stringify({url:'https://github.com/alice'})});assert.equal(denied.status,403);} });
test('rdap bootstrap snapshot is shipped complete and stays off the general allowlist',()=>{const rdap=require('../server/catalog/rdap-services.cjs');const {isAllowedHost}=require('../server/catalog/registry.cjs');assert.ok(rdap.snapshot.tldCount>1000,'snapshot covers 1000+ TLDs');assert.ok(rdap.snapshot.serviceCount>250,'snapshot covers 250+ service hosts');assert.equal(rdap.serviceForTld('com'),'https://rdap.verisign.com/com/v1/');assert.equal(rdap.serviceForTld('NET'),'https://rdap.verisign.com/net/v1/');assert.ok(rdap.serviceForTld('org').startsWith('https://rdap.publicinterestregistry.org/'));assert.ok(rdap.serviceForTld('dev').startsWith('https://'));assert.ok(rdap.serviceForTld('kg').startsWith('https://'));assert.equal(rdap.serviceForTld(''),null);assert.equal(rdap.serviceForTld('qqqqqqq'),null);assert.ok([...rdap.rdapHosts].every(h=>h.includes('.')&&h===h.toLowerCase()&&!h.includes('/')));assert.ok([...rdap.rdapHosts].some(h=>!isAllowedHost(h)),'snapshot-only hosts must not be generally allowlisted');});
test('/rdap-domain validates domains and reports TLDs without a published service cleanly',async()=>{const post=(body)=>fetch(`http://127.0.0.1:${port}/rdap-domain`,{method:'POST',headers:{'content-type':'application/json',origin:`http://127.0.0.1:${port}`},body:JSON.stringify(body)});const bad=await post({domain:'not a domain'});assert.equal(bad.status,400);const missing=await post({});assert.equal(missing.status,400);const attacker=await post({domain:'example.com/../../admin'});assert.equal(attacker.status,400);const unsupported=await post({domain:'example.qqqqqqq'});assert.equal(unsupported.status,200);const body=await unsupported.json();assert.equal(body.rdapService,null);assert.match(body.note,/No RDAP service is published for \.qqqqqqq/);});
test('safe upstream policy rejects non-catalog and private destinations',async()=>{assert.throws(()=>safeUrl('http://127.0.0.1:3000/'),/HTTPS/);assert.throws(()=>safeUrl('https://127.0.0.1/'),/catalog/);await assert.rejects(()=>publicLookup('localhost'),/Private hostname/);await assert.rejects(()=>publicLookup('::ffff:127.0.0.1'),/Private address/);await assert.rejects(()=>publicLookup('::ffff:10.0.0.1'),/Private address/);await assert.rejects(()=>publicLookup('fe80::1'),/Private address/);});
test('global and per-provider concurrency limits are enforceable',async()=>{const pool=new ProviderPool(3,2),active={};let maxGlobal=0,maxHost=0;const jobs=Array.from({length:12},(_,i)=>pool.run(i%2?'a.example':'b.example',async()=>{active.all=(active.all||0)+1;active[i%2?'a.example':'b.example']=(active[i%2?'a.example':'b.example']||0)+1;maxGlobal=Math.max(maxGlobal,active.all);maxHost=Math.max(maxHost,active[i%2?'a.example':'b.example']);await new Promise((r)=>setTimeout(r,10));active.all--;active[i%2?'a.example':'b.example']--; }));await Promise.all(jobs);assert.ok(maxGlobal<=3);assert.ok(maxHost<=2);});
test('queued work can be cancelled without starting an outbound task',async()=>{const limiter=new Limiter(1,'test'),started=[];const hold=limiter.run(async()=>new Promise((r)=>setTimeout(r,30)));const controller=new AbortController();const cancelled=limiter.run(async()=>{started.push(true);},controller.signal);controller.abort();await assert.rejects(cancelled,/Cancelled/);await hold;assert.deepEqual(started,[]);});

// --- Upstream body decoding and redirect policy (accuracy core, live-probe fixes) ---
// Live probing showed 151 of 252 catalog hosts failing as "Failed to decompress
// upstream response": HEAD replies legally carry Content-Encoding with an empty
// body, which zlib refuses. Decoding must tolerate that case and keep failing
// loudly on genuinely corrupt or oversized payloads.
test('decodeBody tolerates empty encoded payloads (HEAD probes) and still rejects corrupt or oversized bodies', () => {
  const gz = zlib.gzipSync(Buffer.from('{"ok":true}'));
  assert.equal(decodeBody(gz, 'gzip', 1024).toString(), '{"ok":true}');
  assert.equal(decodeBody(gz, ' GZIP ', 1024).toString(), '{"ok":true}');
  assert.equal(decodeBody(Buffer.alloc(0), 'gzip', 1024).length, 0, 'empty gzip body must not throw');
  assert.equal(decodeBody(Buffer.alloc(0), 'br', 1024).length, 0, 'empty brotli body must not throw');
  assert.equal(decodeBody(Buffer.from('plain'), 'identity', 1024).toString(), 'plain');
  assert.equal(decodeBody(Buffer.from('plain'), '', 1024).toString(), 'plain');
  assert.throws(() => decodeBody(Buffer.from('not actually gzip'), 'gzip', 1024), /decompress/);
  assert.throws(() => decodeBody(Buffer.from('x'), 'zstd', 1024), /Unsupported upstream content-encoding/);
  assert.throws(() => decodeBody(zlib.gzipSync(Buffer.alloc(4096, 7)), 'gzip', 1024), /exceeds the configured limit/);
});

test('redirect host comparison is exact, including hosted tenants', () => {
  assert.equal(approxSameSite('api.github.com', 'api.github.com'), true);
  for (const [a,b] of [['parler.com','www.parler.com'],['victim.github.io','attacker.github.io'],['victim.pages.dev','attacker.pages.dev'],['victim.appspot.com','attacker.appspot.com'],['a.site.co.uk','b.site.co.uk']]) assert.equal(approxSameSite(a,b), false);
});

test('request() follows same-origin redirects, survives empty gzip HEAD bodies and still denies off-site hops', async () => {
  const https = require('node:https');
  const dnsPromises = require('node:dns').promises;
  const { request } = require('../server/request.cjs');
  const { isAllowedProbeHost } = require('../server/catalog/registry.cjs');
  assert.equal(isAllowedProbeHost('codepen.io'), true, 'codepen.io is a catalog probe host in this fixture');
  const realRequest = https.request, realLookup = dnsPromises.lookup;
  const fakeTransport = (script) => {
    let i = 0;
    https.request = (u, opts, cb) => {
      const step = script[Math.min(i++, script.length - 1)];
      const req = new EventEmitter();
      req.write = () => {}; req.destroy = () => {};
      req.end = () => setImmediate(() => {
        const res = new EventEmitter();
        res.statusCode = step.status; res.headers = step.headers || {};
        cb(res);
        for (const c of step.chunks || []) res.emit('data', Buffer.from(c));
        res.emit('end');
      });
      return req;
    };
  };
  dnsPromises.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  try {
    // www-style/hyphen-strip redirect target inside the same registrable
    // domain, then a HEAD-shaped reply: gzip header, zero body bytes.
    fakeTransport([
      { status: 302, headers: { location: 'https://codepen.io/next' } },
      { status: 200, headers: { 'content-encoding': 'gzip' } },
    ]);
    const ok = await request('https://codepen.io/latticetest-zq9', { method: 'HEAD', probe: true, timeoutMs: 1000 });
    assert.equal(ok.status, 200);
    assert.equal(ok.finalUrl, 'https://codepen.io/next');
    assert.equal(ok.body.length, 0, 'empty encoded HEAD body is not a decompress failure');
    // Off-site hop to an unrelated host stays denied even with probe:true.
    fakeTransport([{ status: 302, headers: { location: 'https://evil-example.com/x' } }]);
    await assert.rejects(() => request('https://codepen.io/latticetest-zq9', { method: 'HEAD', probe: true, timeoutMs: 1000 }), /Cross-origin redirect denied/);
  } finally {
    https.request = realRequest; dnsPromises.lookup = realLookup;
  }
});
