'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const dns=require('node:dns').promises,https=require('node:https');
const http=require('node:http');
const fixtureServer=require('./helpers/fixture-server.cjs');
const {chromium}=require('playwright');
let app,browser,context,page,base,dir,originalLookup,originalRequest;let received=[];
test.before(async()=>{
  originalLookup=dns.lookup;originalRequest=https.request;
  dns.lookup=async()=>[{address:'93.184.216.34',family:4}];
  https.request=(url,options,callback)=>{
    const host=new URL(url).hostname;received.push({host,headers:{...options.headers},url:String(url)});
    const req=new EventEmitter();req.write=()=>{};req.destroy=()=>{};
    req.end=()=>{const res=new EventEmitter();res.statusCode=200;res.headers={'content-type':'application/json'};res.destroy=()=>{};callback(res);
      const fixtures={'api.xposedornot.com':{breaches:[['Synthetic incident']]},'haveibeenpwned.com':[{Name:'Synthetic incident',BreachDate:'2021-01-01',DataClasses:['Emails']}], 'api.intelbase.is':{data_breaches:{amount:1,sources:1,results:[{source:{name:'Synthetic incident'},password:'SENSITIVE-FIXTURE'}]},meta:{cloaked:false}}};
      res.emit('data',Buffer.from(JSON.stringify(fixtures[host]||{})));res.emit('end');};return req;
  };
  const sock=net.createServer();await new Promise(r=>sock.listen(0,'127.0.0.1',r));const port=sock.address().port;await new Promise(r=>sock.close(r));
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-keyed-ui-'));process.env.PORT=String(port);process.env.LATTICE_DATA_DIR=dir;base=`http://127.0.0.1:${port}`;
  ({server:app}=require('../local-proxy.cjs'));await new Promise(r=>app.listen(port,'127.0.0.1',r));
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/local/bin/chromium',args:['--no-sandbox']});
  context=await browser.newContext({viewport:{width:1280,height:900}});page=await context.newPage();
  await page.route('**/*',r=>{const u=r.request().url();return u.startsWith(base+'/')||u.startsWith('file:')?r.continue():r.abort();});
  await page.goto(base+'/#workbench');await page.waitForFunction(()=>window.LatticeWorkbench&&window.LatticeInsights);await page.locator('#module-nav').waitFor({state:'visible'});
});
test.after(async()=>{await context?.close();await browser?.close();if(app)await new Promise(r=>app.close(r));if(dir)fs.rmSync(dir,{recursive:true,force:true});dns.lookup=originalLookup;https.request=originalRequest;});




test('checkbox remains identifiable in light, dark and forced-colors modes',async()=>{
  const cb=page.locator('#opt-keyed');await cb.check();
  for(const theme of ['light','dark']){
    await page.evaluate(t=>document.documentElement.setAttribute('data-lattice-theme',t),theme);
    assert.equal(await cb.isChecked(),true);assert.equal(await page.locator('#keyed-state').innerText(),'Enabled');
    assert.notEqual(await cb.evaluate(e=>getComputedStyle(e,'::before').content),'none');
  }
  await page.emulateMedia({forcedColors:'active'});
  assert.equal(await cb.evaluate(e=>getComputedStyle(e).appearance),'auto');
  await page.emulateMedia({forcedColors:'none'});
});
