'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const net=require('node:net');
const crypto=require('node:crypto');


async function freePort(){const s=net.createServer();await new Promise(r=>s.listen(0,"127.0.0.1",r));const p=s.address().port;s.close();return p;}
let app,port,sawAbort=false,observedMethod=null,observedUrl=null;
const origin = () => `http://127.0.0.1:${port}`;
async function waitUntil(predicate, label){const deadline=Date.now()+5000;while(!predicate()){if(Date.now()>deadline)throw new Error('Timed out waiting for '+label);await new Promise(r=>setTimeout(r,10));}}

test.before(async()=>{
  const reqMod=require('../server/request.cjs');
  reqMod.request=async (_url,{signal,method}={})=>{ observedUrl=_url; observedMethod=method;
    if (String(_url).includes('octocat.github.io')) return {status:200,headers:{},body:Buffer.alloc(0)};
    if (String(_url)==='https://api.github.com/users/octocat') return {status:200,headers:{'content-type':'application/json'},body:Buffer.from(JSON.stringify({login:'octocat'})),finalUrl:_url};
    if (String(_url)==='https://github.com/alice') return {status:200,headers:{'content-type':'text/html'},body:Buffer.from('<html><head><title>alice &middot; GitHub</title><meta property="og:title" content="alice (alice) &middot; GitHub"><meta property="og:description" content="Tester &amp; builder."><link rel="canonical" href="https://github.com/alice"></head><body><main>Profile of alice. Public repositories listed.</main></body></html>','utf8'),finalUrl:_url};
    if (String(_url).includes('rdap.verisign.com')) return {status:200,headers:{},body:Buffer.from(JSON.stringify({objectClassName:'domain',ldhName:'example.com',status:['active'],events:[{eventAction:'registration',eventDate:'1995-08-14T04:00:00Z'}],entities:[],nameservers:[]}))};
    return new Promise(resolve=>{ signal?.addEventListener('abort',()=>{sawAbort=true;resolve({status:499,headers:{},body:Buffer.alloc(0)});},{once:true}); });
  };
  port=await freePort(); process.env.PORT=String(port); ({server:app}=require('../local-proxy.cjs')); await new Promise(r=>app.listen(port,'127.0.0.1',r));
});
test.after(async()=>{if(app){app.closeIdleConnections?.();app.closeAllConnections?.();await new Promise(r=>app.close(r));}});

test('real /proxy route propagates client disconnect to controlled upstream',async()=>{
  sawAbort=false; observedMethod=null; const ac=new AbortController(); const pending=fetch(`http://127.0.0.1:${port}/proxy`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'https://api.github.com/rate_limit',method:'GET'}),signal:ac.signal}).catch(()=>null);
  await waitUntil(()=>observedMethod==='GET','upstream request'); ac.abort(); await pending; await waitUntil(()=>sawAbort,'upstream abort'); assert.equal(sawAbort,true);assert.equal(observedMethod,'GET');
});

test('real /proxy route returns response provenance headers with the body pipe unchanged',async()=>{
  const payload=JSON.stringify({login:'octocat'});
  const r=await fetch(`http://127.0.0.1:${port}/proxy`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'https://api.github.com/users/octocat',method:'GET'})});
  assert.equal(r.status,200);
  assert.equal(await r.text(),payload);
  assert.equal(r.headers.get('X-Lattice-Final-Host'),'api.github.com');
  assert.equal(r.headers.get('X-Lattice-Sha256'),crypto.createHash('sha256').update(Buffer.from(payload)).digest('hex'));
  assert.equal(r.headers.get('X-Lattice-Bytes'),String(Buffer.byteLength(payload)));
  assert.ok(Number(r.headers.get('X-Lattice-Duration-Ms'))>=0);
  assert.ok(!Number.isNaN(Date.parse(r.headers.get('X-Lattice-Fetched-At'))),'timestamp parses as ISO');
});

test('real /probe route uses controlled upstream signal',async()=>{
  sawAbort=false;observedMethod=null; const ac=new AbortController(); const pending=fetch(`http://127.0.0.1:${port}/probe`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'https://github.com/'}),signal:ac.signal}).catch(()=>null);
  await waitUntil(()=>observedMethod==='HEAD','upstream request'); ac.abort(); await pending; await waitUntil(()=>sawAbort,'upstream abort'); assert.equal(sawAbort,true);assert.equal(observedMethod,'HEAD');
});


test('real /probe accepts an approved username subdomain and labels local rejection separately',async()=>{
  observedUrl=null; const ok=await fetch(`http://127.0.0.1:${port}/probe`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'https://octocat.github.io/'})});
  assert.equal(ok.status,200); assert.equal(observedUrl,'https://octocat.github.io/');
  const rejected=await fetch(`http://127.0.0.1:${port}/probe`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'https://octocat.example.invalid/'})});
  assert.equal(rejected.status,403); const body=await rejected.json(); assert.equal(body.code,'CATALOG_HOST_UNSUPPORTED'); assert.match(body.error,/no provider request was made/i); assert.equal(observedUrl,'https://octocat.github.io/');
});

test('probe rejects userinfo and non-default ports before outbound request',async()=>{
 const post=(url)=>fetch(`http://127.0.0.1:${port}/probe`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url})});
 for(const url of ['https://user:pass@github.com/','https://github.com:444/']) {const res=await post(url);assert.equal(res.status,403);}
 const postPage=(url)=>fetch(`http://127.0.0.1:${port}/probe-page`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url})});
 for(const url of ['https://user:pass@github.com/','https://github.com:444/']) {const res=await postPage(url);assert.equal(res.status,403);}
});

test('real /rdap-domain resolves the snapshot service and returns parsed registry data',async()=>{
  observedUrl=null;
  const r=await fetch(`http://127.0.0.1:${port}/rdap-domain`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({domain:'example.com'})});
  assert.equal(r.status,200);
  const body=await r.json();
  assert.equal(body.rdapService,'https://rdap.verisign.com/com/v1/');
  assert.equal(observedUrl,'https://rdap.verisign.com/com/v1/domain/example.com');
  assert.equal(body.status,200);
  assert.equal(body.data.ldhName,'example.com');
  assert.equal(body.data.events[0].eventAction,'registration');
});

test('real /probe-page parses bounded page metadata, hashes bytes and keeps the probe-host gate',async()=>{
  observedMethod=null;observedUrl=null;
  const html='<html><head><title>alice &middot; GitHub</title><meta property="og:title" content="alice (alice) &middot; GitHub"><meta property="og:description" content="Tester &amp; builder."><link rel="canonical" href="https://github.com/alice"></head><body><main>Profile of alice. Public repositories listed.</main></body></html>';
  const r=await fetch(`http://127.0.0.1:${port}/probe-page`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'https://github.com/alice'})});
  assert.equal(r.status,200);
  const body=await r.json();
  assert.equal(observedMethod,'GET');
  assert.equal(body.status,200);
  assert.equal(body.finalUrl,'https://github.com/alice');
  assert.equal(body.title,'alice · GitHub');
  assert.equal(body.ogTitle,'alice (alice) · GitHub');
  assert.equal(body.ogDescription,'Tester & builder.');
  assert.equal(body.canonical,'https://github.com/alice');
  assert.ok(body.excerpt.includes('Profile of alice.'));
  assert.equal(body.sha256,crypto.createHash('sha256').update(Buffer.from(html,'utf8')).digest('hex'));
  assert.equal(body.capturedBytes,Buffer.byteLength(html));
  // Non-probe hosts stay behind the catalog gate even with a valid token
  // (example.com is not a URL-status catalog host).
  const denied=await fetch(`http://127.0.0.1:${port}/probe-page`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'https://example.com/alice'})});
  assert.equal(denied.status,403);
  assert.equal((await denied.json()).code,'CATALOG_HOST_UNSUPPORTED');
  const bad=await fetch(`http://127.0.0.1:${port}/probe-page`,{method:'POST',headers:{'content-type':'application/json',origin:origin()},body:JSON.stringify({url:'not a url'})});
  assert.equal(bad.status,400);
});

test('/ and /lattice.html serve the app page; /index.html redirects old bookmarks to /lattice.html', async()=>{
  for (const p of ['/', '/lattice.html']) {
    const r = await fetch(origin()+p, {redirect:'manual'});
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-type'), /^text\/html/);
    assert.match(r.headers.get('content-security-policy') || '', /default-src 'none'/);
    const body = await r.text();
    assert.match(body, /<title>Lattice/);
    assert.match(body, /<meta name="lattice-local-backend" content="state-json">/);
  }
  for (const [from, to] of [['/index.html', '/lattice.html'], ['/index.html?local=1&reset=1', '/lattice.html?local=1&reset=1']]) {
    const r = await fetch(origin()+from, {redirect:'manual'});
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get('location'), to);
    await r.arrayBuffer();
  }
  const followed = await fetch(origin()+'/index.html');
  assert.equal(followed.status, 200);
  assert.ok(followed.url.endsWith('/lattice.html'));
});
