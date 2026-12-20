'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),path=require('node:path'),fs=require('node:fs'),{createServer}=require('node:http'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),url=pathToFileURL(path.join(root,'lattice.html')).href;let browser,server,baseUrl;
test.before(async()=>{const launch={headless:true,args:['--no-sandbox']};if(process.env.CHROMIUM_PATH)launch.executablePath=process.env.CHROMIUM_PATH;browser=await chromium.launch(launch);server=createServer(require('./helpers/fixture-server.cjs'));await new Promise(r=>server.listen(0,'127.0.0.1',r));baseUrl='http://127.0.0.1:'+server.address().port;});
test.after(async()=>{if(server)await new Promise(r=>server.close(r));await browser.close()});
// Direct-start hardening: wait for the Workbench module navigation before
// the inline app script has bound the reveal handler, leaving #module-nav hidden and every later
// force-click failing with "Element is not visible". Retry the reveal click until the nav is visible.
async function openWorkbench(p){await p.locator('#module-nav').waitFor({state:'visible'});}
async function pageAt(width=1440){const p=await browser.newPage({viewport:{width,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});await p.evaluate(()=>history.replaceState(null,'','/lattice.html?local=1'));await p.waitForFunction(()=>window.LatticeInsights?.getHistoryAccess()==='held');await openWorkbench(p);await p.locator('#module-nav .nav-item').nth(8).waitFor({state:'attached'});await p.locator('#module-nav').evaluate(e=>{e.scrollTop=0;e.scrollLeft=0});await p.evaluate(()=>{localStorage.clear();sessionStorage.clear()});return p}
test('actual UI exposes modules, Findings, Risk Intelligence, Settings and Workbench return',async()=>{const p=await pageAt(),names=await p.locator('#module-nav .nav-item').allTextContents();for(const n of ['Username','Email','Phone','IP / Domain','Image','History','Analytics','Findings','Risk Intelligence'])assert.ok(names.some(x=>x.includes(n)),n);for(const [n,h] of [['Findings','Findings'],['Risk Intelligence','Risk Intelligence'],['Analytics','Analytics']]){await p.locator('#module-nav .nav-item').filter({hasText:n}).click({force:true});assert.equal(await p.locator('#lattice-dashboard h1').textContent(),h)}await p.locator('#settings-btn').click();assert.equal(await p.locator('#settings-dialog[open]').count(),1);await p.locator('#settings-close').click();await p.locator('#lattice-dashboard [data-insight-tab="workbench"]').evaluate(e=>e.click());assert.equal(await p.locator('#search-panel').isVisible(),true);await p.close();const mobile=await pageAt(390);await mobile.locator('#settings-mobile').click();assert.equal(await mobile.locator('#settings-dialog[open]').count(),1);await mobile.locator('#settings-close').click();await mobile.close()});
test('browser fixture mode does not claim local catalog integrations',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html'+'#workbench',{waitUntil:'domcontentloaded'});await openWorkbench(p);await p.locator('#module-nav .nav-item').filter({hasText:'Username'}).waitFor({state:'visible'});await p.locator('#module-nav .nav-item').filter({hasText:'Username'}).click();assert.equal(await p.locator('#automatic-catalog-options').isHidden(),true);for(const id of ['opt-username-catalog','opt-wmn','opt-maigret','opt-sherlock'])assert.equal(await p.locator('#'+id).isChecked(),false,id);assert.equal(await p.locator('#source-plan').count(),0);assert.match(await p.locator('#keyed-option').textContent(),/Run configured provider checks/i);await p.close()});
test('new browser profiles exclude image coordinates from history by default',async()=>{const p=await pageAt();assert.equal(await p.evaluate(()=>window.LatticeInsights.getPrefs().saveCoordinates),false);await p.close()});
test('Text lookup runs automatically and identical reruns are separate history rows',async()=>{const p=await pageAt(390),out=[];await p.route('**/proxy',r=>{const body=JSON.parse(r.request().postData()||'{}');if(String(body.url||'').includes('xposedornot'))out.push(body.url);return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({breaches:['Synthetic fixture']})})});await p.locator('#module-nav .nav-item').filter({hasText:'Text'}).click({force:true});assert.equal(await p.locator('#opt-local-only').count(),0);assert.equal(await p.locator('#breach-option').count(),0);await p.locator('#target-area').fill('alice@example.com');await p.locator('#textarea-button').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);await p.locator('#run-summary-edit').click();assert.equal(await p.locator('#target-area').inputValue(),'alice@example.com');await p.locator('#textarea-button').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);assert.equal(out.filter(u=>u.includes('xposedornot')).length,2);assert.equal(await p.evaluate(()=>window.LatticeInsights.getRuns().length),2);await p.close()});

test('actual app scoring, readable Findings, raw disclosure and nested coordinate redaction work with mocked data',async()=>{const p=await pageAt(),r=await p.evaluate(()=>{const a=window.LatticeInsights,raw={id:'fixture-1',source:'email',query:'a@example.com',completedAt:new Date().toISOString(),data:{local:{domain:'example.com',mxStatus:'returned',mxHosts:['mx.example.com']},sources:[{name:'XposedOrNot email exposure check',status:'ok',data:{breachCategories:['Demo breach']}}]}},scored=a.scoreRaw(raw),findings=a.buildFindings(raw),insufficient=a.scoreRaw({source:'email',data:{local:{mxStatus:'not_checked'},sources:[{name:'XposedOrNot email exposure check',status:'not_checked',data:null}]}}),unavailable=a.scoreRaw({source:'email',data:{local:{mxStatus:'unavailable'},sources:[{name:'EmailRep',status:'unavailable',data:null}]}}),favorable=a.scoreRaw({source:'email',data:{local:{mxStatus:'unavailable'},sources:[{name:'EmailRep',status:'ok',data:{reputation:'high',suspicious:false}}]}}),suspicious=a.scoreRaw({source:'email',data:{local:{mxStatus:'unavailable'},sources:[{name:'EmailRep',status:'ok',data:{reputation:'high',suspicious:true}}]}}),limited=a.buildFindings({source:'email',data:{local:{mxStatus:'unavailable'},sources:[{name:'EmailRep',status:'ok',data:{reputation:'high',suspicious:false}},{name:'Hunter',status:'unavailable',data:null}]}});localStorage.setItem('lattice.historyPrefs.v1',JSON.stringify({saveHistory:true,saveDetails:true,saveCoordinates:false}));const redacted=a.sanitizeRun({at:Date.now(),findings:{coverage:{},observed:[{observation:'GPS 40.6, -74.044; lat=40.6, lon=-74.044',rawData:{position:[40.6,-74.044],latDeg:40.6,lonDeg:-74.044,Exif:{GPSLatitude:40.6,GPSLongitude:-74.044},text:'40.6, -74.044; 40° 41\' 21\"N 74° 2\' 40\"W',GPSLatitudeRef:'N'}}],exposure:[],candidates:[]}});return{scored,findings,insufficient,unavailable,favorable,suspicious,limited,redacted}});assert.equal(r.scored.score,24);assert.equal(r.scored.hits[0].source,'XposedOrNot email exposure check');assert.match(r.findings.observed[0].observation,/Returned fields/);assert.ok(r.findings.observed[0].rawData);assert.equal(r.insufficient.level,'Not scored — insufficient data');assert.equal(r.unavailable.level,'Not scored — insufficient data');assert.equal(r.favorable.score,null);assert.match(r.favorable.level,/no matched review signals/);assert.equal(r.favorable.hits.length,0);assert.ok(r.suspicious.score>0);assert.ok(r.limited.coverage.total>=2);assert.doesNotMatch(JSON.stringify(r.redacted),/38\.1|-90\.456/);await p.close()});

test('actual Risk Intelligence rule controls persist and recalculate through clicks',async()=>{const p=await pageAt(),f=path.join(__dirname,'fixtures','gps-test.jpg');await p.locator('#module-nav .nav-item').filter({hasText:'Image'}).click({force:true});await p.locator('#image-input').setInputFiles(f);await p.locator('.image-submit').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);await p.locator('#module-nav .nav-item').filter({hasText:'Risk Intelligence'}).click({force:true});await p.locator('.risk-rule-group').filter({hasText:'Image'}).locator('summary').click();const rule=p.locator('[data-risk-rule-enabled="image-gps"]');assert.equal(await rule.count(),1);const before=await p.locator('.risk-hero').textContent();await rule.uncheck();await p.locator('.risk-rule-group').filter({hasText:'Image'}).locator('summary').click();const after=await p.locator('.risk-hero').textContent();assert.notEqual(after,before);assert.equal(await p.evaluate(()=>JSON.parse(window.LatticeStore.getItem('lattice.riskRules.v1'))['image-gps'].enabled),false);const points=p.locator('[data-risk-rule-points="image-gps"]');await points.fill('77');await points.dispatchEvent('change');assert.equal(await p.evaluate(()=>JSON.parse(window.LatticeStore.getItem('lattice.riskRules.v1'))['image-gps'].points),77);await p.locator('[data-risk-reset]').click();assert.equal(await p.evaluate(()=>JSON.parse(window.LatticeStore.getItem('lattice.riskRules.v1'))['image-gps'].points),28);assert.equal(await p.locator('[data-risk-rule-enabled="image-gps"]').isChecked(),true);await p.close()});

test('actual image history redacts coordinate filenames and migrates legacy records',async()=>{const p=await pageAt(390),fixture=fs.readFileSync(path.join(__dirname,'fixtures','gps-test.jpg'));await p.locator('#module-nav .nav-item').filter({hasText:'Image'}).click({force:true});await p.locator('#image-input').setInputFiles({name:'41.1234, -72.9876.jpg',mimeType:'image/jpeg',buffer:fixture});await p.locator('.image-submit').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);const stored=await p.evaluate(()=>({runs:window.LatticeInsights.getRuns(),storage:localStorage.getItem('lattice.analytics.v1')}));assert.doesNotMatch(JSON.stringify(stored),/41\\.1234|-72\\.9876/);await p.evaluate(()=>{localStorage.setItem('lattice.historyPrefs.v1',JSON.stringify({saveHistory:true,saveDetails:true,saveCoordinates:false}));localStorage.setItem('lattice.analytics.v1',JSON.stringify([{at:Date.now(),source:'image',query:'41.1234, -72.9876.jpg',filename:'41.1234, -72.9876.jpg',data:{local:{position:[41.1234,-72.9876],lat:41.1234,lon:-72.9876},notes:['41.1234, -72.9876']},findings:{observed:[{observation:'GPS 41.1234, -72.9876',rawData:{lat:41.1234,lon:-72.9876}}]}}]));});await p.reload();await p.waitForFunction(()=>window.LatticeInsights?.getHistoryAccess()==='held');const migrated=await p.evaluate(()=>({runs:window.LatticeInsights.getRuns(),storage:localStorage.getItem('lattice.analytics.v1')}));assert.doesNotMatch(JSON.stringify(migrated),/41\\.1234|-72\\.9876/);await p.close()});

test('actual result cards stay compact in mixed expanded and collapsed states',async()=>{const p=await pageAt();await p.locator('#module-nav .nav-item').filter({hasText:'Email'}).click({force:true});await p.locator('#target-input').fill('a@example.com');await p.locator('#scan-button').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);const cards=p.locator('details.source-card');assert.ok(await cards.count()>=10);await cards.nth(0).locator(':scope > summary').click();await cards.nth(8).locator(':scope > summary').click();const gaps=await p.locator('.source-grid').evaluate(grid=>{const cards=[...grid.querySelectorAll('details.source-card')].map(e=>{const r=e.getBoundingClientRect();return{x:Math.round(r.x/10)*10,top:r.top,bottom:r.bottom}});const groups={};for(const c of cards)(groups[c.x]??=[]).push(c);return Object.values(groups).flatMap(xs=>xs.sort((a,b)=>a.top-b.top).slice(1).map((x,i)=>x.top-xs.sort((a,b)=>a.top-b.top)[i].bottom));});assert.ok(gaps.every(g=>g<80),JSON.stringify(gaps));await p.close()});

test('actual short desktop sidebar scroll keeps insights reachable and Settings pinned',async()=>{const p=await browser.newPage({viewport:{width:1280,height:440}});await p.goto(url+'#workbench',{waitUntil:'domcontentloaded'});await openWorkbench(p);const nav=p.locator('#module-nav');assert.equal(await nav.evaluate(e=>getComputedStyle(e).overflowY),'auto');await nav.hover();await p.mouse.wheel(0,1200);const risk=p.locator('[data-lattice-view="risk"]');await risk.click();assert.equal(await p.locator('#lattice-dashboard h1').textContent(),'Risk Intelligence');assert.equal(await p.locator('#settings-btn').isVisible(),true);await p.locator('#settings-btn').click();assert.equal(await p.locator('#settings-dialog[open]').count(),1);await p.locator('#settings-close').click();await risk.focus();assert.equal(await risk.evaluate(e=>document.activeElement===e),true);await p.close()});

test('actual AI payload requires review, separate send, and coordinate consent',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}}),payloads=[];await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});await p.route('**/nvidia-summary',async r=>{payloads.push(JSON.parse(r.request().postData()).scanText);await r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({summary:'mocked'})})});await openWorkbench(p);await p.locator('#settings-btn').click();await p.locator('#key-nvidia').fill('nvapi-test-key');await p.locator('#settings-form button[type="submit"]').click();await p.locator('#module-nav .nav-item').filter({hasText:'Image'}).click({force:true});await p.locator('#image-input').setInputFiles(path.join(__dirname,'fixtures','gps-test.jpg'));await p.locator('.image-submit').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);await p.evaluate(()=>{const d=window.__latticeLatestResult.data;window.__latticeLatestResult.query='photo 40.6892, -74.0445.jpg';d.local.lat=40.6892;d.local.lon=-74.0445;d.local.reviewNote='decimal 40.6892, -74.0445; latitude: 40.6892 longitude: -74.0445';d.local.position=[40.6892,-74.0445];d.local.latDeg=40.6892;d.local.lonDeg=-74.0445;d.local.nested={lat:40.6892,lon:-74.0445,EXIF:{GPSLatitude:40.6892,GPSLongitude:-74.0445},message:'DMS 40° 41\' 21"N 74° 2\' 40"W'};d.sources[0].name='EXIF source 40.6892, -74.0445';d.sources[0].message='lat=40.6892 lon=-74.0445 GPSLatitude=40.6892 GPSLongitude=-74.0445';d.sources[0].data={lat:40.6892,lon:-74.0445,nested:{ExifGPSLatitude:'40.6892 N',ExifGPSLongitude:'74.0445 W'},description:'Coordinates 40° 41\' 21"N 74° 2\' 40"W'};d.notes.push('notes: 40.6892, -74.0445 and latitude 40.6892 longitude -74.0445')});assert.equal(await p.locator('#ai-include-coordinates').count(),1);const aiButton=p.locator('.ai-panel button').first();await aiButton.click();await p.locator('.ai-payload-review').waitFor();assert.equal(payloads.length,0);await p.locator('.ai-payload-actions button').filter({hasText:'Cancel'}).click();assert.equal(payloads.length,0);await aiButton.click();await p.locator('.ai-payload-review').waitFor();await p.locator('.ai-payload-actions button').filter({hasText:'Send exact payload'}).click();await p.waitForFunction(()=>document.querySelector('#results .ai-output')?.textContent.includes('mocked'));assert.equal(payloads.length,1);for(const secret of ['40.6892','-74.0445','GPSLatitude','GPSLongitude','40° 41'])assert.doesNotMatch(payloads[0],new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'));await p.locator('#ai-include-coordinates').check();await aiButton.click();await p.locator('.ai-payload-review').waitFor();await p.locator('.ai-payload-actions button').filter({hasText:'Send exact payload'}).click();await p.waitForFunction(()=>document.querySelector('#results .ai-output')?.textContent.includes('mocked'));assert.equal(payloads.length,2);assert.match(payloads[1],/38\.1234|-90\.5678|GPSLatitude|GPSLongitude|38° 7/i);await p.close()});

test('actual module findings use meaningful fields for image, username, phone and registered platforms',async()=>{const p=await pageAt(),r=await p.evaluate(()=>{const a=window.LatticeInsights,emptyImage={source:'image',data:{local:{metadataSummary:{cameraMake:{value:null},cameraModel:{value:null},lensModel:{value:null},software:{value:null}}},sources:[{name:'Local EXIF parser (exifr)',status:'empty',data:null}]}},partialImage={source:'image',data:{local:{metadataSummary:{cameraMake:{value:'Canon',source:'exifr: Make'},cameraModel:{value:null},lensModel:{value:null},software:{value:null}}},sources:[{name:'Local EXIF parser (exifr)',status:'ok',data:{Make:'Canon'}}]}},npmEmpty={source:'username',data:{local:{catalogScan:{candidateMatches:[]}},sources:[{name:'npm maintainer search',status:'ok',data:{total:0,packages:[]}}]}},npmMatch={source:'username',data:{local:{catalogScan:{candidateMatches:[]}},sources:[{name:'npm maintainer search',status:'ok',data:{total:1,packages:[{name:'demo',url:'https://npmjs.com/package/demo'}]}}]}},phoneLocal={source:'phone',data:{local:{possibleLength:true,validNumberingPlanRange:true},sources:[{name:'FTC public unwanted-call reports',status:'not_checked',data:null},{name:'Abstract phone validation',status:'not_checked',data:null}]}},phoneGeo={source:'phone',data:{local:{possibleLength:true,validNumberingPlanRange:true},sources:[{name:'Abstract phone validation',status:'ok',data:{valid:true,city:'Reno',region:'Nevada',lineType:'mobile'}}]}};return{emptyImage:a.buildFindings(emptyImage),emptyImageRisk:a.scoreRaw(emptyImage),partialImage:a.buildFindings(partialImage),npmEmpty:a.buildFindings(npmEmpty),npmMatch:a.buildFindings(npmMatch),phoneLocal:a.scoreRaw(phoneLocal),phoneGeo:a.buildFindings(phoneGeo)}});assert.equal(r.emptyImage.exposure.length,0);assert.ok(r.emptyImageRisk.score===null||r.emptyImageRisk.score===0);assert.equal(r.emptyImage.coverage.succeeded,0);assert.equal(r.partialImage.exposure[0].title,'Device metadata found');assert.doesNotMatch(r.partialImage.exposure[0].observation,/\[object Object\]/);assert.equal(r.npmEmpty.candidates.length,0);assert.equal(r.npmMatch.candidates.length,1);assert.equal(r.phoneLocal.level,'Not scored — insufficient data');assert.ok(r.phoneGeo.observed.some(x=>x.title==='Provider-reported numbering region'));await p.close()});

test('email results put registered platforms first and keep technical details secondary',async()=>{const p=await pageAt(390);await p.locator('#module-nav .nav-item').filter({hasText:'Email'}).click({force:true});await p.locator('#target-input').fill('a@example.com');await p.locator('#scan-button').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);const sections=await p.locator('#results .result-section h3').allTextContents();// Unified result layout: address facts, then Registered on, then provider detail; raw local analysis sits under "All returned fields"
assert.deepEqual(sections.slice(0,3),['Address','Registered on','Registered platforms']);const allFields=await p.locator('#results details[data-result-more="fields-email"] > summary').textContent();assert.match(allFields,/^All returned fields\d+$/);assert.match(await p.locator('#results').textContent(),/Provider-reported associations are the primary view|Unavailable or not checked/);await p.close()});

test('username catalog eligibility is per-handle and incompatible subdomains are never probed',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});const r=await p.evaluate(async()=>{const handles=['alice','alice-smith','alice.smith','alice_smith','-alice','alice-'];const counts=Object.fromEntries(handles.map(h=>{const x=window.LatticeEngine.usernameCatalogEligibility(h);return[h,{eligible:x.eligibleCatalogSites,unsupported:x.unsupportedCatalogSites.length}]}));const calls=[];window.fetch=async(input,init={})=>{const u=new URL(String(input),location.href),path=u.pathname;if(path==='/probe'){let body={};try{body=JSON.parse(init.body||'{}')}catch(_){};calls.push({path,upstream:body.url||null});return new Response(JSON.stringify({status:404}),{status:200,headers:{'Content-Type':'application/json'}})}if(path==='/proxy'){calls.push({path,upstream:null});return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}})}return new Response('{}',{status:404,headers:{'Content-Type':'application/json'}})};const result=await window.LatticeEngine.run('username','alice.smith',{usernameCatalog:true,useKeyed:false,useFootprint:false,localOnly:false,getKey:async()=>''});return{counts,appVersion:result.appVersion,scan:result.data.local.catalogScan,probes:calls.filter(x=>x.path==='/probe').length,probeUrls:calls.filter(x=>x.path==='/probe').map(x=>x.upstream),allCalls:calls}});assert.equal(r.counts.alice.eligible,r.counts['alice-smith'].eligible);assert.equal(r.counts['alice.smith'].eligible,r.counts.alice_smith.eligible);assert.equal(r.counts['-alice'].eligible,r.counts['alice-'].eligible);assert.equal(r.counts.alice.unsupported,0);assert.ok(r.counts['alice.smith'].unsupported>0);assert.equal(r.appVersion,'0.9.0');assert.ok(r.scan.sitesInCatalog>=r.scan.eligibleCatalogSites);assert.equal(r.scan.eligibleCatalogSites,r.scan.sitesChecked);assert.equal(r.scan.unsupportedCatalogSites.length,r.counts['alice.smith'].unsupported);assert.equal(r.probes,r.scan.sitesChecked);assert.ok(r.probeUrls.every(x=>!/^https:\/\/alice\.smith\./i.test(x)));assert.equal(r.allCalls.filter(x=>x.path==='/proxy').length,19);await p.close()});

test('Digital Footprint is gated by the general keyed-provider checkbox in UI and engine',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});await openWorkbench(p);const email=p.locator('#module-nav .nav-item').filter({hasText:'Email'});await email.evaluate(el=>el.click());await p.locator('#opt-keyed').waitFor({state:'visible'});await p.locator('#opt-keyed').uncheck();const footprintState=()=>p.locator('#opt-footprint').evaluate(e=>({disabled:e.disabled,checked:e.checked}));assert.equal((await footprintState()).disabled,true);await p.locator('#opt-keyed').check();assert.equal((await footprintState()).disabled,false);await p.locator('#opt-footprint').evaluate(e=>{e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}))});await p.locator('#opt-keyed').uncheck();const state=await footprintState();assert.equal(state.disabled,true);assert.equal(state.checked,false);const calls=await p.evaluate(async()=>{const footprint=[];window.fetch=async(input,init={})=>{const path=new URL(String(input),location.href).pathname;if(path==='/platform-footprint'){footprint.push(JSON.parse(init.body));return new Response(JSON.stringify({results:[]}),{status:200,headers:{'Content-Type':'application/json'}})}if(path==='/proxy')return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}});return new Response('{}',{status:404})};const base={localOnly:false,useFootprint:true,getKey:async id=>id==='footprint'?'test-key':'',signal:undefined};await window.LatticeEngine.run('email','a@example.com',{...base,useKeyed:false});const before=footprint.length;await window.LatticeEngine.run('email','a@example.com',{...base,useKeyed:true});return{before,after:footprint.length,kind:footprint[0]?.kind,query:footprint[0]?.query}});assert.equal(calls.before,0);assert.equal(calls.after,1);assert.equal(calls.kind,'email');assert.equal(calls.query,'a@example.com');await p.close()});

test('generic provider key test sends only provider and key, never a target, and does not expose the key',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});await openWorkbench(p);await p.locator('#module-nav .nav-item').filter({hasText:'Email'}).waitFor({state:'visible'});await p.locator('#module-nav .nav-item').filter({hasText:'Email'}).click();await p.locator('#target-input').fill('a@example.com');await p.locator('#settings-btn').click();await p.locator('#key-footprint').fill('dfp_test_key_0123456789');await p.locator('#settings-tab-network').click();assert.equal(await p.locator('#provider-test-btn').isVisible(),true);assert.equal(await p.locator('#provider-test-select').inputValue(),'footprint');const calls=[],lookups=[];await p.route('**/platform-footprint',r=>{lookups.push(1);return r.abort()});await p.route('**/key-test',async r=>{calls.push(JSON.parse(r.request().postData()));await r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({provider:'footprint',state:'valid',label:'Valid',httpStatus:400,message:'Digital Footprint accepted the key.'})})});await p.evaluate(()=>{const m=document.createElement('meta');m.name='lattice-api-token';m.content='fixture-token-0123456789abcdef';document.head.append(m)});const tokens=[];p.on('request',q=>{if(q.url().endsWith('/key-test'))tokens.push(q.headers()['x-lattice-token'])});await p.locator('#provider-test-btn').click();await p.waitForFunction(()=>document.querySelector('#provider-test-status')?.textContent.startsWith('Valid'));assert.equal(calls.length,1);assert.deepEqual(tokens,['fixture-token-0123456789abcdef']);assert.deepEqual(calls[0],{provider:'footprint',key:'dfp_test_key_0123456789'});assert.equal(lookups.length,0,'no lookup runs');assert.doesNotMatch(await p.locator('#settings-dialog').textContent(),/dfp_test_key/);await p.close()});
test('Digital Footprint UI keeps upstream error categories visible without the key',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});const result=await p.evaluate(async()=>{const original=window.fetch;window.fetch=async(input,init={})=>{const path=new URL(String(input),location.href).pathname;if(path==='/platform-footprint')return new Response(JSON.stringify({error:'Forbidden by provider',code:'forbidden',upstreamStatus:403}),{status:403,headers:{'Content-Type':'application/json'}});if(path==='/proxy')return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}});return original(input,init)};const run=await window.LatticeEngine.run('email','a@example.com',{localOnly:false,useKeyed:true,useFootprint:true,getKey:async id=>id==='footprint'?'dfp_test_key':'',signal:undefined});const source=run.data.sources.find(x=>x.name==='Digital Footprint platform lookup');return{status:source.status,message:source.message,httpStatus:source.httpStatus,providerStatus:source.providerStatus,errorCode:source.errorCode}});assert.equal(result.status,'forbidden');assert.equal(result.httpStatus,403);assert.equal(result.providerStatus,403);assert.equal(result.errorCode,'forbidden');assert.match(result.message,/forbidden/i);assert.doesNotMatch(result.message,/dfp_test_key/);await p.close()});

test('public GitHub email commit matches require exact returned author email',async()=>{
  const p=await browser.newPage({viewport:{width:1200,height:900}}); await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});
  const out=await p.evaluate(async()=>{
    window.fetch=async(input,init={})=>{const u=new URL(String(input),location.href);if(u.pathname==='/proxy'){const b=JSON.parse(init.body||'{}');if(b.url.includes('/search/commits'))return new Response(JSON.stringify({items:[{html_url:'https://github.com/demo/r/commit/1',repository:{full_name:'demo/r'},commit:{author:{email:'other@example.com',name:'Other'}}},{html_url:'https://github.com/demo/r/commit/2',repository:{full_name:'demo/r'},commit:{author:{email:'person@example.com',name:'Person'}}}]}),{status:200});return new Response('{}',{status:200})}return new Response('{}',{status:200})};
    return await window.LatticeEngine.run('email','person@example.com',{localOnly:false,useKeyed:false,useFootprint:false,getKey:async()=>''});
  }); const src=out.data.sources.find(x=>x.name==='GitHub public commit email associations');assert.equal(src.status,'ok');assert.equal(src.data.commits.length,1);assert.equal(src.data.commits[0].authorName,'Person');assert.match(src.data.note,/not.*registration/i);await p.close();
});


test('NumVerify phone locations format a known run-together city label without inventing a region',async()=>{
  const p=await browser.newPage({viewport:{width:1200,height:900}}); await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});
  const results=await p.evaluate(async()=>{
    let providerLocation='Lasvegas';
    window.fetch=async(input,init={})=>{
      const u=new URL(String(input),location.href);
      
      if(u.pathname==='/proxy') { const req=JSON.parse(init.body||'{}');
        if(req.url.includes('apilayer.net/api/validate')) return new Response(JSON.stringify({valid:true,country_name:'United States',location:providerLocation,line_type:'landline'}),{status:200});
        return new Response('{}',{status:200}); }
      if(u.pathname==='/ftc-check')return new Response(JSON.stringify({error:'fixture unavailable'}),{status:503});
      return new Response('{}',{status:404});
    };
    const run=async()=>await window.LatticeEngine.run('phone','+17025550100',{localOnly:false,useKeyed:true,getKey:async id=>id==='numverify'?'fixture':'',useFootprint:false});
    const first=await run(); providerLocation='St. Louis'; const second=await run(); providerLocation=''; const third=await run();
    return [first,second,third].map(r=>({local:r.data.local,source:r.data.sources.find(s=>s.name==='NumVerify / APILayer number verification')}));
  });
  assert.equal(results[0].source.status,'ok');assert.equal(results[0].source.data.location,'Las Vegas');assert.equal(results[0].source.data.locationAsReported,'Lasvegas');
  assert.match(results[0].source.data.note,/not current location/);assert.match(results[0].local.areaCodeRegion,/Las Vegas, Henderson/i);
  assert.equal(results[1].source.data.location,'St. Louis');assert.equal(results[1].source.data.locationAsReported,undefined);assert.equal(results[2].source.data.location,null);
  await p.close();
});


test('username catalog source filter isolates Maigret candidates',async()=>{
 const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});await openWorkbench(p);
 await p.locator('#module-nav .nav-item').filter({hasText:'Username'}).evaluate(e=>e.click());
 await p.evaluate(()=>{window.fetch=async(input,init={})=>{const u=new URL(String(input),location.href);if(u.pathname==='/probe'){const b=JSON.parse(init.body||'{}');return new Response(JSON.stringify({status:b.url.includes('forums.opera.com')?200:404}),{status:200})}if(u.pathname==='/probe-page'){const b=JSON.parse(init.body||'{}');const junk=/lattice-[0-9a-f]{8}/.test(b.url||'');if(!junk&&(b.url||'').includes('forums.opera.com'))return new Response(JSON.stringify({status:200,sha256:'f'.repeat(64),ogTitle:'alice · Opera forums',finalUrl:b.url,capturedBytes:512}),{status:200});return new Response(JSON.stringify({status:404,sha256:'z',finalUrl:b.url}),{status:200})}if(u.pathname==='/proxy')return new Response('{}',{status:200});return new Response('{}',{status:404})}});
 await p.locator('#opt-username-catalog').check();await p.locator('#target-input').fill('alice');await p.locator('#scan-button').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);
 // Catalog sections sit in the closed "Catalog details" block of the unified result layout
 const more=p.locator('details[data-result-more="username-catalogs"]');await more.locator('> summary').click();assert.equal(await more.evaluate(d=>d.open),true);
 const section=p.locator('.result-section').filter({has:p.locator('h3',{hasText:'Username URL checks'})});
 const filter=section.getByLabel('Filter username catalog source');await filter.selectOption('maigret');assert.match(await section.textContent(),/forums\.opera\.com/);assert.match(await section.textContent(),/HEAD 200 URL response/);await filter.selectOption('earlier');assert.doesNotMatch(await section.textContent(),/forums\.opera\.com/);
 await p.close();
});

test('username catalog page verification buckets soft 404s, challenge/login pages and evidence-backed candidates',async()=>{
  const p=await browser.newPage({viewport:{width:1200,height:900}});
  await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});
  const r=await p.evaluate(async()=>{
    const calls=[];
    window.fetch=async(input,init={})=>{
      const u=new URL(String(input),location.href),path=u.pathname;
      const J=(o)=>new Response(JSON.stringify(o),{status:200,headers:{'Content-Type':'application/json'}});
      
      if(path==='/probe'){
        let body={};try{body=JSON.parse(init.body||'{}')}catch(_){}
        const up=String(body.url||'');calls.push({path,up});
        const st=/soundcloud\.com|medium\.com|deviantart\.com|patreon\.com|vimeo\.com/.test(up)?200:404;
        return J({status:st});
      }
      if(path==='/probe-page'){
        let body={};try{body=JSON.parse(init.body||'{}')}catch(_){}
        const up=String(body.url||'');const junk=/lattice-[0-9a-f]{8}/.test(up);
        calls.push({path,up,junk});
        if(up.includes('soundcloud.com'))return junk?J({status:404,sha256:'z',finalUrl:up}):J({status:200,sha256:'b'.repeat(64),ogTitle:'alice | Free Music',ogDescription:'Tracks by alice.',canonical:'https://soundcloud.com/alice',finalUrl:up,capturedBytes:1024});
        if(up.includes('medium.com'))return junk?J({status:200,sha256:'m1',title:'Medium page not found',finalUrl:up}):J({status:200,sha256:'m2',title:'Medium page not found',finalUrl:up});
        if(up.includes('deviantart.com'))return J({status:200,sha256:'a'.repeat(64),title:'Page not found',finalUrl:up});
        if(up.includes('patreon.com'))return junk?J({status:404,sha256:'z',finalUrl:up}):J({status:200,sha256:'d'.repeat(64),title:'Log In',excerpt:'Please sign in to continue viewing this creator page.',finalUrl:'https://www.patreon.com/login'});
        if(up.includes('vimeo.com'))return junk?J({status:404,sha256:'z',finalUrl:up}):J({status:200,sha256:'e'.repeat(64),title:'Just a moment...',excerpt:'Verify you are human by completing the challenge.',finalUrl:up});
        return J({status:404,sha256:'z',finalUrl:up});
      }
      if(path==='/proxy'){calls.push({path,upstream:null});return J({})}
      return new Response('{}',{status:404,headers:{'Content-Type':'application/json'}});
    };
    const result=await window.LatticeEngine.run('username','alice',{usernameCatalog:true,useKeyed:false,useFootprint:false,localOnly:false,getKey:async()=>''});
    return {scan:result.data.local.catalogScan,negbase:JSON.parse(localStorage.getItem('lattice.negbase.v1')||'{}'),pageCalls:calls.filter(c=>c.path==='/probe-page').length};
  });
  const s=r.scan;
  const soft=s.softNegatives.map(x=>x.site);
  assert.ok(soft.includes('DeviantArt'),'DeviantArt soft-404 by byte-identical not-found page: '+JSON.stringify(soft));
  assert.ok(!soft.includes('Medium (manual)'),'matching title alone is not confirmed absent');
  assert.ok(s.inconclusiveSites.includes('Medium (manual)'),'title-only match is inconclusive');
  assert.ok(s.loginWalls.includes('Patreon'),'Patreon login wall: '+JSON.stringify(s.loginWalls));
  assert.ok(s.challengePages.includes('Vimeo'),'Vimeo challenge page: '+JSON.stringify(s.challengePages));
  const cands=s.candidateMatches.map(x=>x.site);
  assert.ok(!cands.some(x=>['DeviantArt','Medium (manual)','Patreon','Vimeo'].includes(x)),'classified pages removed from candidates: '+JSON.stringify(cands.filter(x=>['DeviantArt','Medium (manual)','Patreon','Vimeo'].includes(x))));
  const sc=s.candidateMatches.find(x=>x.site==='SoundCloud');
  assert.ok(sc,'SoundCloud candidate present');
  assert.equal(sc.confidence,'probable');
  assert.equal(sc.evidence.sha256,'b'.repeat(64));
  assert.equal(sc.evidence.title,'alice | Free Music');
  assert.equal(sc.evidence.canonical,'https://soundcloud.com/alice');
  assert.ok(sc.evidence.fetchedAt,'evidence timestamped');
  assert.ok(r.negbase['soundcloud.com']&&r.negbase['soundcloud.com'].sha256===null,'healthy host cached as no-fingerprint');
  assert.ok(r.negbase['www.deviantart.com']&&r.negbase['www.deviantart.com'].sha256==='a'.repeat(64),'baseline cached for soft-404 host');
  assert.ok(r.pageCalls>=8,'page fetches made: '+r.pageCalls);
  const unit=await p.evaluate(()=>{const f=window.LatticeEngine.classifyCatalogPage;
    return {challenge:f({sha256:'x',title:'Just a moment...',excerpt:''},null).verdict,
      clientChallenge:f({sha256:'x',title:'Client Challenge',excerpt:''},{ts:Date.now(),sha256:'x',title:'Client Challenge'}).verdict,
      parked:f({sha256:'x',title:'Future home of something quite cool',excerpt:'This domain is for sale'},null).verdict,
      login:f({sha256:'x',title:'Log in',excerpt:'',finalUrl:'https://x.example/login?next=/'},null).verdict,
      statusOnly:f(null,null).verdict,
      probable:f({sha256:'x',ogTitle:'t'},null).confidence,
      noMeta:f({sha256:'x'},null).confidence,
      baselineChallengeFirst:f({sha256:'a',title:'Just a moment...'},{ts:Date.now(),sha256:'a',title:'Just a moment...'}).verdict};});
  assert.equal(unit.challenge,'bot_block');
  assert.equal(unit.clientChallenge,'bot_block','a page identical to a challenge baseline is a bot block, not a soft 404');
  assert.equal(unit.parked,'parked');
  assert.equal(unit.login,'login_wall');
  assert.equal(unit.statusOnly,'candidate');
  assert.equal(unit.probable,'probable');
  assert.equal(unit.noMeta,'candidate');
  assert.equal(unit.baselineChallengeFirst,'bot_block','challenge outranks a baseline match');
  await p.close();
});


test('deep dive workspace UI shows removable seed chips and renders the graph after a mocked run',async()=>{
  const p=await browser.newPage({viewport:{width:1200,height:900}});
  await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});
  
  await p.route('**/proxy',r=>r.fulfill({status:200,contentType:'application/json',body:'{}'}));
  await p.route('**/probe',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:404})}));
  await openWorkbench(p);
  await p.locator('#module-nav .nav-item').filter({hasText:'Deep Dive'}).click();
  await p.locator('#textarea-row').waitFor({state:'visible'});
  // Deep mode swaps the single-line input for the textarea + seed row and
  // exposes the round/budget/web-search controls.
  assert.equal(await p.locator('#text-row').isVisible(),false);
  assert.equal(await p.locator('#deep-seeds-row').isVisible(),true);
  assert.equal(await p.locator('#deep-option').isVisible(),true);
  assert.equal(await p.locator('#textarea-button span').first().textContent(),'Begin deep investigation');
  assert.equal(await p.locator('#deep-budget option[selected]').getAttribute('value'),'150');
  // Max-mode controls exist and default safely: 4th round wave, 600 budget,
  // and the catalog sweep Off unless explicitly chosen.
  assert.equal(await p.locator('#deep-rounds option[value="4"]').count(),1);
  assert.equal(await p.locator('#deep-budget option[value="600"]').count(),1);
  assert.equal(await p.locator('#deep-catalogs option[selected]').getAttribute('value'),'off');
  await p.locator('#deep-web-search').selectOption('off');
  // Seeds are extracted on-device and can be removed before anything is sent.
  await p.locator('#target-area').fill('Contact person@example.net or @kaylee anywhere.');
  await p.waitForFunction(()=>document.querySelectorAll('#deep-seeds .deep-seed-chip').length>=2);
  const emailChip=p.locator('#deep-seeds .deep-seed-chip').filter({hasText:'person@example.net'});
  assert.match(await p.locator('#deep-seeds-note').textContent(),/starting points extracted on this device/);
  await emailChip.locator('.deep-seed-x').click();
  assert.equal(await emailChip.evaluate(e=>e.classList.contains('off')),true);
  await emailChip.locator('.deep-seed-x').click();
  assert.equal(await emailChip.evaluate(e=>e.classList.contains('off')),false);
  // Mocked run: every proxied source answers empty, so only the seeds and
  // local pivots survive — enough to prove the graph renders end to end.
  await p.locator('#textarea-button').click();
  await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);
  assert.equal(await p.locator('#results .deep-section').count(),1);
  assert.equal(await p.locator('.deep-tiles .deep-tile').count(),8);
  assert.match(await p.locator('.deep-tiles').textContent(),/source records \/ soft threshold/);
  assert.match(await p.locator('.deep-honesty').textContent(),/never merged|side by side/);
  const nodes=p.locator('.ig-node');
  assert.ok(await nodes.count()>=2,'graph shows at least the two seeds');
  assert.ok(await p.locator('.deep-edges path').count()>=1,'pivot edges drawn');
  await nodes.first().click();
  await p.locator('.deep-node-detail .deep-detail-head').waitFor({state:'visible'});
  assert.match(await p.locator('.deep-node-detail').textContent(),/Discovery path/);
  await p.close();
});


test('A5 pin restore keeps insights history in sync after entry deletion',async()=>{
  const p=await browser.newPage({viewport:{width:1200,height:900}});
  await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});
  
  await p.route('**/proxy',r=>r.fulfill({status:200,contentType:'application/json',body:'{}'}));
  await p.route('**/probe',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:404})}));
  await openWorkbench(p);
  await p.evaluate(()=>{localStorage.removeItem('lattice.pins.v1');sessionStorage.clear()});
  // Scan A (kaylee) -> pin it, then scan B (alice) so kaylee is no longer the
  // last-completed result (recordCompleted dedupes against lastResultId).
  await p.locator('#module-nav .nav-item').filter({hasText:'Username'}).click();
  await p.locator('#target-input').fill('kaylee');
  
  await p.locator('#scan-button').click();
  await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);
  await p.locator('.result-head-pin').first().click();
  assert.equal(await p.locator('#pins-list .pin-card').count(),1);
  // After a lookup the form folds into the summary bar; New search reopens it.
  await p.locator('#run-summary-new').click();
  await p.locator('#target-input').fill('alice');
  await p.locator('#scan-button').click();
  await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);
  // Delete the kaylee history entry through the insights API the workbench
  // uses; confirm it is gone from the run list.
  await p.evaluate(()=>{
    const runs=window.LatticeInsights.getRuns();
    const kaylee=runs.find(r=>r.query==='kaylee');
    window.LatticeInsights.deleteHistoryEntry(kaylee);
  });
  assert.equal(await p.evaluate(()=>window.LatticeInsights.getRuns().some(r=>r.query==='kaylee')),false);
  // Restoring is view-only: it does not re-create a deleted history row.
  await p.locator('#pins-list .pin-card').first().click();
  assert.equal(await p.evaluate(()=>window.LatticeInsights.getRuns().some(r=>r.query==='kaylee')),false);
  assert.match(await p.locator('#results').textContent(),/kaylee/);
  await p.close();
});

test('deep dive max mode: 4 rounds / 600 budget honored, payload harvesting, AAAA pivot and opt-in catalog sweep',async()=>{
  const p=await browser.newPage({viewport:{width:1200,height:900}});
  await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});
  const r=await p.evaluate(async()=>{
    const calls=[];
    window.fetch=async(input,init={})=>{
      const u=new URL(String(input),location.href),path=u.pathname,q=u.search;
      let body={};try{body=JSON.parse(init.body||'{}')}catch(_){}
      calls.push({path});
      const json=(obj)=>new Response(JSON.stringify(obj),{status:200,headers:{'Content-Type':'application/json'}});
      
      if(path==='/wmn-catalog')return json({totalDefinitions:1,sites:[{id:'cast1',name:'ExampleCast',category:'demo'}]});
      if(path==='/wmn-probe')return json({id:'cast1',name:'ExampleCast',category:'demo',status:'candidate',httpStatus:200,url:'https://examplecast.example/kaylee'});
      if(path==='/integrated-catalog')return json({source:'maigret',totalDefinitions:0,unsupported:0,sites:[]});
      if(path==='/integrated-probe')return json({id:'x',name:'X',status:'not_found',url:'https://x.example/k'});
      if(path==='/holehe-check')return json({results:[{platform:'ExampleMail',state:'reported'},{platform:'OtherBox',state:'negative'},{platform:'GhostBox',state:'unknown'}]});
      if(path==='/probe'||path==='/probe-page')return json({status:404});
      if(path==='/proxy'){
        if((body.url||'').includes('api.github.com/users/'))
          return json({login:'kaylee',bio:'reach me at kaylee.dev@example.org or @kayleedev',name:'Kaylee'});
        if((body.url||'').includes('dns.google')){
          if(/[?&]type=A(&|$)/.test(body.url))return json({Status:0,Answer:[{name:'example.org.',type:1,TTL:60,data:'192.0.3.00'}]});
          if(/[?&]type=AAAA(&|$)/.test(body.url))return json({Status:0,Answer:[{name:'example.org.',type:28,TTL:60,data:'2001:db8::1'}]});
          return json({Status:0,Answer:[]});
        }
        return json({});
      }
      return new Response('{}',{status:404});
    };
    const mark=()=>calls.length;
    let m=mark();
    const maxResult=await window.LatticeEngine.run('deep','kaylee@example.org',{
      useKeyed:false,useFootprint:false,deepWebSearch:false,
      deepRounds:4,deepBudget:600,deepSweep:'all',getKey:async()=>''});
    const maxSeg=calls.slice(m);
    m=mark();
    const offResult=await window.LatticeEngine.run('deep','solo@example.net',{
      useKeyed:false,useFootprint:false,deepWebSearch:false,getKey:async()=>''});
    const offSeg=calls.slice(m);
    return{
      inv:maxResult.data.local.investigation,
      maxNotes:maxResult.data.notes,
      maxSources:maxResult.data.sources.map(s=>({name:s.name,status:s.status})),
      maxSeg:maxSeg.map(c=>c.path),offSeg:offSeg.map(c=>c.path),
      offSweep:offResult.data.local.investigation.sweep,
      budget:maxResult.data.local.investigation.budget,
      sourcesTotal:maxResult.data.sources.length,
      invLog:maxResult.data.local.investigation.log.map(l=>l.message),
    };
  });
  const inv=r.inv;
  // Exhaustive caps are honored (engine clamps accept 4 / 600).
  assert.equal(inv.rounds.configured,4,'rounds configured = 4');
  assert.equal(inv.budget.cap,600,'budget cap = 600');
  assert.equal(inv.stoppedReason,'complete');
  // Payload harvesting: the mocked GitHub bio reports a NEW email and a NEW
  // @handle — both become candidates whose discovery path names the source.
  const harvestedEmail=inv.findings.find(f=>f.kind==='email'&&f.value==='kaylee.dev@example.org');
  assert.ok(harvestedEmail,'bio email harvested as a finding');
  assert.equal(harvestedEmail.confidence,'candidate');
  assert.ok(harvestedEmail.via.some(v=>/reported in the .*GitHub.* response/.test(v.source)),'via names the reporting source');
  const harvestedHandle=inv.findings.find(f=>f.kind==='handle'&&f.value==='kayleedev');
  assert.ok(harvestedHandle,'bio @mention harvested as a finding');
  assert.equal(harvestedHandle.confidence,'candidate');
  // AAAA pivot: the mocked 2001:db8::1 answer becomes a reported IP node.
  const v6=inv.findings.find(f=>f.kind==='ip'&&f.value==='2001:db8::1');
  assert.ok(v6,'AAAA answer pivots to an IP finding');
  assert.equal(v6.confidence,'reported');
  assert.ok(v6.via.some(v=>/AAAA record resolved/.test(v.source)));
  // Catalog sweep ran the adapters AFTER the rounds: catalog routes were
  // hit, candidates landed as attributes/provenance, never as graph nodes.
  assert.equal(inv.sweep.mode,'all');
  assert.ok(inv.sweep.handles.includes('kaylee'),'sweep covered the discovered handle');
  assert.ok(inv.sweep.emails.includes('kaylee@example.org'),'sweep covered the seed email');
  // Every swept handle contributes exactly the one mocked WMN candidate
  // (the /wmn-probe mock always answers candidate) and the seed email
  // contributes the one mocked Holehe reported platform — an exact count,
  // not a floor.
  assert.equal(inv.sweep.candidates,inv.sweep.handles.length+1,'sweep candidates = one mocked WMN candidate per swept handle + one Holehe reported platform');
  assert.ok(inv.sweep.handles.length>=2&&inv.sweep.handles.length<=4,'all-mode sweep is capped at 4 handles');
  // Budget tile (fix-spec §3): sweep probes sit OUTSIDE the round budget, and
  // used never conflates them (the sweep pushes 4 aggregated catalog records).
  assert.equal(r.budget.sweepRecords,inv.sweep.handles.length*3+1,'one aggregated record per sweep adapter per identifier (wmn + maigret + sherlock per handle, holehe per email)');
  assert.equal(r.budget.used,r.sourcesTotal-r.budget.sweepRecords-r.budget.automaticBreachRecords,'rounds-only usage excludes sweep and automatic breach records');
  // The sweep discloses each swept handle's provenance and confidence.
  assert.ok(r.invLog.some(l=>/Sweep: username catalogs on .*kayleedev.* — candidate finding from round 3/.test(l)),'harvested handle logged with provenance (candidate; discovered in round 2, recorded as round 3)');
  assert.ok(r.invLog.some(l=>/Sweep: username catalogs on .*kaylee — reported finding from round 2/.test(l)),'pivot handle logged with provenance (reported after the GitHub login match, round 2)');
  assert.ok(r.maxSeg.includes('/wmn-catalog'),'WMN adapter invoked');
  assert.ok(r.maxSeg.includes('/holehe-check'),'Holehe adapter invoked');
  const wmnRec=r.maxSources.find(s=>s.name==='WhatsMyName content checks');
  assert.ok(wmnRec&&wmnRec.status==='ok','aggregated WMN record present and ok');
  const holeheRec=r.maxSources.find(s=>s.name==='Holehe email checks');
  assert.ok(holeheRec&&holeheRec.status==='ok','aggregated Holehe record present and ok');
  assert.ok(inv.attributes.some(a=>/ExampleCast/.test(a.value)),'wmn candidate surfaced as attribute');
  assert.ok(inv.attributes.some(a=>/ExampleMail/.test(a.value)),'holehe reported platform surfaced as attribute');
  assert.ok(!inv.findings.some(f=>f.kind==='handle'&&f.value==='cast1'),'sweep candidates never become nodes');
  assert.ok(r.maxNotes.some(n=>/catalog sweep/i.test(n)),'sweep honesty note present');
  // Sweep stays OFF by default: a plain deep run never touches the catalog
  // or Holehe routes.
  assert.ok(!r.offSeg.some(p=>p==='/wmn-catalog'||p==='/integrated-catalog'||p==='/holehe-check'),'no catalog routes when sweep is off');
  assert.equal(r.offSweep.mode,'off');
  await p.close();
});

test('deep dive URL-host seeding strips www and dedupes; DDG mentions surface as attributes; seed chips filter freemail',async()=>{
  const p=await browser.newPage({viewport:{width:1200,height:900}});
  await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});
  const r=await p.evaluate(async()=>{
    const calls=[];
    window.fetch=async(input,init={})=>{
      const u=new URL(String(input),location.href),path=u.pathname;
      let body={};try{body=JSON.parse(init.body||'{}')}catch(_){}
      calls.push({path,url:body.url||''});
      const json=(obj)=>new Response(JSON.stringify(obj),{status:200,headers:{'Content-Type':'application/json'}});
      
      if(path==='/probe'||path==='/probe-page')return json({status:404});
      if(path==='/proxy'){
        if((body.url||'').includes('api.github.com/search/users'))return json({total_count:0,items:[]});
        if((body.url||'').includes('lite.duckduckgo.com'))
          return new Response('<a class="result-link" href="https://mention.example/page">Example mention</a>',{status:200,headers:{'Content-Type':'text/html'}});
        return json({});
      }
      return new Response('{}',{status:404});
    };
    const res=await window.LatticeEngine.run('deep','Jane Roe\nhttps://www.acme.org/about\nhttps://acme.org/#x\n192.0.2.55',{useKeyed:false,useFootprint:false,deepWebSearch:true,deepRounds:2,deepBudget:80,getKey:async()=>''});
    const inv=res.data.local.investigation;
    return{domains:inv.findings.filter(f=>f.kind==='domain').map(f=>f.value),
      attributes:inv.attributes.map(a=>({label:a.label,value:a.value})),
      urls:calls.map(c=>c.url).filter(Boolean)};
  });
  // Fix-spec §3 deep review: URL hosts seed domain checks exactly once, with
  // the www. label stripped (matching the text-domain extractor), and the
  // DuckDuckGo exact-phrase search keeps its mention rows as attributes.
  assert.ok(r.domains.includes('acme.org'),'URL host seeded as a domain');
  assert.equal(r.domains.filter(d=>d==='acme.org').length,1,'www. is stripped so both URLs seed the host exactly once');
  assert.ok(!r.domains.some(d=>d.startsWith('www.')),'no www.-prefixed domain seeds');
  assert.ok(r.attributes.some(a=>a.label==='web mention'&&/Example mention/.test(a.value)),'DDG mention rows surface as attributes');
  assert.ok(r.urls.some(u=>/lite\.duckduckgo\.com/.test(u)),'exact-phrase DDG query transmitted');
  // Seed chips mirror the engine: freemail provider hosts and www. hosts are
  // never offered as starting points (the engine would filter them anyway).
  await openWorkbench(p);
  await p.locator('#module-nav .nav-item').filter({hasText:'Deep Dive'}).click({force:true});
  await p.locator('#target-area').fill('mail bob@acme.org via https://gmail.com/login and https://www.acme.org/');
  await p.waitForFunction(()=>document.querySelector('#deep-seeds')?.textContent.length>0);
  const chips=await p.locator('#deep-seeds').textContent();
  assert.match(chips,/acme\.org/,'acme.org offered as a domain chip');
  assert.doesNotMatch(chips,/gmail\.com/,'freemail provider host never offered as a chip');
  assert.doesNotMatch(chips,/www\.acme\.org/,'www. stripped from chip values');
  await p.close();
});


test('crypto module detects the chain, queries Blockchair through the proxy and reports statistics',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});await openWorkbench(p);await p.locator('#module-nav .nav-item').filter({hasText:'Crypto'}).waitFor({state:'visible'});const addr='1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';await p.route('**/proxy',async r=>{const body=JSON.parse(r.request().postData()||'{}');if(String(body.url||'').includes('blockchair')){await r.fulfill({status:200,contentType:'application/json',headers:{'X-Lattice-Final-Host':'api.blockchair.com','X-Lattice-Sha256':'ab'.repeat(32),'X-Lattice-Bytes':'1024','X-Lattice-Duration-Ms':'87'},body:JSON.stringify({data:{[addr]:{address:{balance:665000000000,received:3000000000000,spent:2335000000000,transaction_count:1234,first_seen_receiving:'2009-01-03',last_seen_spending:'2024-05-01'}}}})})}else{await r.fulfill({status:200,contentType:'application/json',body:'{}'})}});const r=await p.evaluate(async(addr)=>window.LatticeEngine.run('crypto',addr,{localOnly:false}),addr);assert.equal(r.status,'complete');assert.equal(r.localOnly,false);const src=r.data.sources.find(s=>s.name==='Blockchair address summary');assert.ok(src,'blockchair source present');assert.equal(src.status,'ok');assert.ok(/blockchair\.com$/.test(src.evidence.host),'evidence records the requested host: '+src.evidence.host);assert.equal(src.evidence.finalHost,'api.blockchair.com');assert.equal(src.evidence.method,'GET');assert.equal(src.evidence.sha256,'ab'.repeat(32));assert.equal(src.evidence.capturedBytes,1024);assert.equal(src.evidence.durationMs,87);assert.ok(src.evidence.fetchedAt,'evidence carries a fetch timestamp');assert.match(src.data.balance,/6,650 BTC/);assert.equal(src.data.transactionCount,1234);assert.equal(src.data.firstSeen,'2009-01-03');assert.ok(r.data.links.some(l=>/blockchair/i.test(l.name)),'manual explorer link present');assert.match(r.data.notes[0],/not an identified person|address, not/i);const bad=await p.evaluate(async()=>window.LatticeEngine.run('crypto','not-an-address',{}));assert.equal(bad.status,'invalid');assert.match(bad.error,/Bitcoin/);await p.locator('#module-nav .nav-item').filter({hasText:'Crypto'}).click({force:true});assert.equal(await p.locator('#target-input').isVisible(),true);await p.locator('#target-input').fill(addr);await p.locator('#scan-button').click();await p.waitForFunction(()=>document.querySelector('#status-box')?.hidden===true);assert.match(await p.locator('#results').textContent(),/Blockchair/);await p.close()});

test('command palette jumps between modules with keyboard navigation',async()=>{const p=await browser.newPage({viewport:{width:1200,height:900}});await p.goto(baseUrl+'/lattice.html?local=1&reset=1'+'#workbench',{waitUntil:'domcontentloaded'});await openWorkbench(p);await p.locator('#module-nav .nav-item').filter({hasText:'Text'}).waitFor({state:'visible'});await p.locator('#module-nav .nav-item').filter({hasText:'Text'}).click({force:true});await p.keyboard.press('Control+k');await p.locator('#command-palette[open]').waitFor();await p.locator('#palette-input').fill('crypto');await p.keyboard.press('Enter');await p.waitForFunction(()=>document.querySelector('#form-title')?.textContent==='Crypto address lookup');assert.equal(await p.locator('#command-palette[open]').count(),0,'palette closed after running');await p.keyboard.press('Control+k');await p.locator('#command-palette[open]').waitFor();await p.keyboard.press('ArrowDown');await p.keyboard.press('Escape');assert.equal(await p.locator('#command-palette[open]').count(),0,'Escape closes the palette');await p.close()});

