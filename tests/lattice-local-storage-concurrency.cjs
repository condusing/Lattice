'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const storageModule = path.join(root, 'server', 'local-storage.cjs');

function writer(dir, key, value) {
  const script = `const storage=require(${JSON.stringify(storageModule)});storage.put(process.argv[1],process.argv[2]);`;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', script, key, JSON.stringify(value)], {
      cwd: root,
      env: { ...process.env, LATTICE_DATA_DIR: dir },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`writer failed (${code ?? signal}): ${stderr}`));
    });
  });
}

test('concurrent local writers preserve unrelated state keys', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-storage-concurrency-'));
  try {
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({
      'lattice.theme.v1': 'dark',
    }), { mode: 0o600 });
    await Promise.all([
      writer(dir, 'lattice.cases.v1', { cases: [{ id: 'writer-a' }] }),
      writer(dir, 'lattice.pins.v1', [{ id: 'writer-b' }]),
    ]);
    const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    assert.deepEqual(JSON.parse(state['lattice.cases.v1']), { cases: [{ id: 'writer-a' }] });
    assert.deepEqual(JSON.parse(state['lattice.pins.v1']), [{ id: 'writer-b' }]);
    assert.equal(state['lattice.theme.v1'], 'dark');
    assert.equal(fs.existsSync(path.join(dir, '.state.lock')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stale local-storage locks are bounded and recoverable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-storage-stale-'));
  try {
    const lock = path.join(dir, '.state.lock');
    fs.writeFileSync(lock, 'stale synthetic lock\n', { mode: 0o600 });
    const old = new Date(Date.now() - 120_000);
    fs.utimesSync(lock, old, old);
    const storage = require('../server/local-storage.cjs');
    // This test process has its own data directory, so use a child for the
    // same environment as a real writer.
    return writer(dir, 'lattice.theme.v1', 'dark').then(() => {
      const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
      assert.equal(state['lattice.theme.v1'], JSON.stringify('dark'));
    }).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
  } finally {
    // The Promise cleanup above owns removal after the asynchronous assertion.
  }
});

test('Windows-safe replacement coverage is conditional on a Windows runner', {
  skip: process.platform !== 'win32',
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-storage-windows-'));
  try {
    await writer(dir, 'lattice.cases.v1', { cases: [{ id: 'windows-a' }] });
    await writer(dir, 'lattice.pins.v1', [{ id: 'windows-b' }]);
    const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    assert.deepEqual(JSON.parse(state['lattice.cases.v1']), { cases: [{ id: 'windows-a' }] });
    assert.deepEqual(JSON.parse(state['lattice.pins.v1']), [{ id: 'windows-b' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});