// Live verification of Deep Dive Person mode (name + street-address seeds)
// through the served interface. Real network, real UI. Controls are
// deliberately public: a historical public figure's name and a landmark
// address. Not part of the offline suites — run on demand:
//   node tools/person-live-verify.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = 3989;
const SHOT = path.join(process.env.TEMP || ROOT, 'lattice-person-live.png');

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

  const reveal = async () => {
    await p.goto(baseUrl + '/lattice.html', { waitUntil: 'domcontentloaded' });
    for (let i = 0; i < 6; i++) {
      try { await p.getByRole('link', { name: /Open workbench/ }).click({ force: true, timeout: 2500 }); } catch (_) {}
      try { await p.locator('#module-nav').waitFor({ state: 'visible', timeout: 2500 }); break; } catch (_) {}
    }
    if (!await p.locator('#module-nav').isVisible()) throw new Error('workbench never revealed');
  };
  const openDeep = async () => {
    await p.locator('#module-nav .nav-item').filter({ hasText: 'Deep Dive' }).click({ force: true });
    await p.locator('#deep-option').waitFor({ state: 'visible' });
  };
  const runDeep = async (input, timeoutMs) => {
    await openDeep();
    await p.locator('#target-area').fill(input);
    await p.locator('#textarea-button').click();
    return await p.waitForFunction(
      () => (window.__latticeLatestResult || {}).source === 'deep' && document.querySelector('#status-box')?.hidden === true,
      null, { timeout: timeoutMs },
    ).then(() => true, () => false);
  };

  // ---- Run 1: person mode (public-figure name + landmark address) ----
  const NAME = 'Ada Lovelace';
  const ADDR = '1600 Pennsylvania Avenue NW, Washington, DC 20500';
  await reveal();
  await openDeep();
  await p.locator('#target-area').fill(NAME + '\n' + ADDR);
  const chipsOk = await p.waitForFunction(
    () => [...document.querySelectorAll('#deep-seeds .deep-seed-chip')].some(c => /name/i.test(c.textContent)) &&
           [...document.querySelectorAll('#deep-seeds .deep-seed-chip')].some(c => /address/i.test(c.textContent)),
    null, { timeout: 10000 },
  ).then(() => true, () => false);
  console.log('seed chips:', await p.locator('#deep-seeds .deep-seed-chip').allTextContents());
  if (!chipsOk) { console.error('name/address seed chips did not appear'); await browser.close(); proxy.kill(); process.exit(1); }

  await p.locator('#textarea-button').click();
  const done1 = await p.waitForFunction(
    () => (window.__latticeLatestResult || {}).source === 'deep' && document.querySelector('#status-box')?.hidden === true,
    null, { timeout: 480000 },
  ).then(() => true, () => false);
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
  await openDeep();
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
