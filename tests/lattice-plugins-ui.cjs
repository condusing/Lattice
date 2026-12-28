'use strict';
// Settings > Plugins in a real browser against the real local server: the
// bundled examples are listed off, with their hosts and the unverified-code
// warning; turning one on makes it a source in a matching lookup. The
// plugin's ctx.fetch is answered by tests/helpers/plugin-fetch-mock.cjs
// (server-side fixture), so nothing leaves the machine. Set
// LATTICE_SHOTS_DIR to also save light, dark and 390px screenshots.
const test = require('node:test'), assert = require('node:assert/strict'), { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
let browser, child, base, dataDir;
const SHOTS = process.env.LATTICE_SHOTS_DIR || null;

test.before(async () => {
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-plugins-ui-'));
  child = spawn(process.execPath, ['-r', path.join(__dirname, 'helpers', 'plugin-fetch-mock.cjs'), 'local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dataDir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
  const launch = { headless: true, args: ['--no-sandbox'] }; if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(launch);
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
});
test.after(async () => { await browser?.close(); child?.kill(); await new Promise((r) => (child ? child.once('exit', r) : r())); fs.rmSync(dataDir, { recursive: true, force: true }); });

// Everything that would reach a provider through the browser is answered as unavailable.
const OFFLINE = /^\/(proxy|probe|probe-page|integrated-probe|wmn-probe|rdap-domain|ftc-check|platform-footprint|key-test|holehe-check|nvidia-summary|exiftool|username-scan|profile-fingerprints)$/;
async function open(width = 1280, theme = 'light') {
  const c = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: theme });
  const p = await c.newPage(), errors = [], pluginRuns = [];
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', async (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== base) return r.abort();
    if (OFFLINE.test(u.pathname)) return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'simulated offline endpoint' }) });
    if (u.pathname === '/plugins/run') pluginRuns.push({ body: JSON.parse(r.request().postData() || '{}'), token: r.request().headers()['x-lattice-token'] || null });
    return r.continue();
  });
  await p.goto(base + '/#workbench');
  await p.locator('#module-nav').waitFor({ state: 'visible' });
  await p.evaluate((t) => { document.documentElement.dataset.latticeTheme = t; }, theme);
  return { c, p, errors, pluginRuns };
}
async function openPlugins(p, width) {
  await p.locator(width < 500 ? '#settings-mobile' : '#settings-btn').click();
  await p.locator('#settings-dialog[open]').waitFor();
  await p.locator('#settings-tab-plugins').scrollIntoViewIfNeeded();
  await p.locator('#settings-tab-plugins').click();
  await p.locator('#settings-plugins .st-plugin[data-plugin="shodan-internetdb"]').waitFor();
}
async function shot(p, name) { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false }); }

test('Settings > Plugins lists the bundled examples off, with hosts, key status and the unverified-code warning', async () => {
  const { c, p, errors } = await open(1280, 'light');
  await openPlugins(p, 1280);
  assert.match(await p.locator('#settings-pane-plugins .st-plugin-warn').textContent(), /Unverified third-party code/);
  const card = p.locator('#settings-plugins .st-plugin[data-plugin="shodan-internetdb"]');
  assert.match(await card.textContent(), /Shodan InternetDB/);
  assert.match(await card.textContent(), /internetdb\.shodan\.io/);
  assert.match(await card.textContent(), /Bundled example/);
  assert.match(await card.textContent(), /Not needed/);
  assert.equal(await card.locator('.st-plugin-badge').textContent(), 'Unverified');
  for (const id of ['shodan-internetdb', 'hackertarget-hostsearch']) assert.equal(await p.locator('#plugin-on-' + id).isChecked(), false, id + ' is off by default');
  assert.match(await p.locator('#settings-plugins .st-plugin-folder').textContent(), /plugins/);
  await shot(p, 'plugins-light');
  // The sidebar search finds the section.
  await p.locator('#settings-find').fill('plugin');
  assert.deepEqual(await p.locator('#settings-dialog [data-settings-tab]:visible').evaluateAll((els) => els.map((e) => e.dataset.settingsTab)), ['plugins']);
  await p.locator('#settings-find').fill('');
  assert.deepEqual(errors, []);
  await c.close();
});

test('turning on the example plugin makes it a source in an IP lookup; the disabled one is not asked', async () => {
  const { c, p, errors, pluginRuns } = await open(1280, 'light');
  await openPlugins(p, 1280);
  await p.locator('label[for="plugin-on-shodan-internetdb"]').click();
  await p.waitForFunction(() => document.querySelector('#plugin-on-shodan-internetdb')?.checked === true && document.querySelector('#settings-plugins')?.dataset.enabled === '1');
  assert.match(await p.locator('#settings-plugins .st-plugin[data-plugin="shodan-internetdb"] .st-plugin-status').textContent(), /On/);
  await p.locator('#settings-plugins .st-plugin[data-plugin="shodan-internetdb"]').scrollIntoViewIfNeeded();
  await shot(p, 'plugins-light-enabled');
  await p.locator('#settings-close').click();
  await p.locator('#module-nav .nav-item').filter({ hasText: 'IP' }).first().click();
  await p.locator('#target-input').fill('8.8.8.8');
  await p.locator('#scan-button').click();
  await p.waitForFunction(() => document.querySelector('#status-box')?.hidden === true, null, { timeout: 60000 });
  // The engine asked the plugin once, with the API token, for the IP.
  assert.equal(pluginRuns.length, 1);
  assert.deepEqual(pluginRuns[0].body, { id: 'shodan-internetdb', module: 'network', query: '8.8.8.8' });
  assert.ok(pluginRuns[0].token, 'API token sent');
  const result = await p.evaluate(() => window.__latticeLatestResult);
  const src = result.data.sources.find((s) => s.name === 'Shodan InternetDB (plugin)');
  assert.ok(src, 'plugin source in the result');
  assert.equal(src.status, 'ok', src.message);
  assert.equal(src.identityConfirmed, false);
  assert.deepEqual(src.data.ports, [53, 443]);
  assert.equal(src.data.findings[0].class, 'provider-reported');
  assert.ok(!result.data.sources.some((s) => /HackerTarget/.test(s.name)), 'disabled plugin not asked');
  // The source card is shown in the Sources list.
  const card = p.locator('.rv-source', { has: p.locator('.rv-source-name', { hasText: 'Shodan InternetDB (plugin)' }) });
  await card.first().scrollIntoViewIfNeeded();
  assert.equal(await card.count(), 1);
  assert.equal(await card.first().getAttribute('data-source-group'), 'data');
  await card.first().locator('summary').click();
  await shot(p, 'plugins-source-card');
  // The fixture saw exactly one server-side request, on the manifest host, with the size cap.
  const calls = fs.readFileSync(path.join(dataDir, 'plugin-fetch-mock.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://internetdb.shodan.io/8.8.8.8');
  assert.equal(calls[0].allowHost, true);
  assert.equal(calls[0].maxResponseBytes, 512 * 1024);
  // Provider catalog lists the enabled plugin.
  const cat = await p.evaluate(() => fetch('/catalog?module=network').then((r) => r.json()));
  assert.ok(cat.sources.some((s) => s.kind === 'plugin' && s.pluginId === 'shodan-internetdb'));
  assert.deepEqual(errors, []);
  await c.close();
});

test('Settings > Plugins: dark theme and 390px fit, a keyed plugin shows its key controls, the switch turns the plugin off again', async () => {
  // A keyed plugin of the user's own, to show the key row (never enabled or run here).
  fs.mkdirSync(path.join(dataDir, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'plugins', 'keyed-fixture.cjs'), "'use strict';\nexports.manifest = " + JSON.stringify({ id: 'keyed-fixture', name: 'Keyed fixture', version: '0.1.0', modules: ['email', 'domain'], hosts: ['api.keyed-fixture.dev', 'cdn.keyed-fixture.dev'], needsKey: { in: 'header', name: 'x-api-key', label: 'Keyed fixture API key' }, keyTest: { url: 'https://api.keyed-fixture.dev/v1/me' }, description: 'Synthetic plugin used by the UI test to show the key controls.', limitations: 'Test fixture only; it is never enabled or run.' }) + ";\nexports.lookup = async () => ({ status: 'unavailable' });\n");
  const dark = await open(1280, 'dark');
  await openPlugins(dark.p, 1280);
  assert.equal(await dark.p.evaluate(() => document.documentElement.dataset.latticeTheme), 'dark');
  await shot(dark.p, 'plugins-dark');
  const keyed = dark.p.locator('#settings-plugins .st-plugin[data-plugin="keyed-fixture"]');
  await keyed.waitFor();
  assert.equal(await keyed.locator('#plugin-key-keyed-fixture').getAttribute('type'), 'password');
  assert.match(await keyed.textContent(), /Not set/);
  assert.match(await keyed.textContent(), /x-api-key/);
  await keyed.locator('#plugin-key-keyed-fixture').fill('fixture-key-0123456789');
  await keyed.locator('button', { hasText: 'Save' }).click();
  await dark.p.waitForFunction(() => /Set ····6789/.test(document.querySelector('#settings-plugins .st-plugin[data-plugin="keyed-fixture"]')?.textContent || ''));
  assert.doesNotMatch(await dark.p.locator('#settings-dialog').textContent(), /fixture-key-0123/, 'the key is not shown back');
  assert.equal(await keyed.locator('button', { hasText: 'Test' }).count(), 1);
  await keyed.scrollIntoViewIfNeeded();
  await shot(dark.p, 'plugins-dark-keyed');
  assert.deepEqual(dark.errors, []);
  await dark.c.close();
  const { c, p, errors } = await open(390, 'light');
  await openPlugins(p, 390);
  const box = await p.locator('#settings-dialog').boundingBox();
  assert.ok(box.width <= 390 && box.x >= 0, 'dialog fits the screen');
  const fit = await p.evaluate(() => { const e = document.querySelector('#settings-dialog .settings-panes'); return e.scrollWidth <= e.clientWidth + 1; });
  assert.equal(fit, true, 'no sideways overflow at 390px');
  const over = await p.evaluate(() => [...document.querySelectorAll('#settings-plugins *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > 391; }).map((e) => e.className || e.tagName).slice(0, 5));
  assert.deepEqual(over, [], 'nothing in the plugins section crosses the right edge');
  await shot(p, 'plugins-390');
  await p.locator('#settings-plugins .st-plugin[data-plugin="keyed-fixture"] .st-plugin-key').scrollIntoViewIfNeeded();
  await shot(p, 'plugins-390-keyed');
  await p.locator('#settings-plugins .st-plugin[data-plugin="hackertarget-hostsearch"]').scrollIntoViewIfNeeded();
  await shot(p, 'plugins-390-examples');
  await p.locator('label[for="plugin-on-shodan-internetdb"]').click();
  await p.waitForFunction(() => document.querySelector('#plugin-on-shodan-internetdb')?.checked === false && document.querySelector('#settings-plugins')?.dataset.enabled === '0');
  assert.deepEqual(errors, []);
  await c.close();
});
