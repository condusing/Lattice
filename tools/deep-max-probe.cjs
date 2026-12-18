'use strict';
// Probe harness for the "Deep Dive max mode" review. Serves lattice.html on
// 127.0.0.1, mocks window.fetch (same pattern as tests/lattice-ui.cjs), and
// runs three scenarios against the real engine in-page:
//  A) garbage AAAA data ("12:34:56") — does it become an ip finding?
//  B) sweep 'all' with a small budget — duplicate username-module re-run +
//     budget.used vs cap after the sweep
//  C) harvestPayloadEntities scanned-budget semantics (exact loop copy)
const path = require('path'), fs = require('fs'), { createServer } = require('http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const server = createServer(require('../tests/helpers/fixture-server.cjs'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const pageErrors = [];
  p.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  await p.goto(base + '/lattice.html', { waitUntil: 'domcontentloaded' });

  const out = await p.evaluate(async () => {
    const calls = { proxy: [], githubKaylee: 0, holehe: 0, wmnCatalog: 0 };
    window.fetch = async (input, init = {}) => {
      const u = new URL(String(input), location.href), p2 = u.pathname;
      let body = {}; try { body = JSON.parse(init.body || '{}'); } catch (_) {}
      const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (p2 === '/session') return json({ token: 't' });
      if (p2 === '/wmn-catalog') { calls.wmnCatalog++; return json({ totalDefinitions: 0, sites: [] }); }
      if (p2 === '/integrated-catalog') return json({ totalDefinitions: 0, unsupported: 0, sites: [] });
      if (p2 === '/holehe-check') { calls.holehe++; return json({ results: [{ platform: 'ExampleMail', state: 'reported' }] }); }
      if (p2 === '/probe' || p2 === '/probe-page') return json({ status: 404 });
      if (p2 === '/proxy') {
        calls.proxy.push(body.url || '');
        if ((body.url || '').includes('api.github.com/users/')) {
          calls.githubKaylee++;
          return json({ login: 'kaylee', bio: 'bio says hi', name: 'Kaylee' });
        }
        if ((body.url || '').includes('dns.google')) {
          if (/[?&]type=A(&|$)/.test(body.url)) return json({ Status: 0, Answer: [{ name: 'probe.test.', type: 1, TTL: 60, data: '192.0.2.10' }] });
          if (/[?&]type=AAAA(&|$)/.test(body.url)) return json({ Status: 0, Answer: [{ name: 'probe.test.', type: 28, TTL: 60, data: '12:34:56' }] });
          return json({ Status: 0, Answer: [] });
        }
        return json({});
      }
      return new Response('{}', { status: 404 });
    };

    // ---- Scenario A: malformed AAAA answer data ----
    const a = await window.LatticeEngine.run('deep', 'probe.test', {
      deepRounds: 2, deepBudget: 60, deepWebSearch: false,
      useKeyed: false, useFootprint: false, getKey: async () => '',
    });
    const invA = a.data.local.investigation;
    const resA = {
      runError: a.error, runStatus: a.status,
      classify_12_34_56: window.LatticeEngine.deepClassify('12:34:56'),
      garbageIpFinding: invA.findings.find((f) => f.kind === 'ip' && f.value === '12:34:56') || null,
      v4Finding: invA.findings.find((f) => f.kind === 'ip' && f.value === '192.0.2.10') || null,
      garbageSources: a.data.sources.filter((s) => s.deepSeed === (invA.findings.find((f) => f.kind === 'ip' && f.value === '12:34:56') || {}).id)
        .map((s) => ({ name: s.name, status: s.status, message: s.message || null })),
    };

    // ---- Scenario B: sweep 'all', budget 20 ----
    const before = calls.githubKaylee;
    const b = await window.LatticeEngine.run('deep', 'kaylee@example.org', {
      deepRounds: 2, deepBudget: 20, deepWebSearch: false, deepSweep: 'all',
      useKeyed: false, useFootprint: false, getKey: async () => '',
    });
    const invB = b.data.local.investigation;
    const kaylee = invB.findings.find((f) => f.kind === 'handle' && f.value === 'kaylee');
    const resB = {
      runError: b.error,
      stopped: invB.stoppedReason, budget: invB.budget, sweep: invB.sweep,
      kayleeFinding: kaylee ? { round: kaylee.round, confidence: kaylee.confidence, checked: !!kaylee.checked } : null,
      githubCallsForKaylee: calls.githubKaylee - before,
      githubSources: b.data.sources.filter((s) => s.name === 'GitHub').map((s) => ({ seed: s.deepSeed, round: s.deepRound })),
      holeheCalls: calls.holehe, wmnCatalogCalls: calls.wmnCatalog,
      usedExceedsCap: invB.budget.used > invB.budget.cap,
    };

    // ---- Scenario C: harvestPayloadEntities scanned-budget semantics ----
    // Exact copy of the loop's bound logic (ctx.sources check omitted) run
    // against the real extractEntities with two synthetic sources.
    const bigBlob = JSON.stringify({ pad: 'x'.repeat(60000) });
    const bigSrc = { name: 'Big', status: 'ok', data: { pad: 'x'.repeat(60000) } };
    const bioSrc = { name: 'Bio', status: 'ok', data: { bio: 'reach me at starved@example.net' } };
    const harvestSim = (sources) => {
      let scanned = 0; const seen = [];
      for (const s of sources) {
        if (scanned >= 60000) break;
        if (!['ok', 'complete', 'data'].includes(String(s.status || '').toLowerCase())) continue;
        if (!s.data || typeof s.data !== 'object') continue;
        let blob; try { blob = JSON.stringify(s.data); } catch (_) { continue; }
        if (!blob) continue;
        scanned += blob.length;
        const found = window.LatticeEngine.extractEntities(blob.slice(0, 20000));
        seen.push({ name: s.name, blobLen: blob.length, emails: found.emails });
      }
      return { scanned, seen };
    };
    const resC = {
      bigThenBio: harvestSim([bigSrc, bioSrc]),
      bioThenBig: harvestSim([bioSrc, bigSrc]),
      blobLenBig: bigBlob.length,
    };
    return { resA, resB, resC };
  });

  console.log(JSON.stringify({ out, pageErrors }, null, 1));
  await p.close();
  await browser.close();
  await new Promise((r) => server.close(r));
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
