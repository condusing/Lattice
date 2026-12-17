'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const net = require('node:net');
const http = require('node:http');
const { chromium } = require('playwright');
const fixtureServer = require('./helpers/fixture-server.cjs');

const root = path.resolve(__dirname, '..');
let dir;
let port;
let child;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const value = probe.address().port;
      probe.close(() => resolve(value));
    });
  });
}
function origin() { return `http://127.0.0.1:${port}`; }
async function start() {
  child = spawn(process.execPath, [path.join(root, 'local-proxy.cjs')], {
    cwd: root,
    env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dir, LATTICE_LAUNCH_ID: 'synthetic-local' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(origin() + '/health');
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('server did not start: ' + output);
}
async function stop() {
  if (!child) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => child.once('exit', resolve));
  child = null;
}
async function request(pathname, options = {}) {
  return fetch(origin() + pathname, options);
}

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-local-mode-'));
  fs.writeFileSync(path.join(dir, 'account.json'), '{"legacy":"must remain untouched"}', { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ 'lattice.cases.v1': JSON.stringify({ cases: [{ id: 'legacy-case' }] }) }), { mode: 0o600 });
  port = await freePort();
  await start();
});
test.after(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
});


test('real local-proxy mode is the only mode that advertises backend capability', async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || '/usr/local/bin/chromium',
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage();
  try {
    await page.goto(origin() + '/#workbench');
    await page.waitForSelector('#workbench-layout');
    assert.equal(await page.evaluate(() => window.LatticeRuntime.hasLocalBackend()), true);
    assert.equal(await page.evaluate(() => window.LatticeStore.backend), true);
    assert.equal(await page.evaluate(() => window.OSINTv6.corsConfig.enabled), true);
  } finally {
    await page.close();
    await browser.close();
  }
});

test('serves only the exact frontend allowlist and reports inactive legacy artifacts clearly', async () => {
  const health = await (await request('/health')).json();
  assert.equal(health.storageMode, 'local-file');
  assert.equal(health.credentialsOnDisk, undefined);
  assert.deepEqual(health.legacyAccountArtifact, { present: true, status: 'inactive-compatibility-artifact' });
  assert.equal((await request('/local-storage.js')).status, 200);
  assert.equal((await request('/server/local-storage.cjs')).status, 404);
  assert.equal((await request('/frontend/../local-proxy.cjs')).status, 404);
});

test('fixture mode opens the Workbench with browser storage and no backend calls', async () => {
  const fixture = http.createServer(fixtureServer);
  const fixturePort = await new Promise((resolve) => fixture.listen(0, '127.0.0.1', () => resolve(fixture.address().port)));
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || '/usr/local/bin/chromium',
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`http://127.0.0.1:${fixturePort}/#workbench`);
    await page.waitForSelector('#workbench-layout');
    assert.equal(await page.evaluate(() => window.LatticeRuntime.hasLocalBackend()), false);
    assert.equal(await page.evaluate(() => window.LatticeStore.backend), false);
    assert.equal(await page.evaluate(() => window.OSINTv6.corsConfig.enabled), false);
    assert.equal(await page.evaluate(() => document.querySelector('#account-login')), null);
    assert.equal(await page.evaluate(() => localStorage.getItem('lattice.theme.v1')), null);
    const missing = await page.evaluate(async () => {
      const response = await fetch('/local/storage?key=lattice.theme.v1');
      return { status: response.status, body: await response.json() };
    });
    assert.equal(missing.status, 200);
    assert.equal(missing.body.value, null);
    assert.equal(missing.body.error, undefined);
    assert.equal(await page.evaluate(async () => (await fetch('/api/unknown')).status), 404);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await browser.close();
    await new Promise((resolve) => fixture.close(resolve));
  }
});

test('retains compatible state.json and persists new local data without deleting legacy account data', async () => {
  const legacy = await (await request('/local/storage?key=lattice.cases.v1')).json();
  assert.deepEqual(JSON.parse(legacy.value), { cases: [{ id: 'legacy-case' }] });
  const write = await request('/local/storage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin() },
    body: JSON.stringify({ key: 'lattice.historyPrefs.v1', value: JSON.stringify({ retention: 'until-deleted' }) }),
  });
  assert.equal(write.status, 200);
  assert.equal(JSON.parse((await (await request('/local/storage?key=lattice.historyPrefs.v1')).json()).value).retention, 'until-deleted');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'account.json'), 'utf8')).legacy, 'must remain untouched');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))['lattice.cases.v1'] !== undefined, true);
});

test('requires same-origin request context for state changes and outbound proxy requests', async () => {
  const missingOrigin = await request('/local/storage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: 'lattice.theme.v1', value: 'dark' }),
  });
  assert.equal(missingOrigin.status, 403);
  const crossSite = await request('/local/storage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://evil.test:${port}` },
    body: JSON.stringify({ key: 'lattice.theme.v1', value: 'dark' }),
  });
  assert.equal(crossSite.status, 403);
  const crossSiteFetchMetadata = await request('/local/storage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin(), 'Sec-Fetch-Site': 'cross-site' },
    body: JSON.stringify({ key: 'lattice.theme.v1', value: 'dark' }),
  });
  assert.equal(crossSiteFetchMetadata.status, 403);
  const blocked = await request('/proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin() },
    body: JSON.stringify({ url: 'https://127.0.0.1/private', method: 'GET' }),
  });
  assert.equal(blocked.status, 403);
});

test('retains local state across a server restart', async () => {
  await stop();
  await start();
  const response = await request('/local/storage?key=lattice.historyPrefs.v1');
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse((await response.json()).value), { retention: 'until-deleted' });
});
