'use strict';
// Desktop app smoke test: launches desktop/main.cjs with Electron (Playwright
// _electron) under a virtual X display, then checks the window loads
// lattice.html from the local server, /health reports this build, a mocked
// lookup completes, the window's security settings hold at runtime, external
// navigation is refused, every request the window makes stays on the local
// origin, a second instance exits, and quitting stops the server.
// Skips cleanly when Electron, Playwright or a display (Xvfb) is unavailable.
// Electron: desktop/node_modules/electron (cd desktop && npm ci) or LATTICE_ELECTRON.
// A built app (for example an extracted AppImage's binary): LATTICE_DESKTOP_EXECUTABLE.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'), desktop = path.join(root, 'desktop');
const BUILD = require('../build-version.json');

const packaged = process.env.LATTICE_DESKTOP_EXECUTABLE && fs.existsSync(process.env.LATTICE_DESKTOP_EXECUTABLE) ? process.env.LATTICE_DESKTOP_EXECUTABLE : null;
function electronPath() {
  if (packaged) return packaged;
  if (process.env.LATTICE_ELECTRON && fs.existsSync(process.env.LATTICE_ELECTRON)) return process.env.LATTICE_ELECTRON;
  try { const p = require(path.join(desktop, 'node_modules', 'electron')); return typeof p === 'string' && fs.existsSync(p) ? p : null; } catch { return null; }
}
function playwright() { for (const m of ['playwright', 'playwright-core']) { try { return require(m); } catch {} } return null; }
function haveXvfb() { return !spawnSync('Xvfb', ['-help'], { stdio: 'ignore' }).error; }

const electron = electronPath(), pw = playwright();
const needDisplay = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
const skip = !electron ? 'Electron not installed (cd desktop && npm ci, or set LATTICE_ELECTRON)' : !pw ? 'Playwright not available' : needDisplay && !haveXvfb() ? 'no display and no Xvfb' : false;

let xvfb = null, app = null, win = null, dataDir, userData, env, origin;
const opened = [], requests = [];

async function startXvfb() {
  for (let n = 90 + Math.floor(Math.random() * 300); ; n++) {
    if (fs.existsSync('/tmp/.X11-unix/X' + n) || fs.existsSync('/tmp/.X' + n + '-lock')) continue;
    xvfb = spawn('Xvfb', [':' + n, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 600));
    if (xvfb.exitCode == null) return ':' + n;
  }
}
function get(url) { return new Promise((resolve, reject) => { http.get(url, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => resolve({ status: res.statusCode, text: t })); }).on('error', reject); }); }
const appArgs = () => (packaged ? [] : [desktop]);
const sandboxArgs = () => (typeof process.getuid === 'function' && process.getuid() === 0) || process.env.LATTICE_ELECTRON_NO_SANDBOX === '1' ? ['--no-sandbox'] : [];

test.before(async () => {
  if (skip) return;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-desktop-data-'));
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-desktop-profile-'));
  env = { ...process.env, LATTICE_DATA_DIR: dataDir, LATTICE_DESKTOP_USER_DATA: userData, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' };
  delete env.ELECTRON_RUN_AS_NODE; delete env.LATTICE_HOST;
  if (needDisplay) env.DISPLAY = await startXvfb();
  app = await pw._electron.launch({ executablePath: electron, args: [...sandboxArgs(), ...appArgs()], env, timeout: 60000 });
  // Record external opens instead of starting a real browser.
  await app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openExternal = async (u) => { globalThis.__opened.push(u); }; });
  win = await app.firstWindow({ timeout: 60000 });
  win.on('request', (r) => requests.push(r.url()));
  await win.waitForURL(/\/lattice\.html/, { timeout: 60000 });
  await win.waitForLoadState('domcontentloaded');
  origin = new URL(win.url()).origin;
});
test.after(async () => {
  try { if (app) await app.close(); } catch {}
  if (xvfb) xvfb.kill('SIGKILL');
});

test('window loads lattice.html from a 127.0.0.1 server started with Electron\'s Node', { skip, timeout: 90000 }, async () => {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(new URL(win.url()).pathname, '/lattice.html');
  assert.equal(await win.evaluate(() => !!document.querySelector('meta[name="lattice-local-backend"]')), true);
  assert.equal(await win.evaluate(() => window.LatticeRuntime.hasLocalBackend()), true);
  assert.equal(await win.evaluate(() => window.latticeDesktop && window.latticeDesktop.desktop), true, 'preload flag present');
  assert.equal(await win.evaluate(() => typeof window.require + typeof window.process), 'undefinedundefined', 'no Node in the page');
});

test('/health reports this build and the data folder is the one given', { skip, timeout: 30000 }, async () => {
  const h = await get(origin + '/health');
  assert.equal(h.status, 200);
  const d = JSON.parse(h.text);
  assert.equal(d.version, BUILD.version); assert.equal(d.buildId, BUILD.buildId); assert.ok(d.launchId, 'started by the desktop app with a launch id');
  // A write through the app lands in LATTICE_DATA_DIR (same folder rules as the zip version).
  await win.evaluate(() => window.LatticeStore.setItem('lattice.theme.v1', 'dark'));
  const deadline = Date.now() + 5000; let state = '';
  while (Date.now() < deadline) { try { state = fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'); if (state.includes('lattice.theme.v1')) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  assert.match(state, /lattice\.theme\.v1/);
});

test('a mocked lookup completes in the desktop window', { skip, timeout: 60000 }, async () => {
  const addr = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
  await win.route('**/proxy', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    if (String(body.url || '').includes('blockchair')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { [addr]: { address: { balance: 100000000, received: 200000000, spent: 100000000, transaction_count: 3 } } } }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  const r = await win.evaluate(async (a) => { const x = await window.LatticeEngine.run('crypto', a, { localOnly: false }); const s = x.data.sources.find((y) => y.name === 'Blockchair address summary'); return { status: x.status, source: s && s.status, tx: s && s.data && s.data.transactionCount }; }, addr);
  assert.deepEqual(r, { status: 'complete', source: 'ok', tx: 3 });
  await win.unroute('**/proxy');
});

test('runtime window settings: isolation, sandbox, no Node, web security, permissions denied', { skip, timeout: 30000 }, async () => {
  const p = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return w.webContents.getLastWebPreferences(); });
  assert.equal(p.contextIsolation, true); assert.equal(p.nodeIntegration, false); assert.equal(p.sandbox, true); assert.equal(p.webSecurity, true);
  assert.equal(p.webviewTag, false); assert.equal(p.allowRunningInsecureContent, false); assert.equal(p.nodeIntegrationInSubFrames, false); assert.equal(p.nodeIntegrationInWorker, false);
  const perm = await win.evaluate(async () => { try { const s = await navigator.permissions.query({ name: 'notifications' }); return s.state; } catch (e) { return 'error'; } });
  assert.notEqual(perm, 'granted');
  const geo = await win.evaluate(() => new Promise((res) => { if (!navigator.geolocation) return res('none'); navigator.geolocation.getCurrentPosition(() => res('granted'), (e) => res('denied:' + e.code), { timeout: 3000 }); }));
  assert.notEqual(geo, 'granted');
});

test('external links go to the system browser and the window never leaves the local origin', { skip, timeout: 30000 }, async () => {
  const popup = await win.evaluate(() => window.open('https://example.com/docs', '_blank'));
  assert.equal(popup, null, 'remote pages never open inside the app');
  await win.evaluate(() => { const a = document.createElement('a'); a.href = 'https://example.org/'; a.textContent = 'x'; document.body.append(a); a.click(); });
  await win.evaluate(() => { location.href = 'file:///etc/passwd'; });
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(new URL(win.url()).origin, origin);
  const got = await app.evaluate(() => globalThis.__opened);
  assert.ok(got.includes('https://example.com/docs'), JSON.stringify(got));
  assert.ok(got.includes('https://example.org/'), JSON.stringify(got));
  assert.ok(!got.some((u) => u.startsWith('file:')), 'file: never opened');
});

test('Print / Save as PDF opens a locked blank window inside the app that cannot navigate away', { skip, timeout: 30000 }, async () => {
  const before = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const ok = await win.evaluate(() => { const w = window.open('', '_blank'); if (!w) return false; w.document.open(); w.document.write('<!doctype html><title>Case report</title><p>Report</p>'); w.document.close(); window.__printWin = w; return true; });
  assert.equal(ok, true, 'blank print window allowed');
  await new Promise((r) => setTimeout(r, 500));
  const info = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ url: w.webContents.getURL(), prefs: w.webContents.getLastWebPreferences() })));
  assert.equal(info.length, before + 1);
  const popup = info.find((w) => w.url === 'about:blank');
  assert.ok(popup, JSON.stringify(info.map((w) => w.url)));
  assert.equal(popup.prefs.contextIsolation, true); assert.equal(popup.prefs.nodeIntegration, false); assert.equal(popup.prefs.sandbox, true); assert.equal(popup.prefs.webSecurity, true);
  await win.evaluate(() => { try { window.__printWin.location.href = 'https://example.net/'; } catch (_) {} });
  await new Promise((r) => setTimeout(r, 600));
  const urls = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()));
  assert.ok(!urls.some((u) => u.startsWith('https://example.net')), JSON.stringify(urls));
  assert.ok((await app.evaluate(() => globalThis.__opened)).includes('https://example.net/'), 'sent to the system browser instead');
  await win.evaluate(() => window.__printWin.close());
  await new Promise((r) => setTimeout(r, 300));
});

test('the window makes no remote requests of its own (lookups go through the server)', { skip, timeout: 30000 }, async () => {
  const blocked = await win.evaluate(async () => { try { await fetch('https://example.com/'); return 'reached'; } catch { return 'blocked'; } });
  assert.equal(blocked, 'blocked');
  const remote = requests.filter((u) => !u.startsWith(origin + '/') && !/^(data|blob|devtools):/.test(u));
  assert.deepEqual(remote.filter((u) => !/^https:/.test(u) || !/\.(png|jpe?g|gif|webp|svg|ico)(\?|$)/i.test(u)), [], 'only the local origin (and https images left to the CSP)');
});

test('a second launch exits and focuses the first window', { skip, timeout: 60000 }, async () => {
  const second = spawn(electron, [...sandboxArgs(), ...appArgs()], { env, stdio: 'ignore' });
  const code = await new Promise((r) => { const t = setTimeout(() => { second.kill('SIGKILL'); r('timeout'); }, 30000); second.once('exit', (c) => { clearTimeout(t); r(c); }); });
  assert.equal(code, 0, 'second instance quits on its own');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
});

test('closing the app stops the server and remembers the window', { skip, timeout: 60000 }, async () => {
  await app.close(); app = null;
  let down = false;
  for (let i = 0; i < 50 && !down; i++) { try { await get(origin + '/health'); await new Promise((r) => setTimeout(r, 100)); } catch { down = true; } }
  assert.equal(down, true, 'server stopped with the app');
  const state = JSON.parse(fs.readFileSync(path.join(userData, 'window-state.json'), 'utf8'));
  assert.equal(state.port, Number(new URL(origin).port));
  assert.ok(state.bounds && state.bounds.width >= 390);
});
