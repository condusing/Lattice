// Insights-view skin verification (sitting 4): one deterministic local-only
// scan, then computed-style probes + screenshots of Analytics / Findings /
// Risk Intelligence at 1440, plus 960 and 390 viewport spot-checks.
const path = require('path');
const fs = require('fs');
const { ROOT, startFixtureServer, launchBrowser, openPage, revealWorkbench } = require('./lib/harness.cjs');

const SHOT_DIR = path.join(ROOT, 'tools', 'skin-shots');
if (!fs.existsSync(SHOT_DIR)) fs.mkdirSync(SHOT_DIR, { recursive: true });

(async () => {
  const { base, close } = await startFixtureServer();
  const url = base + '/lattice.html';

  const browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const report = { pageerrors: [], probes: {}, shots: [] };

  // Opens a page at `viewport`, reveals the workbench and runs the
  // deterministic zero-network Text scan that populates result + history.
  async function scannedPage(viewport, errPrefix) {
    const p = await openPage(browser, viewport, report.pageerrors, e => errPrefix + e);
    if (!await revealWorkbench(p, url)) throw new Error('workbench did not reveal');
    await p.locator('#module-nav .nav-item').filter({ hasText: 'Text' }).click({ force: true });
    await p.locator('#target-area').fill('alice');
    await p.locator('#textarea-button').click();
    await p.waitForFunction(() => document.querySelector('#status-box')?.hidden === true, null, { timeout: 30000 });
    return p;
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

  const p = await scannedPage({ width: 1440, height: 900 }, '');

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
  const p960 = await scannedPage({ width: 960, height: 900 }, '960: ');
  await p960.locator('#module-nav .nav-item').filter({ hasText: 'Risk Intelligence' }).click({ force: true });
  await p960.locator('.risk-hero').waitFor({ state: 'visible' });
  await p960.screenshot({ path: path.join(SHOT_DIR, 'insights-risk-960.png') });
  await p960.close();

  // 390 mobile spot-check (portrait phone)
  const p390 = await scannedPage({ width: 390, height: 844 }, '390: ');
  await p390.locator('#module-nav .nav-item').filter({ hasText: 'Risk Intelligence' }).click({ force: true });
  await p390.locator('.risk-hero').waitFor({ state: 'visible' });
  report.probes.mobile390 = await probe(p390);
  await p390.screenshot({ path: path.join(SHOT_DIR, 'insights-risk-390.png'), fullPage: true });
  await p390.close();

  report.shots = fs.readdirSync(SHOT_DIR).filter(f => f.startsWith('insights-'));
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
  await close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
