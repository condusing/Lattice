// Insights-view skin verification (sitting 4): one deterministic local-only
// scan, then computed-style probes + screenshots of Analytics / Findings /
// Risk Intelligence at 1440, plus 960 and 390 viewport spot-checks.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createServer } = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = path.join(ROOT, 'tools', 'skin-shots');
if (!fs.existsSync(SHOT_DIR)) fs.mkdirSync(SHOT_DIR, { recursive: true });

(async () => {
  const server = createServer(require('../tests/helpers/fixture-server.cjs'));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/lattice.html';

  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const report = { pageerrors: [], probes: {}, shots: [] };

  async function openWorkbench(p) {
    for (let i = 0; i < 6; i++) {
      try { await p.getByRole('link', { name: /Open workbench/ }).click({ force: true, timeout: 2500 }); } catch (_) {}
      try { await p.locator('#module-nav').waitFor({ state: 'visible', timeout: 2500 }); return; } catch (_) {}
    }
    throw new Error('workbench did not reveal');
  }

  async function probe(p) {
    return p.evaluate(() => {
      const cs = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el) : null; };
      const pick = (sel, props) => { const s = cs(sel); if (!s) return null; const o = { found: true }; props.forEach(k => o[k] = s[k]); return o; };
      return {
        // Honest-zero check: rows whose count is 0 must have NO fill div
        // (min-width:2px sliver would read as "a little activity").
        zeroRowsWithFill: (() => {
          const rows = Array.from(document.querySelectorAll('.module-bar-row'));
          return rows.filter(r => {
            const b = r.querySelector('b');
            return b && Number(b.textContent) === 0 && r.querySelector('.module-bar-fill');
          }).length;
        })(),
        nonzeroRowsWithFill: (() => {
          const rows = Array.from(document.querySelectorAll('.module-bar-row'));
          return rows.filter(r => {
            const b = r.querySelector('b');
            return b && Number(b.textContent) > 0 && r.querySelector('.module-bar-fill');
          }).length;
        })(),
        tabSelected: pick('.insights-tabs button[aria-selected=true]', ['color', 'backgroundColor', 'boxShadow']),
        insightPanel: pick('.insight-panel', ['backgroundColor', 'borderColor', 'boxShadow']),
        insightHead: pick('.insight-panel-head', ['borderBottomColor']),
        insightCardStrong: pick('.insight-card strong', ['color', 'textShadow']),
        moduleBarTrack: pick('.module-bar-track', ['backgroundColor', 'boxShadow']),
        riskHero: pick('.risk-hero', ['backgroundColor', 'borderColor']),
        riskGauge: pick('.risk-gauge', ['filter']),
        riskGaugeStrong: pick('.risk-gauge strong', ['color', 'textShadow']),
        riskScaleTrack: pick('.risk-scale-track', ['backgroundColor', 'boxShadow']),
        riskRuleGroup: pick('.risk-rule-group', ['backgroundColor']),
        findingRawPre: pick('.finding-raw pre', ['backgroundColor', 'color']),
        contextFinding: pick('.context-finding', ['backgroundColor', 'borderColor']),
      };
    });
  }

  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', e => report.pageerrors.push(String(e)));
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await openWorkbench(p);
  // Deterministic zero-network scan to populate current result + history.
  await p.locator('#module-nav .nav-item').filter({ hasText: 'Text' }).click({ force: true });
  await p.locator('#target-area').fill('alice');
  await p.locator('#textarea-button').click();
  await p.waitForFunction(() => document.querySelector('#status-box')?.hidden === true, null, { timeout: 30000 });

  // Analytics
  await p.locator('#module-nav .nav-item').filter({ hasText: 'Analytics' }).click({ force: true });
  await p.locator('.insights-tabs').waitFor({ state: 'visible' });
  await p.waitForTimeout(400);
  report.probes.analytics = await probe(p);
  await p.screenshot({ path: path.join(SHOT_DIR, 'insights-analytics-1440.png'), fullPage: true });

  // Findings
  await p.locator('.insights-tabs button').filter({ hasText: 'Findings' }).click();
  await p.waitForTimeout(300);
  report.probes.findings = await probe(p);
  await p.screenshot({ path: path.join(SHOT_DIR, 'insights-findings-1440.png'), fullPage: true });

  // Risk Intelligence (hero gauge + scale + rules)
  await p.locator('.insights-tabs button').filter({ hasText: 'Risk' }).click();
  await p.locator('.risk-hero').waitFor({ state: 'visible' });
  await p.locator('.risk-rule-group').first().locator('summary').click();
  await p.waitForTimeout(300);
  report.probes.risk = await probe(p);
  await p.screenshot({ path: path.join(SHOT_DIR, 'insights-risk-1440.png'), fullPage: true });
  await p.close();

  // 960 dashboard spot-check
  const p960 = await browser.newPage({ viewport: { width: 960, height: 900 } });
  p960.on('pageerror', e => report.pageerrors.push('960: ' + e));
  await p960.goto(url, { waitUntil: 'domcontentloaded' });
  await openWorkbench(p960);
  await p960.locator('#module-nav .nav-item').filter({ hasText: 'Text' }).click({ force: true });
  await p960.locator('#target-area').fill('alice');
  await p960.locator('#textarea-button').click();
  await p960.waitForFunction(() => document.querySelector('#status-box')?.hidden === true, null, { timeout: 30000 });
  await p960.locator('#module-nav .nav-item').filter({ hasText: 'Risk Intelligence' }).click({ force: true });
  await p960.locator('.risk-hero').waitFor({ state: 'visible' });
  await p960.screenshot({ path: path.join(SHOT_DIR, 'insights-risk-960.png') });
  await p960.close();

  // 390 mobile spot-check (portrait phone)
  const p390 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p390.on('pageerror', e => report.pageerrors.push('390: ' + e));
  await p390.goto(url, { waitUntil: 'domcontentloaded' });
  await openWorkbench(p390);
  await p390.locator('#module-nav .nav-item').filter({ hasText: 'Text' }).click({ force: true });
  await p390.locator('#target-area').fill('alice');
  await p390.locator('#textarea-button').click();
  await p390.waitForFunction(() => document.querySelector('#status-box')?.hidden === true, null, { timeout: 30000 });
  await p390.locator('#module-nav .nav-item').filter({ hasText: 'Risk Intelligence' }).click({ force: true });
  await p390.locator('.risk-hero').waitFor({ state: 'visible' });
  report.probes.mobile390 = await probe(p390);
  await p390.screenshot({ path: path.join(SHOT_DIR, 'insights-risk-390.png'), fullPage: true });
  await p390.close();

  report.shots = fs.readdirSync(SHOT_DIR).filter(f => f.startsWith('insights-'));
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
  await new Promise(r => server.close(r));
})().catch(e => { console.error('FATAL', e); process.exit(1); });
