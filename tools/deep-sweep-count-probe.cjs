'use strict';
// Diagnostic for the review claim: "UI test pins sweep candidates with >=2
// though the exact count is knowable". Replicates the EXACT mock environment
// of tests/lattice-ui.cjs 'deep dive max mode' test and dumps the sweep object
// plus the handle/email findings that feed it. Run twice to check determinism.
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
    const calls = [];
    window.fetch = async (input, init = {}) => {
      const u = new URL(String(input), location.href), path = u.pathname, q = u.search;
      let body = {}; try { body = JSON.parse(init.body || '{}'); } catch (_) {}
      calls.push({ path, q, body: JSON.stringify(body).slice(0, 120) });
      const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (path === '/session') return json({ token: 't' });
      if (path === '/wmn-catalog') return json({ totalDefinitions: 1, sites: [{ id: 'cast1', name: 'ExampleCast', category: 'demo' }] });
      if (path === '/wmn-probe') return json({ id: 'cast1', name: 'ExampleCast', category: 'demo', status: 'candidate', httpStatus: 200, url: 'https://examplecast.example/kaylee' });
      if (path === '/integrated-catalog') return json({ source: 'maigret', totalDefinitions: 0, unsupported: 0, sites: [] });
      if (path === '/integrated-probe') return json({ id: 'x', name: 'X', status: 'not_found', url: 'https://x.example/k' });
      if (path === '/holehe-check') return json({ results: [{ platform: 'ExampleMail', state: 'reported' }, { platform: 'OtherBox', state: 'negative' }, { platform: 'GhostBox', state: 'unknown' }] });
      if (path === '/probe' || path === '/probe-page') return json({ status: 404 });
      if (path === '/proxy') {
        if ((body.url || '').includes('api.github.com/users/'))
          return json({ login: 'kaylee', bio: 'reach me at kaylee.dev@example.org or @kayleedev', name: 'Kaylee' });
        if ((body.url || '').includes('dns.google')) {
          if (/[?&]type=A(&|$)/.test(body.url)) return json({ Status: 0, Answer: [{ name: 'example.org.', type: 1, TTL: 60, data: '192.0.2.10' }] });
          if (/[?&]type=AAAA(&|$)/.test(body.url)) return json({ Status: 0, Answer: [{ name: 'example.org.', type: 28, TTL: 60, data: '2001:db8::1' }] });
          return json({ Status: 0, Answer: [] });
        }
        return json({});
      }
      return new Response('{}', { status: 404 });
    };
    const maxResult = await window.LatticeEngine.run('deep', 'kaylee@example.org', {
      useKeyed: false, useFootprint: false, deepWebSearch: false,
      deepRounds: 4, deepBudget: 600, deepSweep: 'all', getKey: async () => '',
    });
    const inv = maxResult.data.local.investigation;
    return {
      runError: maxResult.error, stopped: inv.stoppedReason,
      sweep: inv.sweep,
      handleFindings: inv.findings.filter((f) => f.kind === 'handle').map((f) => ({ value: f.value, round: f.round, confidence: f.confidence, excluded: !!f.excluded })),
      emailFindings: inv.findings.filter((f) => f.kind === 'email').map((f) => ({ value: f.value, round: f.round, confidence: f.confidence })),
      wmnProbes: calls.filter((c) => c.path === '/wmn-probe').length,
      holeheCalls: calls.filter((c) => c.path === '/holehe-check').length,
      sweepAttributeLabels: inv.attributes.filter((a) => /candidate|registered on/i.test(a.label)).map((a) => a.label + ' :: ' + a.value),
    };
  });
  console.log(JSON.stringify({ out, pageErrors }, null, 1));
  await p.close();
  await browser.close();
  await new Promise((r) => server.close(r));
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
