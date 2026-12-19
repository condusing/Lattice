'use strict';

// Canary calibration for username hits.
//
// Some sites answer "profile found" for any handle (a catch-all page, a
// search page, a soft 200). Before a hit is trusted, the same site rule is
// run once with a random control handle that is all but certain not to
// exist. If the control also comes back positive, the site is a catch-all
// for this process: the real handle's result there becomes unknown with a
// reason, never found and never not found.
//
// Only sites that already returned a positive are calibrated, so a scan
// sends one extra request per hit site, not per catalog site. Verdicts are
// cached per site for a TTL (6 h by default) and concurrent asks for the same
// site share one control request. A control check that fails (timeout,
// block, error) proves nothing: the hit is kept and nothing is cached.

const crypto = require('node:crypto');

const CANARY = Object.freeze({ ttlMs: 6 * 60 * 60 * 1000, length: 14, maxEntries: 20000 });
const REASON = 'catch_all';
const REASON_TEXT = 'site answers positively for any username';
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';

// 14 lowercase letters and digits from the OS CSPRNG, starting with a letter
// (several site rules reject handles that start with a digit).
function controlUsername(length = CANARY.length) {
  const bytes = crypto.randomBytes(length);
  let out = ALNUM[bytes[0] % 26];
  for (let i = 1; i < length; i++) out += ALNUM[bytes[i] % 36];
  return out;
}

// One cache per process (or per test). `now` and `control` are injectable.
function createCanary({ ttlMs = CANARY.ttlMs, now = Date.now, control = controlUsername, maxEntries = CANARY.maxEntries } = {}) {
  const verdicts = new Map(); // site -> { catchAll, at, control }
  const inflight = new Map(); // site -> Promise<verdict|null>
  const stats = { controls: 0, cacheHits: 0 };

  function cached(site) {
    const v = verdicts.get(site);
    if (!v) return null;
    if (now() - v.at > ttlMs) { verdicts.delete(site); return null; }
    return v;
  }

  // run(controlHandle) performs the same site check with the control handle
  // and resolves to its status ('candidate', 'not_found', ...). Resolves to
  // { catchAll, cached } or null when the control proved nothing.
  //
  // Concurrent asks for one site share a single control request. A shared
  // control that proved nothing for its owner (it failed, or the owner's scan
  // was cancelled, which happens when a new scan replaces it) is not a verdict
  // for the waiters: each still-running caller then runs its own control once.
  // Only the caller's own run can reject (its own cancellation).
  async function check(site, run) {
    const hit = cached(site);
    if (hit) { stats.cacheHits++; return { catchAll: hit.catchAll, cached: true }; }
    const pending = inflight.get(site);
    if (pending) {
      const v = await pending.catch(() => null);
      if (v) { stats.cacheHits++; return { catchAll: v.catchAll, cached: true }; }
      const again = cached(site);
      if (again) { stats.cacheHits++; return { catchAll: again.catchAll, cached: true }; }
    }
    const p = (async () => {
      const handle = control();
      stats.controls++;
      const status = await run(handle);
      // Only a clear answer is a verdict: positive (catch-all) or a
      // documented not-found (the site tells handles apart).
      if (status !== 'candidate' && status !== 'not_found') return null;
      const v = { catchAll: status === 'candidate', at: now(), control: handle };
      if (!verdicts.has(site) && verdicts.size >= maxEntries) verdicts.delete(verdicts.keys().next().value);
      verdicts.set(site, v);
      return v;
    })();
    inflight.set(site, p);
    try { const v = await p; return v ? { catchAll: v.catchAll, cached: false } : null; }
    finally { if (inflight.get(site) === p) inflight.delete(site); }
  }

  return { check, cached, clear() { verdicts.clear(); }, size: () => verdicts.size, stats };
}

module.exports = { CANARY, REASON, REASON_TEXT, controlUsername, createCanary };
