'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'), assets=require('../server/frontend-assets.cjs');
const html=fs.readFileSync(path.join(root,'lattice.html'),'utf8');
test('document references exactly the explicitly listed assets, in bootstrap order',()=>{
  const refs=[...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi)].map(x=>'/'+x[1].replace(/^\.\//,'').replace(/^\//,''));
  const frontend=refs.filter(x=>x.startsWith('/frontend/'));
  assert.equal(new Set(frontend).size,frontend.length,'asset loaded once');
  assert.deepEqual([...frontend].sort(),Object.keys(assets).filter(x=>x.startsWith('/frontend/')).sort());
  for(const [url,file] of Object.entries(assets)){assert.equal(url,'/'+file);assert.ok(fs.statSync(path.join(root,file)).isFile());assert.match(file,/^(?:frontend\/[a-z0-9-]+\/[a-z0-9-]+\.(?:js|css)|frontend\/loader\.js|shared\/(?:provider-adapters|sanitize|source-families|username-words|username-rarity|score-explain|render-helpers|contradictions|phone-agreement|timeline|key-uids|wayback)\.js|shared\/correlation\/[a-z]+\.js|local-storage\.js)$/);}
  const script=frontend.filter(x=>x.endsWith('.js'));
  assert.ok(script.indexOf('/frontend/loader.js')>script.indexOf('/frontend/vendor/libphonenumber.js'));
  assert.ok(script.indexOf('/frontend/loader.js')<script.indexOf('/frontend/engine/phone-numbering.js'));
  for(const group of ['engine','workbench','insights']){
    const bootstrap=script.indexOf(`/frontend/${group}/bootstrap.js`);assert.ok(bootstrap>0);
    assert.ok(script.indexOf('/frontend/engine/bootstrap.js')<=bootstrap);
  }
  assert.equal(script.at(-1),'/frontend/advanced/bootstrap.js');
  assert.ok(refs.indexOf('/local-storage.js')<refs.indexOf('/frontend/loader.js'));
});
test('exact assets are public on loopback, use correct MIME, and cannot expose adjacent files',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-assets-'));const sock=net.createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));const base=`http://127.0.0.1:${port}`;
  const child=spawn(process.execPath,['local-proxy.cjs'],{cwd:root,env:{...process.env,PORT:String(port),LATTICE_DATA_DIR:dir},stdio:'ignore'});
  try {
    let ready=false;for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,50))}assert.ok(ready,'server started');
    for(const asset of ['/local-storage.js','/frontend/loader.js','/frontend/styles/base-layout.css','/frontend/engine/run.js'])assert.equal((await fetch(base+asset)).status,200,asset);
    const response=await fetch(base+'/' ),csp=response.headers.get('content-security-policy');assert.match(csp,/script-src 'self'/);assert.doesNotMatch(csp,/script-src[^;]*'unsafe-(?:inline|eval)'/);assert.match(csp,/object-src 'none'/);
    for(const asset of Object.keys(assets)){const r=await fetch(base+asset,{});assert.equal(r.status,200,asset);assert.match(r.headers.get('content-type'),asset.endsWith('.css')?/^text\/css/:/^text\/javascript/);assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('cache-control'),'no-store');await r.arrayBuffer()}
    for(const bad of ['/server/local-storage.cjs','/build-version.json','/legacy/inline-scripts/0.js','/frontend/not-listed.js','/frontend/%2e%2e/server/local-storage.cjs','/frontend/%2e%2e%2fserver%2flocal-account.cjs','/frontend/%5c..%5cserver%5clocal-account.cjs']){const r=await fetch(base+bad,{});assert.notEqual(r.status,200,bad)}
    assert.equal((await fetch(base+'/local/storage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'lattice.theme.v1',value:'dark'})})).status,403);
  } finally {child.kill();await new Promise(r=>child.once('exit',r));fs.rmSync(dir,{recursive:true,force:true})}
});
