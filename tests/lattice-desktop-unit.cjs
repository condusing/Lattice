'use strict';
// Desktop app, offline: free-port choice, single-instance wiring, window
// security settings (static check of webPreferences and main.cjs), navigation
// and request rules, window state, the server child's environment, the
// electron-builder config and the installer workflow. No Electron needed.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const root = path.resolve(__dirname, '..'), desk = path.join(root, 'desktop');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n'); // Windows checkouts use CRLF
const L = require('../desktop/lib.cjs');
const BUILD = require('../build-version.json');

test('desktop files exist and carry no version numbers in their names', () => {
  for (const f of ['main.cjs', 'preload.cjs', 'lib.cjs', 'package.json', 'package-lock.json']) assert.ok(fs.existsSync(path.join(desk, f)), f);
  for (const f of fs.readdirSync(desk)) assert.doesNotMatch(f, /\d+\.\d+/, f);
});

test('webPreferences: isolation, sandbox, no Node, web security, no webview, no remote module', () => {
  const p = L.WEB_PREFERENCES;
  assert.equal(p.contextIsolation, true); assert.equal(p.nodeIntegration, false); assert.equal(p.sandbox, true); assert.equal(p.webSecurity, true);
  assert.equal(p.nodeIntegrationInWorker, false); assert.equal(p.nodeIntegrationInSubFrames, false); assert.equal(p.allowRunningInsecureContent, false);
  assert.equal(p.webviewTag, false); assert.equal(p.experimentalFeatures, false); assert.equal(p.spellcheck, false);
  assert.ok(Object.isFrozen(p));
  assert.ok(!('enableRemoteModule' in p));
  const main = read('desktop/main.cjs');
  assert.match(main, /webPreferences:\s*\{\s*\.\.\.L\.WEB_PREFERENCES,\s*preload:/, 'main.cjs uses the checked settings unchanged');
  for (const f of ['desktop/main.cjs', 'desktop/preload.cjs', 'desktop/lib.cjs']) {
    const src = read(f);
    assert.doesNotMatch(src, /nodeIntegration:\s*true|contextIsolation:\s*false|sandbox:\s*false|webSecurity:\s*false|allowRunningInsecureContent:\s*true/, f);
    assert.doesNotMatch(src, /@electron\/remote|enableRemoteModule|webviewTag:\s*true/, f);
  }
  assert.match(main, /app\.enableSandbox\(\)/);
});

test('main.cjs: permission requests denied, navigation locked, external links to the system browser', () => {
  const main = read('desktop/main.cjs');
  assert.match(main, /setPermissionRequestHandler\(\(_wc, _permission, callback\) => callback\(false\)\)/);
  assert.match(main, /setPermissionCheckHandler\(\(\) => false\)/);
  assert.match(main, /function windowOpen\([\s\S]*?action: 'deny'/);
  assert.match(main, /isBlankPopup\(url\)\) return \{ action: 'allow', overrideBrowserWindowOptions: \{[^}]*webPreferences: \{ \.\.\.L\.WEB_PREFERENCES \}/, 'print windows keep the locked settings');
  assert.match(main, /setWindowOpenHandler\(windowOpen\)/);
  assert.match(main, /'will-navigate'[\s\S]*?isAppUrl/);
  assert.match(main, /web-contents-created', \(_e, contents\) => lockNavigation\(contents\)/);
  assert.match(main, /'will-attach-webview'[\s\S]*?preventDefault/);
  assert.match(main, /shell\.openExternal\(ext\)/);
  assert.match(main, /webRequest\.onBeforeRequest/);
  // No lookups or other network calls from the Electron side: the only request
  // it makes is the /health poll to its own 127.0.0.1 child.
  for (const f of ['desktop/main.cjs', 'desktop/preload.cjs', 'desktop/lib.cjs']) {
    const src = read(f);
    assert.doesNotMatch(src, /require\(['"](?:node:)?https['"]\)|net\.request|\bfetch\(|autoUpdater|electron-updater/, f);
  }
  assert.match(read('desktop/lib.cjs'), /http\.get\(origin \+ '\/health'/);
  assert.doesNotMatch(read('desktop/preload.cjs'), /ipcRenderer|require\(['"](?:node:)?(?:fs|child_process)/);
});

test('isAppUrl, externalUrl and allowRequest keep the window on its own origin', () => {
  const o = 'http://127.0.0.1:3000';
  assert.equal(L.isAppUrl(o + '/lattice.html#workbench', o), true);
  for (const u of ['http://127.0.0.1:3001/', 'http://localhost:3000/', 'https://example.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url']) assert.equal(L.isAppUrl(u, o), false, u);
  assert.equal(L.externalUrl('https://example.com/a?b=1', o), 'https://example.com/a?b=1');
  assert.equal(L.externalUrl('mailto:latticetechsupport@gmail.com', o), 'mailto:latticetechsupport@gmail.com');
  for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'https://user:pw@example.com/', o + '/x', 'vbscript:x']) assert.equal(L.externalUrl(u, o), null, u);
  assert.equal(L.isBlankPopup('about:blank'), true); assert.equal(L.isBlankPopup('https://example.com/'), false); assert.equal(L.isBlankPopup('about:srcdoc'), false);
  assert.equal(L.allowRequest(o + '/proxy', 'xhr', o), true);
  assert.equal(L.allowRequest('data:image/png;base64,AA', 'image', o), true);
  assert.equal(L.allowRequest('https://avatars.example.com/a.png', 'image', o), true, 'images are left to the page CSP');
  for (const [u, t] of [['https://api.example.com/x', 'xhr'], ['https://example.com/s.js', 'script'], ['http://127.0.0.1:9050/', 'xhr'], ['https://example.com/', 'mainFrame'], ['file:///etc/passwd', 'mainFrame']]) assert.equal(L.allowRequest(u, t, o), false, u);
});

async function listenOn(port) { const s = net.createServer(); await new Promise((r, j) => { s.once('error', j); s.listen(port, '127.0.0.1', r); }); return s; }

test('findFreePort uses the preferred port when free and another when it is taken', async () => {
  const probe = await listenOn(0); const free = probe.address().port; await new Promise((r) => probe.close(r));
  assert.equal(await L.findFreePort(free), free);
  const busy = await listenOn(0); const taken = busy.address().port;
  try {
    const got = await L.findFreePort(taken);
    assert.notEqual(got, taken); assert.ok(got > 0 && got < 65536);
    const check = await listenOn(got); await new Promise((r) => check.close(r));
  } finally { await new Promise((r) => busy.close(r)); }
  const any = await L.findFreePort(undefined); assert.ok(any >= 1024);
  await assert.rejects(L.findFreePort(3000, '0.0.0.0'), /only binds 127\.0\.0\.1/);
});

test('preferredPort: saved port, then PORT.txt, then 3000', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-port-'));
  assert.equal(L.preferredPort(d, undefined), 3000);
  fs.writeFileSync(path.join(d, 'PORT.txt'), '4123\n');
  assert.equal(L.preferredPort(d, undefined), 4123);
  assert.equal(L.preferredPort(d, 5222), 5222);
  assert.equal(L.preferredPort(d, 80), 4123, 'privileged or bad saved ports are ignored');
  assert.equal(L.preferredPort(root), Number(read('PORT.txt').trim()));
});

test('single instance: the first copy keeps the lock, a second launch focuses it and quits', () => {
  const fake = (locked) => { const events = {}; return { events, quitCalls: 0, requestSingleInstanceLock: () => locked, quit() { this.quitCalls++; }, on(n, f) { events[n] = f; }, emit(n) { if (events[n]) events[n](); } }; };
  const first = fake(true); let focused = 0;
  assert.equal(L.setupSingleInstance(first, () => { focused++; }), true);
  assert.equal(first.quitCalls, 0);
  first.emit('second-instance'); first.emit('second-instance');
  assert.equal(focused, 2);
  const second = fake(false);
  assert.equal(L.setupSingleInstance(second, () => { throw new Error('must not focus'); }), false);
  assert.equal(second.quitCalls, 1);
  assert.equal(second.events['second-instance'], undefined);
  assert.match(read('desktop/main.cjs'), /if \(!L\.setupSingleInstance\(app, focusWindow\)\)/);
});

test('window state: sane sizes kept, off-screen positions dropped, bad files ignored', () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }];
  assert.deepEqual(L.windowBounds({ bounds: { width: 1000, height: 700, x: 100, y: 50 } }, displays), { width: 1000, height: 700, x: 100, y: 50 });
  assert.deepEqual(L.windowBounds({ bounds: { width: 1000, height: 700, x: 5000, y: 50 } }, displays), { width: 1000, height: 700 });
  assert.deepEqual(L.windowBounds({ bounds: { width: 10, height: 'x' } }, displays), { ...L.DEFAULT_BOUNDS });
  assert.deepEqual(L.windowBounds(undefined, []), { ...L.DEFAULT_BOUNDS });
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-win-')), f = path.join(d, 'sub', 'window-state.json');
  assert.deepEqual(L.loadState(f), {});
  L.saveState(f, { port: 4000, bounds: { width: 900, height: 600 } });
  assert.equal(L.loadState(f).port, 4000);
  fs.writeFileSync(f, '{not json'); assert.deepEqual(L.loadState(f), {});
});

test('server child: Electron\'s Node, loopback only, same data folder as the zip version', () => {
  const env = L.childEnv({ PATH: '/bin', LATTICE_HOST: '0.0.0.0', LATTICE_PUBLIC_ORIGIN: 'http://x:1', LATTICE_ACCESS_TOKEN: 'a'.repeat(30), NODE_OPTIONS: '--inspect', LATTICE_DATA_DIR: '/tmp/d' }, { port: 4567, launchId: 'abc' });
  assert.equal(env.ELECTRON_RUN_AS_NODE, '1'); assert.equal(env.PORT, '4567'); assert.equal(env.LATTICE_LAUNCH_ID, 'abc');
  for (const k of ['LATTICE_HOST', 'LATTICE_PUBLIC_ORIGIN', 'LATTICE_ACCESS_TOKEN', 'NODE_OPTIONS']) assert.equal(env[k], undefined, k);
  assert.equal(env.LATTICE_DATA_DIR, '/tmp/d', 'a user-set data folder passes through');
  assert.equal(L.childEnv({}, { port: 1, launchId: 'x' }).LATTICE_DATA_DIR, undefined, 'otherwise the server picks its usual folder');
  assert.equal(L.serverRoot({ isPackaged: false }), root);
  assert.equal(L.serverRoot({ isPackaged: true, resourcesPath: '/opt/Lattice/resources' }), path.join('/opt/Lattice/resources', 'lattice'));
  const main = read('desktop/main.cjs');
  assert.match(main, /spawn\(process\.execPath, \[path\.join\(ROOT, 'local-proxy\.cjs'\)\]/);
  assert.match(main, /before-quit[\s\S]*stopServer/);
  assert.match(main, /branding/);
});

test('package.json: version matches the build, installers for Windows, macOS and Linux', () => {
  const pkg = JSON.parse(read('desktop/package.json')), lock = JSON.parse(read('desktop/package-lock.json'));
  assert.equal(pkg.version, BUILD.version); assert.equal(lock.version, BUILD.version); assert.equal(lock.packages[''].version, BUILD.version);
  assert.equal(pkg.main, 'main.cjs');
  assert.match(pkg.devDependencies.electron, /^\d+\.\d+\.\d+$/, 'electron pinned'); assert.match(pkg.devDependencies['electron-builder'], /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.author.startsWith('the Lattice developers'), true); assert.match(pkg.build.copyright, /the Lattice developers/);
  const b = pkg.build;
  assert.equal(b.win.target[0].target, 'nsis');
  assert.deepEqual(b.mac.target[0], { target: 'dmg', arch: ['x64', 'arm64'] });
  assert.deepEqual(b.linux.target.map((t) => t.target).sort(), ['AppImage', 'deb']);
  assert.equal(b.directories.output, 'dist');
  for (const k of ['win', 'mac', 'linux']) assert.match(b[k].icon, /^\.\.\/branding\/Lattice-icon\.(ico|png)$/);
  const filter = b.extraResources[0].filter;
  for (const need of ['lattice.html', 'local-proxy.cjs', 'build-version.json', 'server/**/*', 'shared/**/*', 'frontend/**/*', 'branding/**/*']) assert.ok(filter.includes(need), need);
  for (const no of ['!**/node_modules/**', '!desktop/**', '!tests/**']) assert.ok(filter.includes(no), no);
  assert.deepEqual(b.files.sort(), ['lib.cjs', 'main.cjs', 'package.json', 'preload.cjs']);
  assert.equal(b.publish, null, 'electron-builder never publishes by itself');
});

test('.gitignore keeps desktop dependencies and build output out of the repo', () => {
  const gi = read('.gitignore');
  assert.match(gi, /^node_modules\/$/m); assert.match(gi, /^desktop\/dist\/$/m); assert.match(gi, /^desktop\/node_modules\/$/m);
});

test('installer workflow: v* tags and manual runs, three runners, pinned actions, least privilege', () => {
  const y = read('.github/workflows/desktop.yml');
  assert.match(y, /push:\s*\n\s*tags: \['v\*'\]/); assert.match(y, /workflow_dispatch:/);
  for (const os of ['windows-latest', 'macos-latest', 'ubuntu-latest']) assert.match(y, new RegExp('os: ' + os));
  for (const m of y.matchAll(/uses:\s*(\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, 'pinned to a commit: ' + m[1]);
  assert.match(y, /^permissions:\n  contents: read$/m, 'read-only by default');
  assert.equal((y.match(/contents: write/g) || []).length, 1, 'contents: write once');
  const release = y.slice(y.indexOf('\n  release:'));
  assert.match(release, /permissions:\n\s+contents: write/); assert.match(release, /startsWith\(github\.ref, 'refs\/tags\/v'\)/);
  assert.doesNotMatch(y.slice(0, y.indexOf('\n  release:')), /contents: write/);
  assert.match(y, /--win nsis/); assert.match(y, /--mac dmg --x64 --arm64/); assert.match(y, /--linux AppImage deb/);
  assert.match(y, /CSC_IDENTITY_AUTO_DISCOVERY: 'false'/);
});
