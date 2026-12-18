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

// ---- 0.1.2: Leads reliability (phone leads, count badges, Text runs) ----
async function openPage(width){
  const c=await browser.newContext({locale:'en-US',viewport:{width:width||1280,height:900}}),p=await c.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  return {c,p,errors};
}
async function boot(p,route){
  await p.route('**/*',route||(r=>new URL(r.request().url()).origin===base?r.continue():r.abort()));
  await p.goto(base+'#workbench');await p.locator('#module-nav').waitFor({state:'visible'});
  await p.waitForFunction(()=>window.LatticeInsights?.getHistoryAccess()==='held');
}
async function seed(p,texts){
  await p.evaluate((texts)=>{const a=window.LatticeInsights,now=Date.now();
    texts.forEach((t,i)=>a.recordCompleted({id:'seed-'+i,source:'email',query:'subject'+i+'@example.com',status:'partial',completedAt:new Date(now-(texts.length-i)*600e3).toISOString(),data:{local:{},sources:[{name:'Synthetic profile source',status:'ok',ok:true,data:{profile:t,displayName:'Synthetic'}}],notes:[],links:[]}}));},texts);
}
const rowOf=(p,value)=>p.locator('.lx-row').filter({has:p.locator('.lx-value',{hasText:value})});

test('a phone lead clicked while another lookup is still running waits for it, then runs Phone with E.164',async()=>{
  const {c,p,errors}=await openPage();
  try{
    // DNS answers for the running Email lookup are held for 2.5 s, so the
    // Look up click lands while that lookup is still running.
    await boot(p,async r=>{const u=new URL(r.request().url());if(u.origin===base)return r.continue();if(/dns\.google|cloudflare-dns/.test(u.host))await new Promise(z=>setTimeout(z,2500));return r.abort();});
    await seed(p,[T1,T2]);
    await p.locator('#module-nav [data-module-id="email"]').click();
    await p.locator('#target-input').fill('running@example.com');await p.locator('#scan-button').click();
    await p.waitForFunction(()=>window.LatticeWorkbench.isRunning());
    const n=await p.evaluate(()=>window.LatticeInsights.getRuns().length);
    await p.evaluate(()=>window.LatticeInsights.setView('leads'));
    await rowOf(p,'+1 202-555-0147').locator('[data-lead-pivot]').click();
    assert.match(await p.locator('#lattice-toast').textContent(),/still running.*\+12025550147.*Phone/,'the wait is announced');
    assert.equal(await p.locator('#target-input').inputValue(),'running@example.com','the running Email lookup keeps its value');
    await p.waitForFunction(n=>{const r=window.LatticeInsights.getRuns();return r.length===n+2&&r.at(-1).module==='phone'&&!window.LatticeWorkbench.isRunning();},n,{timeout:60000});
    const runs=await p.evaluate(()=>window.LatticeInsights.getRuns().slice(-2).map(r=>({module:r.module,query:r.query})));
    assert.deepEqual(runs,[{module:'email',query:'running@example.com'},{module:'phone',query:'+12025550147'}]);
    assert.equal(await p.locator('#target-input').inputValue(),'+12025550147');
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});

test('phone leads show the number they look up as, label an assumed country, and block numbers that cannot be read',async()=>{
  const {c,p,errors}=await openPage();
  try{
    await boot(p);
    await seed(p,[T1,T2+', fax +999 1234 5678']);
    await p.evaluate(()=>window.LatticeInsights.setView('leads'));
    const intl=rowOf(p,'+1 202-555-0147');
    assert.match(await intl.locator('.lx-norm').textContent(),/Looks up as \+12025550147/);
    assert.equal(await intl.locator('.lx-assumed').count(),0,'an international number assumes nothing');
    const nat=rowOf(p,'415-555-0132');
    assert.equal((await nat.locator('.lx-assumed').textContent()).trim(),'Country assumed: US');
    assert.match(await nat.locator('.lx-norm').textContent(),/\+14155550132/);
    const bad=rowOf(p,'+999 1234 5678');
    assert.equal(await bad.count(),1,'the unreadable number is still listed');
    assert.equal(await bad.locator('[data-lead-pivot]').getAttribute('aria-disabled'),'true','its Look up is marked unavailable');
    assert.match(await bad.locator('.lx-blocked-reason').textContent(),/Can.t look up: Not a valid number for its country calling code/);
    const n=await p.evaluate(()=>window.LatticeInsights.getRuns().length);
    await bad.locator('[data-lead-pivot]').click({force:true});
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(()=>window.LatticeInsights.getRuns().length),n,'nothing runs');
    assert.ok(await bad.isVisible(),'stays on Leads');
    assert.match(await p.locator('#lattice-toast').textContent(),/Can.t look up \+999 1234 5678/,'the reason is announced, not a silent no-op');
    // The national number runs with the assumed country, as labelled.
    await nat.locator('[data-lead-pivot]').click();
    await p.waitForFunction(n=>window.LatticeInsights.getRuns().length===n+1&&!window.LatticeWorkbench.isRunning(),n,{timeout:60000});
    assert.deepEqual(await p.evaluate(()=>{const r=window.LatticeInsights.getRuns().at(-1);return [r.module,r.query];}),['phone','+14155550132']);
    assert.ok(await p.locator('#results').isVisible(),'the Phone result is shown');
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});

test('count badges open what they count: filters, stats, frontier segments, run counts, bridges and Show more',async()=>{
  const {c,p,errors}=await openPage();
  try{
    await boot(p);
    const many=Array.from({length:45},(_,i)=>'user'+String(i).padStart(2,'0')+'@example.net').join(', ');
    await seed(p,[T1,T2,'list '+many]);
    await p.evaluate(()=>window.LatticeInsights.setView('leads'));
    const total=Number((await p.locator('[data-lead-jump="list"] strong').textContent()).replace(/\D/g,''));
    assert.ok(total>40,'more than 40 leads: '+total);
    // The list shows 40 and says how many more there are.
    assert.equal(await p.locator('.lx-row').count(),40);
    const more=p.locator('[data-lead-more]');
    assert.match(await more.textContent(),new RegExp('40 of '+total+' shown'));
    await more.click();
    assert.equal(await p.locator('.lx-row').count(),total,'Show more lists the rest');
    // A type badge filters to exactly that many rows.
    const phoneBadge=p.locator('.lx-filters [data-lead-filter="phone"]');
    const phoneCount=Number((await phoneBadge.textContent()).replace(/\D/g,''));
    await phoneBadge.click();
    assert.equal(await p.locator('.lx-row').count(),phoneCount);
    assert.equal(await p.locator('.lx-row[data-lead-type="phone"]').count(),phoneCount);
    assert.equal(await p.locator('.lx-filters [data-lead-filter="phone"]').getAttribute('aria-pressed'),'true');
    // The Unexplored stat returns to every lead.
    await p.locator('[data-lead-jump="list"]').click();
    assert.equal(await p.locator('.lx-filters [data-lead-filter="all"]').getAttribute('aria-pressed'),'true');
    assert.match(await p.locator('.lx-filters [data-lead-filter="all"]').textContent(),new RegExp('All '+total));
    // A frontier segment filters to its type.
    const ipSeg=p.locator('.lx-frontier-bar [data-lead-filter="ip"]');
    const ipCount=Number((await p.locator('.lx-filters [data-lead-filter="ip"]').textContent()).replace(/\D/g,''));
    await ipSeg.click();
    assert.equal(await p.locator('.lx-row').count(),ipCount);
    assert.ok((await p.locator('.lx-row .lx-type').allTextContents()).every(t=>t==='IP'));
    // The Bridges stat brings Bridges into view.
    await p.locator('[data-lead-jump="bridges"]').click();
    await p.waitForTimeout(100);
    assert.ok(await p.locator('#lx-bridges').evaluate(el=>{const r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;}),'Bridges is on screen');
    // "2 runs · 2 subjects" opens those runs.
    await p.locator('.lx-filters [data-lead-filter="all"]').click();
    const shared=rowOf(p,'alexr_demo').first();
    const count=shared.locator('.lx-count');
    assert.match(await count.textContent(),/^2 runs · 2 subjects$/);
    await count.click();
    assert.equal(await count.getAttribute('aria-expanded'),'true');
    assert.equal(await shared.locator('.lx-where .lx-run').count(),2,'both runs listed');
    await shared.locator('.lx-where .lx-run').first().click();
    await p.waitForFunction(()=>!document.querySelector('.lx-row'));
    // A bridge subject opens its saved run.
    await p.evaluate(()=>window.LatticeInsights.setView('leads'));
    const sub=p.locator('.lx-bridge button.lx-sub').first();
    assert.ok(await sub.isVisible(),'bridge subjects are buttons');
    await sub.click();
    await p.waitForFunction(()=>!document.querySelector('.lx-bridge'));
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});

test('a real Text run lists the identifiers it extracted as leads, and its phone lead runs Phone',async()=>{
  const {c,p,errors}=await openPage();
  try{
    await boot(p);
    await p.locator('#module-nav [data-module-id="text"]').click();
    await p.locator('#target-area').fill('Tip: contact alex.rivera@example.com, handle @alexr_demo, site https://alexr.example.net/about, server 192.0.2.44, phone +1 202-555-0147. DNS: ns1.example.net. 2422149896 10000 2400 604800 1800');
    await p.locator('#textarea-button').click();
    await p.waitForFunction(()=>!window.LatticeWorkbench.isRunning()&&!document.getElementById('results').hidden,null,{timeout:60000});
    await p.evaluate(()=>window.LatticeInsights.setView('leads'));
    const vals=await p.locator('.lx-row .lx-value').allTextContents();
    for(const v of ['alex.rivera@example.com','alexr_demo','alexr.example.net','192.0.2.44','+1 202-555-0147'])assert.ok(vals.includes(v),v+' is a lead: '+vals.join(', '));
    assert.ok(!vals.some(v=>/604800|1800/.test(v)),'DNS timers are not phone leads');
    assert.equal(await p.locator('.lx-row[data-lead-type="phone"]').count(),1);
    const n=await p.evaluate(()=>window.LatticeInsights.getRuns().length);
    await rowOf(p,'+1 202-555-0147').locator('[data-lead-pivot]').click();
    await p.waitForFunction(n=>window.LatticeInsights.getRuns().length===n+1&&!window.LatticeWorkbench.isRunning(),n,{timeout:60000});
    assert.deepEqual(await p.evaluate(()=>{const r=window.LatticeInsights.getRuns().at(-1);return [r.module,r.query];}),['phone','+12025550147']);
    // Numbering-plan area only: the result never claims a live location.
    const txt=await p.locator('#results').innerText();
    assert.match(txt,/not live location|not where the person/i);
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});

test('Leads at 390px: flags, reasons and counts fit without horizontal overflow',async()=>{
  const {c,p,errors}=await openPage(390);
  try{
    await boot(p);
    await seed(p,[T1,T2+', fax +999 1234 5678']);
    await p.evaluate(()=>window.LatticeInsights.setView('leads'));
    await p.locator('.lx-row').first().waitFor();
    const over=await p.evaluate(()=>{const w=document.documentElement.clientWidth;const bad=[...document.querySelectorAll('.lx-hero, .lx-row, .lx-row *, .lx-bridge, .lx-filters button, .lx-more')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>w+1||r.left<-1);}).map(e=>e.className+':'+e.textContent.slice(0,30));return {scroll:document.documentElement.scrollWidth>w,bad};});
    assert.equal(over.scroll,false,'no page-level horizontal scroll');
    assert.deepEqual(over.bad,[]);
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});
