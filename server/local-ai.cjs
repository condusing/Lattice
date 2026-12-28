'use strict';
/*
 * Local AI summaries: an optional local model (Ollama, or any
 * OpenAI-compatible local server such as LM Studio) writes a plain-English
 * summary of findings Lattice already has. Off by default.
 *
 *  - Local only. The base URL must be a loopback address (127.0.0.0/8, ::1,
 *    localhost) or a private LAN address (10/8, 172.16/12, 192.168/16, IPv6
 *    fc00::/7). Public hosts and other host names are refused, so findings
 *    never leave your machine or network. The rule holds with anonymity on.
 *  - Never through Tor or the anonymity proxy: this module talks to the
 *    model with node:http directly and does not use server/request.cjs or
 *    server/anonymity.cjs. "localhost" always connects to 127.0.0.1.
 *  - Redaction and grounding (frontend/features/local-ai-grounding.js):
 *    findings are redacted again here, breach findings are reduced to
 *    metadata (server/breach-redaction.cjs), the prompt demands finding-ID
 *    citations, and the reply is checked: unknown citations are dropped,
 *    sentences stating identity or ownership as fact are removed, and
 *    unknown sources described as negative are removed.
 *  - Bounded: request timeout with abort, response size cap, no redirects.
 *
 * Settings (enabled, provider, base URL, model) are kept in local-ai.json in
 * the Lattice data folder.
 */
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../frontend/features/local-ai-grounding.js');
const { breachMetadata } = require('./breach-redaction.cjs');

const PROVIDERS = Object.freeze({
  ollama: { name: 'Ollama', defaultUrl: 'http://127.0.0.1:11434' },
  openai: { name: 'OpenAI-compatible (LM Studio and others)', defaultUrl: 'http://127.0.0.1:1234/v1' },
});
const DEFAULTS = Object.freeze({ enabled: false, provider: 'ollama', baseUrl: PROVIDERS.ollama.defaultUrl, model: '' });
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/@+-]{0,199}$/;
const MAX_RESPONSE = 4 * 1024 * 1024;
const SUMMARY_TIMEOUT_MS = 120000;
const MODELS_TIMEOUT_MS = 8000;

function fail(status, message, code) { return Object.assign(new Error(message), { status, code }); }

function ipv4Private(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  if (p[0] === 127) return 'loopback';
  if (p[0] === 10) return 'private';
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return 'private';
  if (p[0] === 192 && p[1] === 168) return 'private';
  return null;
}
function ipv6Private(ip) {
  const h = ip.toLowerCase();
  if (h === '::1' || h === '0:0:0:0:0:0:0:1') return 'loopback';
  // IPv4-mapped (::ffff:7f00:1 or ::ffff:127.0.0.1)
  const mapped = h.match(/^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/);
  if (mapped) {
    const v4 = mapped[1] || [parseInt(mapped[2], 16) >> 8, parseInt(mapped[2], 16) & 255, parseInt(mapped[3], 16) >> 8, parseInt(mapped[3], 16) & 255].join('.');
    return ipv4Private(v4);
  }
  if (/^f[cd][0-9a-f]{0,2}:/.test(h)) return 'private'; // fc00::/7 unique local
  return null;
}
/* 'loopback' | 'private' | null for a host name or IP literal. Only "localhost" is accepted by name. */
function classifyHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return null;
  if (h === 'localhost') return 'loopback';
  const kind = net.isIP(h);
  if (kind === 4) return ipv4Private(h);
  if (kind === 6) return ipv6Private(h);
  return null;
}
function isLocalHost(hostname) { return classifyHost(hostname) !== null; }

/* A safe base URL for the provider, or a 400 error that says why. */
function validateBaseUrl(raw, provider = 'ollama') {
  if (!PROVIDERS[provider]) throw fail(400, 'Unknown local AI provider.');
  let u;
  try { u = new URL(String(raw == null || raw === '' ? PROVIDERS[provider].defaultUrl : raw).trim()); } catch { throw fail(400, 'Enter a base URL such as ' + PROVIDERS[provider].defaultUrl + '.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail(400, 'The base URL must start with http:// or https://.');
  if (u.username || u.password) throw fail(400, 'The base URL cannot contain a user name or password.');
  if (u.search || u.hash) throw fail(400, 'The base URL cannot contain a query or fragment.');
  if (!isLocalHost(u.hostname)) throw fail(400, 'Local AI only talks to this computer or your private network: use 127.0.0.1, localhost, ::1 or a private LAN address (10.x, 172.16-31.x, 192.168.x). Public hosts are refused so findings stay local.', 'LOCAL_AI_PUBLIC_HOST');
  let p = u.pathname.replace(/\/+$/, '');
  if (provider === 'ollama') p = p.replace(/\/api(?:\/(?:chat|tags|generate))?$/i, '');
  else p = p.replace(/\/(?:chat\/completions|models|completions)$/i, '');
  return u.origin + p;
}

function clean(input = {}, prev = DEFAULTS) {
  const out = { ...prev };
  if ('enabled' in input) out.enabled = input.enabled === true;
  if ('provider' in input) {
    if (!PROVIDERS[input.provider]) throw fail(400, 'Unknown local AI provider.');
    if (input.provider !== out.provider && !('baseUrl' in input)) out.baseUrl = PROVIDERS[input.provider].defaultUrl;
    out.provider = input.provider;
  }
  if ('baseUrl' in input) out.baseUrl = validateBaseUrl(input.baseUrl, out.provider);
  if ('model' in input) {
    const m = String(input.model == null ? '' : input.model).trim();
    if (m && !MODEL_RE.test(m)) throw fail(400, 'The model name contains unsupported characters.');
    out.model = m;
  }
  return out;
}

/*
 * One request to the local model server. Direct node:http(s), never a proxy;
 * no redirects; aborts on timeout or signal; refuses a body over maxBytes.
 */
function localRequest(base, pathSuffix, { method = 'GET', body = null, timeoutMs = 30000, signal, maxBytes = MAX_RESPONSE } = {}) {
  const u = new URL(base + pathSuffix);
  if (!isLocalHost(u.hostname)) return Promise.reject(fail(400, 'Local AI base URL must be local.', 'LOCAL_AI_PUBLIC_HOST'));
  const lib = u.protocol === 'https:' ? https : http;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const payload = body == null ? null : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err, val) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); err ? reject(err) : resolve(val); };
    const req = lib.request({
      method, protocol: u.protocol, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search,
      // "localhost" is pinned to 127.0.0.1 so no resolver can point it elsewhere.
      host: host.toLowerCase() === 'localhost' ? '127.0.0.1' : host,
      servername: net.isIP(host) ? undefined : host,
      agent: false,
      headers: Object.assign({ host: u.host, accept: 'application/json', 'user-agent': 'Lattice local AI' }, payload ? { 'content-type': 'application/json', 'content-length': String(payload.length) } : {}),
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) { res.resume(); return finish(fail(502, 'The local AI server answered with a redirect; Lattice does not follow it.')); }
      const chunks = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > maxBytes) { req.destroy(); finish(fail(502, 'The local AI reply was larger than ' + Math.round(maxBytes / 1024 / 1024) + ' MiB and was dropped.', 'LOCAL_AI_TOO_LARGE')); return; } chunks.push(c); });
      res.on('end', () => finish(null, { status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', (e) => finish(e));
    });
    const timer = setTimeout(() => { req.destroy(); finish(fail(504, 'The local AI server did not answer within ' + Math.round(timeoutMs / 1000) + ' s.', 'LOCAL_AI_TIMEOUT')); }, timeoutMs);
    const onAbort = () => { req.destroy(); finish(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })); };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener?.('abort', onAbort, { once: true });
    req.on('error', (e) => finish(e && e.code === 'ECONNREFUSED' ? fail(502, 'Nothing is listening at ' + u.host + '. Start Ollama or your local server, then try again.', 'LOCAL_AI_UNREACHABLE') : fail(502, 'Could not reach the local AI server at ' + u.host + '.', 'LOCAL_AI_UNREACHABLE')));
    if (payload) req.write(payload);
    req.end();
  });
}

function parseJson(r, what) {
  if (r.status === 404) throw fail(502, what + ': the local server answered 404. Check the provider and base URL.', 'LOCAL_AI_HTTP');
  if (r.status < 200 || r.status > 299) {
    let msg = ''; try { const d = JSON.parse(r.text); msg = String((d && (d.error?.message || d.error)) || '').slice(0, 160); } catch {}
    throw fail(502, what + ': the local server returned HTTP ' + r.status + (msg ? ' (' + msg.replace(/[\u0000-\u001f]/g, ' ') + ')' : '') + '.', 'LOCAL_AI_HTTP');
  }
  try { return JSON.parse(r.text); } catch { throw fail(502, what + ': the local server did not return JSON.', 'LOCAL_AI_BAD_REPLY'); }
}

/* Request body for each provider. Non-streaming. */
function chatRequest(provider, model, messages) {
  if (provider === 'ollama') return { path: '/api/chat', body: { model, messages, stream: false, options: { temperature: 0.2, num_predict: 1200 } } };
  return { path: '/chat/completions', body: { model, messages, stream: false, temperature: 0.2, max_tokens: 1200 } };
}
function chatText(provider, d) {
  const t = provider === 'ollama' ? d?.message?.content : d?.choices?.[0]?.message?.content;
  return typeof t === 'string' ? t : '';
}

function create({ dataDir = null, file = 'local-ai.json' } = {}) {
  const cfgPath = dataDir ? path.join(dataDir, file) : null;
  let cfg = { ...DEFAULTS };
  try { if (cfgPath && fs.existsSync(cfgPath)) cfg = clean(JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {}, DEFAULTS); } catch { cfg = { ...DEFAULTS }; }
  function persist() {
    if (!cfgPath) return;
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true, mode: 0o700 });
    const tmp = cfgPath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, cfgPath);
  }
  function status() { return { ...cfg, providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { ...v }])), label: G.LABEL }; }
  function update(input = {}) { cfg = clean(input && typeof input === 'object' ? input : {}, cfg); persist(); return status(); }

  /* Models the local server offers. Uses the values given (unsaved form) or the saved ones. */
  async function models(input = {}, { signal, timeoutMs = MODELS_TIMEOUT_MS } = {}) {
    const provider = input.provider && PROVIDERS[input.provider] ? input.provider : cfg.provider;
    const base = validateBaseUrl(input.baseUrl == null || input.baseUrl === '' ? (provider === cfg.provider ? cfg.baseUrl : PROVIDERS[provider].defaultUrl) : input.baseUrl, provider);
    const r = await localRequest(base, provider === 'ollama' ? '/api/tags' : '/models', { timeoutMs, signal, maxBytes: 1024 * 1024 });
    const d = parseJson(r, 'Model list');
    const list = provider === 'ollama' ? (Array.isArray(d?.models) ? d.models.map((m) => m && (m.name || m.model)) : []) : (Array.isArray(d?.data) ? d.data.map((m) => m && m.id) : []);
    const names = [...new Set(list.filter((x) => typeof x === 'string' && MODEL_RE.test(x)))].slice(0, 200);
    const model = typeof input.model === 'string' ? input.model.trim() : cfg.model;
    return { provider, baseUrl: base, models: names, model: model || null, modelFound: model ? names.includes(model) : null };
  }

  /*
   * Summarize findings. payload: { kind: 'result'|'case'|'watch', subject, findings:[...] }.
   * Returns the checked summary with its label and the redacted findings it was given.
   */
  async function summary(payload = {}, { signal, timeoutMs = SUMMARY_TIMEOUT_MS } = {}) {
    if (!cfg.enabled) throw fail(409, 'Local AI is off. Turn it on in Settings > Local AI.', 'LOCAL_AI_OFF');
    if (!cfg.model) throw fail(400, 'Choose a model in Settings > Local AI first.', 'LOCAL_AI_NO_MODEL');
    const kind = ['result', 'case', 'watch'].includes(payload.kind) ? payload.kind : null;
    if (!kind) throw fail(400, 'Unknown summary type.');
    if (!Array.isArray(payload.findings) || !payload.findings.length) throw fail(400, 'There are no findings to summarize.');
    if (payload.findings.length > G.MAX_FINDINGS) throw fail(413, 'Too many findings (' + G.MAX_FINDINGS + ' at most).');
    // Breach findings: the server's own metadata reduction decides what is sent.
    const input = payload.findings.map((f) => (f && f.kind === 'breach' && f.record ? { ...f, record: breachMetadata(f.record) } : f));
    const findings = G.redactFindings(input).filter((f) => f.kind !== 'breach' || f.record);
    const subject = G.redactText(payload.subject, 240);
    const built = G.buildMessages({ kind, subject, findings });
    const base = validateBaseUrl(cfg.baseUrl, cfg.provider);
    const req = chatRequest(cfg.provider, cfg.model, built.messages);
    const started = Date.now();
    const r = await localRequest(base, req.path, { method: 'POST', body: req.body, timeoutMs, signal });
    const text = chatText(cfg.provider, parseJson(r, 'Summary'));
    if (!text.trim()) throw fail(502, 'The local model returned no text.', 'LOCAL_AI_BAD_REPLY');
    const checked = G.postProcess(text, findings);
    if (!checked.blocks.length && !checked.removed.length) throw fail(502, 'The local model returned no usable summary.', 'LOCAL_AI_BAD_REPLY');
    return { label: G.LABEL, kind, subject, provider: cfg.provider, model: cfg.model, generatedAt: new Date().toISOString(), durationMs: Date.now() - started, truncated: built.truncated, findings: findings.slice(0, built.sent), ...checked };
  }

  return { status, update, models, summary, config: () => ({ ...cfg }), enabled: () => cfg.enabled };
}

let shared = null;
function sharedInstance() {
  if (!shared) {
    let dir = null;
    try { dir = require('./local-storage.cjs').dataDir; } catch {}
    shared = create({ dataDir: dir });
  }
  return shared;
}
function setShared(inst) { shared = inst; }

module.exports = { create, shared: sharedInstance, setShared, validateBaseUrl, classifyHost, isLocalHost, clean, chatRequest, chatText, localRequest, PROVIDERS, DEFAULTS, MAX_RESPONSE };
