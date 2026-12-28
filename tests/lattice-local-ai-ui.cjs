'use strict';
// Local AI in a real browser against the real local server (temporary data
// folder) and a mock Ollama on 127.0.0.1. Lookups are synthetic
// (tests/fixtures/watchlist-mock.js); every request that would leave the
// machine is blocked.
const test = require('node:test'), assert = require('node:assert/strict'), { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), http = require('node:http'), { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..'), MOCK = fs.readFileSync(path.join(__dirname, 'fixtures', 'watchlist-mock.js'), 'utf8');
let browser, child, base, dataDir, model;
const seen = [];
const REPLY = 'Summary\nXposedOrNot reports the address in the ExampleForum breach, metadata only [F1]. GitHub returned a public profile with a blog link [F2]. The GitHub profile belongs to Alex Rivera [F2].\nUnknowns\nEmailRep was unavailable, so its result is unknown [F4].\nCaveats\nThese are leads, not identity verification.';

test.before(async () => {
  model = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ url: req.url, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] }));
      setTimeout(() => res.end(JSON.stringify({ message: { role: 'assistant', content: REPLY }, done: true })), 400);
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-local-ai-ui-'));
  child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dataDir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
  const launch = { headless: true, args: ['--no-sandbox'] }; if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(launch);
});
test.after(async () => { await browser?.close(); child?.kill(); await new Promise((r) => (child ? child.once('exit', r) : r())); model?.closeAllConnections?.(); await new Promise((r) => model.close(r)); fs.rmSync(dataDir, { recursive: true, force: true }); });

async function open(width = 1280) {
  const c = await browser.newContext({ acceptDownloads: true, viewport: { width, height: width < 500 ? 844 : 900 } }), p = await c.newPage(), errors = [], external = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', (r) => { const u = r.request().url(); if (/^(about|data|blob):/.test(u) || new URL(u).origin === base) return r.continue(); external.push(u); return r.abort(); });
  await p.goto(base + '/#workbench');
  await p.locator('#module-nav').waitFor({ state: 'visible' });
  await p.waitForFunction(() => window.LatticeInsights?.getHistoryAccess() === 'held' && window.LatticeLocalAI && window.LatticeWatchlist);
  await p.evaluate(MOCK);
  return { c, p, errors, external };
}
async function openLocalAI(p, width) {
  await p.locator(width < 500 ? '#settings-mobile' : '#settings-btn').click();
  await p.locator('#settings-dialog[open]').waitFor();
  await p.locator('#settings-tab-local-ai').scrollIntoViewIfNeeded();
  await p.locator('#settings-tab-local-ai').click();
  await p.locator('#settings-lai-status').waitFor({ state: 'attached' });
}
async function lookup(p, mod, q) {
  await p.locator('#module-nav [data-module-id="' + mod + '"]').click();
  if (!(await p.locator('#target-input').isVisible())) await p.getByRole('button', { name: /New search|Edit search|New lookup/ }).first().click();
  await p.locator('#target-input').fill(q);
  await p.locator('#scan-button').click();
  await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden);
}

test('Settings > Local AI: off by default, public host refused, Find models, Save and Test against a mock Ollama', async () => {
  const { c, p, errors, external } = await open();
  await openLocalAI(p, 1280);
  assert.equal(await p.locator('#settings-lai-enabled').isChecked(), false, 'off by default');
  assert.match(await p.locator('#settings-lai-status').textContent(), /^Off/);
  // Public host refused.
  await p.locator('#settings-lai-url').fill('http://203.0.113.10:11434');
  await p.locator('#settings-lai-save').click();
  await p.waitForFunction(() => /private network|Public hosts/.test(document.getElementById('settings-lai-status')?.textContent || ''));
  await p.locator('#settings-lai-url').fill('http://127.0.0.1:' + model.address().port);
  await p.locator('#settings-lai-find').click();
  await p.locator('#settings-lai-chips .lai-chip').first().waitFor();
  assert.deepEqual(await p.locator('#settings-lai-chips .lai-chip').allTextContents(), ['llama3.2:latest', 'qwen2.5:7b']);
  await p.locator('#settings-lai-chips .lai-chip', { hasText: 'llama3.2:latest' }).click();
  assert.equal(await p.locator('#settings-lai-model').inputValue(), 'llama3.2:latest');
  await p.locator('#settings-lai-save').click();
  await p.waitForFunction(() => /Saved/.test(document.getElementById('settings-lai-status')?.textContent || ''));
  await p.locator('label[for="settings-lai-enabled"]').click();
  await p.waitForFunction(() => /^On · Ollama · llama3\.2:latest/.test(document.getElementById('settings-lai-status')?.textContent || ''));
  await p.locator('#settings-lai-test').click();
  await p.waitForFunction(() => /^Connected/.test(document.getElementById('settings-lai-result')?.textContent || ''));
  assert.match(await p.locator('#settings-lai-result').textContent(), /llama3\.2:latest is available/);
  assert.equal(await p.locator('#settings-lai-result').getAttribute('data-state'), 'valid');
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  await c.close();
});

test('Summarize with local AI on a result: label, citations, removed identity claim, findings below; then a case summary in the report', async () => {
  const { c, p, errors, external } = await open();
  await lookup(p, 'email', 'alex.rivera@example.com');
  const sec = p.locator('[data-lai-section="result"]');
  await sec.waitFor();
  assert.match(await sec.locator('.lai-state').textContent(), /On · llama3\.2:latest/);
  const before = seen.length;
  await sec.locator('[data-lai-summarize="result"]').click();
  await sec.locator('.lai-wait .pulse-indicator').waitFor({ state: 'attached' });
  await sec.locator('[data-lai-result]').waitFor({ timeout: 15000 });
  assert.equal((await sec.locator('[data-lai-label]').textContent()).trim(), 'AI-generated from the findings below, may be wrong');
  const cites = await sec.locator('.lai-cite').allTextContents();
  assert.ok(cites.includes('F1') && cites.includes('F2') && cites.includes('F4'), 'citations shown: ' + cites.join(','));
  const summary = await sec.locator('.lai-summary').textContent();
  assert.doesNotMatch(summary, /belongs to Alex Rivera/, 'identity assertion stripped');
  assert.match(await sec.locator('.lai-removed summary').textContent(), /1 sentence was removed/);
  assert.equal(await sec.locator('.lai-findings').evaluate((d) => d.open), false);
  await sec.locator('.lai-cite', { hasText: 'F2' }).first().click();
  assert.equal(await sec.locator('.lai-findings').evaluate((d) => d.open), true, 'a citation opens the findings');
  assert.match(await sec.locator('.lai-finding-list li[id$="-F2"]').textContent(), /GitHub/);
  assert.match(await sec.locator('.lai-finding-list li[id$="-F4"]').textContent(), /Unknown[\s\S]*EmailRep[\s\S]*unknown, not negative/);
  // What the model got: redacted structured findings with IDs, sent once, never raw credentials.
  const chat = seen.slice(before).filter((x) => x.url === '/api/chat');
  assert.equal(chat.length, 1);
  assert.match(chat[0].body, /\\"id\\":\\"F1\\"/);
  assert.match(chat[0].body, /ExampleForum/);

  // Cases: summarize and include the summary in the case report.
  await p.locator('[data-lattice-view="cases"]').click();
  await p.locator('#case-title-new').fill('Demo: forum tip');
  await p.getByRole('button', { name: 'Create case' }).click();
  await p.locator('[data-case-pick]').evaluateAll((a) => a.forEach((x) => { x.checked = true; }));
  await p.getByRole('button', { name: 'Add selected' }).click();
  const cs = p.locator('[data-lai-case]');
  await cs.locator('[data-lai-summarize="case"]').click();
  await cs.locator('[data-lai-result]').waitFor({ timeout: 15000 });
  assert.equal((await cs.locator('[data-lai-label]').textContent()).trim(), 'AI-generated from the findings below, may be wrong');
  assert.equal(await p.locator('#lai-case-include').isChecked(), true);
  const caseChat = seen.filter((x) => x.url === '/api/chat').pop();
  assert.match(caseChat.body, /Summarize this case/);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-case-report="export"]').click()]);
  const html = fs.readFileSync(await dl.path(), 'utf8');
  assert.match(html, /<h2>AI summary<\/h2>/);
  assert.match(html, /AI-generated from the findings below, may be wrong/);
  assert.match(html, /href="#ai-F1"/);
  assert.doesNotMatch(html, /belongs to Alex Rivera/);
  await p.locator('#lai-case-include').uncheck();
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.locator('[data-case-report="export"]').click()]);
  assert.doesNotMatch(fs.readFileSync(await dl2.path(), 'utf8'), /<h2>AI summary<\/h2>/, 'the AI section is optional');
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  await c.close();
});

test('Watchlist: Summarize what changed for a check, and the summary panel fits at 390px', async () => {
  const { c, p, errors, external } = await open(390);
  await lookup(p, 'email', 'alex.rivera@example.com');
  const box = await p.locator('[data-lai-section="result"]').boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'summary section fits at 390px');
  await p.locator('[data-watch-result]').click();
  await p.evaluate(() => { window.__watchMock.version = 2; });
  await p.evaluate(() => window.LatticeWatchlist.open());
  await p.locator('[data-watch-check]').first().click();
  await p.waitForFunction(() => { const w = window.LatticeWatchlist.list()[0]; return w && w.lastChange && !w.lastChange.baseline && !window.LatticeWatchlist.isChecking(); }, null, { timeout: 20000 });
  await p.locator('[data-watch-ai]').first().click();
  const out = p.locator('[data-watch-ai-out] [data-lai-result]');
  await out.waitFor({ timeout: 15000 });
  const watchChat = seen.filter((x) => x.url === '/api/chat').pop();
  assert.match(watchChat.body, /what changed since the last Watchlist check/);
  assert.match(watchChat.body, /DemoShop/);
  const ob = await out.boundingBox();
  assert.ok(ob.x >= 0 && ob.x + ob.width <= 390, 'watch summary fits at 390px');
  // Settings > Local AI at 390px: no sideways overflow.
  await openLocalAI(p, 390);
  const fit = await p.evaluate(() => { const e = document.querySelector('#settings-dialog .settings-panes'); return e.scrollWidth <= e.clientWidth + 1; });
  assert.equal(fit, true, 'Local AI pane has no sideways overflow at 390px');
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  await c.close();
});
