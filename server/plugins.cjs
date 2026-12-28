'use strict';
/*
 * Lattice plugins: one CommonJS file adds one lookup provider, with no core
 * edits. See docs/PLUGINS.md for the format.
 *
 *  - Where: LATTICE_DATA_DIR/plugins/*.cjs (the user's own) plus the bundled
 *    plugins/examples/*.cjs. Every plugin is disabled until the user turns it
 *    on in Settings > Plugins. Enabling pins the file's SHA-256: an edited
 *    file is disabled again until it is re-enabled.
 *  - How it runs: server/plugin-worker.cjs, a worker thread per call with a
 *    node:vm sandbox that has no require, process, fs, network or timers.
 *    The plugin's only way out is ctx.fetch, which this file serves through
 *    server/request.cjs (anonymity routing and kill switch, proxy-side DNS,
 *    generic UA, private-address denial, per-host concurrency), wrapped by
 *    the server's retry, timeout and circuit-breaker guard.
 *  - What it can reach: https only, exactly the hosts the manifest lists, no
 *    credentials or ports in the URL, no cross-origin redirects.
 *  - What comes back: schema-checked, size-capped, credential-redacted
 *    (server/breach-redaction.cjs), and candidate-forced. A plugin can never
 *    mark identity as confirmed. Every failure is unavailable (unknown), never
 *    a negative.
 *  - Keys: kept in the credential store as plugin.<id>; added to requests by
 *    this file (header or query, per the manifest), never handed to the
 *    plugin code and never returned to the page.
 */
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { Worker } = require('node:worker_threads');
const redaction = require('./breach-redaction.cjs');

const MODULES = Object.freeze(['email', 'username', 'phone', 'network', 'domain', 'crypto']);
const STATUSES = Object.freeze(['ok', 'not_found', 'unavailable', 'rate_limited']);
const CLASSES = Object.freeze(['observed', 'provider-reported', 'candidate']);
const FINDING_TYPES = Object.freeze(['account', 'username', 'email', 'phone', 'domain', 'ip', 'url', 'crypto-address', 'breach', 'name', 'person', 'identity', 'location', 'organization', 'note', 'other']);
// Findings about who someone is, or where, are leads to check: always candidates.
const IDENTITY_TYPES = new Set(['name', 'person', 'identity', 'location', 'organization']);
const FINDING_KEYS = new Set(['class', 'type', 'value', 'label', 'url', 'note', 'confidence', 'confirmed', 'verified', 'identity', 'identityConfirmed']);
const CONFIDENCE = new Set(['low', 'medium', 'high']);
const RESULT_KEYS = new Set(['status', 'message', 'data', 'findings']);
const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const HOST_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const BLOCKED_HOST = /(^|\.)(localhost|local|internal|lan|home\.arpa|onion|invalid|test|example)$/;
const HEADER_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const QUERY_RE = /^[A-Za-z0-9_.-]{1,40}$/;
const FORBIDDEN_KEY_HEADERS = new Set(['host', 'cookie', 'set-cookie', 'connection', 'content-length', 'content-type', 'transfer-encoding', 'te', 'upgrade', 'proxy-authorization', 'user-agent', 'accept', 'accept-encoding', 'origin', 'referer', 'forwarded', 'x-forwarded-for', 'x-real-ip']);
const FETCH_HEADERS = new Set(['accept', 'content-type']);
const LIMITS = Object.freeze({
  lookupTimeoutMs: 20000, // the whole lookup, worker start to result
  fetchTimeoutMs: 15000,  // each ctx.fetch
  loadTimeoutMs: 1000,    // synchronous top-level code when the file loads
  maxFetches: 8,          // ctx.fetch calls per lookup
  maxResponseBytes: 512 * 1024, // each ctx.fetch response (decompressed)
  maxRequestBodyBytes: 32 * 1024,
  maxOutputBytes: 128 * 1024,   // the plugin's JSON result
  maxFileBytes: 256 * 1024,
  maxConcurrent: 4,
});
const IDENTITY_DATA_KEY = /^(identity[-_]?confirmed|confirmed[-_]?identity|same[-_]?person|is[-_]?same[-_]?person|identity[-_]?verified|verified[-_]?identity)$/i;

function fail(status, message, code) { return Object.assign(new Error(message), { status, code }); }
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/* ---------- manifest ---------- */
function validateManifest(m) {
  const errors = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { ok: false, errors: ['manifest must be an object'] };
  const known = new Set(['id', 'name', 'version', 'modules', 'hosts', 'needsKey', 'description', 'limitations', 'keyTest', 'author', 'homepage']);
  for (const k of Object.keys(m)) if (!known.has(k)) errors.push('unknown manifest field: ' + String(k).slice(0, 40));
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) errors.push('id: 2-40 lowercase letters, digits or hyphens');
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 60 || /[\u0000-\u001f<>]/.test(m.name)) errors.push('name: 1-60 characters, no markup');
  if (typeof m.version !== 'string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,20})?$/.test(m.version)) errors.push('version: semver such as 1.0.0');
  if (!Array.isArray(m.modules) || !m.modules.length || m.modules.length > MODULES.length || m.modules.some((x) => !MODULES.includes(x)) || new Set(m.modules).size !== m.modules.length) errors.push('modules: one or more of ' + MODULES.join(', '));
  if (!Array.isArray(m.hosts) || !m.hosts.length || m.hosts.length > 8) errors.push('hosts: 1-8 host names');
  else for (const h of m.hosts) {
    if (typeof h !== 'string' || h !== h.toLowerCase() || !HOST_RE.test(h) || net.isIP(h) || BLOCKED_HOST.test(h)) errors.push('hosts: not an allowed public host name: ' + String(h).slice(0, 80));
  }
  if (m.needsKey !== undefined) {
    const k = normalizeKeySpec(m.needsKey);
    if (!k) errors.push('needsKey: { in: "header" | "query", name } with a safe header or parameter name');
  }
  if (typeof m.description !== 'string' || !m.description.trim() || m.description.length > 600) errors.push('description: 1-600 characters');
  if (typeof m.limitations !== 'string' || !m.limitations.trim() || m.limitations.length > 600) errors.push('limitations: 1-600 characters');
  if (m.keyTest !== undefined) {
    if (!m.needsKey) errors.push('keyTest: only for plugins with needsKey');
    let ok = false;
    try { const u = new URL(String(m.keyTest && m.keyTest.url)); ok = u.protocol === 'https:' && !u.username && !u.password && !u.port && Array.isArray(m.hosts) && m.hosts.includes(u.hostname); } catch (_) {}
    if (!ok) errors.push('keyTest: { url } on one of the manifest hosts, https');
  }
  for (const f of ['author', 'homepage']) if (m[f] !== undefined && (typeof m[f] !== 'string' || m[f].length > 120)) errors.push(f + ': up to 120 characters');
  return errors.length ? { ok: false, errors } : { ok: true, manifest: cleanManifest(m) };
}
function normalizeKeySpec(k) {
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  // Accepted: { in: 'header'|'query', name } or the short { header: name } / { query: name }.
  let where = k.in, name = k.name;
  if (!where && typeof k.header === 'string') { where = 'header'; name = k.header; }
  if (!where && typeof k.query === 'string') { where = 'query'; name = k.query; }
  if (where === 'header' && typeof name === 'string' && HEADER_RE.test(name.toLowerCase()) && !FORBIDDEN_KEY_HEADERS.has(name.toLowerCase())) return { in: 'header', name: name.toLowerCase(), label: str(k.label, 60) || null };
  if (where === 'query' && typeof name === 'string' && QUERY_RE.test(name)) return { in: 'query', name, label: str(k.label, 60) || null };
  return null;
}
function cleanManifest(m) {
  return Object.freeze({
    id: m.id, name: m.name.trim(), version: m.version, modules: Object.freeze([...m.modules]), hosts: Object.freeze([...m.hosts]),
    needsKey: m.needsKey ? Object.freeze(normalizeKeySpec(m.needsKey)) : null,
    keyTest: m.keyTest ? Object.freeze({ url: String(m.keyTest.url) }) : null,
    description: m.description.trim(), limitations: m.limitations.trim(),
    author: m.author ? str(m.author, 120) : null, homepage: m.homepage ? str(m.homepage, 120) : null,
  });
}

/* ---------- query checks per module ---------- */
function validQuery(moduleName, q) {
  if (typeof q !== 'string' || !q || q.length > 254 || /[\u0000-\u001f\u007f]/.test(q)) return false;
  switch (moduleName) {
    case 'email': return /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,}$/.test(q);
    case 'username': return /^[A-Za-z0-9_.-]{1,64}$/.test(q);
    case 'phone': return /^\+[1-9]\d{6,14}$/.test(q);
    case 'network': return net.isIP(q) > 0;
    case 'domain': return /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/i.test(q);
    case 'crypto': return /^[A-Za-z0-9:]{20,120}$/.test(q);
    default: return false;
  }
}

/* ---------- output: schema, redaction, candidate forcing ---------- */
function checkJson(value, depth = 0) {
  if (depth > 8) return 'data nests too deeply';
  if (value === null || typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'non-finite number';
  if (typeof value === 'string') return value.length > 4000 ? 'string longer than 4000 characters' : null;
  if (Array.isArray(value)) { if (value.length > 500) return 'array longer than 500 items'; for (const v of value) { const e = checkJson(v, depth + 1); if (e) return e; } return null; }
  if (typeof value === 'object') { const keys = Object.keys(value); if (keys.length > 200) return 'object with more than 200 keys'; for (const k of keys) { if (k.length > 100) return 'key longer than 100 characters'; const e = checkJson(value[k], depth + 1); if (e) return e; } return null; }
  return 'unsupported value';
}
function stripIdentityClaims(v) {
  if (Array.isArray(v)) return v.map(stripIdentityClaims);
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) if (!IDENTITY_DATA_KEY.test(k) && !/^(__proto__|constructor|prototype)$/.test(k)) o[k] = stripIdentityClaims(x); return o; }
  return v;
}
function safeUrl(raw) {
  try { const u = new URL(String(raw)); return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href.slice(0, 500) : null; } catch (_) { return null; }
}
/*
 * validateOutput(raw) -> { ok, result } | { ok:false, error }
 * raw is the plugin's JSON-decoded return value.
 */
function validateOutput(raw, { knownSecrets = [] } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'result must be an object' };
  for (const k of Object.keys(raw)) if (!RESULT_KEYS.has(k)) return { ok: false, error: 'unknown result field: ' + String(k).slice(0, 40) };
  if (!STATUSES.includes(raw.status)) return { ok: false, error: 'status must be one of ' + STATUSES.join(', ') };
  if (raw.message !== undefined && (typeof raw.message !== 'string' || raw.message.length > 500)) return { ok: false, error: 'message must be a string up to 500 characters' };
  if (raw.data !== undefined && raw.data !== null && (typeof raw.data !== 'object' || Array.isArray(raw.data))) return { ok: false, error: 'data must be an object' };
  if (raw.data) { const e = checkJson(raw.data); if (e) return { ok: false, error: 'data: ' + e }; }
  if (raw.findings !== undefined && !Array.isArray(raw.findings)) return { ok: false, error: 'findings must be an array' };
  if ((raw.findings || []).length > 200) return { ok: false, error: 'more than 200 findings' };
  const findings = [];
  let forced = 0;
  for (const f of raw.findings || []) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return { ok: false, error: 'each finding must be an object' };
    for (const k of Object.keys(f)) if (!FINDING_KEYS.has(k)) return { ok: false, error: 'unknown finding field: ' + String(k).slice(0, 40) };
    if (typeof f.class !== 'string') return { ok: false, error: 'finding.class must be a string' };
    if (!FINDING_TYPES.includes(f.type)) return { ok: false, error: 'finding.type must be one of ' + FINDING_TYPES.join(', ') };
    if (typeof f.value !== 'string' || !f.value.trim() || f.value.length > 500) return { ok: false, error: 'finding.value must be a string up to 500 characters' };
    for (const k of ['label', 'note']) if (f[k] !== undefined && (typeof f[k] !== 'string' || f[k].length > 300)) return { ok: false, error: 'finding.' + k + ' must be a string up to 300 characters' };
    if (f.url !== undefined && typeof f.url !== 'string') return { ok: false, error: 'finding.url must be a string' };
    if (f.confidence !== undefined && typeof f.confidence !== 'string') return { ok: false, error: 'finding.confidence must be a string' };
    let cls = f.class;
    const claimsIdentity = f.confirmed === true || f.verified === true || f.identity === true || f.identityConfirmed === true || /^(confirmed|verified|certain|identity)$/i.test(String(f.confidence || ''));
    // Unknown classes ("confirmed", "identity", ...), identity claims and
    // findings about a person become candidates. Never the other way round.
    if (!CLASSES.includes(cls) || claimsIdentity || IDENTITY_TYPES.has(f.type)) { if (cls !== 'candidate') forced++; cls = 'candidate'; }
    const out = { class: cls, type: f.type, value: f.value.trim(), identityConfirmed: false };
    if (cls !== f.class) out.forcedFrom = str(f.class, 40) || 'invalid';
    if (f.label) out.label = f.label;
    if (f.note) out.note = f.note;
    if (f.url) { const u = safeUrl(f.url); if (u) out.url = u; }
    if (CONFIDENCE.has(String(f.confidence || '').toLowerCase())) out.confidence = cls === 'candidate' && String(f.confidence).toLowerCase() === 'high' ? 'medium' : String(f.confidence).toLowerCase();
    findings.push(out);
  }
  // Credentials never survive: field-name and value-shape redaction, the
  // same rules as breach results (metadata only).
  const data = raw.data ? redaction.redactCredentials(stripIdentityClaims(raw.data), { knownSecrets }) : null;
  const cleanFindings = redaction.redactCredentials(findings, { knownSecrets });
  const message = raw.message ? redaction.redactCredentials(String(raw.message), { knownSecrets }) : '';
  return { ok: true, result: { status: raw.status, message, data, findings: Array.isArray(cleanFindings) ? cleanFindings : [], forced } };
}

/* ---------- worker runs ---------- */
const WORKER = path.join(__dirname, 'plugin-worker.cjs');
function runWorker({ source, filename, op, query, module: moduleName, hasKey, onFetch, onEnd, timeoutMs, signal }) {
  return new Promise((resolve) => {
    let done = false, timer = null;
    const worker = new Worker(WORKER, {
      workerData: { source, filename, op, query: query || '', module: moduleName || '', hasKey: !!hasKey, limits: { loadTimeoutMs: LIMITS.loadTimeoutMs, maxOutputBytes: LIMITS.maxOutputBytes, maxFetches: LIMITS.maxFetches } },
      env: {}, stdout: true, stderr: true, argv: [], execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, codeRangeSizeMb: 16, stackSizeMb: 4 },
    });
    worker.stdout?.resume(); worker.stderr?.resume();
    const end = (value) => { if (done) return; done = true; clearTimeout(timer); try { onEnd?.(); } catch (_) {} signal?.removeEventListener?.('abort', onAbort); worker.terminate().catch(() => {}); resolve(value); };
    const onAbort = () => end({ type: 'error', code: 'cancelled', message: 'Cancelled.' });
    if (signal?.aborted) return onAbort();
    signal?.addEventListener?.('abort', onAbort, { once: true });
    timer = setTimeout(() => end({ type: 'error', code: 'timeout', message: 'Plugin did not finish within ' + Math.round(timeoutMs / 1000) + ' s.' }), timeoutMs);
    worker.on('message', async (m) => {
      if (done || !m || typeof m !== 'object') return;
      if (m.type === 'fetch') {
        let reply;
        try { reply = { type: 'fetch-result', id: m.id, ok: true, res: await onFetch(m.req) }; }
        catch (e) { reply = { type: 'fetch-result', id: m.id, ok: false, error: String((e && e.publicMessage) || (e && e.message) || 'Request failed.').slice(0, 240) }; }
        if (!done) { try { worker.postMessage(reply); } catch (_) {} }
      } else if (m.type === 'log') { /* plugin console output is dropped: it may hold identifiers */ }
      else if (m.type === 'manifest' || m.type === 'done' || m.type === 'error') end(m);
    });
    worker.on('error', (e) => end({ type: 'error', code: e && e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'memory' : 'crashed', message: e && e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'Plugin ran out of memory.' : 'Plugin crashed.' }));
    worker.on('exit', () => end({ type: 'error', code: 'exited', message: 'Plugin stopped without a result.' }));
  });
}

/* ---------- the plugin host ---------- */
function create({ dataDir, appDir = path.join(__dirname, '..'), credentials = null, request = null, guard = null, now = () => Date.now(), limits = {} } = {}) {
  if (!dataDir) throw new Error('dataDir required');
  const L = { ...LIMITS, ...limits };
  const userDir = path.join(dataDir, 'plugins');
  const exampleDir = path.join(appDir, 'plugins', 'examples');
  const statePath = path.join(dataDir, 'plugins.json');
  const manifestCache = new Map(); // sha256 -> { manifest, error }
  const sendRequest = request || ((...a) => require('./request.cjs').request(...a));
  // guard(provider, host, method, fn, signal): the server's retry/breaker wrapper.
  const guarded = guard || ((provider, host, method, fn, signal) => fn(signal));
  let active = 0; const waiting = [];
  async function slot(fn) {
    if (active >= L.maxConcurrent) await new Promise((r) => waiting.push(r));
    active++;
    try { return await fn(); } finally { active--; waiting.shift()?.(); }
  }

  function readState() { try { const s = JSON.parse(fs.readFileSync(statePath, 'utf8')); return s && typeof s === 'object' && s.enabled && typeof s.enabled === 'object' ? s : { enabled: {} }; } catch (_) { return { enabled: {} }; } }
  function writeState(s) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const tmp = statePath + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
    fs.renameSync(tmp, statePath);
  }
  function files(dir, source) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return []; }
    return names.filter((n) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}\.c?js$/.test(n)).sort().map((n) => ({ file: path.join(dir, n), name: n, source }));
  }
  async function readPlugin(entry) {
    let st;
    try { st = fs.lstatSync(entry.file); } catch (_) { return null; }
    if (!st.isFile()) return null; // symlinks and folders are skipped
    const base = { file: entry.name, source: entry.source };
    if (st.size > L.maxFileBytes) return { ...base, error: 'File is larger than ' + Math.round(L.maxFileBytes / 1024) + ' KB.' };
    const text = fs.readFileSync(entry.file, 'utf8');
    const sha256 = crypto.createHash('sha256').update(text).digest('hex');
    let cached = manifestCache.get(sha256);
    if (!cached) {
      const r = await slot(() => runWorker({ source: text, filename: entry.name, op: 'manifest', timeoutMs: 5000 }));
      if (r.type !== 'manifest') cached = { error: r.message || 'Plugin could not be loaded.' };
      else {
        let m = null; try { m = JSON.parse(r.out); } catch (_) {}
        const v = validateManifest(m);
        cached = v.ok ? { manifest: v.manifest } : { error: 'Invalid manifest: ' + v.errors.slice(0, 4).join('; ') };
      }
      if (manifestCache.size > 200) manifestCache.clear();
      manifestCache.set(sha256, cached);
    }
    return { ...base, sha256, text, ...cached };
  }
  async function discover() {
    const out = [], seen = new Set();
    for (const entry of [...files(userDir, 'user'), ...files(exampleDir, 'example')]) {
      const p = await readPlugin(entry);
      if (!p) continue;
      if (p.manifest && seen.has(p.manifest.id)) { out.push({ ...p, manifest: null, error: 'Another plugin already uses the id "' + p.manifest.id + '".' }); continue; }
      if (p.manifest) seen.add(p.manifest.id);
      out.push(p);
    }
    return out;
  }
  async function keyStatus(m) {
    if (!m.needsKey) return { required: false, set: false };
    let entry = null;
    try { entry = credentials ? credentials.list().find((c) => c.provider === 'plugin.' + m.id) : null; } catch (_) {}
    return { required: true, in: m.needsKey.in, name: m.needsKey.name, label: m.needsKey.label, set: !!entry, last4: entry ? entry.last4 : null, testable: !!m.keyTest };
  }
  function publicView(p, state) {
    const base = { file: p.file, source: p.source, sha256: p.sha256 || null };
    if (!p.manifest) return { ...base, id: null, valid: false, enabled: false, error: p.error || 'Plugin could not be loaded.' };
    const pinned = state.enabled[p.manifest.id];
    return { ...base, ...p.manifest, valid: true, enabled: pinned === p.sha256, changedSinceEnabled: !!pinned && pinned !== p.sha256, error: null };
  }
  async function list() {
    const state = readState(), all = await discover();
    const plugins = [];
    for (const p of all) { const v = publicView(p, state); if (v.valid) v.key = await keyStatus(p.manifest); plugins.push(v); }
    return { folder: userDir, examplesFolder: exampleDir, limits: { lookupTimeoutMs: L.lookupTimeoutMs, fetchTimeoutMs: L.fetchTimeoutMs, maxFetches: L.maxFetches, maxResponseBytes: L.maxResponseBytes, maxOutputBytes: L.maxOutputBytes }, plugins };
  }
  async function find(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw fail(400, 'Invalid plugin id.', 'PLUGIN_ID');
    const p = (await discover()).find((x) => x.manifest && x.manifest.id === id);
    if (!p) throw fail(404, 'No plugin with this id.', 'PLUGIN_NOT_FOUND');
    return p;
  }
  async function setEnabled(id, on) {
    const p = await find(id), s = readState();
    if (on === true) s.enabled[id] = p.sha256; else delete s.enabled[id];
    writeState(s);
    return list();
  }
  async function enabledPlugins() {
    const s = readState();
    return (await discover()).filter((p) => p.manifest && s.enabled[p.manifest.id] === p.sha256);
  }
  async function setKey(id, key) {
    const p = await find(id);
    if (!p.manifest.needsKey) throw fail(400, 'This plugin does not use a key.', 'PLUGIN_NO_KEY');
    if (!credentials) throw fail(503, 'The key store is unavailable.', 'NO_STORE');
    if (key == null || key === '') { await credentials.remove('plugin.' + id); return { removed: true }; }
    const saved = await credentials.set('plugin.' + id, String(key));
    return { saved: { last4: saved.last4, backend: saved.backend } };
  }
  async function getKey(m) { if (!m.needsKey || !credentials) return null; try { return await credentials.get('plugin.' + m.id); } catch (_) { return null; } }

  // ctx.fetch, main-thread side. Every rule is checked here, not in the sandbox.
  function makeFetch(m, key, signal, counter) {
    const hosts = new Set(m.hosts);
    return async (req) => {
      if (++counter.n > L.maxFetches) throw fail(429, 'Plugin exceeded ' + L.maxFetches + ' requests for one lookup.', 'PLUGIN_FETCH_LIMIT');
      if (!req || typeof req !== 'object') throw fail(400, 'Invalid request.');
      let u; try { u = new URL(String(req.url)); } catch (_) { throw fail(400, 'Invalid URL.', 'PLUGIN_URL'); }
      if (u.protocol !== 'https:') throw fail(403, 'Only https URLs are allowed.', 'PLUGIN_HTTPS_ONLY');
      if (u.username || u.password || u.port) throw fail(403, 'Credentials and ports in URLs are not allowed.', 'PLUGIN_URL');
      const host = u.hostname.toLowerCase();
      if (!hosts.has(host)) throw fail(403, 'Host ' + host.slice(0, 80) + ' is not in this plugin\'s manifest.', 'PLUGIN_HOST');
      const method = String(req.method || 'GET').toUpperCase();
      if (!['GET', 'POST', 'HEAD'].includes(method)) throw fail(405, 'Only GET, POST and HEAD are allowed.', 'PLUGIN_METHOD');
      const headers = {};
      for (const [k, v] of Object.entries(req.headers && typeof req.headers === 'object' ? req.headers : {})) {
        const lower = String(k).toLowerCase();
        if (FETCH_HEADERS.has(lower) && typeof v === 'string' && !/[\r\n]/.test(v)) headers[lower] = v.slice(0, 300);
      }
      let body = null;
      if (method === 'POST' && req.body != null) {
        body = Buffer.from(String(req.body));
        if (body.length > L.maxRequestBodyBytes) throw fail(413, 'Request body is too large.', 'PLUGIN_BODY');
        headers['content-length'] = String(body.length);
      }
      let credentialHeaders;
      if (m.needsKey && key) {
        if (m.needsKey.in === 'header') { headers[m.needsKey.name] = key; credentialHeaders = new Set([m.needsKey.name]); }
        else u.searchParams.set(m.needsKey.name, key);
      }
      const provider = 'Plugin: ' + m.name;
      const r = await guarded(provider, host, method, (s) => sendRequest(u.href, {
        method, headers, body, signal: s, timeoutMs: L.fetchTimeoutMs, maxRedirects: 2, maxResponseBytes: L.maxResponseBytes,
        allowHost: (h) => hosts.has(String(h).toLowerCase()), credentialHeaders,
      }), signal);
      const text = r.body ? r.body.toString('utf8') : '';
      const secrets = key ? [key] : [];
      return {
        status: r.status,
        headers: { 'content-type': String(r.headers?.['content-type'] || '').slice(0, 120), 'retry-after': String(r.headers?.['retry-after'] || '').slice(0, 60) },
        // A provider that echoes the key does not hand it to the plugin.
        text: secrets.length ? redaction.redactKnown(text, secrets) : text,
      };
    };
  }

  function record(m, p, fields) {
    return {
      name: m.name + ' (plugin)',
      plugin: { id: m.id, version: m.version, source: p.source },
      unverifiedCode: true,
      identityConfirmed: false,
      limitations: m.limitations,
      hosts: [...m.hosts],
      ...fields,
    };
  }
  /*
   * run(id, module, query) -> a normalized source record. Never throws for a
   * plugin problem: those come back as unavailable (unknown, not negative).
   */
  async function run(id, moduleName, query, { signal } = {}) {
    if (!MODULES.includes(moduleName)) throw fail(400, 'Unknown module.', 'PLUGIN_MODULE');
    const p = await find(id), m = p.manifest, state = readState();
    if (state.enabled[id] !== p.sha256) throw fail(409, 'This plugin is not enabled.', 'PLUGIN_DISABLED');
    if (!m.modules.includes(moduleName)) throw fail(400, 'This plugin does not support this module.', 'PLUGIN_MODULE');
    if (!validQuery(moduleName, query)) throw fail(400, 'Invalid lookup target for this module.', 'PLUGIN_QUERY');
    const requestedAt = new Date(now()).toISOString(), t0 = now();
    const stamp = () => ({ requestedAt, completedAt: new Date(now()).toISOString(), durationMs: Math.max(0, now() - t0) });
    const key = await getKey(m);
    if (m.needsKey && !key) return record(m, p, { status: 'not_configured', data: null, message: 'Needs a key: add it in Settings > Plugins. Not checked is unknown, not a negative.', ...stamp() });
    const counter = { n: 0 };
    // Requests still in flight when the lookup ends (timeout, cancel, result) are aborted.
    const ac = new AbortController();
    const onCancel = () => ac.abort();
    if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', onCancel, { once: true }); }
    let r;
    try { r = await slot(() => runWorker({ source: p.text, filename: p.file, op: 'lookup', query, module: moduleName, hasKey: !!key, onFetch: makeFetch(m, key, ac.signal, counter), onEnd: () => ac.abort(), timeoutMs: L.lookupTimeoutMs, signal })); }
    finally { signal?.removeEventListener?.('abort', onCancel); }
    if (r.type !== 'done') {
      if (r.code === 'cancelled') return record(m, p, { status: 'cancelled', data: null, message: 'Cancelled.', ...stamp() });
      return record(m, p, { status: 'unavailable', data: null, code: String(r.code || 'plugin_error').slice(0, 40), message: redaction.redactText(String(r.message || 'Plugin failed.'), key ? [key] : []).slice(0, 300) + ' Treated as unknown, not a negative.', ...stamp() });
    }
    let raw;
    try { raw = JSON.parse(r.out); } catch (_) { raw = undefined; }
    const v = validateOutput(raw, { knownSecrets: key ? [key] : [] });
    if (!v.ok) return record(m, p, { status: 'unavailable', data: null, code: 'malformed', message: 'Plugin returned a malformed result (' + v.error + '). Treated as unknown, not a negative.', ...stamp() });
    const res = v.result;
    const notes = { ok: 'Plugin report (unverified third-party code). Findings are leads to check; identity is never confirmed by a plugin.', not_found: 'The plugin reported no record. This is not proof of absence.', unavailable: 'The plugin could not get an answer. Treated as unknown, not a negative.', rate_limited: 'The provider is rate limiting this plugin. Treated as unknown, not a negative.' };
    const data = res.data || res.findings.length ? { ...(res.data || {}), findings: res.findings } : null;
    return record(m, p, { status: res.status, data, message: (res.message ? res.message + ' ' : '') + notes[res.status] + (res.forced ? ' ' + res.forced + ' finding(s) were set to candidate.' : ''), ...stamp() });
  }

  async function keyTest(id, { signal, test } = {}) {
    const p = await find(id), m = p.manifest;
    if (!m.needsKey) throw fail(400, 'This plugin does not use a key.', 'PLUGIN_NO_KEY');
    const key = await getKey(m);
    if (!key) return { state: 'missing', label: 'No key', message: 'Add a key first.' };
    return test(m, key, { signal, requestImpl: sendRequest });
  }

  // Provider catalog entries for enabled plugins.
  async function catalogEntries(moduleName) {
    const map = { network: 'network', domain: 'network', email: 'email', username: 'username', phone: 'phone', crypto: 'crypto' };
    const out = [];
    for (const p of await enabledPlugins()) {
      const m = p.manifest;
      const mods = [...new Set(m.modules.map((x) => map[x]))];
      for (const mod of mods) {
        if (moduleName && mod !== moduleName && moduleName !== 'all') continue;
        out.push({ id: 'plugin.' + m.id + (mods.length > 1 ? '.' + mod : ''), module: mod, name: m.name + ' (plugin)', kind: 'plugin', pluginId: m.id, pluginVersion: m.version, lookupType: 'third-party plugin', method: 'sandboxed plugin via local backend', endpoint: null, hosts: [...m.hosts], credential: m.needsKey ? 'Plugin key (' + m.needsKey.in + ')' : 'none', optIn: true, sends: 'The lookup target, to the hosts listed.', costs: 'Provider-controlled; verify current terms before use.', rateLimit: 'Provider-controlled; 429 responses are preserved.', coverage: m.description, limitations: m.limitations, testStatus: 'Unverified third-party plugin; not tested by Lattice.', implemented: true, mockTested: false, liveTested: false, verifiedContract: false, currentlyAvailable: 'unknown', verifiedIntegration: false });
      }
    }
    return out;
  }

  return { list, setEnabled, setKey, run, keyTest, catalogEntries, enabledPlugins, folder: userDir, examplesFolder: exampleDir, limits: L };
}

module.exports = { create, validateManifest, validateOutput, validQuery, normalizeKeySpec, runWorker, MODULES, STATUSES, CLASSES, FINDING_TYPES, LIMITS };
