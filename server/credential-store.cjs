'use strict';
/*
 * API key storage backed by the operating system where available:
 *  - Windows: DPAPI (CurrentUser scope) through PowerShell; the secret is
 *    passed on standard input, never on a command line.
 *  - macOS: the login Keychain through `security -i` (commands on stdin).
 *  - Linux: the Secret Service through `secret-tool` (secret on stdin).
 *  - Otherwise: an AES-256-GCM encrypted file with its key beside it
 *    (owner-only permissions). This fallback is reported as "file", not as
 *    OS-backed, because anyone who can read the data folder can decrypt it.
 * The index file lists providers, backend and the last four characters only.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const SERVICE = 'Lattice';
const PROVIDER_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const MAX_SECRET = 4096;

function run(cmd, args, input, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false;
    let child;
    try { child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { return resolve({ code: -1, out: '', err: String(e.message) }); }
    const timer = setTimeout(() => { if (!done) { child.kill(); finish(-2); } }, timeoutMs);
    function finish(code) { if (done) return; done = true; clearTimeout(timer); resolve({ code, out, err }); }
    child.stdout.on('data', (d) => { out += d; if (out.length > 65536) child.kill(); });
    child.stderr.on('data', (d) => { err += d; if (err.length > 65536) child.kill(); });
    child.on('error', () => finish(-1));
    child.on('close', (code) => finish(code));
    child.stdin.on('error', () => {});
    child.stdin.end(input == null ? '' : input);
  });
}

function commandExists(cmd, args = ['--version']) {
  try { const r = spawnSync(cmd, args, { stdio: 'ignore', timeout: 3000, windowsHide: true }); return !r.error; } catch { return false; }
}

function detectBackend() {
  const forced = process.env.LATTICE_CREDENTIAL_BACKEND;
  if (forced && ['dpapi', 'keychain', 'secret-service', 'file'].includes(forced)) return forced;
  if (process.platform === 'win32' && commandExists('powershell.exe', ['-NoProfile', '-Command', 'exit 0'])) return 'dpapi';
  if (process.platform === 'darwin' && commandExists('security', ['help'])) return 'keychain';
  if (process.platform === 'linux' && commandExists('secret-tool', ['--help']) && process.env.DBUS_SESSION_BUS_ADDRESS) return 'secret-service';
  return 'file';
}

const PS_PROTECT = "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($s),$null,'CurrentUser'))";
const PS_UNPROTECT = "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))";

function quoteSecurity(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }

class CredentialStore {
  constructor({ dataDir, backend } = {}) {
    this.dir = dataDir;
    this.backend = backend || detectBackend();
    this.indexPath = path.join(dataDir, 'credentials.json');
    this.keyPath = path.join(dataDir, '.credential-key');
  }
  osBacked() { return this.backend !== 'file'; }
  _readIndex() { try { const v = JSON.parse(fs.readFileSync(this.indexPath, 'utf8')); return v && typeof v === 'object' && v.providers ? v : { providers: {} }; } catch { return { providers: {} }; } }
  _writeIndex(idx) {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = this.indexPath + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(idx), { mode: 0o600 });
    fs.renameSync(tmp, this.indexPath);
  }
  _fileKey() {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    try { const k = Buffer.from(fs.readFileSync(this.keyPath, 'utf8').trim(), 'base64'); if (k.length === 32) return k; } catch {}
    const k = crypto.randomBytes(32);
    fs.writeFileSync(this.keyPath, k.toString('base64'), { mode: 0o600, flag: 'w' });
    return k;
  }
  _check(provider, secret) {
    if (!PROVIDER_RE.test(String(provider))) throw Object.assign(new Error('Invalid provider id.'), { status: 400 });
    if (secret !== undefined && (typeof secret !== 'string' || !secret.trim() || secret.length > MAX_SECRET || /[\r\n\0]/.test(secret))) throw Object.assign(new Error('Invalid key value.'), { status: 400 });
  }

  status() { return { backend: this.backend, osBacked: this.osBacked(), label: { dpapi: 'Windows DPAPI (your user account)', keychain: 'macOS Keychain', 'secret-service': 'Secret Service (GNOME Keyring / KWallet)', file: 'Encrypted file in the Lattice data folder (not OS-backed)' }[this.backend] }; }

  list() {
    const idx = this._readIndex();
    return Object.keys(idx.providers).sort().map((p) => ({ provider: p, backend: idx.providers[p].backend, last4: idx.providers[p].last4, updatedAt: idx.providers[p].updatedAt }));
  }

  async set(provider, secret) {
    this._check(provider, secret);
    const idx = this._readIndex(), entry = { backend: this.backend, last4: secret.slice(-4), updatedAt: new Date().getTime() };
    if (this.backend === 'dpapi') {
      const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_PROTECT], secret);
      if (r.code !== 0 || !r.out.trim()) throw Object.assign(new Error('Windows could not protect the key.'), { status: 503 });
      entry.blob = r.out.trim();
    } else if (this.backend === 'keychain') {
      const r = await run('security', ['-i'], 'add-generic-password -U -s ' + quoteSecurity(SERVICE) + ' -a ' + quoteSecurity(provider) + ' -w ' + quoteSecurity(secret) + '\n');
      if (r.code !== 0) throw Object.assign(new Error('The Keychain did not accept the key.'), { status: 503 });
    } else if (this.backend === 'secret-service') {
      const r = await run('secret-tool', ['store', '--label=Lattice ' + provider, 'service', SERVICE, 'account', provider], secret);
      if (r.code !== 0) throw Object.assign(new Error('The Secret Service did not accept the key.'), { status: 503 });
    } else {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', this._fileKey(), iv);
      c.setAAD(Buffer.from(provider));
      const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
      entry.blob = Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
    }
    idx.providers[provider] = entry;
    this._writeIndex(idx);
    return { provider, backend: entry.backend, last4: entry.last4 };
  }

  async get(provider) {
    this._check(provider);
    const entry = this._readIndex().providers[provider];
    if (!entry) return null;
    if (entry.backend === 'dpapi') {
      const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_UNPROTECT], entry.blob || '');
      return r.code === 0 ? r.out.replace(/\r?\n$/, '') : null;
    }
    if (entry.backend === 'keychain') { const r = await run('security', ['find-generic-password', '-s', SERVICE, '-a', provider, '-w']); return r.code === 0 ? r.out.replace(/\n$/, '') : null; }
    if (entry.backend === 'secret-service') { const r = await run('secret-tool', ['lookup', 'service', SERVICE, 'account', provider]); return r.code === 0 ? r.out.replace(/\n$/, '') : null; }
    try {
      const buf = Buffer.from(entry.blob, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', this._fileKey(), buf.subarray(0, 12));
      d.setAAD(Buffer.from(provider)); d.setAuthTag(buf.subarray(12, 28));
      return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
    } catch { return null; }
  }

  async remove(provider) {
    this._check(provider);
    const idx = this._readIndex(), entry = idx.providers[provider];
    if (!entry) return false;
    if (entry.backend === 'keychain') await run('security', ['delete-generic-password', '-s', SERVICE, '-a', provider]);
    if (entry.backend === 'secret-service') await run('secret-tool', ['clear', 'service', SERVICE, 'account', provider]);
    delete idx.providers[provider];
    this._writeIndex(idx);
    return true;
  }
}

module.exports = { CredentialStore, detectBackend, PROVIDER_RE };
