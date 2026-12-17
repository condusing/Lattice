'use strict';
/*
 * Provider execution infrastructure: structured error classes, exponential
 * backoff with jitter (Retry-After aware), per-attempt timeouts, circuit
 * breakers per provider, and settle-all execution that returns partial
 * results. One provider failing never fails the whole run.
 */
const ERROR_CLASSES = ['timeout', 'network', 'dns', 'tls', 'rate_limited', 'auth', 'not_found', 'server', 'client', 'blocked', 'malformed', 'cancelled', 'circuit_open', 'policy', 'unknown'];
const RETRYABLE = new Set(['timeout', 'network', 'dns', 'server', 'rate_limited']);

function classifyStatus(status) {
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 402) return 'auth';
  if (status === 403 || status === 451) return 'blocked';
  if (status === 404 || status === 410) return 'not_found';
  if (status >= 500) return 'server';
  if (status >= 400) return 'client';
  return null;
}

/* Map any thrown error or HTTP status to one error class. */
function classifyError(err) {
  if (err == null) return 'unknown';
  if (typeof err === 'number') return classifyStatus(err) || 'unknown';
  const code = String(err.code || '').toUpperCase(), name = String(err.name || ''), msg = String(err.message || '');
  if (code === 'ABORT_ERR' || name === 'AbortError') return err.timeout ? 'timeout' : 'cancelled';
  if (code === 'CIRCUIT_OPEN') return 'circuit_open';
  if (code === 'ETIMEDOUT' || code === 'TIMEOUT' || name === 'TimeoutError' || /timed? ?out/i.test(msg)) return 'timeout';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'DNS_FAILED' || /getaddrinfo|dns/i.test(msg)) return 'dns';
  if (/^ERR_TLS|CERT|SSL/.test(code) || /certificate|tls|ssl/i.test(msg)) return 'tls';
  if (['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNABORTED', 'UND_ERR_SOCKET'].includes(code) || /socket hang up|network/i.test(msg)) return 'network';
  if (code === 'MALFORMED' || code === 'SCHEMA_INVALID' || err instanceof SyntaxError) return 'malformed';
  if (code === 'CATALOG_HOST_UNSUPPORTED' || code === 'PRIVATE_ADDRESS' || /denied|not allowed|private|loopback/i.test(msg) && err.status === 403) return 'policy';
  const byStatus = classifyStatus(Number(err.status || err.upstreamStatus));
  if (byStatus) return byStatus;
  return 'unknown';
}

function isRetryable(cls) { return RETRYABLE.has(cls); }

function parseRetryAfter(value, now = Date.now()) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000);
  const t = Date.parse(s);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}

/* Delay before attempt n (1-based retry number). Full jitter, capped. */
function backoffDelay(n, { baseMs = 250, maxMs = 8000, random = Math.random } = {}) {
  const cap = Math.min(maxMs, baseMs * 2 ** (n - 1));
  return Math.round(cap / 2 + random() * cap / 2);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' }));
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/* Run fn(signal) with a timeout that aborts it. */
async function withTimeout(fn, timeoutMs, parentSignal) {
  const ac = new AbortController();
  let timedOut = false;
  const onAbort = () => ac.abort();
  parentSignal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => { timedOut = true; ac.abort(); }, timeoutMs);
  try {
    return await Promise.race([
      Promise.resolve().then(() => fn(ac.signal)),
      new Promise((_, reject) => ac.signal.addEventListener('abort', () => reject(timedOut ? Object.assign(new Error('Provider timed out'), { code: 'TIMEOUT' }) : Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })), { once: true }))
    ]);
  } finally { clearTimeout(timer); parentSignal?.removeEventListener('abort', onAbort); }
}

/*
 * Circuit breaker: opens after `threshold` consecutive failures (only failure
 * classes that indicate an unhealthy provider count), stays open for
 * `cooldownMs`, then lets one trial request through (half-open).
 */
class CircuitBreaker {
  constructor({ threshold = 5, cooldownMs = 30000, now = () => Date.now() } = {}) { this.threshold = threshold; this.cooldownMs = cooldownMs; this.now = now; this.failures = 0; this.state = 'closed'; this.openedAt = 0; this.trial = false; }
  allow() {
    if (this.state === 'closed') return true;
    if (this.state === 'open' && this.now() - this.openedAt >= this.cooldownMs) { this.state = 'half-open'; this.trial = false; }
    if (this.state === 'half-open' && !this.trial) { this.trial = true; return true; }
    return false;
  }
  success() { this.failures = 0; this.state = 'closed'; this.trial = false; }
  failure(cls) {
    if (!['timeout', 'network', 'dns', 'tls', 'server'].includes(cls)) { if (this.state === 'half-open') this.success(); return; }
    this.failures += 1;
    if (this.state === 'half-open' || this.failures >= this.threshold) { this.state = 'open'; this.openedAt = this.now(); this.trial = false; }
  }
  retryInMs() { return this.state === 'open' ? Math.max(0, this.cooldownMs - (this.now() - this.openedAt)) : 0; }
  snapshot() { return { state: this.state, consecutiveFailures: this.failures, retryInMs: this.retryInMs() }; }
}

class BreakerRegistry {
  constructor(opts = {}) { this.opts = opts; this.map = new Map(); this.max = opts.max || 500; }
  get(name) {
    if (!this.map.has(name)) { if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value); this.map.set(name, new CircuitBreaker(this.opts)); }
    return this.map.get(name);
  }
  snapshot() { const out = {}; for (const [k, b] of this.map) out[k] = b.snapshot(); return out; }
}

/*
 * withRetry(fn, opts): fn(signal, attempt) returns a value or throws. A
 * returned object with a numeric `status` is checked with opts.isFailure
 * (default: 429 and 5xx count as failures to retry).
 * opts: {retries=2, baseMs, maxMs, timeoutMs=15000, signal, breaker, validate(value)->string|null,
 *        retryOn(cls)=isRetryable, maxRetryAfterMs=5000, onAttempt(info), random}
 * Returns {ok, value?, error?:{class, message, status?}, attempts, durationMs}
 */
async function withRetry(fn, opts = {}) {
  const retries = opts.retries ?? 2, timeoutMs = opts.timeoutMs ?? 15000, started = Date.now();
  const retryOn = opts.retryOn || isRetryable;
  let attempt = 0, last = null;
  while (attempt <= retries) {
    attempt += 1;
    if (opts.breaker && !opts.breaker.allow()) {
      last = { class: 'circuit_open', message: 'Provider temporarily skipped after repeated failures', retryInMs: opts.breaker.retryInMs() };
      break;
    }
    let value, cls = null, message = '', status, retryAfterMs = null;
    try {
      value = await withTimeout((s) => fn(s, attempt), timeoutMs, opts.signal);
      status = value && typeof value.status === 'number' ? value.status : undefined;
      const failedStatus = status !== undefined && (opts.isFailure ? opts.isFailure(value) : (status === 429 || status >= 500));
      if (failedStatus) { cls = classifyStatus(status); message = 'HTTP ' + status; retryAfterMs = parseRetryAfter(value.headers?.['retry-after']); }
      else if (opts.validate) { const problem = opts.validate(value); if (problem) { cls = 'malformed'; message = String(problem).slice(0, 200); } }
    } catch (e) {
      cls = classifyError(e); message = String(e?.publicMessage || e?.message || 'Request failed').slice(0, 200); status = e?.status;
      if (cls === 'cancelled') { last = { class: cls, message: 'Request cancelled' }; break; }
    }
    opts.onAttempt?.({ attempt, class: cls, status, durationMs: Date.now() - started });
    if (!cls) { opts.breaker?.success(); return { ok: true, value, attempts: attempt, durationMs: Date.now() - started }; }
    opts.breaker?.failure(cls);
    last = { class: cls, message, status, value };
    if (attempt > retries || !retryOn(cls)) break;
    if (cls === 'rate_limited' && retryAfterMs != null && retryAfterMs > (opts.maxRetryAfterMs ?? 5000)) { last.retryAfterMs = retryAfterMs; break; }
    try { await sleep(retryAfterMs != null ? Math.min(retryAfterMs, opts.maxRetryAfterMs ?? 5000) : backoffDelay(attempt, opts), opts.signal); }
    catch { last = { class: 'cancelled', message: 'Request cancelled' }; break; }
  }
  return { ok: false, error: last, value: last?.value, attempts: attempt, durationMs: Date.now() - started };
}

/*
 * executeAll(tasks, opts): tasks = [{provider, run(signal, attempt), ...retry opts}]
 * Runs every task (bounded concurrency), never rejects, and reports partial results.
 */
async function executeAll(tasks, { concurrency = 4, signal, breakers } = {}) {
  const results = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++, t = tasks[i];
      const r = await withRetry(t.run, { ...t, signal, breaker: breakers ? breakers.get(t.provider) : t.breaker });
      results[i] = { provider: t.provider, ...r };
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  const ok = results.filter((r) => r.ok).length;
  return { results, complete: ok === tasks.length, partial: ok > 0 && ok < tasks.length, failed: tasks.length - ok, succeeded: ok };
}

module.exports = { ERROR_CLASSES, classifyError, classifyStatus, isRetryable, parseRetryAfter, backoffDelay, withTimeout, withRetry, executeAll, CircuitBreaker, BreakerRegistry, sleep };
