'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const catalog=require('../server/catalog/username.cjs');const manifest=require('../server/catalog/maigret-import-manifest.json');
test('Maigret adapted entries are attributed, present, constrained and do not mark 404 as absent',()=>{assert.equal(manifest.adaptedCount,98);assert.equal(manifest.entries.length,98);for(const m of manifest.entries){const e=catalog.templates.find(x=>x[0]===m.name);assert.ok(e,m.name);assert.equal(e[2],m.profileTemplate);assert.equal(e[3],200);assert.equal(e[4],0);assert.equal(m.individuallyValidated,false);assert.ok(/^https:\/\/[a-z0-9.-]+\//i.test(e[2]));}assert.ok(fs.readFileSync(path.join(__dirname,'../licenses/Maigret-MIT-LICENSE.txt'),'utf8').includes('MIT License'));});
test('URL-status candidates use the configurable six-point default, not identity proof',async()=>{
  const {chromium}=require('playwright'),{pathToFileURL}=require('node:url');
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {const p=await browser.newPage();await p.goto(pathToFileURL(path.join(__dirname,'../lattice.html')).href+'#workbench');
    const score=()=>p.evaluate(()=>window.LatticeInsights.scoreRaw({source:'username',data:{local:{catalogScan:{candidateMatches:[{site:'Synthetic'}]}},sources:[{name:'GitHub',status:'ok',data:{login:'synthetic'}}]}}));
    let r=await score();assert.equal(r.score,6);assert.ok(r.hits.some(x=>x.id==='username-url-catalog-candidate'&&x.points===6));
    await p.evaluate(()=>localStorage.setItem('lattice.riskRules.v1',JSON.stringify({'username-url-catalog-candidate':{enabled:false,points:6}})));await p.reload();r=await score();assert.equal(r.scored,false);assert.ok(!r.hits.some(x=>x.id==='username-url-catalog-candidate'));
  } finally {await browser.close()}
});

test('a new catalog-only host cannot be used for general proxy requests',()=>{const r=require('../server/catalog/registry.cjs');const x=manifest.entries.find(e=>!r.isAllowedHost(new URL(e.profileTemplate).hostname));assert.ok(x);const h=new URL(x.profileTemplate).hostname;assert.equal(r.isAllowedProbeHost(h),true);assert.equal(r.isAllowedHost(h),false)});
