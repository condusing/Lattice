'use strict';
// Cross-platform start path: start.sh (macOS/Linux) and `node launch.cjs` bring the
// loopback server up, serve the app, honour PORT and LATTICE_NO_BROWSER, and stop on
// Ctrl+C (SIGINT). Offline: nothing leaves 127.0.0.1.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn } = require('node:child_process');
const root = path.join(__dirname, '..');

async function freePort() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }
function start(cmd, args, port) {
  const env = { ...process.env, PORT: String(port), LATTICE_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-launch-')), LATTICE_NO_BROWSER: '1', LATTICE_SKIP_HOLEHE: '1' };
  delete env.DISPLAY; delete env.WAYLAND_DISPLAY;
  const child = spawn(cmd, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  return { child, output: () => out };
}
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)); } return false; }
async function stop(child) {
  const done = new Promise(r => child.once('exit', (code, signal) => r({ code, signal })));
  child.kill('SIGINT');
  const t = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 8000);
  const res = await done; clearTimeout(t); return res;
}

test('launcher scripts exist and keep the Windows path', () => {
  for (const f of ['start.bat', 'install-holehe.bat', 'start.sh', 'install-holehe.sh', 'launch.cjs']) assert.ok(fs.existsSync(path.join(root, f)), f);
  const sh = fs.readFileSync(path.join(root, 'start.sh'), 'utf8'), launch = fs.readFileSync(path.join(root, 'launch.cjs'), 'utf8');
  assert.match(sh, /^#!\/usr\/bin\/env sh/);
  assert.match(sh, />= 20/, 'start.sh checks for Node.js 20+');
  assert.match(sh, /exec node launch\.cjs/);
  assert.match(launch, /process\.platform==='win32'/);
  assert.match(launch, /'darwin'/); assert.match(launch, /xdg-open/);
  if (process.platform !== 'win32') for (const f of ['start.sh', 'install-holehe.sh']) assert.ok(fs.statSync(path.join(root, f)).mode & 0o111, f + ' is executable');
  const hh = fs.readFileSync(path.join(root, 'install-holehe.sh'), 'utf8');
  assert.match(hh, /--no-index --find-links vendor\/holehe\/wheels --require-hashes/);
  assert.match(hh, /holehe==1\.61/);
});

for (const [name, cmd, args] of [['start.sh', 'sh', ['start.sh']], ['node launch.cjs', process.execPath, ['launch.cjs']]]) {
  test(name + ' serves the app on loopback and stops on Ctrl+C', { skip: name === 'start.sh' && process.platform === 'win32' ? 'start.sh is for macOS and Linux' : false, timeout: 40000 }, async () => {
    const port = await freePort(), base = 'http://127.0.0.1:' + port;
    const { child, output } = start(cmd, args, port);
    try {
      assert.ok(await waitFor(() => /Lattice is ready at/.test(output())), 'ready message: ' + output());
      const health = await (await fetch(base + '/health')).json();
      assert.equal(health.status, 'ok'); assert.equal(health.version, JSON.parse(fs.readFileSync(path.join(root, 'build-version.json'), 'utf8')).version);
      assert.ok(health.launchId, 'launch id handed to the server');
      const html = await (await fetch(base + '/')).text();
      assert.match(html, /<title>Lattice/);
      assert.match(output(), new RegExp('Open ' + base.replace(/[.]/g, '\\.') + '/ in your browser'));
    } finally {
      const res = await stop(child);
      assert.ok(res.code === 0 || res.signal === 'SIGINT', 'clean stop: ' + JSON.stringify(res) + ' ' + output());
    }
    assert.ok(await waitFor(async () => { try { await fetch(base + '/health'); return false; } catch { return true; } }, 5000), 'server stopped');
  });
}

test('launchers expect the renamed app page lattice.html and open the root URL', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
  const r = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.ok(fs.existsSync(path.join(root, 'lattice.html')));
  assert.match(r('launch.cjs'), /\['lattice\.html','local-proxy\.cjs'\]/);
  assert.match(r('launch.cjs'), /url = 'http:\/\/127\.0\.0\.1:'\+port\+'\/'/);
  for (const f of ['launch.cjs', 'start.bat', 'start.sh', 'START HERE.txt', 'tools/sync-build.cjs', 'tools/build-legal.cjs', '.github/workflows/test.yml'])
    assert.doesNotMatch(r(f), /index\.html/, f);
});
