'use strict';
// Leads > Look up: every lead type opens its module with a normalised value
// and runs the lookup. Synthetic example identifiers only; every request
// outside the local test server is blocked.
const test=require('node:test'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),{createServer}=require('node:http');
let base,browser;
const server=createServer((req,res)=>{const u=req.url.split('?')[0],f=path.join(__dirname,'..',u==='/'?'lattice.html':u);try{if(u.endsWith('.js'))res.setHeader('Content-Type','text/javascript');if(u.endsWith('.css'))res.setHeader('Content-Type','text/css');if(u.endsWith('.svg'))res.setHeader('Content-Type','image/svg+xml');res.end(fs.readFileSync(f));}catch{res.statusCode=404;res.end();}});
test.before(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});});
test.after(async()=>{await browser?.close();await new Promise(r=>server.close(r));});

const T1='contact alex.rivera@example.com, phone +1 202-555-0147, handle @alexr_demo, site alexr.example.net, server 192.0.2.44, wallet 0x52908400098527886E0F7030069857D2E4169EE7';
const T2='office line 415-555-0132, mail arivera@example.org, server 198.51.100.23, handle @alexr_demo';
async function setup(){
  const c=await browser.newContext({locale:'en-US'}),p=await c.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await p.goto(base+'#workbench');await p.locator('#module-nav').waitFor({state:'visible'});
  await p.waitForFunction(()=>window.LatticeInsights?.getHistoryAccess()==='held');
  await p.evaluate(([t1,t2])=>{const a=window.LatticeInsights,now=Date.now();
    const mk=(id,q,text,at)=>({id,source:'email',query:q,status:'partial',completedAt:new Date(at).toISOString(),data:{local:{},sources:[{name:'Synthetic profile source',status:'ok',ok:true,data:{profile:text,displayName:'Synthetic'}}],notes:[],links:[]}});
    a.recordCompleted(mk('lead-a','first@example.com',t1,now-7200e3));a.recordCompleted(mk('lead-b','second@example.com',t2,now-3600e3));},[T1,T2]);
  return {c,p,errors};
}
async function lookUp(p,type,value){
  await p.evaluate(()=>window.LatticeInsights.setView('leads'));
  const row=p.locator('.lx-row').filter({has:p.locator('.lx-type',{hasText:new RegExp('^'+type+'$')})}).filter({has:p.locator('.lx-value',{hasText:value})});
  assert.equal(await row.count(),1,type+' lead '+value+' is listed');
  const n=await p.evaluate(()=>window.LatticeInsights.getRuns().length);
  await row.locator('[data-lead-pivot]').click();
  await p.waitForFunction(n=>window.LatticeInsights.getRuns().length===n+1&&!window.LatticeWorkbench.isRunning(),n,{timeout:60000});
  return p.evaluate(()=>{const r=window.LatticeInsights.getRuns().at(-1);return {module:r.module,query:r.query};});
}

test('phone leads run the Phone lookup with an E.164 number, from international and national formats',async()=>{
  const {c,p,errors}=await setup();
  try{
    assert.deepEqual(await lookUp(p,'Phone','+1 202-555-0147'),{module:'phone',query:'+12025550147'});
    assert.deepEqual(await lookUp(p,'Phone','415-555-0132'),{module:'phone',query:'+14155550132'});
    assert.equal(await p.locator('#target-input').inputValue(),'+14155550132');
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});

test('email, domain, IP, username and wallet leads each run their own module',async()=>{
  const {c,p,errors}=await setup();
  try{
    assert.deepEqual(await lookUp(p,'Email','alex.rivera@example.com'),{module:'email',query:'alex.rivera@example.com'});
    assert.deepEqual(await lookUp(p,'Domain','alexr.example.net'),{module:'ip',query:'alexr.example.net'});
    assert.deepEqual(await lookUp(p,'IP','192.0.2.44'),{module:'ip',query:'192.0.2.44'});
    assert.deepEqual(await lookUp(p,'Username','alexr_demo'),{module:'username',query:'alexr_demo'});
    const w=await lookUp(p,'Wallet','0x52908400098527886E0F7030069857D2E4169EE7');
    assert.equal(w.module,'crypto');assert.equal(w.query.toLowerCase(),'0x52908400098527886e0f7030069857d2e4169ee7');
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});

test('generated guesses stay out of Leads and Bridges until shown, then carry a Guess badge',async()=>{
  const c=await browser.newContext({locale:'en-US'}),p=await c.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  try{
    await p.goto(base+'#workbench');await p.locator('#module-nav').waitFor({state:'visible'});
    await p.waitForFunction(()=>window.LatticeInsights?.getHistoryAccess()==='held');
    await p.evaluate(()=>{const a=window.LatticeInsights,now=Date.now();
      const perm=(about,list)=>({name:'Local address permutation candidates',endpoint:'local generation; no request is made',status:'ok',ok:true,data:{about,candidates:list,note:'Locally generated sibling-address candidates.'}});
      const mk=(id,q,text,list,at)=>({id,source:'email',query:q,status:'partial',completedAt:new Date(at).toISOString(),data:{local:{},notes:[],links:[],sources:[{name:'Synthetic profile source',status:'ok',ok:true,data:{profile:text,displayName:'Synthetic'}},perm(q,list)]}});
      a.recordCompleted(mk('g-a','first@example.com','reported handle @alexr_demo and mail reported@example.org',['guessone@example.com','reported@example.org'],now-7200e3));
      a.recordCompleted(mk('g-b','second@example.com','reported handle @alexr_demo',['guessone@example.com','guesstwo@example.com'],now-3600e3));
      a.setView('leads');});
    const values=async(sel)=>p.locator(sel).evaluateAll(els=>els.map(e=>e.textContent.trim()));
    let leads=await values('.lx-row .lx-value'),bridges=await values('.lx-bridge b');
    assert.ok(leads.includes('reported@example.org'),'a value a provider reported stays a lead even when it was also guessed');
    assert.ok(leads.includes('alexr_demo'));
    assert.ok(!leads.some(v=>/^guess/.test(v)),'guesses hidden from Leads by default: '+leads.join(', '));
    assert.ok(!bridges.some(v=>/^guess/.test(v)),'guesses hidden from Bridges by default');
    assert.ok(bridges.includes('alexr_demo'));
    assert.equal(await p.locator('.lx-guess').count(),0);
    const toggle=p.locator('[data-lead-guesses]');
    assert.ok(await toggle.isVisible(),'the Show generated guesses toggle is visible');
    assert.equal(await toggle.isChecked(),false);
    await toggle.check();
    leads=await values('.lx-row .lx-value');bridges=await values('.lx-bridge b');
    assert.ok(leads.includes('guessone@example.com')&&leads.includes('guesstwo@example.com'),'guesses listed when shown');
    assert.ok(bridges.includes('guessone@example.com'),'a guess shared by two subjects is a bridge only when shown');
    for(const v of ['guessone@example.com','guesstwo@example.com']){
      const row=p.locator('.lx-row').filter({has:p.locator('.lx-value',{hasText:v})});
      assert.equal(await row.locator('.lx-guess').textContent(),'Guess',v+' has a Guess badge');
    }
    const confirmed=p.locator('.lx-row').filter({has:p.locator('.lx-value',{hasText:'reported@example.org'})});
    assert.equal(await confirmed.locator('.lx-guess').count(),0,'reported values never carry the Guess badge');
    assert.equal(await p.locator('.lx-bridge').filter({hasText:'guessone@example.com'}).locator('.lx-guess').count(),1);
    await p.locator('[data-lead-guesses]').uncheck();
    assert.ok(!(await values('.lx-row .lx-value')).some(v=>/^guess/.test(v)),'hidden again when turned off');
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});
