'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url'),{chromium}=require('playwright');
test('all eight modular engine entries preserve pre-cancelled status and offline validation',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  const context=await browser.newContext(),page=await context.newPage(),external=[];
  await page.route('**/*',r=>{if(r.request().url().startsWith('file:'))return r.continue();external.push(r.request().url());return r.abort()});
  try {
    await page.goto(pathToFileURL(path.join(__dirname,'../lattice.html')).href+'#workbench');
    const actual=await page.evaluate(async()=>{
      const file=new File([new Uint8Array([137,80,78,71,13,10,26,10])],'fixture.png',{type:'image/png'});
      const input={username:'synthetic_user',email:'synthetic@example.test',phone:'+12025550123',ip:'192.0.2.1',image:file,crypto:'0x'+'1'.repeat(40),text:'synthetic@example.test',deep:'synthetic@example.test'};
      const results={};for(const [module,query] of Object.entries(input)){
        const ac=new AbortController();ac.abort();const result=await window.LatticeEngine.run(module,query,{localOnly:true,signal:ac.signal,useKeyed:false,useBreachChecks:false});results[module]={status:result.status,success:result.success};
      }
      const invalid={};for(const module of ['username','email','phone','ip','image','crypto','text']){const r=await window.LatticeEngine.run(module,module==='image'?null:'',{localOnly:true});invalid[module]={status:r.status,error:!!r.error}}
      return {results,invalid};
    });
    assert.deepEqual(Object.keys(actual.results),['username','email','phone','ip','image','crypto','text','deep']);
    for(const [module,result] of Object.entries(actual.results)){assert.equal(result.status,'cancelled',module);assert.equal(result.success,false,module)}
    for(const [module,result] of Object.entries(actual.invalid)){assert.equal(result.status,'invalid',module);assert.equal(result.error,true,module)}
    assert.deepEqual(external,[]);
  } finally {await context.close();await browser.close()}
});
