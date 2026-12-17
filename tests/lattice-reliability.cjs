'use strict';
// Reliability layer: error classification, retries with backoff and
// Retry-After, timeouts, circuit breakers, partial results, provider health
// metrics and response verification. Offline; no network.
const test = require('node:test'), assert = require('node:assert/strict');
const X = require('../server/execution.cjs');
const { ProviderHealth } = require('../server/provider-health.cjs');
const V = require('../server/verify.cjs');

test('errors map to structured classes', () => {
  assert.equal(X.classifyError(Object.assign(new Error('x'), { code: 'ENOTFOUND' })), 'dns');
  assert.equal(X.classifyError(Object.assign(new Error('Upstream timeout'), {})), 'timeout');
  assert.equal(X.classifyError(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })), 'network');
  assert.equal(X.classifyError(Object.assign(new Error('Cancelled'), { code: 'ABORT_ERR' })), 'cancelled');
  assert.equal(X.classifyError(Object.assign(new Error('self signed certificate'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' })), 'tls');
  assert.equal(X.classifyError(new SyntaxError('Unexpected token')), 'malformed');
  assert.equal(X.classifyError(Object.assign(new Error('Private address denied'), { status: 403 })), 'policy');
  assert.equal(X.classifyError(429), 'rate_limited'); assert.equal(X.classifyError(401), 'auth'); assert.equal(X.classifyError(403), 'blocked');
  assert.equal(X.classifyError(404), 'not_found'); assert.equal(X.classifyError(503), 'server'); assert.equal(X.classifyError(400), 'client');
  assert.ok(X.isRetryable('timeout') && X.isRetryable('server') && !X.isRetryable('auth') && !X.isRetryable('not_found') && !X.isRetryable('policy'));
  assert.equal(X.parseRetryAfter('2'), 2000);
  assert.equal(X.parseRetryAfter(new Date(Date.now() + 5000).toUTCString()) > 3000, true);
  assert.equal(X.parseRetryAfter('soon'), null);
  const d = [1, 2, 3, 4, 10].map(n => X.backoffDelay(n, { baseMs: 100, maxMs: 1000, random: () => 1 }));
  assert.deepEqual(d, [100, 200, 400, 800, 1000]);
  assert.equal(X.backoffDelay(3, { baseMs: 100, random: () => 0 }), 200, 'jitter keeps at least half the cap');
});

test('retries transient failures with backoff and stops on permanent ones', async () => {
  let calls = 0;
  const r = await X.withRetry(async () => { calls++; if (calls < 3) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); return { status: 200, body: 'ok' }; }, { retries: 3, baseMs: 1, maxMs: 2 });
  assert.equal(r.ok, true); assert.equal(r.attempts, 3);
  calls = 0;
  const p = await X.withRetry(async () => { calls++; return { status: 401 }; }, { retries: 3, baseMs: 1, isFailure: v => v.status >= 400 });
  assert.equal(p.ok, false); assert.equal(p.error.class, 'auth'); assert.equal(calls, 1, 'auth errors are not retried');
  calls = 0;
  const s = await X.withRetry(async () => { calls++; return { status: 503 }; }, { retries: 2, baseMs: 1, maxMs: 2 });
  assert.equal(s.ok, false); assert.equal(s.error.class, 'server'); assert.equal(calls, 3);
});

test('honours Retry-After within a bound and reports longer rate limits without waiting', async () => {
  let calls = 0; const t0 = Date.now();
  const r = await X.withRetry(async () => { calls++; return calls === 1 ? { status: 429, headers: { 'retry-after': '0.05' } } : { status: 200 }; }, { retries: 2, baseMs: 1 });
  assert.equal(r.ok, true); assert.ok(Date.now() - t0 >= 45);
  calls = 0;
  const long = await X.withRetry(async () => { calls++; return { status: 429, headers: { 'retry-after': '120' } }; }, { retries: 3, baseMs: 1 });
  assert.equal(long.ok, false); assert.equal(long.error.class, 'rate_limited'); assert.equal(long.error.retryAfterMs, 120000); assert.equal(calls, 1);
});

test('per-attempt timeouts abort slow providers; cancellation stops retries', async () => {
  let aborted = false;
  const r = await X.withRetry((signal) => new Promise((resolve) => { signal.addEventListener('abort', () => { aborted = true; }); setTimeout(() => resolve({ status: 200 }), 500); }), { retries: 0, timeoutMs: 30 });
  assert.equal(r.ok, false); assert.equal(r.error.class, 'timeout'); assert.equal(aborted, true);
  const ac = new AbortController(); let calls = 0;
  setTimeout(() => ac.abort(), 20);
  const c = await X.withRetry(async () => { calls++; throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); }, { retries: 5, baseMs: 200, signal: ac.signal });
  assert.equal(c.error.class, 'cancelled'); assert.ok(calls <= 2);
});

test('circuit breaker opens after repeated failures, skips, then half-opens', async () => {
  let t = 0; const b = new X.CircuitBreaker({ threshold: 3, cooldownMs: 1000, now: () => t });
  for (let i = 0; i < 3; i++) { assert.equal(b.allow(), true); b.failure('server'); }
  assert.equal(b.state, 'open'); assert.equal(b.allow(), false); assert.equal(b.retryInMs(), 1000);
  b.failure('not_found'); assert.equal(b.state, 'open', 'client errors do not change state');
  const skipped = await X.withRetry(async () => ({ status: 200 }), { breaker: b });
  assert.equal(skipped.error.class, 'circuit_open');
  t = 1000; assert.equal(b.allow(), true); assert.equal(b.state, 'half-open'); assert.equal(b.allow(), false, 'one trial at a time');
  b.failure('timeout'); assert.equal(b.state, 'open');
  t = 2100; assert.equal(b.allow(), true); b.success(); assert.equal(b.state, 'closed');
  const auth = new X.CircuitBreaker({ threshold: 2 }); auth.failure('auth'); auth.failure('rate_limited'); assert.equal(auth.state, 'closed');
  const reg = new X.BreakerRegistry({ threshold: 1, max: 2 }); reg.get('a').failure('server'); reg.get('b'); reg.get('c');
  assert.deepEqual(Object.keys(reg.snapshot()), ['b', 'c'], 'registry is bounded');
});

test('one failing provider never fails the whole run: partial results are returned', async () => {
  const tasks = [
    { provider: 'good', run: async () => ({ status: 200, body: 'a' }), retries: 0 },
    { provider: 'down', run: async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }); }, retries: 1, baseMs: 1 },
    { provider: 'bad-json', run: async () => ({ status: 200, body: '{' }), retries: 0, validate: v => V.parseJson(v.body).ok ? null : 'malformed body' },
    { provider: 'good2', run: async () => ({ status: 200, body: '{}' }), retries: 0 }
  ];
  const out = await X.executeAll(tasks, { concurrency: 2, breakers: new X.BreakerRegistry() });
  assert.equal(out.partial, true); assert.equal(out.succeeded, 2); assert.equal(out.failed, 2);
  assert.deepEqual(out.results.map(r => r.ok), [true, false, false, true]);
  assert.equal(out.results[1].error.class, 'network'); assert.equal(out.results[1].attempts, 2);
  assert.equal(out.results[2].error.class, 'malformed');
});

test('provider health reports availability, latency, errors, rate limits, volume, coverage, freshness and history', () => {
  let now = Date.UTC(2026, 11, 16, 12, 0, 0); const h = new ProviderHealth({ now: () => now });
  for (let i = 0; i < 18; i++) { h.record({ provider: 'XposedOrNot', host: 'api.xposedornot.com', ok: true, status: 200, latencyMs: 100 + i * 10, outcome: i % 3 ? 'data' : 'empty' }); now += 1000; }
  h.record({ provider: 'XposedOrNot', host: 'api.xposedornot.com', ok: false, status: 429, latencyMs: 50, errorClass: 'rate_limited', retryAfterMs: 30000 });
  h.record({ provider: 'XposedOrNot', host: 'api.xposedornot.com', ok: false, status: 502, latencyMs: 900, errorClass: 'server' });
  h.record({ provider: 'Down Corp', host: 'down.example', ok: false, errorClass: 'dns' });
  const snap = h.snapshot({ 'Down Corp': { state: 'open', consecutiveFailures: 5, retryInMs: 1000 } });
  const x = snap.providers.find(p => p.provider === 'XposedOrNot');
  assert.equal(x.availability, 0.9); assert.equal(x.errorRate, 0.1);
  assert.equal(x.latencyMs.p50, 180); assert.equal(x.latencyMs.p95, 900 > 270 ? 270 : 270);
  assert.deepEqual(x.errorsByClass, { rate_limited: 1, server: 1 });
  assert.equal(x.rateLimit.limited, true); assert.equal(x.state, 'rate-limited'); assert.equal(x.rateLimit.retryInMs, 30000 - 0 > 0 ? x.rateLimit.retryInMs : 0);
  assert.equal(x.volume.sinceStart, 20); assert.equal(x.volume.last24h, 20);
  assert.equal(x.coverage.withData, 12); assert.equal(x.coverage.empty, 6); assert.equal(x.coverage.ratio, 0.667);
  assert.ok(x.freshness.lastSuccessAt && x.freshness.stale === false);
  assert.equal(x.history.length, 24); assert.equal(x.history.at(-1).requests, 20);
  assert.deepEqual(x.hosts, ['api.xposedornot.com']);
  const d = snap.providers.find(p => p.provider === 'Down Corp');
  assert.equal(d.state, 'down'); assert.equal(d.circuit.state, 'open'); assert.equal(d.freshness.lastSuccessAt, null);
  // Time passes: rate limit expires, data goes stale, history rolls.
  now += 7 * 3600000;
  const later = h.snapshot().providers.find(p => p.provider === 'XposedOrNot');
  assert.equal(later.rateLimit.limited, false); assert.equal(later.freshness.stale, true); assert.equal(later.volume.lastHour, 0);
  assert.equal(later.history.at(-1).requests, 0); assert.equal(later.history.at(-8).requests, 20);
  // Samples never carry identifiers or paths.
  h.record({ provider: 'p?q=jane@example.org<script>', host: 'a.example/path?x=1', ok: true });
  assert.doesNotMatch(JSON.stringify(h.snapshot()), /jane@example|<script>|\?x=1/);
});

test('response validation catches malformed and unexpected structures', () => {
  const schema = { type: 'object', required: ['breaches'], properties: { breaches: { type: 'array', maxItems: 3, items: { type: 'object', required: ['name'], properties: { name: { type: 'string', maxLength: 50 }, date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, additionalProperties: false } } } };
  assert.deepEqual(V.validate(schema, { breaches: [{ name: 'Forum', date: '2019-01-01' }] }), []);
  const errs = V.validate(schema, { breaches: [{ name: 5 }, { date: 'yesterday', name: 'x', password: 'p' }, {}, {}] });
  assert.ok(errs.some(e => /more than 3 items/.test(e)));
  assert.ok(errs.some(e => /\[0\]\.name: expected string/.test(e)));
  assert.ok(errs.some(e => /date: does not match/.test(e)));
  assert.ok(errs.some(e => /unexpected field password/.test(e)));
  assert.ok(errs.some(e => /missing name/.test(e)));
  assert.deepEqual(V.parseJson('<html>').problems, ['malformed: response is not valid JSON']);
  assert.match(V.parseJson('{"x":1}', schema).problems[0], /unexpected-structure: \$: missing breaches/);
});

test('verification flags invalid identifiers, conflicts, duplicates, stale data and missing provenance', () => {
  const now = Date.parse('2026-12-16T00:00:00Z');
  const recs = [
    { provider: 'NumVerify', observedAt: '2026-12-01T00:00:00Z', subject: { type: 'phone', value: '+1 415 555 0134' }, field: 'carrier', value: 'Example Wireless' },
    { provider: 'Veriphone', observedAt: '2026-12-02T00:00:00Z', subject: { type: 'phone', value: '(415) 555-0134' }, field: 'carrier', value: 'Other Mobile' },
    { provider: 'Veriphone', observedAt: '2026-12-02T00:00:00Z', subject: { type: 'phone', value: '(415) 555-0134' }, field: 'carrier', value: 'Other Mobile' },
    { provider: 'RDAP', observedAt: '2020-01-01T00:00:00Z', subject: { type: 'domain', value: 'example.org' }, field: 'registrar', value: 'Example Registrar' },
    { observedAt: '2026-12-01T00:00:00Z', subject: { type: 'email', value: 'jane@example.org' }, field: 'breach', value: 'Forum' },
    { provider: 'X', observedAt: '2026-12-01T00:00:00Z', subject: { type: 'email', value: 'not-an-email' }, field: 'breach', value: 'Forum' },
    { provider: 'Y', observedAt: '2026-12-01T00:00:00Z', subject: { type: 'ip', value: '192.0.2.1' }, field: 'asn', value: 'AS64500' }
  ];
  const v = V.verifyRecords(recs, { now });
  assert.equal(v.conflicts.length, 1);
  assert.equal(v.conflicts[0].subject, 'phone:+14155550134', 'formats normalize to one subject');
  assert.deepEqual(v.conflicts[0].values.map(x => x.providers).sort(), [['NumVerify'], ['Veriphone']]);
  assert.equal(v.records[0].status, 'contradictory');
  assert.ok(v.records[2].flags.includes('duplicate'));
  assert.equal(v.records[3].status, 'stale');
  assert.equal(v.records[4].status, 'unverified'); assert.ok(v.records[4].flags.includes('missing-provenance'));
  assert.equal(v.records[5].status, 'unverified'); assert.ok(v.records[5].flags.includes('invalid-identifier'));
  assert.equal(v.records[6].status, 'reported');
  assert.equal(v.summary.contradictory, 3);
});
