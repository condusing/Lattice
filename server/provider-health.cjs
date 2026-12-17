'use strict';
/*
 * Provider health metrics. Each provider keeps a ring buffer of recent
 * request samples plus 24 hourly buckets, from which the dashboard reads
 * availability, latency (p50/p95), error rate, rate-limit state, volume,
 * coverage (answers with data vs empty) and freshness (last good answer).
 * Samples hold no identifiers, URLs paths, bodies or keys: only provider
 * name, host, status, timing, size and an error class.
 */
const RING = 200, HOURS = 24, HOUR_MS = 3600000, MAX_PROVIDERS = 400;
const OUTCOMES = new Set(['data', 'empty', 'error']);

function percentile(sorted, p) { if (!sorted.length) return null; const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p / 100 * sorted.length) - 1)); return sorted[i]; }
function cleanName(s, max = 80) { return String(s == null ? '' : s).replace(/[^\w .:/()+-]/g, '').trim().slice(0, max) || 'unknown'; }

class ProviderHealth {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.providers = new Map(); this.startedAt = now(); }

  _entry(name) {
    let e = this.providers.get(name);
    if (!e) {
      if (this.providers.size >= MAX_PROVIDERS) { let oldest = null; for (const [k, v] of this.providers) if (!oldest || v.lastAt < oldest[1].lastAt) oldest = [k, v]; this.providers.delete(oldest[0]); }
      e = { name, hosts: new Set(), ring: [], buckets: [], total: 0, lastAt: 0, lastSuccessAt: null, lastErrorAt: null, lastErrorClass: null, rateLimitedUntil: 0, rateLimitHits: 0 };
      this.providers.set(name, e);
    }
    return e;
  }

  /* sample: {provider, host, ok, status, latencyMs, errorClass, rateLimited, retryAfterMs, bytes, outcome} */
  record(sample) {
    const at = this.now(), name = cleanName(sample.provider || sample.host);
    const e = this._entry(name);
    if (sample.host && e.hosts.size < 8) e.hosts.add(cleanName(sample.host, 120).toLowerCase());
    const rateLimited = !!sample.rateLimited || sample.status === 429 || sample.errorClass === 'rate_limited';
    const outcome = OUTCOMES.has(sample.outcome) ? sample.outcome : (sample.ok ? 'data' : 'error');
    const s = { at, ok: !!sample.ok, status: Number.isInteger(sample.status) ? sample.status : null, latencyMs: Number.isFinite(sample.latencyMs) ? Math.max(0, Math.round(sample.latencyMs)) : null,
      errorClass: sample.ok ? null : cleanName(sample.errorClass || 'unknown', 30), rateLimited, bytes: Number.isFinite(sample.bytes) ? sample.bytes : null, outcome };
    e.ring.push(s); if (e.ring.length > RING) e.ring.shift();
    e.total += 1; e.lastAt = at;
    if (s.ok) e.lastSuccessAt = at; else { e.lastErrorAt = at; e.lastErrorClass = s.errorClass; }
    if (rateLimited) { e.rateLimitHits += 1; e.rateLimitedUntil = Math.max(e.rateLimitedUntil, at + (Number.isFinite(sample.retryAfterMs) ? Math.min(sample.retryAfterMs, 3600000) : 60000)); }
    const hour = Math.floor(at / HOUR_MS);
    let b = e.buckets[e.buckets.length - 1];
    if (!b || b.hour !== hour) { b = { hour, requests: 0, ok: 0, errors: 0, rateLimited: 0, latencySum: 0, latencyCount: 0 }; e.buckets.push(b); }
    while (e.buckets.length && e.buckets[0].hour <= hour - HOURS) e.buckets.shift();
    b.requests += 1; if (s.ok) b.ok += 1; else b.errors += 1; if (rateLimited) b.rateLimited += 1;
    if (s.latencyMs != null) { b.latencySum += s.latencyMs; b.latencyCount += 1; }
    return s;
  }

  isRateLimited(name) { const e = this.providers.get(cleanName(name)); return !!e && e.rateLimitedUntil > this.now(); }

  providerSnapshot(e, breaker) {
    const now = this.now(), recent = e.ring;
    const lat = recent.map((s) => s.latencyMs).filter((v) => v != null).sort((a, b) => a - b);
    const ok = recent.filter((s) => s.ok).length, data = recent.filter((s) => s.outcome === 'data').length, empty = recent.filter((s) => s.outcome === 'empty').length;
    const hour = Math.floor(now / HOUR_MS), sinceHour = now - HOUR_MS, sinceDay = now - HOURS * HOUR_MS;
    const history = [];
    for (let h = hour - HOURS + 1; h <= hour; h++) {
      const b = e.buckets.find((x) => x.hour === h);
      history.push({ hourStart: h * HOUR_MS, requests: b ? b.requests : 0, errors: b ? b.errors : 0, rateLimited: b ? b.rateLimited : 0, avgLatencyMs: b && b.latencyCount ? Math.round(b.latencySum / b.latencyCount) : null });
    }
    const errorsByClass = {};
    recent.forEach((s) => { if (!s.ok) errorsByClass[s.errorClass] = (errorsByClass[s.errorClass] || 0) + 1; });
    const availability = recent.length ? ok / recent.length : null;
    const freshnessMs = e.lastSuccessAt ? now - e.lastSuccessAt : null;
    let state = 'unknown';
    if (breaker && breaker.state === 'open') state = 'down';
    else if (e.rateLimitedUntil > now) state = 'rate-limited';
    else if (availability != null) state = availability >= 0.9 ? 'healthy' : availability >= 0.5 ? 'degraded' : 'down';
    return {
      provider: e.name, hosts: [...e.hosts], state,
      availability: availability == null ? null : Math.round(availability * 1000) / 1000,
      latencyMs: { p50: percentile(lat, 50), p95: percentile(lat, 95), samples: lat.length },
      errorRate: recent.length ? Math.round((recent.length - ok) / recent.length * 1000) / 1000 : null,
      errorsByClass,
      rateLimit: { limited: e.rateLimitedUntil > now, retryInMs: Math.max(0, e.rateLimitedUntil - now), hits: e.rateLimitHits },
      volume: { lastHour: e.buckets.filter((b) => b.hour * HOUR_MS >= sinceHour - HOUR_MS + 1 && b.hour === hour).reduce((n, b) => n + b.requests, 0), last24h: e.buckets.filter((b) => b.hour * HOUR_MS > sinceDay - HOUR_MS).reduce((n, b) => n + b.requests, 0), sinceStart: e.total },
      coverage: { withData: data, empty, answered: data + empty, ratio: data + empty ? Math.round(data / (data + empty) * 1000) / 1000 : null },
      freshness: { lastSuccessAt: e.lastSuccessAt, lastErrorAt: e.lastErrorAt, lastErrorClass: e.lastErrorClass, ageMs: freshnessMs, stale: freshnessMs == null ? null : freshnessMs > 6 * HOUR_MS },
      circuit: breaker ? breaker : { state: 'closed', consecutiveFailures: 0, retryInMs: 0 },
      history
    };
  }

  snapshot(breakers = {}) {
    const providers = [...this.providers.values()].map((e) => this.providerSnapshot(e, breakers[e.name])).sort((a, b) => a.provider.localeCompare(b.provider));
    const totals = providers.reduce((t, p) => { t.requests += p.volume.sinceStart; t[p.state] = (t[p.state] || 0) + 1; return t; }, { requests: 0 });
    return { generatedAt: this.now(), since: this.startedAt, windowSamples: RING, historyHours: HOURS, totals, providers };
  }

  reset() { this.providers.clear(); this.startedAt = this.now(); }
}

module.exports = { ProviderHealth, percentile, RING, HOURS };
