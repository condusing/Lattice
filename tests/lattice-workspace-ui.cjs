'use strict';
// Investigation workflow in Chromium against the real loopback server:
// lookup -> Add to case -> workspace (overview, graph exploration, entities,
// links with confirm, evidence, timeline, notes, compare, export) -> reload
// and reopen; Deep Dive results enter cases the same way; provider health
// view; light, dark and 390 px layouts without horizontal overflow.
// Synthetic identifiers only; every non-loopback request is blocked.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
let child, browser, base, dir;

async function freePort() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-ws-'));
  const port = await freePort(); base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 50)); }
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
test.after(async () => { await browser?.close(); child?.kill(); });

async function open(viewport) {
  const c = await browser.newContext({ viewport: viewport || { width: 1280, height: 900 }, acceptDownloads: true }), p = await c.newPage(), errors = [], external = [];
  p.on('pageerror', e => errors.push(String(e)));
  p.on('request', r => { if (new URL(r.url()).origin !== base) external.push(r.url()); });
  await p.route('**/*', r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
  await p.goto(base + '/#workbench');
  await p.locator('#module-nav').waitFor({ state: 'visible' });
  await p.waitForFunction(() => window.LatticeInsights?.getHistoryAccess() === 'held' && window.LatticeWorkspace);
  return { c, p, errors, external };
}
async function textRun(p, value) {
  await p.locator('#module-nav [data-module-id="text"]').click();
  await p.locator('#target-area').fill(value);
  const n = await p.evaluate(() => window.LatticeInsights.getRuns().length);
  await p.locator('#textarea-button').click();
  await p.waitForFunction(n => window.LatticeInsights.getRuns().length === n + 1 && !window.LatticeWorkbench.isRunning(), n);
}
async function addToCase(p, name, existing) {
  await p.locator('[data-add-to-case]').click();
  const dlg = p.locator('#ws-add-dialog');
  await dlg.waitFor({ state: 'visible' });
  if (existing) await dlg.getByText(existing, { exact: true }).click();
  else { await dlg.locator('input[aria-label="New case name"]').fill(name); }
  await dlg.getByRole('button', { name: 'Add', exact: true }).click();
  await dlg.waitFor({ state: 'detached' });
}
async function openCase(p, title) {
  await p.locator('[data-lattice-view="cases"]').click();
  await p.locator('[data-case-open]', { hasText: title }).click();
  await p.locator('[data-investigation-root] .ws-tabs').waitFor();
}
const tab = (p, id) => p.locator(`[data-investigation-root] [data-ws-tab="${id}"]`).click();
async function noOverflow(p) { return p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); }

test('lookup -> Add to case -> workspace -> explore -> annotate -> export -> reopen', async () => {
  const { c, p, errors, external } = await open();
  try {
    await textRun(p, 'Contact jane.doe@example.org or j.doe@gmail.com, handle @janedoe, site https://janedoe.example.net/about and wallet 0x' + 'ab'.repeat(20));
    await addToCase(p, 'Synthetic investigation');
    await textRun(p, 'Second note mentions jdoe+news@gmail.com and https://shop.example.com/x');
    await addToCase(p, null, 'Synthetic investigation');
    await openCase(p, 'Synthetic investigation');
    const root = p.locator('[data-investigation-root]');
    assert.ok(Number(await root.locator('.ws-stat strong').first().textContent()) >= 6, 'entities imported');
    assert.match(await root.locator('.ws-save').textContent(), /Saved|Workspace created/);
    // Entities: dedupe + domains from rules.
    await tab(p, 'entities');
    const rows = await root.locator('.ws-table tbody tr').allTextContents();
    assert.ok(rows.some(r => /jane\.doe@example\.org/.test(r)));
    assert.ok(rows.some(r => /example\.org/.test(r) && /Domain/.test(r)));
    assert.equal(rows.filter(r => /jane\.doe@example\.org/.test(r)).length, 1, 'one entity per identifier');
    // Links: Gmail rule is inferred, never confirmed automatically; confirm one candidate.
    await tab(p, 'links');
    const linkText = await root.locator('.ws-table tbody').textContent();
    assert.match(linkText, /possible same mailbox/); assert.match(linkText, /Inferred/);
    assert.doesNotMatch(linkText, /Analyst-confirmed/);
    p.once('dialog', d => d.accept('Checked the source page'));
    await root.locator('.ws-table tbody tr', { hasText: 'possible same mailbox' }).getByRole('button', { name: 'Confirm' }).click();
    await p.waitForFunction(() => /Analyst-confirmed/.test(document.querySelector('[data-investigation-root] .ws-table tbody').textContent));
    // Graph: renders and explores.
    await tab(p, 'graph');
    await root.locator('.ws-graph svg').first().waitFor();
    assert.ok(await root.locator('.ws-graph [data-node], .ws-graph g.lg-node, .ws-graph svg g').count() > 3);
    const from = root.locator('.ws-sel select').nth(0), to = root.locator('.ws-sel select').nth(1);
    await from.selectOption('email:j.doe@gmail.com');
    await to.selectOption('email:jdoe+news@gmail.com');
    await root.getByRole('button', { name: 'Shortest path' }).click();
    await root.locator('.ws-path li').first().waitFor();
    assert.ok(await root.locator('.ws-path li').count() >= 2);
    await root.getByRole('button', { name: 'Structure' }).click();
    await root.getByText('Most central').waitFor();
    // Notes and timeline.
    await tab(p, 'notes');
    await root.locator('textarea[aria-label="New note"]').fill('Follow up on <b>the</b> archive');
    await root.getByRole('button', { name: 'Save note' }).click();
    await root.locator('.ws-note-item p', { hasText: 'Follow up on <b>the</b> archive' }).waitFor();
    await tab(p, 'timeline');
    const tl = await root.locator('.ws-timeline').textContent();
    for (const t of ['lookup', 'evidence', 'entity', 'relationship', 'note', 'migration']) assert.match(tl, new RegExp(t));
    // Evidence snapshot.
    await tab(p, 'evidence');
    assert.equal(await root.locator('.ws-evidence').count(), 2);
    // Export JSON dossier.
    await tab(p, 'export');
    const [dl] = await Promise.all([p.waitForEvent('download'), root.getByRole('button', { name: 'Download JSON' }).click()]);
    const dossier = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    assert.equal(dossier.format, 'lattice.dossier.v1');
    assert.ok(dossier.relationships.every(r => r.provenance.length && r.confidence));
    assert.ok(dossier.relationships.some(r => r.classification === 'analyst-confirmed' && r.analyst));
    // Persisted to state.json through the local server; reopen after reload.
    const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    const stored = JSON.parse(state['lattice.investigations.v1']);
    assert.equal(Object.keys(stored.investigations).length, 1);
    await p.reload(); await p.locator('#module-nav').waitFor({ state: 'visible' });
    await p.waitForFunction(() => window.LatticeInsights?.getHistoryAccess() === 'held');
    await openCase(p, 'Synthetic investigation');
    await tab(p, 'notes');
    await root.locator('.ws-note-item p', { hasText: 'Follow up on' }).waitFor();
    await tab(p, 'timeline');
    assert.match(await root.locator('.ws-timeline').textContent(), /export/);
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
  } finally { await c.close(); }
});

test('Deep Dive results enter cases through the same button; comparison separates shared from inferred', async () => {
  const { c, p, errors } = await open();
  try {
    await p.locator('#module-nav [data-module-id="deep"]').click();
    await p.evaluate(() => window.LatticeWorkbench.renderResult({ id: 'deep-fixture-1', source: 'deep', query: 'janedoe', status: 'complete', completedAt: new Date().toISOString(), data: { sources: [{ name: 'GitHub', status: 'ok', data: {} }, { name: 'HIBP', status: 'rate_limited' }], local: { investigation: {
      seeds: ['n1'], findings: [{ id: 'n1', kind: 'handle', value: 'janedoe', round: 1, confidence: 'seed' }, { id: 'n2', kind: 'email', value: 'jane.doe@example.org', round: 2, confidence: 'reported' }, { id: 'n3', kind: 'domain', value: 'janedoe.dev', round: 2, confidence: 'candidate' }],
      edges: [{ id: 'e1', from: 'n1', to: 'n2', relation: 'commit email', via: 'GitHub', exactMatch: true }, { id: 'e2', from: 'n1', to: 'n3', relation: 'linked site', via: 'profile', confidence: 'candidate' }], attributes: [], budget: { used: 3, cap: 60, urlCatalog: 0 }, rounds: { configured: 1, executed: 1 }, stoppedReason: 'complete', sweep: null } } } }));
    await p.evaluate(() => { document.getElementById('results').hidden = false; const e = document.getElementById('empty-state'); if (e) e.hidden = true; });
    await p.locator('[data-add-to-case]').waitFor();
    await addToCase(p, 'Deep case');
    await openCase(p, 'Deep case');
    const root = p.locator('[data-investigation-root]');
    await tab(p, 'evidence');
    assert.match(await root.locator('.ws-evidence').textContent(), /unknown \(unavailable\)/);
    await tab(p, 'compare');
    await root.locator('select[aria-label="Case to compare"]').selectOption({ label: 'Synthetic investigation' });
    await root.getByRole('button', { name: 'Compare', exact: true }).click();
    await root.locator('.ws-verdict').waitFor();
    assert.equal(await root.locator('.ws-verdict').textContent(), 'Shared evidence found');
    const shared = await root.locator('.ws-basis-shared').first().textContent();
    assert.match(shared, /jane\.doe@example\.org/);
    await tab(p, 'overview');
    assert.match(await root.textContent(), /Related cases[\s\S]*Synthetic investigation/);
    assert.deepEqual(errors, []);
  } finally { await c.close(); }
});

test('provider health view, light/dark themes and 390 px layout without horizontal overflow', async () => {
  const { c, p, errors } = await open();
  try {
    await p.locator('[data-lattice-view="health"]').click();
    await p.locator('[data-health-updated]').filter({ hasNotText: 'Loading' }).waitFor();
    assert.ok(await p.locator('[data-health-empty], .ph-table').count() >= 1);
    assert.equal(await p.locator('#crumb-active').textContent(), 'Provider health');
    for (const theme of ['light', 'dark']) {
      await p.evaluate(t => { document.documentElement.dataset.latticeTheme = t; document.documentElement.setAttribute('data-theme', t); }, theme);
      await openCase(p, 'Synthetic investigation');
      for (const t of ['overview', 'graph', 'entities', 'links', 'timeline']) { await tab(p, t); assert.ok(await noOverflow(p), theme + ' ' + t); }
    }
    assert.deepEqual(errors, []);
  } finally { await c.close(); }
  const m = await open({ width: 390, height: 844 });
  try {
    await m.p.locator('[data-lattice-view="cases"]').click();
    await m.p.locator('[data-case-open]', { hasText: 'Synthetic investigation' }).click();
    await m.p.locator('[data-investigation-root] .ws-tabs').waitFor();
    for (const t of ['overview', 'graph', 'entities', 'links', 'evidence', 'timeline', 'notes', 'compare', 'export']) { await tab(m.p, t); assert.ok(await noOverflow(m.p), '390px ' + t); }
    await m.p.locator('[data-lattice-view="health"]').click();
    assert.ok(await noOverflow(m.p), '390px health');
    assert.deepEqual(m.errors, []);
  } finally { await m.c.close(); }
});
