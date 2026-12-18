'use strict';
// Variant probe: sweep duplication — handle checked in round 2 AND swept,
// with a budget high enough that the round-2 username check actually runs.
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
    const calls = { githubKaylee: 0, proxy: [] };
    window.fetch = async (input, init = {}) => {
      const u = new URL(String(input), location.href), p2 = u.pathname;
      let body = {}; try { body = JSON.parse(init.body || '{}'); } catch (_) {}
      const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (p2 === '/session') return json({ token: 't' });
      if (p2 === '/wmn-catalog') return json({ totalDefinitions: 0, sites: [] });
      if (p2 === '/integrated-catalog') return json({ totalDefinitions: 0, unsupported: 0, sites: [] });
      if (p2 === '/holehe-check') return json({ results: [] });
      if (p2 === '/proxy') {
        calls.proxy.push(body.url || '');
        if ((body.url || '').includes('api.github.com/users/')) {
          calls.githubKaylee++;
          return json({ login: 'kaylee', bio: 'bio says hi', name: 'Kaylee' });
        }
        return json({});
      }
      return new Response('{}', { status: 404 });
    };
    const r = await window.LatticeEngine.run('deep', 'kaylee@example.org', {
      deepRounds: 2, deepBudget: 150, deepWebSearch: false, deepSweep: 'all',
      useKeyed: false, useFootprint: false, getKey: async () => '',
    });
    const inv = r.data.local.investigation;
    const kaylee = inv.findings.find((f) => f.kind === 'handle' && f.value === 'kaylee');
    // How many proxy requests hit the username-module APIs for kaylee twice?
    const usernameApiHits = calls.proxy.filter((u) => /api\.github\.com\/users\/kaylee/.test(u)).length;
    const kayleeSources = r.data.sources.filter((s) => s.deepSeed === kaylee.id);
    return {
      runError: r.error, stopped: inv.stoppedReason, budget: inv.budget,
      githubUserCalls: calls.githubKaylee, usernameApiHits,
      kaylee: kaylee ? { id: kaylee.id, round: kaylee.round, checked: !!kaylee.checked } : null,
      sourcesForKayleeSeed: kayleeSources.length,
      sampleKayleeSources: kayleeSources.slice(0, 6).map((s) => ({ name: s.name, status: s.status, deepRound: s.deepRound })),
      duplicateGithubRecords: kayleeSources.filter((s) => s.name === 'GitHub').length,
      sweep: inv.sweep,
    };
  });
  console.log(JSON.stringify({ out, pageErrors }, null, 1));
  await p.close(); await browser.close();
  await new Promise((r2) => server.close(r2));
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
