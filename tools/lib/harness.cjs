'use strict';
// Shared scaffolding for the on-demand Playwright scripts in tools/: serve the
// app (local-proxy.cjs with real network, or the offline test fixture server),
// open a page that records page errors, reveal the workbench and drive a Deep
// Dive run. Not part of the offline suites.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { createServer } = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/** Spawns local-proxy.cjs on `port` and waits for lattice.html; exits the process if it never comes up. */
async function startProxy(port) {
  const proxy = spawn('node', [path.join(ROOT, 'local-proxy.cjs')], {
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    try {
      const res = await fetch(baseUrl + '/lattice.html');
      if (res.ok) up = true; else break;
    } catch (_) { await new Promise(r => setTimeout(r, 500)); }
  }
  if (!up) { console.error('local-proxy did not come up on :' + port); proxy.kill(); process.exit(1); }
  return { proxy, baseUrl };
}

/** Serves the offline fixture server (tests/helpers/fixture-server.cjs) on an ephemeral 127.0.0.1 port. */
async function startFixtureServer() {
  const server = createServer(require('../../tests/helpers/fixture-server.cjs'));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  return { server, base, close: () => new Promise(r => server.close(r)) };
}

const launchBrowser = (extra = {}) => chromium.launch({ headless: true, args: ['--no-sandbox'], ...extra });

/** New page at `viewport`; every pageerror is pushed to `errors` through `format`. */
async function openPage(browser, viewport, errors, format = (e) => String(e)) {
  const p = await browser.newPage({ viewport });
  if (errors) p.on('pageerror', e => errors.push(format(e)));
  return p;
}

/** Clicks "Open workbench" (cold-start retry pattern), optionally loading `url` first. Resolves whether the nav is visible. */
async function revealWorkbench(p, url) {
  if (url) await p.goto(url, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 6; i++) {
    try { await p.getByRole('link', { name: /Open workbench/ }).click({ force: true, timeout: 2500 }); } catch (_) {}
    try { await p.locator('#module-nav').waitFor({ state: 'visible', timeout: 2500 }); return true; } catch (_) {}
  }
  return await p.locator('#module-nav').isVisible();
}

async function openDeep(p) {
  await p.locator('#module-nav .nav-item').filter({ hasText: 'Deep Dive' }).click({ force: true });
  await p.locator('#deep-option').waitFor({ state: 'visible' });
}

/** Resolves true once the latest result is a finished deep run, false on timeout. */
const waitDeepDone = (p, timeoutMs) => p.waitForFunction(
  () => (window.__latticeLatestResult || {}).source === 'deep' && document.querySelector('#status-box')?.hidden === true,
  null, { timeout: timeoutMs },
).then(() => true, () => false);

module.exports = { ROOT, startProxy, startFixtureServer, launchBrowser, openPage, revealWorkbench, openDeep, waitDeepDone };
