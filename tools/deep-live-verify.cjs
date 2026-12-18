// Live verification of Deep Investigation mode through the served interface.
// Spawns local-proxy.cjs (real network), drives the real UI, and reports what
// actually happened. Not part of the offline suites — run on demand:
//   node tools/deep-live-verify.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = 3987;
const SHOT = path.join(process.env.TEMP || ROOT, 'lattice-deep-live.png');

(async () => {
  const proxy = spawn('node', [path.join(ROOT, 'local-proxy.cjs')], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  const baseUrl = `http://127.0.0.1:${PORT}`;
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    try {
      const res = await fetch(baseUrl + '/lattice.html');
      if (res.ok) up = true; else break;
    } catch (_) { await new Promise(r => setTimeout(r, 500)); }
  }
  if (!up) { console.error('local-proxy did not come up on :' + PORT); proxy.kill(); process.exit(1); }

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  p.on('pageerror', e => errors.push(String(e)));

  // Reveal the workbench (cold-start retry pattern).
  await p.goto(baseUrl + '/lattice.html', { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 6; i++) {
    try { await p.getByRole('link', { name: /Open workbench/ }).click({ force: true, timeout: 2500 }); } catch (_) {}
    try { await p.locator('#module-nav').waitFor({ state: 'visible', timeout: 2500 }); break; } catch (_) {}
  }
  if (!await p.locator('#module-nav').isVisible()) { console.error('workbench never revealed'); proxy.kill(); process.exit(1); }

  // Deep Dive module, real target mixing identifier kinds.
  await p.locator('#module-nav .nav-item').filter({ hasText: 'Deep Dive' }).click({ force: true });
  await p.locator('#deep-option').waitFor({ state: 'visible' });
  await p.locator('#deep-budget').selectOption('80');   // keep the live run bounded
  await p.locator('#target-area').fill('contact: lattice-probe@example.org — github.com/lattice-probe');
  await p.waitForFunction(() => document.querySelectorAll('#deep-seeds .deep-seed-chip').length >= 2, null, { timeout: 10000 });
  console.log('seed chips:', await p.locator('#deep-seeds .deep-seed-chip').allTextContents());

  await p.locator('#textarea-button').click();
  const done = await p.waitForFunction(
    () => (window.__latticeLatestResult || {}).source === 'deep' && document.querySelector('#status-box')?.hidden === true,
    null, { timeout: 420000 },
  ).then(() => true, () => false);
  if (!done) { console.error('deep run did not complete in 7 minutes'); await p.screenshot({ path: SHOT }); proxy.kill(); process.exit(1); }

  const summary = await p.evaluate(() => {
    const r = window.__latticeLatestResult;
    const inv = r.data.local.investigation;
    return {
      success: r.success, error: r.error || null,
      seeds: inv.seeds.length,
      findings: inv.findings.map(f => ({ kind: f.kind, value: f.value.length > 40 ? f.value.slice(0, 39) + '…' : f.value, round: f.round, conf: f.confidence, via: f.via.length })),
      edges: inv.edges.length,
      attributes: inv.attributes.slice(0, 12).map(a => a.label + ': ' + a.value + ' (' + a.source + ')'),
      rounds: inv.rounds, budget: inv.budget, stoppedReason: inv.stoppedReason,
      logLines: inv.log.length,
      sources: r.data.sources.length,
      okSources: r.data.sources.filter(s => s.status === 'ok').length,
      evidenceSample: (r.data.sources.find(s => s.evidence && s.evidence.host) || {}).evidence,
      honestyNode: !!document.querySelector('.deep-honesty'),
      graphNodes: document.querySelectorAll('.ig-node').length,
      graphEdges: document.querySelectorAll('.deep-edges path').length,
      tiles: document.querySelectorAll('.deep-tile').length,
      consoleRows: document.querySelectorAll('.deep-console div, .deep-console p, .deep-console li').length,
      profileText: (document.querySelector('.deep-profile')?.textContent || '').slice(0, 400),
    };
  });

  // Node click → discovery path (through the real UI).
  const node = p.locator('.ig-node').filter({ has: p.locator('small', { hasText: /handle|username/ }) }).first();
  let detailSnippet = '(no handle node)';
  if (await node.count()) {
    await node.click({ force: true });
    detailSnippet = (await p.locator('.deep-node-detail').textContent()).slice(0, 300);
  }
  // Scroll so the graph is centered in the screenshot.
  await p.locator('.deep-graph-wrap').scrollIntoViewIfNeeded().catch(() => {});
  await p.screenshot({ path: SHOT });

  console.log(JSON.stringify(summary, null, 1));
  console.log('handle node detail:', detailSnippet);
  console.log('pageerrors:', errors);
  console.log('screenshot:', SHOT, fs.existsSync(SHOT) ? '(' + fs.statSync(SHOT).size + ' bytes)' : '(MISSING)');

  await browser.close();
  proxy.kill();
  const bad = errors.length > 0 || summary.success !== true;
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
