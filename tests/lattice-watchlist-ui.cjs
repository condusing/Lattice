'use strict';
// Watchlist and case report in the real app, with synthetic lookups
// (tests/fixtures/watchlist-mock.js replaces LatticeEngine.run). No request
// leaves the test server.
const test = require('node:test'), assert = require('node:assert/strict'), { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { createServer } = require('node:http');
const root = path.join(__dirname, '..'), MOCK = fs.readFileSync(path.join(__dirname, 'fixtures', 'watchlist-mock.js'), 'utf8');
let base, browser;
const server = createServer((req, res) => { const u = req.url.split('?')[0], f = path.join(root, u === '/' ? 'lattice.html' : u); try { if (u.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(f)); } catch { res.statusCode = 404; res.end(); } });
test.before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] }); });
test.after(async () => { await browser?.close(); await new Promise((r) => server.close(r)); });

async function setup(width) {
  const c = await browser.newContext({ acceptDownloads: true, viewport: { width: width || 1280, height: 900 } });
  await c.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  const p = await c.newPage(), external = [], errors = [];
  p.on('request', (r) => { if (!/^(about|data|blob):/.test(r.url()) && new URL(r.url()).origin !== base) external.push(r.url()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', (r) => (/^(about|data|blob):/.test(r.request().url()) || new URL(r.request().url()).origin === base ? r.continue() : r.abort()));
  await p.goto(base + '#workbench');
  await p.locator('#module-nav').waitFor({ state: 'visible' });
  await p.waitForFunction(() => window.LatticeInsights?.getHistoryAccess() === 'held' && window.LatticeWatchlist);
  await p.evaluate(MOCK);
  return { c, p, external, errors };
}
const watches = (p) => p.evaluate(() => window.LatticeWatchlist.list());

test('add a watch, the scheduler runs the first check, Check now finds what is new, and the badge appears', async () => {
  const { c, p, external, errors } = await setup();
  try {
    await p.locator('[data-lattice-view="watchlist"]').click();
    assert.match(await p.locator('#lattice-dashboard').textContent(), /Checks run while Lattice is open\./);
    assert.equal(await p.locator('[data-watchlist-badge]').isHidden(), true, 'no badge before any news');
    await p.locator('#wl-query').fill('alex.rivera@example.com');
    await p.locator('#wl-interval-new').selectOption('daily');
    await p.locator('[data-watch-add] button[type=submit]').click();
    assert.equal((await watches(p)).length, 1);
    // A new watch is due at once: the in-app scheduler checks it without a click.
    await p.waitForFunction(() => { const w = window.LatticeWatchlist.list()[0]; return w && w.lastCheckedAt && !window.LatticeWatchlist.isChecking(); }, null, { timeout: 20000 });
    let w = (await watches(p))[0];
    assert.equal(w.lastChange.baseline, true, 'first check is the starting point');
    assert.equal(w.unread, 0);
    assert.equal(await p.locator('[data-watchlist-badge]').isHidden(), true);
    assert.match(await p.locator('.wl-card').textContent(), /First check saved as the starting point/);
    // Next state: a new breach and identifier; one source unavailable; one source back.
    await p.evaluate(() => { window.__watchMock.version = 2; });
    await p.locator('[data-watch-check]').click();
    await p.waitForFunction(() => { const w = window.LatticeWatchlist.list()[0]; return w.lastChange && !w.lastChange.baseline && !window.LatticeWatchlist.isChecking(); }, null, { timeout: 20000 });
    w = (await watches(p))[0];
    assert.deepEqual(w.lastChange.added.map((x) => x.kind + ':' + x.value).sort(), ['breach:DemoShop', 'identifier:alex.r@example.net']);
    assert.equal(w.lastChange.removed.length, 0, 'an unavailable source removes nothing');
    assert.ok(w.lastChange.cameBack >= 1, 'a source answering again is not news');
    await p.locator('[data-watchlist-badge]:not([hidden])').waitFor();
    assert.equal((await p.locator('[data-watchlist-badge]').textContent()).trim(), '1');
    assert.match(await p.locator('#lattice-toast').textContent(), /Watchlist: new for alex\.rivera@example\.com/);
    const card = p.locator('.wl-card');
    assert.match(await card.textContent(), /What\u2019s new since last check/);
    assert.match(await card.locator('.wl-whatsnew').textContent(), /DemoShop.*Breach date 2024-02-10/s);
    assert.match(await card.locator('.wl-whatsnew').textContent(), /Provider-reported/);
    assert.doesNotMatch(await card.textContent(), /deleted/i);
    // Each check is a normal History run, so Changes compares them.
    const runs = await p.evaluate(() => window.LatticeInsights.getRuns().filter((r) => r.query === 'alex.rivera@example.com').length);
    assert.equal(runs, 2);
    await card.locator('[data-watch-changes]').click();
    assert.match(await p.locator('#lattice-dashboard').textContent(), /alex\.rivera@example\.com/);
    assert.equal(await p.locator('[data-lattice-view="changes"]').getAttribute('aria-current'), 'page');
    // Opening the Watchlist again marks the news as read.
    await p.locator('[data-lattice-view="watchlist"]').click();
    await p.locator('[data-watchlist-badge][hidden]').waitFor({ state: 'attached' });
    assert.equal((await watches(p))[0].unread, 0);
    const calls = await p.evaluate(() => window.__watchMock.calls);
    assert.equal(calls.length, 2);
    assert.ok(calls.every((x) => x.background), 'checks ran in the background through the engine');
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
  } finally { await c.close(); }
});

test('Watch on a result uses it as the baseline; a form lookup is never run alongside a check', async () => {
  const { c, p, errors } = await setup();
  try {
    await p.locator('#module-nav [data-module-id="email"]').click();
    await p.locator('#target-input').fill('alex.rivera@example.com');
    await p.locator('#scan-button').click();
    await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden);
    const btn = p.locator('[data-watch-result]');
    assert.equal((await btn.textContent()).trim(), 'Watch');
    await btn.click();
    assert.equal((await btn.textContent()).trim(), 'Watching');
    assert.equal(await btn.getAttribute('aria-pressed'), 'true');
    const w = (await watches(p))[0];
    assert.equal(w.module, 'email');
    assert.ok(w.lastCheckedAt && w.baseline && w.baseline.items.length, 'the result on screen is the starting point');
    assert.equal(w.interval, 'weekly');
    // Not due yet: no extra lookup.
    await p.waitForTimeout(2000);
    assert.equal(await p.evaluate(() => window.__watchMock.calls.length), 1);
    // Concurrency: a check refuses to start while a form lookup runs.
    const refused = await p.evaluate(async () => {
      const slow = window.LatticeEngine.run;
      let release;
      window.LatticeEngine.run = (m, q, o) => new Promise((r) => { release = () => r(slow(m, q, o)); });
      document.getElementById('target-input').value = 'other@example.com';
      document.getElementById('scan-form').requestSubmit();
      await new Promise((r) => setTimeout(r, 50));
      const res = await window.LatticeWorkbench.runBackground('email', 'alex.rivera@example.com');
      release();
      window.LatticeEngine.run = slow;
      return res;
    });
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, 'busy');
    await p.waitForFunction(() => !window.LatticeWorkbench.isRunning());
    // A form lookup started during a check cancels it; the check is retried later.
    const cancelled = await p.evaluate(async () => {
      const job = window.LatticeWorkbench.runBackground('email', 'alex.rivera@example.com');
      await new Promise((r) => setTimeout(r, 20));
      document.getElementById('target-input').value = 'third@example.com';
      document.getElementById('scan-form').requestSubmit();
      return job;
    });
    assert.equal(cancelled.ok, false);
    assert.equal(cancelled.reason, 'cancelled');
    await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden);
    // Clicking Watching on a watched result opens the Watchlist.
    await p.evaluate(() => { document.getElementById('target-input').value = 'alex.rivera@example.com'; document.getElementById('scan-form').requestSubmit(); });
    await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && window.__latticeLatestResult?.query === 'alex.rivera@example.com');
    assert.equal((await p.locator('[data-watch-result]').textContent()).trim(), 'Watching');
    await p.locator('[data-watch-result]').click();
    assert.equal(await p.locator('[data-lattice-view="watchlist"]').getAttribute('aria-current'), 'page');
    assert.equal((await watches(p)).length, 1, 'no duplicate watch');
    assert.deepEqual(errors, []);
  } finally { await c.close(); }
});

test('a case exports as one self-contained report, and Print opens it and calls print', async () => {
  const { c, p, external, errors } = await setup();
  try {
    for (const [mod, q] of [['email', 'alex.rivera@example.com'], ['username', 'alexr_demo']]) {
      await p.locator('#module-nav [data-module-id="' + mod + '"]').click();
      if (!(await p.locator('#target-input').isVisible())) await p.getByRole('button', { name: /New search|Edit search|New lookup/ }).first().click();
      await p.locator('#target-input').fill(q);
      await p.locator('#scan-button').click();
      await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden);
    }
    await p.locator('[data-lattice-view="cases"]').click();
    await p.locator('#case-title-new').fill('Demo: forum tip <b>x</b>');
    await p.getByRole('button', { name: 'Create case' }).click();
    await p.locator('[data-case-pick]').evaluateAll((a) => a.forEach((x) => { x.checked = true; }));
    await p.getByRole('button', { name: 'Add selected' }).click();
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-case-report="export"]').click()]);
    assert.match(dl.suggestedFilename(), /^lattice-case-report-demo-forum-tip-b-x-b-\d{4}-\d\d-\d\d\.html$/);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lt-report-')), 'r.html');
    await dl.saveAs(file);
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /Demo: forum tip &lt;b&gt;x&lt;\/b&gt;/);
    assert.match(html, /2 subjects/);
    assert.match(html, /alex\.rivera@example\.com/);
    assert.match(html, /alexr_demo/);
    assert.match(html, /ExampleForum/);
    assert.match(html, /Source results are leads, not identity verification/);
    assert.match(html, /Lattice \d+\.\d+\.\d+/);
    assert.ok(!/<script|<link\b|<img|\ssrc=|url\(/i.test(html), 'no scripts or remote assets');
    const [pop] = await Promise.all([c.waitForEvent('page'), p.locator('[data-case-report="print"]').click()]);
    await pop.waitForLoadState();
    assert.match(await pop.title(), /Demo: forum tip <b>x<\/b> — Lattice case report/);
    await pop.waitForFunction(() => window.__printed >= 1, null, { timeout: 5000 });
    // Readable at phone width.
    await pop.setViewportSize({ width: 390, height: 844 });
    assert.ok(await pop.evaluate(() => document.documentElement.scrollWidth <= 391), 'no sideways scroll at 390px');
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
  } finally { await c.close(); }
});

test('Watchlist fits at 390px in light and dark', async () => {
  for (const theme of ['light', 'dark']) {
    const { c, p, errors } = await setup(390);
    try {
      await p.evaluate((t) => document.documentElement.setAttribute('data-lattice-theme', t), theme);
      await p.evaluate(() => window.LatticeWatchlist.add('username', 'alexr_demo', null, 'manual'));
      await p.locator('#module-nav [data-lattice-view="watchlist"]').evaluate((e) => e.click());
      await p.locator('.wl-card').waitFor();
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), theme + ': no sideways scroll');
      assert.match(await p.locator('.wl-card').textContent(), /Manual checks only/);
      assert.deepEqual(errors, []);
    } finally { await c.close(); }
  }
});
