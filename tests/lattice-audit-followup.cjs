'use strict';
require('./helpers/isolated-data-dir.cjs')('audit-followup');
const test=require('node:test'),assert=require('node:assert/strict'),net=require('node:net');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
let server,browser,base;
test.before(async()=>{const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));process.env.PORT=String(port);({server}=require('../local-proxy.cjs'));await new Promise(r=>server.listen(port,'127.0.0.1',r));base=`http://127.0.0.1:${port}`;browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});});
test.after(async()=>{await browser.close();await new Promise(r=>server.close(r));});
async function page(width=1280){const p=await browser.newPage({viewport:{width,height:900}});await p.route('**/*',r=>{const u=new URL(r.request().url());if(!['127.0.0.1','localhost'].includes(u.hostname))return r.abort();if(['/proxy','/probe','/username-scan','/wmn-probe','/platform-footprint','/ftc-check','/holehe-check','/exiftool','/nvidia-summary'].includes(u.pathname))return r.fulfill({status:503,json:{error:'simulated'}});return r.continue()});await p.goto(base+'#workbench');await p.waitForFunction(()=>window.LatticeInsights?.getHistoryAccess()==='held');return p;}
const keys={local:'lattice.analytics.v1',session:'lattice.analytics.session.v1',prefs:'lattice.historyPrefs.v1'};







test('Insights breadcrumbs and workbench restore match navigation on desktop and mobile',async()=>{for(const width of [1280,390]){const p=await page(width);try{await p.locator('#module-nav').waitFor({state:'visible'});const nav=n=>p.locator('#module-nav .nav-item').filter({hasText:n}).evaluate(e=>e.click());for(const mod of ['Username','Email','Phone','IP / Domain','Image','History']){await nav(mod);assert.equal(await p.locator('#crumb-active').textContent(),mod);for(const view of ['Analytics','Findings','Risk Intelligence']){await nav(view);assert.equal(await p.locator('#crumb-active').textContent(),view);await p.locator('[data-insight-tab="workbench"]').evaluate(e=>e.click());assert.equal(await p.locator('#crumb-active').textContent(),mod);}}}finally{await p.close();}}});





test('synthetic 1000-record history read and write stays responsive in test environment',async()=>{const p=await page();try{const out=await p.evaluate(keys=>{const a=window.LatticeInsights,store=window.LatticeStore,rows=Array.from({length:1000},(_,i)=>({id:'perf-'+i,at:Date.now(),module:'username',query:'synthetic'}));const prefs=a.getPrefs();store.setItem(keys.local,JSON.stringify(rows));const t=performance.now();a.refresh();a.recordCompleted({id:'perf-final',source:'username',query:'synthetic',completedAt:new Date().toISOString(),status:'local_only',data:{local:{},sources:[],notes:[],links:[]}});const saved=JSON.parse(store.getItem(keys.local));return {ms:performance.now()-t,backend:store.backend,retention:prefs.retention,saveHistory:prefs.saveHistory,stored:saved.length,last:saved[saved.length-1].id,visible:a.getRuns().length,session:sessionStorage.getItem(keys.session)};},keys);assert.equal(out.backend,true,'the local server keeps history in state.json');assert.equal(out.retention,'until-deleted','a fresh local install keeps history until deleted');assert.equal(out.saveHistory,true);assert.equal(out.stored,1001);assert.equal(out.last,'perf-final');assert.equal(out.visible,1001);assert.equal(out.session,null,'persistent retention writes nothing to the session store');assert.ok(out.ms<5000,`synthetic operation took ${out.ms.toFixed(1)} ms`);console.log(`Synthetic 1000-record history read/write: ${out.ms.toFixed(1)} ms (5 s smoke threshold)`);}finally{await p.close();}});


test('re-enabling history after an interrupted disable preserves saved active and inactive records',async()=>{const p=await page();try{await p.evaluate(keys=>{const store=window.LatticeStore;if(!store.backend)throw Error('expected the local server storage backend');store.setItem(keys.prefs,JSON.stringify({saveHistory:false,retention:'session-only',saveDetails:true,saveCoordinates:false}));sessionStorage.setItem(keys.session,JSON.stringify([{id:'active',at:Date.now(),module:'username',query:'fixture'}]));store.setItem(keys.local,JSON.stringify([{id:'inactive',at:Date.now(),module:'email',query:'fixture@example.com'}]));},keys);await p.reload();await p.waitForFunction(()=>window.LatticeInsights?.getHistoryAccess()==='held');const out=await p.evaluate(keys=>{window.confirm=()=>true;const a=window.LatticeInsights;const ok=a.savePrefs({...a.getPrefs(),saveHistory:true});return {ok,runs:a.getRuns(),active:sessionStorage.getItem(keys.session),inactive:window.LatticeStore.getItem(keys.local),prefs:a.getPrefs(),browserLocal:localStorage.getItem(keys.local),warning:document.querySelector('#lattice-storage-warning')?.textContent};},keys);assert.equal(out.ok,true);assert.equal(out.runs.length,1);assert.equal(out.runs[0].id,'active');assert.equal(out.prefs.saveHistory,true);assert.equal(out.prefs.retention,'session-only');assert.equal(out.browserLocal,null,'history never falls back to browser localStorage on the local server');assert.match(out.active,/active/);assert.match(out.inactive,/inactive/);assert.equal(out.warning,undefined);}finally{await p.close();}});

