'use strict';
/*
 * Lattice desktop app (Electron main process).
 *
 * Starts the unchanged Lattice server (local-proxy.cjs) as a child process
 * with Electron's bundled Node (ELECTRON_RUN_AS_NODE), on a free 127.0.0.1
 * port, and shows it in one locked-down window. Lookups, anonymity mode and
 * the kill switch all stay in the server; this process makes no lookup
 * requests of its own, and the window may only reach the local origin
 * (plus https images, which the page's own CSP drops while anonymity is on).
 *
 * The server runs as a child rather than in this process so its synchronous
 * storage writes never freeze the window, and so a clean shutdown is a
 * simple process stop.
 */
const { app, BrowserWindow, Menu, shell, session, screen, dialog } = require('electron');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const L = require('./lib.cjs');

const ROOT = L.serverRoot({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath });
const ICON = path.join(ROOT, 'branding', process.platform === 'win32' ? 'Lattice-icon.ico' : 'Lattice-icon.png');
let win = null, child = null, origin = null, quitting = false, stateFile = null;

// Tests and portable setups can keep the window profile elsewhere. Set before
// the single-instance lock, which is tied to this folder.
if (process.env.LATTICE_DESKTOP_USER_DATA) app.setPath('userData', path.resolve(process.env.LATTICE_DESKTOP_USER_DATA));
app.enableSandbox();
// Electron and Chromium extras that would talk to the network on their own.
app.commandLine.appendSwitch('disable-features', 'SpellcheckService,AutofillServerCommunication,MediaRouter,OptimizationHints,Translate');
app.commandLine.appendSwitch('no-pings');

// window.open: a blank print window stays inside the app with the same locked
// settings; http(s) and mailto links go to the system browser; everything
// else is refused.
function windowOpen({ url }) {
  if (L.isBlankPopup(url)) return { action: 'allow', overrideBrowserWindowOptions: { parent: win || undefined, autoHideMenuBar: true, title: 'Lattice', icon: ICON, webPreferences: { ...L.WEB_PREFERENCES } } };
  const ext = L.externalUrl(url, origin); if (ext) shell.openExternal(ext);
  return { action: 'deny' };
}
function lockNavigation(contents) {
  contents.on('will-navigate', (e, url) => { if (!L.isAppUrl(url, origin)) { e.preventDefault(); const ext = L.externalUrl(url, origin); if (ext) shell.openExternal(ext); } });
  contents.on('will-redirect', (e, url) => { if (!L.isAppUrl(url, origin)) e.preventDefault(); });
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.setWindowOpenHandler(windowOpen);
}

function focusWindow() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

if (!L.setupSingleInstance(app, focusWindow)) {
  // Another Lattice window is already open; it has been focused.
} else {
  app.whenReady().then(start).catch(fatal);
}

function fatal(err) {
  try { dialog.showErrorBox('Lattice could not start', String(err && err.message || err) + '\n\nIf another program uses the port, close it and open Lattice again.'); } catch {}
  stopServer().finally(() => app.exit(1));
}

async function startServer(port) {
  const launchId = crypto.randomBytes(24).toString('hex');
  child = spawn(process.execPath, [path.join(ROOT, 'local-proxy.cjs')], { cwd: ROOT, env: L.childEnv(process.env, { port, launchId }), stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
  let alive = true;
  child.once('exit', (code) => { alive = false; child = null; if (!quitting) { quitting = true; if (code !== 0) try { dialog.showErrorBox('Lattice stopped', 'The Lattice server stopped unexpectedly (exit ' + code + ').'); } catch {} app.quit(); } });
  await L.waitForHealth(L.originOf(port), launchId, { isAlive: () => alive });
}

function stopServer() {
  return new Promise((resolve) => {
    const c = child; if (!c) return resolve();
    const t = setTimeout(() => { try { c.kill('SIGKILL'); } catch {} resolve(); }, 3000);
    c.once('exit', () => { clearTimeout(t); resolve(); });
    try { c.kill('SIGTERM'); } catch { clearTimeout(t); resolve(); }
  });
}

function lockDownSession(ses) {
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  if (ses.setDevicePermissionHandler) ses.setDevicePermissionHandler(() => false);
  if (ses.setDisplayMediaRequestHandler) ses.setDisplayMediaRequestHandler((_req, cb) => cb({}));
  ses.webRequest.onBeforeRequest((details, cb) => cb({ cancel: !L.allowRequest(details.url, details.resourceType, origin) }));
}

async function start() {
  stateFile = path.join(app.getPath('userData'), 'window-state.json');
  const saved = L.loadState(stateFile);
  const port = await L.findFreePort(L.preferredPort(ROOT, saved.port));
  origin = L.originOf(port);
  lockDownSession(session.defaultSession);
  await startServer(port);

  const bounds = L.windowBounds(saved, screen.getAllDisplays());
  win = new BrowserWindow({ ...bounds, minWidth: 390, minHeight: 500, show: false, title: 'Lattice', icon: ICON, backgroundColor: '#f5f5f7', autoHideMenuBar: true, webPreferences: { ...L.WEB_PREFERENCES, preload: path.join(__dirname, 'preload.cjs') } });
  if (saved.maximized) win.maximize();
  const wc = win.webContents;
  lockNavigation(wc);
  win.once('ready-to-show', () => win.show());
  const remember = () => { if (!win || win.isDestroyed()) return; L.saveState(stateFile, { port, maximized: win.isMaximized(), bounds: win.isMaximized() ? (saved.bounds || win.getNormalBounds()) : win.getBounds() }); };
  win.on('close', remember);
  win.on('closed', () => { win = null; });
  await win.loadURL(origin + '/lattice.html');
  L.saveState(stateFile, { ...L.loadState(stateFile), port });
}

// Every window, including print windows, gets the same rules.
app.on('web-contents-created', (_e, contents) => lockNavigation(contents));

Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]) : null);

app.on('window-all-closed', () => app.quit());
app.on('activate', () => focusWindow());
app.on('before-quit', (e) => {
  if (!child) return;
  e.preventDefault(); quitting = true;
  stopServer().finally(() => app.quit());
});
process.on('SIGTERM', () => app.quit());
process.on('SIGINT', () => app.quit());
