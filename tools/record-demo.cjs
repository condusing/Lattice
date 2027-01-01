'use strict';
// Records the README demo (docs/demo.webp, an animated WebP made from a palette GIF with gif2webp) and screenshots (docs/screenshot-*.png)
// from the real app with the made-up identifiers in tools/demo-data.json.
// Flow: Text lookup -> result entity graph -> Add to case -> case workspace graph.
// Needs Playwright (NODE_PATH) with Chromium (CHROMIUM_PATH) and ffmpeg on PATH.
// Third-party requests and the local server's upstream routes are blocked, so no
// identifier leaves the machine; the automatic breach pass therefore shows as
// unavailable (unknown), not negative.
// Usage: node tools/record-demo.cjs [outDir=docs]
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn, spawnSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const outDir = path.resolve(root, process.argv[2] || 'docs');
const demo = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-data.json'), 'utf8'));
const VIEW = { width: 1280, height: 800 };

async function freePort() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-demo-frames-'));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-demo-data-'));
  const port = await freePort(), base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dataDir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 50)); }
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const frames = [];
  let n = 0;
  const p = await (await browser.newContext({ viewport: VIEW })).newPage();
  async function shot(hold) { const f = path.join(frameDir, String(++n).padStart(4, '0') + '.png'); await p.screenshot({ path: f }); frames.push({ f, hold }); }
  async function smoothScroll(selector, steps, hold) {
    const target = await p.evaluate(s => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); return window.scrollY + r.top - 72; }, selector);
    const start = await p.evaluate(() => window.scrollY);
    for (let i = 1; i <= steps; i++) { const t = i / steps, ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; await p.evaluate(y => window.scrollTo(0, y), start + (target - start) * ease); await shot(i === steps ? hold : 0.08); }
  }
  try {
    // Block third-party requests and the local server's upstream routes, so no
    // identifier reaches any provider; affected sources show as unavailable (unknown).
    const UPSTREAM = /^\/(proxy|probe|probe-page|integrated-probe|wmn-probe|lookup\/email|rdap-domain|ftc-check|platform-footprint|holehe-check|nvidia-summary|exiftool)$/;
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === base && !UPSTREAM.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/#workbench');
    await p.locator('#module-nav').waitFor({ state: 'visible' });
    await p.waitForFunction(() => window.LatticeInsights?.getHistoryAccess() === 'held' && window.LatticeWorkspace);
    await p.locator('#module-nav [data-module-id="text"]').click();
    await p.waitForTimeout(300);
    await p.evaluate(() => { const e = document.querySelector('#target-area'); window.scrollTo(0, window.scrollY + e.getBoundingClientRect().top - 260); });
    await p.waitForTimeout(150);
    await shot(0.5);
    // Type the example text in a few visible steps.
    const text = demo.lookups[0];
    for (const k of [0.25, 0.5, 0.75, 1]) { await p.locator('#target-area').fill(text.slice(0, Math.round(text.length * k))); await shot(k === 1 ? 0.7 : 0.12); }
    await p.locator('#textarea-button').hover(); await shot(0.3);
    await p.locator('#textarea-button').click();
    await p.waitForFunction(() => window.LatticeInsights.getRuns().length === 1 && !window.LatticeWorkbench.isRunning());
    await p.waitForTimeout(600);
    await smoothScroll('#results', 5, 0.9);
    // Light-theme screenshot of the result.
    await p.screenshot({ path: path.join(outDir, 'screenshot-light.png') });
    await smoothScroll('#results .lg-section', 6, 0.3);
    await p.locator('#results .lg-section .lg-layout').selectOption('circular');
    await p.waitForTimeout(500);
    await shot(0.9);
    // Select an entity in the result graph to show its properties and links.
    const node = p.locator('#results .lg-section .lg-node[data-entity-type="email"]').first();
    if (await node.count()) { await node.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300); await shot(1.5); }
    // Add to case.
    await smoothScroll('#results', 4, 0.3);
    await p.locator('[data-add-to-case]').hover(); await shot(0.4);
    await p.locator('[data-add-to-case]').click();
    const dlg = p.locator('#ws-add-dialog'); await dlg.waitFor({ state: 'visible' });
    await shot(0.5);
    await dlg.locator('input[aria-label="New case name"]').fill(demo.caseTitle);
    await shot(0.9);
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    await dlg.waitFor({ state: 'detached' });
    await p.waitForTimeout(300);
    await shot(0.9);
    // Open the case workspace and its graph.
    await p.locator('[data-lattice-view="cases"]').click();
    await p.waitForTimeout(400);
    await shot(0.7);
    await p.locator('[data-case-open]', { hasText: demo.caseTitle }).click();
    await p.locator('[data-investigation-root] .ws-tabs').waitFor();
    await p.waitForTimeout(400);
    await shot(1.2);
    await p.locator('[data-investigation-root] [data-ws-tab="graph"]').click();
    await p.waitForTimeout(900);
    await smoothScroll('[data-investigation-root] .ws-tabs', 3, 0.5);
    await p.locator('[data-investigation-root] .lg-layout').selectOption('circular');
    await p.waitForTimeout(500);
    await smoothScroll('[data-investigation-root] .lg', 5, 0.6);
    const caseNode = p.locator('[data-investigation-root] .lg-node[data-entity-type="alias"]').first();
    if (await caseNode.count()) { await caseNode.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300); }
    await shot(2.0);
    // Graph screenshot: the investigation workspace panel itself, in a taller window.
    await p.setViewportSize({ width: 1280, height: 1000 });
    await p.evaluate(() => { const e = document.querySelector('[data-investigation-root]'); window.scrollTo(0, window.scrollY + e.getBoundingClientRect().top - 84); });
    await p.waitForTimeout(400);
    const box = await p.locator('[data-investigation-root]').boundingBox();
    await p.screenshot({ path: path.join(outDir, 'screenshot-graph.png'), clip: { x: Math.max(0, box.x - 14), y: 70, width: Math.min(1280 - Math.max(0, box.x - 14), box.width + 28), height: 930 } });
    await p.setViewportSize(VIEW);
    // Dark-theme screenshot: switch with the real theme toggle and run the same lookup again.
    await p.goto(base + '/#workbench');
    await p.locator('#module-nav').waitFor({ state: 'visible' });
    await p.waitForFunction(() => window.LatticeInsights?.getHistoryAccess() === 'held');
    if ((await p.evaluate(() => document.documentElement.getAttribute('data-lattice-theme'))) !== 'dark') await p.locator('#theme-toggle:visible, [data-theme-toggle]:visible').first().click();
    await p.locator('#module-nav [data-module-id="text"]').click();
    await p.locator('#target-area').fill(text);
    const runs = await p.evaluate(() => window.LatticeInsights.getRuns().length);
    await p.locator('#textarea-button').click();
    await p.waitForFunction(n => window.LatticeInsights.getRuns().length === n + 1 && !window.LatticeWorkbench.isRunning(), runs);
    await p.waitForTimeout(600);
    await p.evaluate(() => { const e = document.querySelector('#results'); window.scrollTo(0, window.scrollY + e.getBoundingClientRect().top - 72); });
    await p.waitForTimeout(400);
    // The sidebar keeps its own scroll; start it at the top so the whole Lookups list shows.
    await p.evaluate(() => { const nav = document.querySelector('#module-nav'); for (let e = nav; e && e !== document.body; e = e.parentElement) if (e.scrollTop) e.scrollTop = 0; });
    await p.waitForTimeout(150);
    await p.screenshot({ path: path.join(outDir, 'screenshot-dark.png') });
  } finally {
    await browser.close(); child.kill();
  }
  // Assemble: concat demuxer with per-frame durations, then a two-pass palette GIF.
  const list = frames.map(x => `file '${x.f}'\nduration ${Math.max(0.08, x.hold).toFixed(2)}`).join('\n') + `\nfile '${frames[frames.length - 1].f}'\n`;
  const listFile = path.join(frameDir, 'list.txt'); fs.writeFileSync(listFile, list);
  const total = frames.reduce((s, x) => s + Math.max(0.08, x.hold), 0);
  const palette = path.join(frameDir, 'palette.png'), gif = path.join(frameDir, 'demo.gif'), webp = path.join(outDir, 'demo.webp');
  const width = Number(process.env.DEMO_WIDTH || 960);
  const ff = (args) => { const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error('ffmpeg failed: ' + r.stderr); };
  ff(['-f', 'concat', '-safe', '0', '-i', listFile, '-vf', `fps=10,scale=${width}:-1:flags=lanczos,palettegen=stats_mode=diff`, palette]);
  ff(['-f', 'concat', '-safe', '0', '-i', listFile, '-i', palette, '-t', total.toFixed(2), '-lavfi', `fps=10,scale=${width}:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, gif]);
  // Animated WebP keeps every frame and its timing at about a third of the GIF's size (needs gif2webp from the webp tools).
  const w = spawnSync('gif2webp', ['-lossy', '-q', '80', '-m', '6', '-mixed', gif, '-o', webp], { encoding: 'utf8' });
  if (w.status !== 0) throw new Error('gif2webp failed (install the webp tools): ' + (w.stderr || w.error));
  console.log(JSON.stringify({ frames: frames.length, seconds: Math.round(total * 10) / 10, webp, webpBytes: fs.statSync(webp).size, frameDir }));
})().catch(e => { console.error(e); process.exit(1); });
