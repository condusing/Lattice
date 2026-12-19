'use strict';
// After a lookup the picker and form fold into a summary bar and the results
// come into view, for every module, at desktop width and at 390px. Synthetic
// example identifiers only; every request outside the local test server is
// blocked, so sources finish as unknown.
const test=require('node:test'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),{createServer}=require('node:http');
let base,browser;
const server=createServer((req,res)=>{const u=req.url.split('?')[0],f=path.join(__dirname,'..',u==='/'?'lattice.html':u);try{if(u.endsWith('.js'))res.setHeader('Content-Type','text/javascript');if(u.endsWith('.css'))res.setHeader('Content-Type','text/css');if(u.endsWith('.svg'))res.setHeader('Content-Type','image/svg+xml');res.end(fs.readFileSync(f));}catch{res.statusCode=404;res.end();}});
test.before(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});});
test.after(async()=>{await browser?.close();await new Promise(r=>server.close(r));});

const CASES=[
  ['username','Username','alexr_demo'],
  ['email','Email','alex.rivera@example.com'],
  ['phone','Phone','+1 202-555-0147'],
  ['ip','IP / Domain','192.0.2.44'],
  ['crypto','Crypto','0x52908400098527886E0F7030069857D2E4169EE7'],
  ['text','Text','Tip: mail alex.rivera@example.com, handle @alexr_demo'],
  ['deep','Deep Dive','alex.rivera@example.com'],
  ['image','Image',null],
];

async function open(width){
  const c=await browser.newContext({viewport:{width,height:width<500?844:860}}),p=await c.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await p.goto(base+'#workbench');await p.locator('#module-nav').waitFor({state:'visible'});
  return {c,p,errors};
}
async function run(p,id,value){
  await p.locator(`#module-nav [data-module-id="${id}"]`).click();
  const n=await p.evaluate(()=>window.LatticeInsights?.getRuns?.().length??0);
  if(id==='image'){await p.locator('#image-input').setInputFiles(path.join(__dirname,'fixtures','gps-test.jpg'));await p.locator('.image-submit').click();}
  else if(id==='text'||id==='deep'){await p.locator('#target-area').fill(value);await p.locator('#textarea-button').click();}
  else {await p.locator('#target-input').fill(value);await p.locator('#scan-button').click();}
  await p.waitForFunction(()=>!window.LatticeWorkbench.isRunning()&&!document.getElementById('results').hidden,null,{timeout:90000});
  await p.waitForTimeout(450);
}

test('pure summary helpers shorten queries and fold only runs without an error',async()=>{
  const {c,p}=await open(1280);
  try{
    const r=await p.evaluate(()=>{const s=window.LatticeRunSummary;return {one:s.summaryQuery('text','a\n  b\tc'),long:s.summaryQuery('text','x'.repeat(300)).length,img:s.summaryQuery('image',null,'photo.jpg'),ok:s.shouldCollapse({source:'email'}),err:s.shouldCollapse({error:'bad input'})};});
    assert.deepEqual(r,{one:'a b c',long:120,img:'photo.jpg',ok:true,err:false});
  }finally{await c.close();}
});

for(const width of [1280,390]){
  test(`every module folds the form into a summary bar and shows results at ${width}px`,async()=>{
    const {c,p,errors}=await open(width);
    try{
      for(const [id,label,value] of CASES){
        await run(p,id,value);
        const bar=p.locator('#run-summary');
        assert.ok(await bar.isVisible(),id+' summary bar visible');
        assert.equal(await p.locator('#run-summary-module').textContent(),label,id+' module label');
        const q=await p.locator('#run-summary-query').textContent();
        if(id==='image')assert.equal(q,'gps-test.jpg');
        else if(id==='phone')assert.equal(q.replace(/\D/g,''),value.replace(/\D/g,''),'phone number shown: '+q);
        else assert.ok(q.length>0&&value.replace(/\s+/g,' ').startsWith(q.replace(/\u2026$/,'')),id+' query shown: '+q);
        assert.equal(await p.locator('#search-panel').isVisible(),false,id+' form folded');
        assert.equal(await p.locator('#module-grid').isVisible(),false,id+' picker folded');
        const box=await p.evaluate(()=>{const r=document.getElementById('run-summary').getBoundingClientRect(),res=document.getElementById('results').getBoundingClientRect();return {bar:r.top,res:res.top,h:innerHeight,ov:document.documentElement.scrollWidth-innerWidth};});
        assert.ok(box.bar>=0&&box.bar<180,id+' summary near the top of the viewport: '+box.bar);
        assert.ok(box.res<box.h,id+' results start inside the viewport');
        assert.ok(box.ov<=1,id+' no horizontal overflow at '+width+'px: '+box.ov);
      }
      assert.deepEqual(errors,[]);
    }finally{await c.close();}
  });
}

test('Edit search reopens the form with the same input; New search opens it empty; choosing a module reopens it',async()=>{
  const {c,p,errors}=await open(1280);
  try{
    await run(p,'email','alex.rivera@example.com');
    await p.locator('#run-summary-edit').click();
    assert.ok(await p.locator('#search-panel').isVisible());
    assert.ok(await p.locator('#module-grid').isVisible());
    assert.equal(await p.locator('#run-summary').isVisible(),false);
    assert.equal(await p.locator('#target-input').inputValue(),'alex.rivera@example.com');
    assert.ok(await p.locator('#results').isVisible(),'results stay below the form while editing');
    await p.locator('#scan-button').click();
    await p.waitForFunction(()=>!window.LatticeWorkbench.isRunning()&&!document.getElementById('results').hidden,null,{timeout:60000});
    assert.ok(await p.locator('#run-summary').isVisible(),'folds again after the rerun');
    await p.locator('#run-summary-new').click();
    assert.ok(await p.locator('#search-panel').isVisible());
    assert.equal(await p.locator('#target-input').inputValue(),'');
    assert.equal(await p.locator('#results').isVisible(),false);
    await run(p,'username','alexr_demo');
    await p.locator('#module-nav [data-module-id="phone"]').click();
    assert.ok(await p.locator('#search-panel').isVisible(),'module choice opens the form');
    assert.equal(await p.locator('#run-summary').isVisible(),false);
    await run(p,'username','alexr_demo');
    await p.locator('.result-head-action',{hasText:'New lookup'}).click();
    assert.ok(await p.locator('#search-panel').isVisible(),'the result header New lookup still opens the form');
    assert.equal(await p.locator('#run-summary').isVisible(),false);
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
});

test('Risk Intelligence and Cases are reachable in the sidebar on short desktop windows (rail scrolls them into view) and open their views',async()=>{
  for(const [width,height] of [[1280,650],[1366,768],[1440,900]]){
    const c=await browser.newContext({viewport:{width,height}}),p=await c.newPage();
    await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    try{
      await p.goto(base+'#workbench');await p.locator('#module-nav').waitFor({state:'visible'});
      for(const [label,view] of [['Risk Intelligence','risk'],['Cases','cases']]){
        // The rail lists every module and insight, so on short windows it scrolls
        // (overflow-y auto); bring the item into view the way a user would.
        assert.equal(await p.locator('#module-nav').evaluate(e=>getComputedStyle(e).overflowY),'auto','rail scrolls at '+width+'x'+height);
        await p.locator(`#module-nav [data-lattice-view="${view}"]`).scrollIntoViewIfNeeded();
        const inView=await p.evaluate(v=>{const n=document.getElementById('module-nav'),b=n.querySelector(`[data-lattice-view="${v}"]`);if(!b)return false;const nb=n.getBoundingClientRect(),r=b.getBoundingClientRect();return getComputedStyle(b).display!=='none'&&r.top>=nb.top&&r.bottom<=nb.bottom&&r.bottom<=innerHeight;},view);
        assert.ok(inView,label+' visible in the rail after scrolling it into view at '+width+'x'+height);
        await p.locator(`#module-nav [data-lattice-view="${view}"]`).click();
        assert.equal(await p.locator('#crumb-active').textContent(),label);
      }
    }finally{await c.close();}
  }
});
