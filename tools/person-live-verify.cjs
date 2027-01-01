// Live verification of Deep Dive Person mode (name + street-address seeds)
// through the served interface. Real network, real UI. Controls are
// deliberately public: a historical public figure's name and a landmark
// address. Not part of the offline suites — run on demand:
//   node tools/person-live-verify.cjs
const path = require('path');
const fs = require('fs');
const { ROOT, startProxy, launchBrowser, openPage, revealWorkbench, openDeep, waitDeepDone } = require('./lib/harness.cjs');

const PORT = 3989;
const SHOT = path.join(process.env.TEMP || ROOT, 'lattice-person-live.png');

(async () => {
  const { proxy, baseUrl } = await startProxy(PORT);
  const browser = await launchBrowser();
  const errors = [];
  const p = await openPage(browser, { width: 1440, height: 960 }, errors);

  const reveal = async () => {
    if (!await revealWorkbench(p, baseUrl + '/lattice.html')) throw new Error('workbench never revealed');
  };

  // ---- Run 1: person mode (public-figure name + landmark address) ----
  const NAME = 'Ada Lovelace';
  const ADDR = '1600 Pennsylvania Avenue NW, Washington, DC 20500';
  await reveal();
  await openDeep(p);
  await p.locator('#target-area').fill(NAME + '\n' + ADDR);
  const chipsOk = await p.waitForFunction(
    () => [...document.querySelectorAll('#deep-seeds .deep-seed-chip')].some(c => /name/i.test(c.textContent)) &&
           [...document.querySelectorAll('#deep-seeds .deep-seed-chip')].some(c => /address/i.test(c.textContent)),
    null, { timeout: 10000 },
  ).then(() => true, () => false);
  console.log('seed chips:', await p.locator('#deep-seeds .deep-seed-chip').allTextContents());
  if (!chipsOk) { console.error('name/address seed chips did not appear'); await browser.close(); proxy.kill(); process.exit(1); }

  await p.locator('#textarea-button').click();
  const done1 = await waitDeepDone(p, 480000);
  if (!done1) { console.error('person-mode run did not complete in 8 minutes'); await p.screenshot({ path: SHOT }); await browser.close(); proxy.kill(); process.exit(1); }

  const summary = await p.evaluate(() => {
    const r = window.__latticeLatestResult;
    const inv = r.data.local.investigation;
    const byName = {};
    for (const s of r.data.sources) (byName[s.name] ||= []).push(s);
    const pick = (n) => (byName[n] || []).map(s => ({
      status: s.status, http: s.httpStatus, deepModule: s.deepModule || null,
      results: s.data && s.data.results ? s.data.results.length : null,
      profiles: s.data && s.data.profiles ? s.data.profiles.length : null,
      canonical: s.data && s.data.canonicalForm ? String(s.data.canonicalForm).slice(0, 90) : null,
      coords: s.data && s.data.latitude ? [s.data.latitude, s.data.longitude] : null,
    }));
    return {
      success: r.success, error: r.error || null,
      seeds: inv.seeds.map(id => { const f = inv.findings.find(x => x.id === id); return f.kind + ':' + (f.value.length > 30 ? f.value.slice(0, 29) + '…' : f.value); }),
      nameVariants: inv.findings.filter(f => f.via.some(v => /handle variant of the name/.test(v.source || ''))).map(f => f.value + '(' + f.confidence + ')'),
      githubHitFindings: inv.findings.filter(f => f.via.some(v => /GitHub profile-search hit/.test(v.source || ''))).map(f => f.value),
      findings: inv.findings.length, edges: inv.edges.length, rounds: inv.rounds, budget: inv.budget, stoppedReason: inv.stoppedReason,
      sources: r.data.sources.length, okSources: r.data.sources.filter(s => s.status === 'ok').length,
      githubNameSearch: pick('GitHub name search'),
      ddgSearch: pick('Web exact-phrase search (DuckDuckGo)'),
      osmGeocode: pick('Address geocoding (OpenStreetMap)'),
      personAttributes: inv.attributes.filter(a => /canonical address form|coordinates|GitHub profile-search hit/.test(a.label)).slice(0, 8).map(a => a.label + ': ' + String(a.value).slice(0, 70) + ' (' + a.source + ')'),
      logSample: inv.log.filter(l => /variant|GitHub|phrase|Geocod/i.test(l.message)).slice(0, 8).map(l => l.message.slice(0, 100)),
      graphNodes: document.querySelectorAll('.ig-node').length,
      graphEdges: document.querySelectorAll('.deep-edges path').length,
      tiles: document.querySelectorAll('.deep-tile').length,
    };
  });
  await p.locator('.deep-graph-wrap').scrollIntoViewIfNeeded().catch(() => {});
  await p.screenshot({ path: SHOT });
  console.log(JSON.stringify(summary, null, 1));

  // ---- Run 2: unusable input — the form guard refuses; the engine explains ----
  await p.evaluate(() => { localStorage.clear(); });
  await reveal();
  await openDeep(p);
  await p.locator('#target-area').fill('!!! ??? ---');
  await p.locator('#textarea-button').click();
  const guard = await p.locator('#form-error').waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false);
  const guardText = guard ? (await p.locator('#form-error').textContent()).trim() : '(guard did not fire)';
  const engine = await p.evaluate(async () => {
    const r = await window.LatticeEngine.run('deep', '!!! ??? ---', { localOnly: true });
    return {
      success: r.success,
      notesMention: (r.data.notes || []).some(n => /No usable starting identifiers/.test(n)),
      findings: r.data.local.investigation.findings.length,
      logTail: (r.data.local.investigation.log || []).slice(-2).map(l => l.message.slice(0, 90)),
    };
  });
  console.log('form guard fired:', guard, '|', guardText);
  console.log('engine no-seed run:', JSON.stringify(engine));

  console.log('pageerrors:', errors);
  console.log('screenshot:', SHOT, fs.existsSync(SHOT) ? '(' + fs.statSync(SHOT).size + ' bytes)' : '(MISSING)');

  await browser.close();
  proxy.kill();
  const bad = errors.length > 0 ||
    summary.success !== true ||
    !summary.nameVariants.length ||
    !(summary.osmGeocode && summary.osmGeocode.length) ||
    !guard ||
    !engine.notesMention;
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
