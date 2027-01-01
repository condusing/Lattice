// Hard-target demo: pseudonymous OPSEC professional "the grugq" through the
// served Deep Dive interface. Scratch demo on demand, not part of the suites:
//   node tools/hard-target-demo.cjs
const path = require('path');
const fs = require('fs');
const { ROOT, startProxy, launchBrowser, openPage, revealWorkbench, openDeep, waitDeepDone } = require('./lib/harness.cjs');

const PORT = 3991;
const SHOT = path.join(process.env.TEMP || ROOT, 'lattice-hard-target.png');

(async () => {
  const { proxy, baseUrl } = await startProxy(PORT);
  const browser = await launchBrowser();
  const errors = [];
  const p = await openPage(browser, { width: 1440, height: 960 }, errors);

  // clear state, reveal workbench
  if (!await revealWorkbench(p, baseUrl + '/lattice.html')) throw new Error('workbench never revealed');

  await openDeep(p);

  const TARGET = 'the grugq';
  await p.locator('#target-area').fill(TARGET);
  await p.locator('#textarea-button').click();

  const done = await waitDeepDone(p, 480000);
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
