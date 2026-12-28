'use strict';
/*
 * Lattice plugin sandbox (one worker thread per plugin call).
 *
 * The plugin file is evaluated with node:vm in a context created with
 * vm.constants.DONT_CONTEXTIFY: an ordinary V8 global holding only the
 * JavaScript built-ins. It has no require (a stub that always throws), no
 * process, no Buffer, no fetch, no timers and no host object of any kind.
 * String code generation (eval, new Function) and WebAssembly are off.
 *
 * The only way out is ctx.fetch, built inside the sandbox around one string
 * channel: the sandbox posts JSON text, the main thread answers with JSON
 * text. No host function, object, promise or error is ever handed to plugin
 * code, so there is no prototype chain to climb back to this thread. The
 * main thread performs every request through server/request.cjs and can
 * terminate this worker at any time (per-lookup timeout, runaway loops).
 *
 * node:vm alone is not a hard security boundary; the worker, the string-only
 * channel, the host allowlist and the main-thread checks are layered on it.
 * Plugins remain unverified third-party code and are disabled by default.
 */
const { parentPort, workerData } = require('node:worker_threads');
const vm = require('node:vm');

// Defence in depth: should anything ever reach this worker's own realm, the
// usual ways to get at Node internals are gone. Nothing below needs them.
for (const name of ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen', 'kill', 'chdir', 'abort']) {
  try { Object.defineProperty(process, name, { value: () => { throw new Error('Not available to plugins.'); }, configurable: false, writable: false }); } catch (_) {}
}
try { process.env = {}; } catch (_) {}

const { source, filename, op, query, module: moduleName, hasKey, limits } = workerData;
const MAX_OUTPUT = limits.maxOutputBytes;
const MAX_LOG = 20;

let finished = false;
function send(msg) { if (!finished) parentPort.postMessage(msg); }
function finish(msg) { if (finished) return; send(msg); finished = true; }

// The single bridge. Only strings cross; it never throws and returns nothing.
function post(text) {
  'use strict';
  try {
    if (typeof text !== 'string' || text.length > 256 * 1024) return;
    let m; try { m = JSON.parse(text); } catch (_) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'fetch' && Number.isInteger(m.id)) send({ type: 'fetch', id: m.id, req: m.req });
    else if (m.t === 'log' && typeof m.line === 'string') send({ type: 'log', line: m.line.slice(0, 300) });
    else if (m.t === 'done' && typeof m.out === 'string') {
      if (m.out.length > MAX_OUTPUT) finish({ type: 'error', code: 'output_too_large', message: 'Plugin output exceeds the size cap.' });
      else finish({ type: 'done', out: m.out });
    } else if (m.t === 'fail' && typeof m.message === 'string') finish({ type: 'error', code: 'plugin_error', message: m.message.slice(0, 300) });
  } catch (_) { /* never let a host error reach the sandbox */ }
}

// Runs inside the sandbox. Builds module/exports/require/console and the ctx
// API from sandbox-realm objects only; `post` stays in this closure.
const BOOT = `(function (post, limits) {
  'use strict';
  const S = JSON.stringify, P = JSON.parse;
  const pending = new Map(); let seq = 0, logs = 0;
  const send = (m) => { try { post(S(m)); } catch (_) { throw new Error('Plugin bridge failed.'); } };
  const module = { exports: {} };
  const requireStub = function require(name) { throw new Error('Plugins cannot load modules (' + String(name).slice(0, 40) + '). Use ctx.fetch.'); };
  const out = (...a) => { if (logs++ < ${MAX_LOG}) send({ t: 'log', line: a.map((x) => typeof x === 'string' ? x : (() => { try { return S(x); } catch (_) { return String(x); } })()).join(' ') }); };
  const consoleObj = Object.freeze({ log: out, info: out, warn: out, error: out, debug: out });
  Object.defineProperty(globalThis, 'module', { value: module });
  Object.defineProperty(globalThis, 'exports', { get: () => module.exports });
  Object.defineProperty(globalThis, 'require', { value: requireStub });
  Object.defineProperty(globalThis, 'console', { value: consoleObj });
  function makeResponse(r) {
    const headers = Object.freeze(Object.assign({}, r.headers || {}));
    const text = typeof r.text === 'string' ? r.text : '';
    return Object.freeze({ status: r.status | 0, ok: r.status >= 200 && r.status < 300, headers, text: () => Promise.resolve(text), json: () => { try { return Promise.resolve(P(text)); } catch (_) { return Promise.reject(new Error('Response is not JSON.')); } } });
  }
  function fetch(url, options) {
    options = options || {};
    const req = { url: String(url), method: String(options.method || 'GET').toUpperCase(), headers: {}, body: null };
    if (options.headers && typeof options.headers === 'object') for (const k of Object.keys(options.headers)) req.headers[String(k)] = String(options.headers[k]);
    if (options.json !== undefined) { req.body = S(options.json); req.headers['content-type'] = 'application/json'; }
    else if (options.body != null) req.body = String(options.body);
    const id = ++seq;
    return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); send({ t: 'fetch', id, req }); });
  }
  function query(params) {
    const parts = [];
    for (const k of Object.keys(params || {})) if (params[k] != null) parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k])));
    return parts.join('&');
  }
  function receive(text) {
    const m = P(text);
    const p = pending.get(m.id); if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(makeResponse(m.res)); else p.reject(new Error(String(m.error || 'Request refused.')));
  }
  function makeCtx(input) {
    return Object.freeze({ module: input.module, hasKey: input.hasKey === true, limits: Object.freeze(Object.assign({}, limits)), fetch, query, log: out });
  }
  function exportsOf() { const e = module.exports; return e && typeof e === 'object' ? e : {}; }
  function manifestText() {
    const e = exportsOf();
    if (typeof e.lookup !== 'function') throw new Error('Plugin does not export an async lookup(query, ctx).');
    return S(e.manifest === undefined ? null : e.manifest);
  }
  function runLookup(inputText) {
    const input = P(inputText);
    const e = exportsOf();
    if (typeof e.lookup !== 'function') { send({ t: 'fail', message: 'Plugin does not export lookup.' }); return; }
    let r;
    try { r = e.lookup(input.query, makeCtx(input)); } catch (err) { send({ t: 'fail', message: 'Plugin threw: ' + String(err && err.message || err) }); return; }
    Promise.resolve(r).then((value) => {
      let text; try { text = S(value === undefined ? null : value); } catch (err) { send({ t: 'fail', message: 'Plugin output is not JSON-serialisable.' }); return; }
      send({ t: 'done', out: text });
    }, (err) => send({ t: 'fail', message: 'Plugin failed: ' + String(err && err.message || err) }));
  }
  return { receive, manifestText, runLookup };
})`;

let api;
try {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY, { name: 'lattice-plugin', codeGeneration: { strings: false, wasm: false } });
  api = new vm.Script(BOOT, { filename: 'lattice-plugin-boot' }).runInContext(context, { timeout: 500 })(post, limits);
  // Plugin source: CommonJS-shaped, evaluated once. Top-level code gets a
  // short synchronous budget; a loop here never reaches lookup().
  new vm.Script(String(source), { filename: 'plugin:' + String(filename).replace(/[^A-Za-z0-9_.-]/g, '_') }).runInContext(context, { timeout: limits.loadTimeoutMs });
} catch (e) {
  finish({ type: 'error', code: 'load_failed', message: 'Plugin could not be loaded: ' + String((e && e.message) || 'error').slice(0, 200) });
}

if (!finished) {
  if (op === 'manifest') {
    try {
      // Reading the manifest runs no lookup; JSON text keeps getters and
      // proxies inside the sandbox.
      const text = api.manifestText();
      finish({ type: 'manifest', out: String(text).slice(0, 64 * 1024) });
    } catch (e) { finish({ type: 'error', code: 'manifest_failed', message: String((e && e.message) || 'Manifest unreadable').slice(0, 200) }); }
  } else {
    parentPort.on('message', (m) => {
      if (m && m.type === 'fetch-result') { try { api.receive(JSON.stringify(m)); } catch (_) {} }
    });
    try { api.runLookup(JSON.stringify({ query: String(query), module: String(moduleName), hasKey: !!hasKey })); }
    catch (e) { finish({ type: 'error', code: 'plugin_error', message: 'Plugin threw: ' + String((e && e.message) || 'error').slice(0, 200) }); }
  }
}
