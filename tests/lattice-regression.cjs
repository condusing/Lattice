'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
// Compose actual referenced assets in document order; normalize private state qualifiers
// solely for historical source-pattern assertions. Browser tests exercise runtime behavior.
const htmlPath=process.env.LATTICE_HTML||path.join(__dirname,'..','lattice.html'),html=fs.readFileSync(htmlPath,'utf8').replace(/<script\b[^>]*src=["']([^"']+)["'][^>]*><\/script>/gi, (tag,src)=>{const f=path.resolve(path.dirname(htmlPath),src);return fs.existsSync(f)?fs.readFileSync(f,'utf8'):tag}).replace(/<link\b[^>]*href=["']([^"']+\.css)["'][^>]*>/gi,(tag,href)=>{const f=path.resolve(path.dirname(htmlPath),href);return fs.existsSync(f)?fs.readFileSync(f,'utf8'):tag}).replaceAll('__lattice_env.',''),fixtures=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','dns-states.json'),'utf8'));
function parseMx(data){const t=String(data||'').trim().toLowerCase().split(/\s+/).filter(Boolean),priority=t.length>1&&/^\d+$/.test(t[0])?Number(t[0]):null,raw=priority===null?t.join(' '):t.slice(1).join(' '),isNullMx=priority===0&&raw==='.';return{priority,exchange:isNullMx?'':raw.replace(/\.$/,''),isNullMx}}
function classifyMx(r){if(!r||![0,3].includes(r.status))return'unavailable';if(r.status===3)return'nxdomain';const x=(r.records||[]).filter(y=>Number(y.type)===15).map(y=>parseMx(y.data));if(x.some(y=>y.isNullMx))return'null_mx';return x.length?'returned':'empty'}
test('local-only guards and renderer-safe username result remain in shipped code',()=>{const a=html.indexOf('async function ftcPhoneCheck'),b=html.indexOf('async function phone',a),block=html.slice(a,b);assert.ok(block.includes('ctx.options.localOnly'));assert.equal(block.includes('fetch("/session"'), false);assert.match(block,/status\s*=\s*["']not_checked["']/);const e=html.indexOf('async function localExifTool'),eb=html.indexOf('async function image',e),ex=html.slice(e,eb);assert.equal(/fetch\(\s*['"]\/session/.test(ex), false);assert.match(html,/async function probeFetch\(url, signal, ctx\)/);assert.match(html,/catalogScan\s*:\s*\{[\s\S]*?mode\s*:\s*["']not_checked/);assert.match(html,/catalogScan[\s\S]{0,180}typeof r\.data\.local\.catalogScan\s*===\s*["']object/);assert.doesNotMatch(html,/catalogScan\s*:\s*["']Local-only mode; no outbound requests made/)});
test('DNS fixtures distinguish normal, null, empty, NXDOMAIN and failure',()=>{for(const f of fixtures)assert.equal(classifyMx(f),f.expected,f.name);assert.deepEqual(parseMx('0 .'),{priority:0,exchange:'',isNullMx:true})});
test('DNS implementation includes AAAA fallback and resolver-source labeling',()=>{assert.match(html,/dnsQuery\(ctx, domain, "AAAA"\)/);assert.match(html,/cloudflareDns\(ctx, domain, "AAAA"\)/);assert.match(html,/mxSource:\s*mxChoice\?\.\[0\]/);assert.match(html,/addressFallbackPossible:\s*mxStatus\s*===\s*"empty"\s*&&\s*addressRecordCount\s*>\s*0/)})
test('pre-scan copy names provider behavior instead of global opt-in',()=>{for(const x of ['Run Keyed Provider Check','NumVerify','IntelBase','AbuseIPDB','The email is sent to XposedOrNot and GitHub'])assert.match(html,new RegExp(x))});
test('AI payload is bounded, status-complete and coordinate-aware',()=>{assert.match(html,/const statusCounts\s*=\s*sources\.reduce/);assert.match(html,/scanText\s*=\s*JSON\.stringify\(payload\)/);assert.match(html,/\[truncated\]/);assert.match(html,/includeCoordinates\s*=\s*!!coordinateToggle\?\.checked/);assert.match(html,/Coordinates are excluded by default/);assert.match(html,/nvidia-summary/)})
test('history has separate stores, migration, deletion and structured detail redaction controls',()=>{for(const x of [/function activeStore\(\)/,/function persistHistory\(key,\s*list\)/,/sessionStorage/,/removeStores\(\)/,/data-history-details/,/data-history-coordinates/,/function redactCoordinateData/,/function redactCoordinateText/])assert.match(html,x)})
test('score guards map field meanings and preserve limited coverage semantics',()=>{
  assert.match(html,/addressFallbackChecked === true/);
  assert.doesNotMatch(html,/\[\"high\", \"suspicious\", \"malicious\", \"poor\"\]\.includes\(rep\)/);
  assert.match(html,/privacyNote:/);assert.match(html,/target: aiText\(r\.query/);assert.match(html,/compact.*replace|compact = String\(key/);
  assert.match(html,/arbitrary disguised or free-form sensitive text may remain/);
  assert.match(html,/if \(activeView === \"risk\"\) bindRiskRuleControls\(\)/);
  assert.match(html,/recalculateCurrentRun\(\)/);assert.match(html,/function emailSourceHasMeaningfulEvidence/);
  assert.match(html,/currentRun = null/);
});
test('result and sidebar layout are independently scrollable and gap-resistant',()=>{
  assert.match(html,/source-grid\{columns:2/);
  assert.match(html,/source-card\{display:block;break-inside:avoid/);
  assert.match(html,/#module-nav\{display:grid;gap:5px;flex:1;min-height:0;align-content:start;overflow-y:auto/);
  assert.match(html,/\.rail-bottom\{margin-top:12px;flex:none\}/);
  assert.match(html,/#workbench-layout>\s*\.rail\{position:sticky;top:0;z-index:2\}/);
});
test('Risk Intelligence and Findings are separate, field-specific and insufficient-data aware',()=>{assert.match(html,/navButton\("Findings",\s*"findings"\)/);assert.match(html,/navButton\("Risk Intelligence",\s*"risk"\)/);assert.match(html,/Not scored — insufficient data/);assert.match(html,/function ruleMatch\(id, raw\)/);assert.match(html,/breachCategories\.length/);assert.doesNotMatch(html,/function ruleMatch[\s\S]{0,12000}sourceJson/);assert.match(html,/View raw data/)})

test('data-quality guards require meaningful provider fields',()=>{assert.match(html,/sourceHasMeaningfulEvidence/);assert.match(html,/usernameSourceHasMeaningfulData/);assert.match(html,/phone-provider-invalid/);assert.match(html,/Registered platforms/);assert.match(html,/Unknown \u2014 no entry in the bundled area-code reference/)});

test('provider-availability wording preserves FTC unknown status',()=>{assert.match(html,/FTC source unavailable/);assert.match(html,/not a negative result|no complaint conclusion can be drawn/);assert.match(html,/FTC source unavailable/);assert.match(html,/not a negative result|no complaint conclusion can be drawn/)});

test('1.0.0 release identity is consistent in exported results and package docs',()=>{
  assert.match(html,/VERSION = [\"']1\.0\.0[\"']/);
  assert.match(html,/appVersion:\s*VERSION/);
  assert.match(fs.readFileSync(path.join(__dirname,'..','README.md'),'utf8'),/^# Lattice$/m);
  assert.match(fs.readFileSync(path.join(__dirname,'..','README.md'),'utf8'),/^Version 1\.0\.0\b/m);
  assert.match(fs.readFileSync(path.join(__dirname,'..','START HERE.txt'),'utf8'),/^LATTICE — VERSION 1\.0\.0$/m);
});

test('modular backend is shipped with catalog, transport and provider modules',()=>{for(const file of ['local-proxy.cjs','server/catalog/registry.cjs','server/request.cjs','server/concurrency.cjs','server/providers.cjs'])assert.ok(fs.existsSync(path.join(__dirname,'..',file)),file);assert.match(fs.readFileSync(path.join(__dirname,'..','local-proxy.cjs'),'utf8'),/source-catalog|implementedSources/);assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'..','local-proxy.cjs'),'utf8'),/console\.log\([^)]*(?:query|body|key|token)/i);});

test('accuracy core ships page verification, soft-404 baselines and distinct catalog states',()=>{
  assert.match(html,/async function probePageFetch\(/);
  assert.match(html,/function classifyCatalogPage\(/);
  assert.match(html,/async function negativeBaselineFor\(/);
  assert.match(html,/lattice\.negbase\.v1/);
  assert.match(html,/CHALLENGE_PAGE_RE/);
  assert.match(html,/PARKED_PAGE_RE/);
  assert.match(html,/LOGIN_WALL_RE/);
  assert.match(html,/softNegatives/);
  assert.match(html,/challengePages/);
  assert.match(html,/loginWalls/);
  assert.match(html,/cat-conf-probable/);
  assert.match(html,/cat-conf-candidate/);
  // Unverifiable expected-status hits and off-site redirects stay
  // inconclusive instead of becoming candidates or errors.
  assert.match(html,/hits whose page could not be fetched back for verification stay inconclusive/);
  assert.match(html,/cross-origin redirect denied/i);
  const proxy=fs.readFileSync(path.join(__dirname,'..','local-proxy.cjs'),'utf8');
  assert.match(proxy,/\/probe-page/);
  assert.match(proxy,/PROBE_PAGE_MAX/);
  assert.match(proxy,/sha256:crypto\.createHash\('sha256'\)/);
  // Response provenance envelope on every proxied source response.
  assert.match(proxy,/X-Lattice-Sha256/);
  assert.match(proxy,/X-Lattice-Final-Host/);
  assert.match(html,/record\.evidence = \{/);
  assert.match(html,/Response evidence/);
  const req=fs.readFileSync(path.join(__dirname,'..','server','request.cjs'),'utf8');
  assert.match(req,/finalUrl:current\.href/);
  // Empty encoded HEAD bodies must not fail the probe; cross-origin redirect
  // hops are gated to allowlisted or approximately same-site hosts.
  assert.match(req,/function decodeBody\(/);
  assert.match(req,/function approxSameSite\(/);
  assert.match(req,/next\.origin!==u\.origin/);
  const registry=fs.readFileSync(path.join(__dirname,'..','server','catalog','registry.cjs'),'utf8');
  assert.match(registry,/soft-404 fingerprinting/);
});

test('source cards never link POST-only API endpoints (browser 405 fix)',()=>{
  // Digital Footprint's hand-built record must carry its POST method.
  assert.match(html,/endpoint: "https:\/\/api\.digifootprint\.dev\/v2\/lookup",[\s\S]{0,200}method: "POST",/);
  // source() records the method up front, even for skipped runs.
  assert.match(html,/method: \(options\.method \|\| "GET"\)\.toUpperCase\(\),/);
  // The card renderer only linkifies GET-able endpoints and explains why
  // POST-only APIs are shown as text instead.
  const i=html.indexOf('Open source');
  assert.ok(i>0,'Open source link renderer present');
  const block=html.slice(i-700,i+700);
  assert.match(block,/\(s\.method \|\| "GET"\) === "GET"/);
  assert.match(block,/-only API endpoint — it cannot be opened as a page/);
});

test('engine-only features are ported: extractor, modules, deep dive and network lookups',()=>{
  // Local pattern extractor and its shared tables
  for(const x of [/SOCIAL_HOSTS = \{/,/RESERVED_PATH_WORDS/,/function extractEntities\(/,/function entityTotals\(/,/CRYPTO_CHAINS = \{/,/function detectCryptoChain\(/,/SUBDOMAIN_WORDS = \[/])assert.match(html,x);
  // Text and crypto modules
  assert.match(html,/async function text\(ctx\)/);
  assert.match(html,/Paste up to 200,000 characters/);
  assert.match(html,/Local entity extractor/);
  assert.match(html,/method: "local"/);
  assert.match(html,/async function cryptoModule\(ctx\)/);
  // The function must NOT be named `crypto`: it would shadow the global Web
  // Crypto object inside the engine IIFE and break image hashing.
  assert.doesNotMatch(html,/async function crypto\(ctx\)/);
  assert.match(html,/api\.blockchair\.com\/" \+ cfg\.blockchair \+ "\/dashboards\/address\//);
  assert.match(html,/describe an address, not a person or entity/);
  // Username module gains Docker Hub, Roblox and Speedrun.com lookups
  assert.match(html,/hub\.docker\.com\/v2\/users\//);
  assert.match(html,/users\.roblox\.com\/v1\/usernames\/users/);
  assert.match(html,/speedrun\.com\/api\/v1\/users\?lookup=/);
  // Email permutation generator is strictly local
  assert.match(html,/\(function permutationCandidates\(\) \{/);
  assert.match(html,/local generation; no request is made/);
  // Network lookups: Wayback, all-registry IP RDAP, universal domain RDAP,
  // opt-in subdomain dictionary probe — all wired into network()'s Promise.all
  for(const x of [/async function waybackHistory\(/,/async function rdapIp\(/,/function rdapDomainTransform\(/,/async function universalRdap\(/,/async function subdomainProbe\(/])assert.match(html,x);
  assert.match(html,/type === "domain" \? waybackHistory\(ctx, host\) : Promise\.resolve\(\)/);
  assert.match(html,/ctx\.options\.subdomainScan === true \? subdomainProbe\(ctx, host\)/);
  // Deep dive: budgets, role/freemail guards, person seeds, honesty notes
  for(const x of [/DEEP_FREEMAIL = new Set\(\[/,/DEEP_ROLE_LOCALS/,/function deepClassify\(/,/async function deep\(ctx\)/,/deepRounds/,/deepBudget/,/local\.investigation = \{/])assert.match(html,x);
  assert.match(html,/nothing here proves one identifier belongs to the same person/i);
  assert.match(html,/impl = \{ username: username, email: email, ip: network, phone: phone, image: image, text: text, crypto: cryptoModule, deep: deep \};/);
  // Engine export exposes the ported helpers for tests and the UI; later releases add
  // isFreemailDomain so the seed-chip UI filters exactly like the engine.
  assert.match(html,/window\.LatticeEngine = \{ run: run, transport: transport, safeLink: safeLink, usernameCatalogEligibility: usernameCatalogEligibility, extractEntities: extractEntities, detectCryptoChain: detectCryptoChain, entityTotals: entityTotals, classifyCatalogPage: classifyCatalogPage, deepClassify: deepClassify, isFreemailDomain: \(d\) => DEEP_FREEMAIL\.has\(String\(d \|\| ""\)\.toLowerCase\(\)\) \};/);
});

test('render-side deep dive UI is ported: textarea, seeds, controls and graph',()=>{
  // Markup: shared textarea, seed chips row, deep controls, subdomain option
  for(const x of [/id="target-area"/,/maxlength="200000"/,/id="target-area-count"/,/id="textarea-button"/,/id="deep-seeds"/,/id="deep-seeds-note"/,/id="deep-rounds"/,/id="deep-budget"/,/id="deep-web-search"/,/id="opt-subdomain"/])assert.match(html,x);
  // CSS: seed chips, graph nodes/edges, detail pane, console, group colors
  for(const x of [/\.deep-seed-chip\{/,/\.deep-seed-x\{/,/\.ig-node\{/,/\.ig-edge\{/,/\.deep-node-detail\{/,/\.deep-hero\{/,/\.deep-tiles\{/,/\.deep-graph\{/,/\.deep-console\{/,/--deep-contact:/,/--deep-handle:/,/--deep-infra:/])assert.match(html,x);
  // mods array carries the three new modules in the workspace nav
  for(const x of [/id: "crypto",[\s\S]{0,120}label: "Crypto",[\s\S]{0,120}sub: "On-chain addresses",/,/id: "text",[\s\S]{0,120}label: "Text",[\s\S]{0,120}sub: "Local extraction",/,/id: "deep",[\s\S]{0,120}label: "Deep Dive",[\s\S]{0,120}sub: "Chain every module",/])assert.match(html,x);
  // Header counts match the eight lookup modules; History is an Insights view
  assert.match(html,/08 LOOKUP MODULES <span>·<\/span> WORKSPACE VIEWS SEPARATE|8 lookups <span>·<\/span> 5 review views/);
  assert.match(html,/\$\("module-num"\)\.textContent = "\/ 09";/);
  // Render functions for the deep result view
  for(const x of [/DEEP_GROUPS = \{/,/DEEP_GROUP_META = \{/,/DEEP_CONF_META = \{/,/function deepNodeIcon\(/,/function renderDeep\(/,/function renderDeepNodeDetail\(/])assert.match(html,x);
  // renderResult dispatches deep investigations to the graph view
  // (the unified result layout reads r.data.local once into `local`)
  assert.match(html,/const local = r\.data\.local && typeof r\.data\.local === "object" \? r\.data\.local : \{\};/);
  assert.match(html,/r\.source === "deep" && local\.investigation\)\s*renderDeep\(root, r\);/);
  // Deep graph SVG is pinned 1:1 so edge paths stay aligned with node cards
  assert.match(html,/svgEl\.setAttribute\("width", W\);/);
  assert.match(html,/Graph capped at 40 nodes/);
  // submit() unions the new options and resets the progress counter
  for(const x of [/deepRounds: Number\(\$\("deep-rounds"\)\?\.value \|\| 2\)/,/deepBudget: Number\(\$\("deep-budget"\)\?\.value \|\| 150\)/,/deepWebSearch: \$\("deep-web-search"\)\?\.value !== "off"/,/deepExcluded: \[\.\.\.deepExcluded\]/,/subdomainScan: \$\("opt-subdomain"\)\?\.checked \|\| false/,/scanProgress = \{ resolved: 0, latest: null \};/])assert.match(html,x);
  // Seed rows are extracted on-device and removable before anything is sent
  assert.match(html,/Extracted on this device · remove anything you do not want to send/);
  assert.match(html,/deepExcluded = new Set\(\);\s*\n?\s*if \(id === "deep"\) renderDeepSeeds\(\);/);
  // Every detected starting point removed -> refuse to run
  assert.match(html,/Every detected starting point was removed — include at least one identifier to investigate\./);
  // sourcePlan documents the new lookups and the deep/catalogs boundary
  // The privacy text now lives in docs/PRIVACY.md (rendered at #privacy); the guide keeps the automatic-run notice
  assert.match(html,/<b>Username:<\/b> public profile APIs and the WhatsMyName, Maigret, Sherlock and URL-status catalogs, which send the username to many third-party websites/);
  assert.match(html,/The catalogs run automatically\. They send the username to many third-party sites, including niche and adult sites\./);
  assert.match(html,/id="deep-catalogs"/);
  assert.match(html,/site attempts and candidate\/control page fetches are additional/);
  // Pivot button sends a value to its dedicated module
  assert.match(html,/Open in " \+ \(mods\.find\(\(m\) => m\.id === targetModule\)\?\.label \|\| targetModule\) \+ " module ↗"/);
});

test('landing and sidebar keep lookup and Insights counts consistent',()=>{
  // Landing redesign: module list and review list replace the card grid.
  assert.match(html,/Every source\.<br>One graph\./);
  assert.doesNotMatch(html,/09 \/ ACTIVITY/);
  assert.match(html,/class="ld-modules ld-modules-review"/);
  for (const name of ['Username','Email','Phone','IP / Domain','Crypto','Text','Image','Deep Dive','History','Analytics','Findings','Leads','Changes','Risk Intelligence','Cases']) assert.match(html,new RegExp('<dt>'+name.replace('/','\\/')+'</dt>'));
  assert.match(html,/\.module-grid\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(html,/navButton\("History", "history"\)/);
  assert.match(html,/history: "09", analytics: "10", findings: "11", leads: "12", changes: "13", risk: "14", cases: "15"/);
  assert.match(html,/view === "history"/);
});

test('A5 history integration: insights APIs own re-render; pin restore is view-only',()=>{
  // Needed post-delete/clear refresh hooks because its workbench wrote
  // history storage directly. The current workbench calls the insights APIs
  // instead, and each one re-renders the dashboard itself.
  assert.match(html,/function clearHistory\(\) \{[\s\S]{0,500}if \(activeView !== "workbench"\) render\(\);/);
  assert.match(html,/function deleteHistoryEntry\(target\) \{[\s\S]{0,1500}if \(activeView !== "workbench"\) render\(\);/);
  assert.match(html,/function recordCompleted\(raw\) \{[\s\S]{0,1000}if \(activeView !== "workbench"\) render\(\);/);
  // Every module completion funnels through the same single call.
  assert.match(html,/current = result;\s*window\.LatticeInsights\?\.recordCompleted\?\.\(result\);/);
  // Restoring a pinned result goes through the same API so the current run
  // and Risk Intelligence view stay in sync (the original engine got this from a MutationObserver).
  assert.match(html,/wb\.renderResult\(pin\.result\);[\s\S]{0,400}window\.LatticeInsights\?\.setViewedResult\?\.\(pin\.result\);/);
});

test('deep dive max mode: exhaustive options, payload harvesting, AAAA pivot and catalog sweep plumbing',()=>{
  // Exhaustive controls: 4 rounds and a 600 budget are offered and the
  // engine clamps accept them — while the defaults stay 2 / 150.
  assert.match(html,/Math\.min\(4, Math\.max\(1, Number\(ctx\.options\.deepRounds\) \|\| 2\)\)/);
  assert.match(html,/Math\.min\(600, Math\.max\(20, Number\(ctx\.options\.deepBudget\) \|\| 150\)\)/);
  assert.match(html,/<option value="4">4 — seeds \+ three discovery waves<\/option>/);
  assert.match(html,/<option value="600">600 — exhaustive<\/option>/);
  assert.match(html,/<option value="2" selected>2 — seeds \+ one discovery wave<\/option>/);
  assert.match(html,/<option value="150" selected>150 — balanced<\/option>/);
  // Payload harvesting: child response payloads are re-scanned locally with
  // the shared extractor and matches become candidates that name the
  // reporting source. Phones are deliberately excluded (bare digit runs in
  // JSON are usually IDs, not phone numbers) and the engine has no
  // discover("phone", …) call anywhere.
  assert.match(html,/function harvestPayloadEntities\(/);
  assert.match(html,/reported in the " \+ s\.name \+ " response — a lead, not a link/);
  assert.match(html,/numbers are deliberately NOT harvested from payloads/);
  assert.doesNotMatch(html,/discover\("phone"/);
  // AAAA answers pivot to IPv6 like A answers pivot to IPv4.
  assert.match(html,/AAAA record resolved for this domain/);
  // URL hosts seed domain checks in the engine AND appear as removable
  // chips, so pre-send exclusion matches what the engine would run.
  assert.match(html,/const urlHosts = new Set\(\);/);
  // DuckDuckGo results are kept as attributes, not discarded.
  assert.match(html,/label: "web mention"/);
  // Catalog sweep: opt-in select, reuses the standalone adapters AFTER the
  // rounds, candidates stay attributes + provenance — never graph nodes.
  assert.match(html,/id="deep-catalogs"/);
  assert.match(html,/deepSweep: selected === "deep" \? \(\$\("deep-catalogs"\)\?\.value \|\| "off"\) : "off",/);
  assert.match(html,/await wmnLookup\(sctx\);/);
  assert.match(html,/await integratedCatalogLookup\(sctx, "maigret"\);/);
  assert.match(html,/await holeheLookup\(hctx\);/);
  assert.match(html,/catalog candidate \(unverified\)/);
  assert.match(html,/unknown — unknown is not negative/);
  assert.match(html,/sweep candidates \(unverified\)/);
  assert.doesNotMatch(html,/do not fan out inside Deep rounds/);
  // Disclosure rewritten in lockstep: pivot rounds stay catalog-free and the
  // sweep is a separate, explicitly bounded phase whose "All" mode discloses
  // that unverified discovered candidates can be swept (fix-spec §3).
  assert.match(html,/Pivot rounds run the matching base modules; the standalone Username module's automatic URL-status catalog is not re-run inside each pivot round/);
  assert.match(html,/Focused sweeps the pasted seed handles/);
  assert.match(html,/which can include unverified candidates discovered during the investigation/);
});

test('practitioner expansion is ported: text/crypto modules, universal RDAP and the advanced workbench layer',()=>{
  assert.ok(fs.existsSync(path.join(__dirname,'..','server','catalog','rdap-services.cjs')),'rdap snapshot module ships');
  assert.match(html,/async function text\(ctx\)/);
  // The crypto module function is named cryptoModule (impl key stays "crypto")
  // so it never shadows the global Web Crypto the image module hashes with.
  assert.match(html,/async function cryptoModule\(ctx\)/);
  assert.doesNotMatch(html,/async function crypto\(ctx\)/);
  assert.match(html,/impl = \{ username: username, email: email, ip: network, phone: phone, image: image, text: text, crypto: cryptoModule, deep: deep \};/);
  assert.match(html,/function extractEntities\(/);
  assert.match(html,/async function universalRdap\(ctx, host\)/);
  assert.match(html,/async function subdomainProbe\(ctx, domain\)/);
  assert.match(html,/SUBDOMAIN_WORDS = \[/);
  assert.match(html,/hub\.docker\.com\/v2\/users\//);
  assert.match(html,/users\.roblox\.com\/v1\/usernames\/users/);
  assert.match(html,/speedrun\.com\/api\/v1\/users\?lookup=/);
  assert.match(html,/api\.blockchair\.com\//);
  assert.match(html,/"\/rdap-domain"/);
  assert.match(html,/command-palette/);
  assert.match(html,/lattice\.pins\.v1/);
  assert.match(html,/mountEntityMap/);
  assert.match(html,/mountEntitySection/);
  assert.match(html,/exportHtmlReport/);
  assert.match(html,/pivotTo/);
  const registry=fs.readFileSync(path.join(__dirname,'..','server','catalog','registry.cjs'),'utf8');
  for(const id of ['crypto.blockchair','crypto.manual','text.extractor','text.dorks','network.rdap-universal','network.subdomains','username.docker','username.roblox','username.speedrun'])assert.ok(registry.includes(`entry('${id}'`),id);
  assert.doesNotMatch(registry,/api[_-]?key|secret/i);
  for(const marker of ['Domain registry RDAP (IANA bootstrap)','Local entity extractor','Blockchair address summary'])assert.ok(registry.includes(marker),marker);
});

test('deep investigation is ported: pivot chaining with guards, budget and honesty',()=>{
  // Engine: pivot orchestration, freemail/role guards, budget + round caps.
  assert.match(html,/async function deep\(ctx\)/);
  assert.match(html,/DEEP_FREEMAIL = new Set\(\[/);
  assert.match(html,/DEEP_ROLE_LOCALS = new Set\(\[/);
  assert.match(html,/email local part — handle reuse is a guess, not a link/);
  assert.match(html,/domain from email address \(not a freemail provider\)/);
  assert.match(html,/A record resolved for this domain/);
  assert.match(html,/stoppedReason = "budget"/);
  assert.match(html,/deepRounds/);assert.match(html,/deepBudget/);
  assert.match(html,/candidate — verify — never a confirmed link|never a confirmed link/);
  // Findings never merge identity: honesty text and conflict copy ship.
  assert.match(html,/differing values are kept side by side rather than merged/);
  assert.match(html,/conflicting values are shown side by side — never merged/);
  assert.match(html,/corroboration, not proof/);
  // UI: module registration, live seed chips, controls, graph + profile + console.
  assert.match(html,/id: "deep",\s*\n\s*label: "Deep Dive"/);
  assert.match(html,/id="deep-option"/);assert.match(html,/id="deep-rounds"/);assert.match(html,/id="deep-budget"/);
  assert.match(html,/id="deep-seeds"/);assert.match(html,/renderDeepSeeds/);
  assert.match(html,/function renderDeep\(root, r\)/);
  assert.match(html,/ig-node/);assert.match(html,/deep-tiles/);assert.match(html,/deep-console/);
  assert.match(html,/Open in "/); // pivot button template
  // Module-count disclosure follows the ninth tool (older 07/08 counts are gone).
  assert.doesNotMatch(html,/07 MODULES/);
  assert.doesNotMatch(html,/08 MODULES/);
  assert.match(html,/08 LOOKUP MODULES|8 lookups/);
  assert.match(html,/id: "deep"[\s\S]{0,400}label: "Deep Dive"/);
});

test('person mode is ported: name and street-address seeds with honest pivot labeling',()=>{
  // Classification: names and street addresses are recognized seeds, per line.
  assert.match(html,/if \(k === "name" \|\| k === "address"\) seedPush\(k, \[t\]\);/);
  assert.match(html,/return "address"/);assert.match(html,/return "name"/);
  // Engine: inline person pivots — guess-tier variants, GitHub, DDG, OSM.
  assert.match(html,/async function personSeedChecks\(f, roundNow, discoveries\)/);
  assert.match(html,/handle variant of the name — reuse is a guess, not a link/);
  assert.match(html,/GitHub profile-search hit for the name — unverified candidate/);
  assert.match(html,/Web exact-phrase search \(DuckDuckGo\)/);
  assert.match(html,/Address geocoding \(OpenStreetMap\)/);
  assert.match(html,/geocoded to a mapped place/);
  assert.match(html,/module: null, label: "person \/ organization name"/);
  assert.match(html,/module: null, label: "street address"/);
  // No-seed input explains itself instead of silently doing nothing.
  assert.match(html,/No usable starting identifiers were found in this input\./);
  // Web search toggle: on by default, ToS caveat surfaced in the UI.
  assert.match(html,/id="deep-web-search"/);
  assert.match(html,/deepWebSearch: \$\("deep-web-search"\)\?\.value !== "off"/);
  assert.match(html,/outside the engine's published terms of use/);
  assert.match(html,/no keyless resident or ownership lookup/);
  // Text-mode source parsing (search-engine HTML) degrades to empty, not error.
  assert.match(html,/if \(options\.text\) \{/);
  // Registry contracts for the three person-mode sources.
  const reg=fs.readFileSync(path.join(__dirname,'..','server','catalog','registry.cjs'),'utf8');
  assert.match(reg,/deep\.github-name/);assert.match(reg,/deep\.osm-address/);assert.match(reg,/deep\.web-phrase/);
  assert.match(reg,/lite\.duckduckgo\.com/);
});


test('no unload listeners (blocked by Chromium permissions policy, keeps pages out of back/forward cache); history lock is released on pagehide',()=>{
  const files=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()){if(e.name!=='vendor')walk(p);}else if(p.endsWith('.js'))files.push(p);}};
  walk(path.join(__dirname,'..','frontend'));walk(path.join(__dirname,'..','shared'));
  for(const f of files){const s=fs.readFileSync(f,'utf8');assert.doesNotMatch(s,/addEventListener\(\s*["']unload["']/,path.relative(path.join(__dirname,'..'),f));assert.doesNotMatch(s,/\bonunload\s*=/,f);}
  const h=fs.readFileSync(path.join(__dirname,'..','frontend','insights','history-and-retention.js'),'utf8');
  assert.match(h,/addEventListener\("pagehide", __lattice_env\.relinquishHistoryLock\)/);
  assert.match(h,/addEventListener\("pageshow",e=>\{if\(e\.persisted\)\{__lattice_env\.historyLockPageActive=true; __lattice_env\.acquireHistoryLock\(\);\}\}\)/);
});

test('1.0 debug pass: long subjects stay headings, findings summaries end with one period, phone tab strip keeps the selected tab in view, run picker is not stretched', () => {
  const R = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  // Risk Intelligence: a pasted Deep Dive / Text subject is clamped to two lines with the full text as a tooltip.
  assert.match(R('frontend/insights/risk-view.js'), /class="ri-brief-subject" title="' \+ esc\(r\.query\)/);
  assert.match(R('frontend/styles/risk-intelligence.css'), /\.ri-brief h2\.ri-brief-subject \{[^}]*-webkit-line-clamp: 2;[^}]*overflow: hidden;/);
  // Result head: three lines, full query on hover.
  assert.match(R('frontend/workbench/result-layout.js'), /N\("h2", "rv-query", [^)]*\), r\.query \? \{ title: String\(r\.query\)\.slice\(0, 2000\) \}/);
  assert.match(R('frontend/styles/results.css'), /\.rv \.rv-query \{ display: -webkit-box;[^}]*-webkit-line-clamp: 3;/);
  // Findings: "…before any conclusion.." came from a value that already ended a sentence.
  const src = R('frontend/insights/findings-model.js');
  assert.match(src, /\.replace\(\/\(\[\.!\?…\]\)\\\.\$\/, "\$1"\)/);
  const tidy = (t) => t.replace(/([.!?…])\.$/, '$1');
  assert.equal(tidy('Note: each must be checked separately before any conclusion..'), 'Note: each must be checked separately before any conclusion.');
  assert.equal(tidy('Returned fields — A: 1.'), 'Returned fields — A: 1.');
  // Insights tab strip at phone widths: only the strip scrolls to the selected tab.
  const nav = R('frontend/insights/navigation.js');
  assert.match(nav, /strip\.scrollLeft = Math\.max\(0, left - \(strip\.clientWidth - on\.offsetWidth\) \/ 2\)/);
  assert.doesNotMatch(nav, /scrollIntoView/);
  // Selected-run picker: label column fixed, select next to it (was an auto column that pushed it far right).
  assert.match(R('frontend/styles/product-workspace.css'), /\.insights-run-context \{ display: grid; grid-template-columns: 128px minmax\(0, 640px\);/);
  // Deep Dive Investigation facts fit one row at desktop (5 facts, 170px minimum).
  assert.match(R('frontend/styles/results.css'), /\.rv \.rv-fact-grid \{ display: grid; grid-template-columns: repeat\(auto-fill, minmax\(min\(100%, 170px\), 1fr\)\);/);
});
