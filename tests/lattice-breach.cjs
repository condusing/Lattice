'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');

const root = path.resolve(__dirname, '..');
let browser;
let server;
let proxyCalls;
let fixture = null;
let proxyPayloads = [];

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

test.before(async () => {
  const launch = { headless: true, args: ['--no-sandbox'] };
  if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(launch);
  server = createServer(async (req, res) => {
    
    if (req.url === '/proxy') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const payload = JSON.parse(raw);
      const url = String(payload.url || '');
      proxyCalls.push(url); proxyPayloads.push(payload);
      if (fixture) {
        const f = fixture(url, payload);
        if (f) {
          if (f.delay) await new Promise(r => setTimeout(r, f.delay));
          if (f.raw !== undefined) { res.writeHead(f.status || 200, {'content-type':'application/json', ...(f.headers || {})}); return res.end(f.raw); }
          if (f.headers) { res.writeHead(f.status || 200, {'content-type':'application/json', ...f.headers}); return res.end(JSON.stringify(f.body)); }
          return json(res, f.status || 200, f.body);
        }
      }
      if (url.includes('api.xposedornot.com')) {
        return json(res, 200, { breaches: ['Adobe'] });
      }
      if (url.includes('haveibeenpwned.com')) {
        if (url.includes('empty%40example.com')) return json(res, 404, { message: 'Not found' });
        return json(res, 200, [{
          Name: 'Adobe', Title: 'Adobe', Domain: 'adobe.com',
          BreachDate: '2013-10-04', AddedDate: '2013-12-04T00:00:00Z',
          ModifiedDate: '2013-12-04T00:00:00Z', DataClasses: ['Emails'],
        }]);
      }
      if (url.includes('api.intelbase.is')) {
        return json(res, 200, {
          data_breaches: { amount: 2, sources: 1, results: [{ source: { name: 'Fixture breach' } }] },
          stealer_logs: { count: 0, results: [] },
          meta: { cloaked: false },
        });
      }
      return json(res, 404, { message: 'unknown fixture' });
    }
    const file = req.url === '/' ? 'lattice.html' : req.url.slice(1);
    const target = path.join(root, file);
    if (!target.startsWith(root) || !fs.existsSync(target)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'application/octet-stream' });
    fs.createReadStream(target).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await browser?.close();
});

async function page() {
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await p.route('**/*',r=>new URL(r.request().url()).origin===`http://127.0.0.1:${server.address().port}`?r.continue():r.abort());
  await p.goto(`http://127.0.0.1:${server.address().port}/`+'#workbench', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.LatticeEngine && window.LatticeEngine.run);
  return p;
}


test('cross-module breach pass stays bounded and can be disabled without requests', async () => {
  proxyCalls = [];
  const p = await page();
  try {
    const result = await p.evaluate(() => window.LatticeEngine.run('text', 'Contact person@example.com', {
      useBreachChecks: false,
      useKeyed: true,
      getKey: async () => 'fixture-key',
    }));
    assert.equal(proxyCalls.length, 0);
    const record = result.data.sources.find((x) => x.name === 'Automatic cross-module breach checks');
    assert.equal(record.status, 'not_checked');
  } finally {
    await p.close();
  }
});



test('default-off and declined approval never contact breach providers', async () => {
  const p = await page();
  try {
    for (const mode of ['default', 'decline']) {
      proxyCalls = []; fixture = null;
      const result = await p.evaluate(mode => window.LatticeEngine.run('text', 'person@example.com', {
        useBreachChecks: mode === 'decline', confirmBreachEmails: async () => false,
      }), mode);
      assert.equal(proxyCalls.length, 0);
      assert.equal(result.data.sources.find(s => s.name === 'Automatic cross-module breach checks').status, 'not_checked');
    }
  } finally { await p.close(); }
});





test('deep nested email cannot bypass discovered-address consent', async () => {
  const p=await page(); proxyCalls=[]; fixture=url=>({status:404,body:{error:'not found'}});
  try {
    const r=await p.evaluate(()=>window.LatticeEngine.run('deep','person@example.com',{deepRounds:1,deepBudget:20,useKeyed:true,getKey:async()=> 'fixture-key',useBreachChecks:false,deepWebSearch:false}));
    assert.ok(r.data.sources.length > 0);
    assert.equal(proxyCalls.filter(url=>/xposedornot|haveibeenpwned|intelbase/.test(url)).length,0);
  } finally {fixture=null;await p.close();}
});


test('Workbench removes local-only and separate breach panels; engine local-only remains isolated', async () => {
  proxyCalls=[]; fixture=null;
  const p=await page();
  try {
    await p.locator('#module-nav').waitFor({state:'visible'});
    await p.locator('#module-nav').waitFor({state:'visible'});
    assert.equal(await p.locator('#opt-local-only').count(),0);
    assert.equal(await p.locator('#breach-option').count(),0);
    assert.equal(await p.locator('#opt-keyed').isVisible(),true);
    const result=await p.evaluate(()=>window.LatticeEngine.run('email','person@example.com',{localOnly:true}));
    assert.equal(proxyCalls.length,0);
    assert.equal(result.localOnly,true);
  } finally {await p.close();}
});



test('engine callers retain explicit approval unless automatic mode is requested', async () => {
  const p=await page();proxyCalls=[];fixture=null;
  try {
    const result=await p.evaluate(()=>window.LatticeEngine.run('text','other@example.com',{useBreachChecks:true}));
    assert.equal(proxyCalls.length,0);
    assert.equal(result.data.local.breachContext.enabled,false);
  } finally {await p.close();}
});




