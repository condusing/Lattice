// Hard-target demo: pseudonymous OPSEC professional "the grugq" through the
// served Deep Dive interface. Scratch demo on demand, not part of the suites:
//   node tools/hard-target-demo.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = 3991;
const SHOT = path.join(process.env.TEMP || ROOT, 'lattice-hard-target.png');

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

  // clear state, reveal workbench
  await p.goto(baseUrl + '/lattice.html', { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 6; i++) {
    try { await p.getByRole('link', { name: /Open workbench/ }).click({ force: true, timeout: 2500 }); } catch (_) {}
    try { await p.locator('#module-nav').waitFor({ state: 'visible', timeout: 2500 }); break; } catch (_) {}
  }
  if (!await p.locator('#module-nav').isVisible()) throw new Error('workbench never revealed');

  await p.locator('#module-nav .nav-item').filter({ hasText: 'Deep Dive' }).click({ force: true });
  await p.locator('#deep-option').waitFor({ state: 'visible' });

  const TARGET = 'the grugq';
  await p.locator('#target-area').fill(TARGET);
  await p.locator('#textarea-button').click();

  const done = await p.waitForFunction(
    () => (window.__latticeLatestResult || {}).source === 'deep' && document.querySelector('#status-box')?.hidden === true,
    null, { timeout: 480000 },
  ).then(() => true, () => false);
  if (!done) { console.error('hard-target run did not complete in 8 minutes'); await p.screenshot({ path: SHOT }); await browser.close(); proxy.kill(); process.exit(1); }

  const summary = await p.evaluate(() => {
    const r = window.__latticeLatestResult;
    const inv = r.data.local.investigation;
    const fmt = (f) => ({
      kind: f.kind, value: String(f.value).slice(0, 80), confidence: f.confidence,
      via: (f.via[0] && f.via[0].source || '').slice(0, 60),
    });
    return {
      success: r.success, error: r.error || null,
      seeds: inv.seeds.map(id => { const f = inv.findings.find(x => x.id === id); return f.kind + ':' + f.value; }),
      findings: inv.findings.length, edges: inv.edges.length, rounds: inv.rounds,
      budgetUsed: inv.budget, stoppedReason: inv.stoppedReason,
      allFindings: inv.findings.map(fmt),
      githubAttrs: inv.attributes.filter(a => /GitHub/.test(a.source)).slice(0, 12).map(a => a.label + ': ' + String(a.value).slice(0, 70)),
      webAttrs: inv.attributes.filter(a => /DuckDuckGo|Web/.test(a.source)).slice(0, 8).map(a => a.label + ': ' + String(a.value).slice(0, 70)),
      sources: r.data.sources.length, okSources: r.data.sources.filter(s => s.status === 'ok').length,
      logTail: inv.log.slice(-5).map(l => l.message.slice(0, 100)),
      graphNodes: document.querySelectorAll('.ig-node').length,
      graphEdges: document.querySelectorAll('.deep-edges path').length,
      tiles: document.querySelectorAll('.deep-tile').length,
    };
  });
  await p.locator('.deep-graph-wrap').scrollIntoViewIfNeeded().catch(() => {});
  await p.screenshot({ path: SHOT, fullPage: false });
  console.log(JSON.stringify(summary, null, 1));
  console.log('pageerrors:', JSON.stringify(errors));
  console.log('screenshot:', SHOT, fs.existsSync(SHOT) ? '(' + fs.statSync(SHOT).size + ' bytes)' : '(MISSING)');

  await browser.close();
  proxy.kill();
  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
