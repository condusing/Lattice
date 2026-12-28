'use strict';
/*
 * Lattice desktop helpers. Plain Node, no Electron import, so the offline
 * tests can check the free-port choice, the single-instance wiring, the
 * window security settings, navigation rules and window-state handling
 * without launching Electron.
 */
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');

const LOOPBACK = '127.0.0.1';

/*
 * Window security. Every value here is checked statically by
 * tests/lattice-desktop-unit.cjs; main.cjs passes this object unchanged.
 * No remote module, no Node in the page, the page runs in a sandbox with an
 * isolated preload world, web security stays on, and spellcheck is off so
 * Chromium never downloads dictionaries from the network.
 */
const WEB_PREFERENCES = Object.freeze({
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  experimentalFeatures: false,
  enableBlinkFeatures: '',
  webviewTag: false,
  spellcheck: false,
  navigateOnDragDrop: false,
  safeDialogs: true,
});

/* Where the Lattice server files live: next to desktop/ in a checkout or the
 * unzipped release, or in resources/lattice inside an installed app. */
function serverRoot({ isPackaged, resourcesPath, here = __dirname } = {}) {
  return isPackaged ? path.join(resourcesPath, 'lattice') : path.resolve(here, '..');
}

function validPort(n) { return Number.isInteger(n) && n >= 1024 && n <= 65535; }

/* Port the zip version uses (PORT.txt), so the app keeps the same origin
 * when it is free. Falls back to 3000. */
function preferredPort(root, saved) {
  if (validPort(Number(saved))) return Number(saved);
  try { const p = Number(fs.readFileSync(path.join(root, 'PORT.txt'), 'utf8').trim()); if (validPort(p)) return p; } catch {}
  return 3000;
}

function tryListen(port, host = LOOPBACK) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.unref();
    s.once('error', () => resolve(null));
    s.listen({ port, host, exclusive: true }, () => { const got = s.address().port; s.close(() => resolve(got)); });
  });
}

/* A free 127.0.0.1 port: the preferred one when nothing listens on it,
 * otherwise one the OS hands out. Only ever binds loopback. */
async function findFreePort(preferred, host = LOOPBACK) {
  if (host !== LOOPBACK) throw new Error('The desktop app only binds 127.0.0.1');
  if (validPort(Number(preferred))) { const p = await tryListen(Number(preferred), host); if (p) return p; }
  const p = await tryListen(0, host);
  if (!p) throw new Error('No free local port');
  return p;
}

/* Single instance: the first copy keeps running; a second launch focuses the
 * first window and quits. Returns true when this process is the primary. */
function setupSingleInstance(app, focusExisting) {
  const primary = app.requestSingleInstanceLock();
  if (!primary) { app.quit(); return false; }
  app.on('second-instance', () => { try { focusExisting(); } catch {} });
  return true;
}

function originOf(port) { return 'http://' + LOOPBACK + ':' + port; }

/* True only for documents on the app's own local origin. */
function isAppUrl(url, origin) {
  try { const u = new URL(String(url)); return u.origin === origin && (u.protocol === 'http:'); } catch { return false; }
}

/* Links that may open in the system browser: http(s) and mailto only, never
 * file:, javascript:, custom schemes, or the app's own origin. */
function externalUrl(url, origin) {
  let u; try { u = new URL(String(url)); } catch { return null; }
  if (u.origin === origin) return null;
  if (u.protocol === 'https:' || u.protocol === 'http:') return u.username || u.password ? null : u.href;
  if (u.protocol === 'mailto:') return u.href;
  return null;
}

/* A blank window the page opens and writes into itself (Print / Save as PDF
 * for case reports). It gets the same locked-down settings and no preload. */
function isBlankPopup(url) { return url === 'about:blank' || url === ''; }

/* Requests the window itself may make: the local server, plus in-page data,
 * blob and devtools schemes. Remote https images are left to the page's
 * Content-Security-Policy (the server drops them while anonymity is on);
 * every other remote request from the window is cancelled. */
function allowRequest(url, resourceType, origin) {
  let u; try { u = new URL(String(url)); } catch { return false; }
  if (u.origin === origin) return true;
  if (['data:', 'blob:', 'devtools:'].includes(u.protocol)) return true;
  if (u.protocol === 'https:' && resourceType === 'image') return true;
  return false;
}

const DEFAULT_BOUNDS = Object.freeze({ width: 1280, height: 860 });

/* Window state: size, position, maximized. Bad or missing values fall back to
 * defaults; a position is kept only when it is still on a connected display. */
function loadState(file) {
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return d && typeof d === 'object' ? d : {}; } catch { return {}; }
}
function saveState(file, state) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(state)); fs.renameSync(tmp, file); } catch {}
}
function windowBounds(saved, displays) {
  const b = saved && saved.bounds || {};
  const out = { width: DEFAULT_BOUNDS.width, height: DEFAULT_BOUNDS.height };
  if (Number.isInteger(b.width) && b.width >= 390 && b.width <= 10000) out.width = b.width;
  if (Number.isInteger(b.height) && b.height >= 500 && b.height <= 10000) out.height = b.height;
  if (Number.isInteger(b.x) && Number.isInteger(b.y)) {
    const visible = (displays || []).some((d) => { const a = d.workArea || d.bounds || {}; return b.x + 40 >= a.x && b.y >= a.y && b.x + 40 <= a.x + a.width && b.y + 40 <= a.y + a.height; });
    if (visible) { out.x = b.x; out.y = b.y; }
  }
  return out;
}

/* Wait until /health on the child answers with this launch's id. */
function waitForHealth(origin, launchId, { timeoutMs = 20000, isAlive = () => true } = {}) {
  const end = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (!isAlive()) return reject(new Error('The Lattice server exited during start-up.'));
      if (Date.now() > end) return reject(new Error('The Lattice server did not start in time.'));
      const req = http.get(origin + '/health', { timeout: 1000 }, (res) => {
        let text = ''; res.on('data', (c) => { text += c; if (text.length > 20000) req.destroy(); });
        res.on('end', () => { try { const d = JSON.parse(text); if (res.statusCode === 200 && d.launchId === launchId) return resolve(d); } catch {} setTimeout(tick, 150); });
      });
      req.on('timeout', () => req.destroy()); req.on('error', () => setTimeout(tick, 150));
    };
    tick();
  });
}

/* Environment for the server child: Electron's bundled Node (no separate Node
 * install), loopback bind, this launch's id. LATTICE_HOST is removed so the
 * desktop server can never be exposed beyond 127.0.0.1. LATTICE_DATA_DIR
 * passes through when the user set it; otherwise the server picks the same
 * folder the zip version uses. */
function childEnv(base, { port, launchId }) {
  const env = { ...base, ELECTRON_RUN_AS_NODE: '1', PORT: String(port), LATTICE_LAUNCH_ID: launchId, LATTICE_DESKTOP: '1' };
  delete env.LATTICE_HOST; delete env.LATTICE_PUBLIC_ORIGIN; delete env.LATTICE_ACCESS_TOKEN; delete env.NODE_OPTIONS;
  return env;
}

module.exports = { LOOPBACK, WEB_PREFERENCES, DEFAULT_BOUNDS, serverRoot, preferredPort, findFreePort, setupSingleInstance, originOf, isAppUrl, externalUrl, isBlankPopup, allowRequest, loadState, saveState, windowBounds, waitForHealth, childEnv };
