'use strict';
// Device-local persistence for the standalone workbench.  The state filename
// intentionally remains state.json so earlier local-workbench data is reused without
// importing, rewriting, or deleting it.  account.json is not read or changed.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const dataDir = path.resolve(process.env.LATTICE_DATA_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'Lattice'));
const statePath = path.join(dataDir, 'state.json');
const lockPath = path.join(dataDir, '.state.lock');
const windowsBackupPath = path.join(dataDir, '.state.json.bak');
const KEYS = new Set([
  'lattice.analytics.v1',
  'lattice.historyPrefs.v1',
  'lattice.cases.v1',
  'lattice.pins.v1',
  'lattice.riskRules.v1',
  'lattice.theme.v1',
  'lattice.investigations.v1',
  'lattice.historyPins.v1',
  'lattice.searchPrefs.v1',
  'lattice.watchlist.v1',
]);
const MAX_VALUE = 16 * 1024 * 1024;
const MAX_STATE = 32 * 1024 * 1024;
const LOCK_ATTEMPTS = 200;
const LOCK_RETRY_MS = 10;
const LOCK_STALE_MS = 30_000;

function error(status, message) { return Object.assign(new Error(message), { status }); }
function ensureDir() { fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 }); }
function sleep(ms) {
  // Synchronous storage writes keep the existing API. Atomics.wait provides a
  // bounded, CPU-free retry on both Windows and POSIX without another package.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function acquireLock() {
  ensureDir();
  const token = crypto.randomBytes(16).toString('hex');
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    let fd;
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(fd, `${process.pid}:${Date.now()}:${token}\n`, 'utf8');
      fs.fsyncSync(fd);
      return { fd, token };
    } catch (e) {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch {}
        try { fs.unlinkSync(lockPath); } catch {}
      }
      if (e.code !== 'EEXIST') throw error(503, 'Local storage is unavailable; existing data was not changed.');
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          try { fs.unlinkSync(lockPath); } catch {}
          continue;
        }
      } catch (statError) {
        if (statError.code !== 'ENOENT') throw error(503, 'Local storage is busy; retry later.');
      }
      sleep(LOCK_RETRY_MS);
    }
  }
  throw error(503, 'Local storage is busy; retry later.');
}
function releaseLock(lock) {
  try { fs.closeSync(lock.fd); } catch {}
  try {
    if (fs.readFileSync(lockPath, 'utf8').includes(lock.token)) fs.unlinkSync(lockPath);
  } catch {}
}
function readState() {
  try {
    const value = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw Error('invalid');
    return value;
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw error(503, 'Local storage is unavailable or invalid; existing data was not changed.');
  }
}
function get(key) {
  if (!KEYS.has(key)) throw error(400, 'Invalid storage key.');
  const value = readState()[key];
  return typeof value === 'string' ? value : null;
}
function replaceState(temporary) {
  if (process.platform !== 'win32') {
    fs.renameSync(temporary, statePath);
    return;
  }
  // Windows does not consistently replace an existing file with renameSync.
  // Move the intact old file to a recovery name only after the new file has
  // been fully written and fsynced. A later writer repairs an interrupted
  // replacement before proceeding.
  try {
    if (!fs.existsSync(statePath) && fs.existsSync(windowsBackupPath))
      fs.renameSync(windowsBackupPath, statePath);
    if (fs.existsSync(statePath) && fs.existsSync(windowsBackupPath))
      fs.unlinkSync(windowsBackupPath);
    if (fs.existsSync(statePath)) fs.renameSync(statePath, windowsBackupPath);
    try {
      fs.renameSync(temporary, statePath);
    } catch (e) {
      if (!fs.existsSync(statePath) && fs.existsSync(windowsBackupPath))
        fs.renameSync(windowsBackupPath, statePath);
      throw e;
    }
    try { fs.unlinkSync(windowsBackupPath); } catch {}
  } catch (e) {
    throw error(503, 'Local storage replacement failed; existing data was not changed.');
  }
}
function put(key, value) {
  if (!KEYS.has(key)) throw error(400, 'Invalid storage key.');
  if (value !== null && (typeof value !== 'string' || Buffer.byteLength(value) > MAX_VALUE))
    throw error(413, 'Storage value exceeds the 16 MiB limit.');
  if (value !== null && key !== 'lattice.theme.v1') {
    try { JSON.parse(value); } catch { throw error(400, 'Invalid stored JSON.'); }
  }
  const lock = acquireLock();
  const temporary = path.join(dataDir, '.state-' + crypto.randomBytes(12).toString('hex') + '.tmp');
  try {
    const all = readState();
    if (value === null) delete all[key]; else all[key] = value;
    const output = JSON.stringify(all);
    if (Buffer.byteLength(output) > MAX_STATE) throw error(413, 'Local storage exceeds the 32 MiB limit.');
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, output, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      try { fs.closeSync(fd); } catch {}
    }
    replaceState(temporary);
  } finally {
    try { fs.unlinkSync(temporary); } catch {}
    releaseLock(lock);
  }
}
module.exports = { dataDir, statePath, KEYS, MAX_VALUE, MAX_STATE, readState, get, put };
