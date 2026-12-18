// Console skin (sitting 1) verification: spawn the served app, screenshot
// the workbench shell at two widths, and corroborate key computed styles.
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tools', 'skin-shots');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

function freePort() {
  return new Promise((res) => {
    const net = require('net');
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}

(async () => {
  const { chromium } = require('playwright');
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, 'local-proxy.cjs')], {
    env: Object.assign({}, process.env, { PORT: String(port) }),
    stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    try { const res = await fetch(`http://127.0.0.1:${port}/lattice.html`); if (res.ok) up = true; else break; }
    catch (_) { await new Promise(r => setTimeout(r, 500)); }
  }
  if (!up) { child.kill(); throw new Error('local-proxy did not come up'); }

  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const w of [1440, 960]) {
      const page = await browser.newPage({ viewport: { width: w, height: 900 } });
      page.on('pageerror', e => errors.push(`w${w}: ${e.message}`));
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
      // Open the workbench (retry up to 3x per the live-probe pattern).
      let opened = false;
      for (let i = 0; i < 3 && !opened; i++) {
        const btn = page.locator('text=Open workbench').first();
        if (await btn.count()) { try { await btn.click({ timeout: 2000 }); } catch (_) {} }
        try { await page.waitForSelector('#module-nav', { timeout: 4000 }); opened = true; } catch (_) {}
      }
      if (!opened) throw new Error(`width ${w}: workbench did not open`);
      await page.waitForTimeout(700); // theme init + first paint

      const styles = await page.evaluate(() => {
        const g = (sel, prop, pseudo) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          return getComputedStyle(el, pseudo || null)[prop];
        };
        return {
          theme: document.documentElement.getAttribute('data-lattice-theme'),
          bodyBg: getComputedStyle(document.body).backgroundColor,
          bodyBeforeContent: getComputedStyle(document.body, '::before').content,
          bodyBeforeZ: getComputedStyle(document.body, '::before').zIndex,
          bodyAfterAnim: getComputedStyle(document.body, '::after').animationName,
          railBackdrop: g('.rail', 'backdropFilter') || g('.rail', 'webkitBackdropFilter'),
          railBg: g('.rail', 'backgroundColor'),
          topbarBackdrop: g('.topbar', 'backdropFilter') || g('.topbar', 'webkitBackdropFilter'),
          panelBg: g('.search-panel', 'backgroundColor') || g('.results', 'backgroundColor'),
          tileBg: g('.tile', 'backgroundColor'),
          primaryBg: g('.primary', 'backgroundImage'),
          navCurrent: (() => {
            const n = document.querySelector('.nav-item[aria-current="page"]');
            return n ? getComputedStyle(n).boxShadow : 'none-found';
          })(),
          inputWell: (() => {
            const i = document.querySelector('.input-wrap input, #target-input, input[type=text]');
            return i ? getComputedStyle(i).boxShadow : 'none-found';
          })(),
          skinBlock: !!document.getElementById('lattice-console-skin'),
          radius: getComputedStyle(document.documentElement).getPropertyValue('--radius').trim(),
        };
      });

      // Nav fit check at 960 (pinned rule): A/B against skin disabled to
      // separate pre-existing overflow from any skin regression.
      let navFits = null;
      if (w === 960) {
        navFits = await page.evaluate(() => {
          const nav = document.querySelector('#module-nav');
          if (!nav) return null;
          const skin = document.getElementById('lattice-console-skin');
          const measure = () => ({ sh: nav.scrollHeight, ch: nav.clientHeight, fits: nav.scrollHeight <= nav.clientHeight + 1 });
          const withSkin = measure();
          if (skin) skin.disabled = true;
          const withoutSkin = measure();
          if (skin) skin.disabled = false;
          const tiles = [...document.querySelectorAll('#module-grid .tile')].slice(0, 1).map(t => getComputedStyle(t).backgroundColor);
          return { withSkin, withoutSkin, tileCount: document.querySelectorAll('#module-grid .tile').length, firstTileBg: tiles[0] || 'no-tiles' };
        });
      }

      console.log(`\n=== width ${w} ===`);
      console.log(JSON.stringify(styles, null, 2));
      if (navFits !== null) console.log(`nav fit A/B: ${JSON.stringify(navFits)}`);

      // Open one module so the search panel is visible, then shoot.
      try {
        const tile = page.locator('.tile').first();
        if (await tile.count()) { await tile.click({ timeout: 2000 }); await page.waitForTimeout(400); }
      } catch (_) {}
      await page.screenshot({ path: path.join(OUT, `skin-${w}.png`) });

      // Result surface (email module, control address): real source cards
      // + evidence panels through the served interface.
      if (w === 1440) {
        try {
          await page.locator('#module-nav .nav-item').filter({ hasText: 'Email' }).click({ timeout: 2000 });
          await page.locator('#target-input').fill('test@example.com');
          await page.locator('#scan-button').click();
          await page.locator('.source-card').first().waitFor({ state: 'visible', timeout: 30000 });
          await page.waitForTimeout(1200);
          const first = page.locator('.source-card').first();
          await first.locator(':scope > summary').click();
          const ev = first.locator('.evidence-box');
          if (await ev.count()) await ev.locator(':scope > summary').click();
          await page.waitForTimeout(400);
          const surf = await page.evaluate(() => {
            const c = document.querySelector('.source-card');
            const e = document.querySelector('.evidence-box');
            const chip = document.querySelector('.source-card .source-state');
            return {
              cardBg: c ? getComputedStyle(c).backgroundColor : null,
              cardOpenBorder: c && c.open ? getComputedStyle(c).borderColor : 'closed',
              chipText: chip ? chip.textContent.trim() : null,
              chipBorder: chip ? getComputedStyle(chip).borderColor : null,
              evBorder: e ? getComputedStyle(e).borderColor : null,
              evFont: e ? getComputedStyle(e.querySelector('.field-value') || e).fontFamily : null,
              cardCount: document.querySelectorAll('.source-card').length,
            };
          });
          console.log('result surface:', JSON.stringify(surf, null, 2));
          await page.screenshot({ path: path.join(OUT, 'skin-result-1440.png'), fullPage: false });
        } catch (e) { console.log('result-surface step skipped:', e.message.split('\n')[0]); }
      }
      await page.close();
    }
  } finally {
    await browser.close();
    child.kill();
  }
  if (errors.length) { console.error('PAGEERRORS:', errors); process.exit(1); }
  console.log('\nOK: screenshots + computed styles captured');
})().catch(e => { console.error(e); process.exit(1); });
