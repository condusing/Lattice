// Geometry/animation inspection of the deep graph render (offline, mocked fetch).
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createServer } = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = process.env.TEMP || ROOT;

(async () => {
  const server = createServer(require('../tests/helpers/fixture-server.cjs'));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await p.goto(base + '/lattice.html', { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 6; i++) {
    try { await p.getByRole('link', { name: /Open workbench/ }).click({ force: true, timeout: 2500 }); } catch (_) {}
    try { await p.locator('#module-nav').waitFor({ state: 'visible', timeout: 2500 }); break; } catch (_) {}
  }
  await p.locator('#module-nav .nav-item').filter({ hasText: 'Deep Dive' }).click({ force: true });
  await p.locator('#deep-option').waitFor({ state: 'visible' });
  await p.locator('#target-area').fill('contact: lattice-probe@example.org and twitter.com/lattice-probe');
  await p.evaluate(() => {
    window.fetch = async (input, init = {}) => {
      const u = new URL(String(input), location.href), path = u.pathname;
      const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
      if (path === '/session') return J({ token: 't' });
      if (path === '/proxy') {
        let body = {}; try { body = JSON.parse(init.body || '{}'); } catch (_) {}
        const url = String(body.url || '');
        if (/dns\.google|cloudflare-dns\.com|1\.1\.1\.1/.test(url)) {
          if (/[?&]type=A&/.test(url + '&)') && !url.includes('_dmarc')) return J({ Status: 0, Answer: [{ name: 'example.org.', type: 1, TTL: 300, data: '93.184.216.34' }] });
          return J({ Status: 0, Answer: [] });
        }
        if (url.includes('api.github.com/users/')) return J({ login: 'lattice-probe', name: 'Synthetic Demo Profile', location: 'Springfield', created_at: '2020-01-01T00:00:00Z', html_url: 'https://github.com/lattice-probe' });
        return J({ message: 'Not Found' }, 404);
      }
      return J({}, 404);
    };
  });
  await p.locator('#textarea-button').click();
  await p.waitForFunction(() => document.querySelector('#status-box')?.hidden === true, null, { timeout: 60000 });
  // Let the staggered ig-in entrance animations (0.35s + delays) fully settle
  // before sampling — otherwise computed opacity is a mid-flight value.
  await p.waitForTimeout(1000);

  const geo = await p.evaluate(() => {
    const stage = document.querySelector('.ig-stage') || document.querySelector('.deep-graph-wrap');
    const sr = stage.getBoundingClientRect();
    const nodes = [...document.querySelectorAll('.ig-node')].map(n => {
      const r = n.getBoundingClientRect();
      const cs = getComputedStyle(n);
      return {
        text: n.textContent.slice(0, 30),
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        inStage: r.x >= sr.x - 2 && r.right <= sr.right + 2 && r.y >= sr.y - 2 && r.bottom <= sr.bottom + 2,
        opacity: cs.opacity, visibility: cs.visibility,
        animation: cs.animationName + ' ' + cs.animationDuration + ' fill=' + cs.animationFillMode + ' delay=' + cs.animationDelay,
        classes: n.className,
      };
    });
    const wrap = document.querySelector('.deep-graph-wrap');
    return {
      stageRect: { x: Math.round(sr.x), y: Math.round(sr.y), w: Math.round(sr.width), h: Math.round(sr.height) },
      wrapStyle: wrap ? { overflow: getComputedStyle(wrap).overflow, h: wrap.getBoundingClientRect().height, scrollW: wrap.scrollWidth } : null,
      stageScroll: stage ? { sw: stage.scrollWidth, sh: stage.scrollHeight, overflowX: getComputedStyle(stage).overflowX } : null,
      nodes, edgeCount: document.querySelectorAll('.deep-edges path').length,
      edgeGeometry: (() => {
        const nodeRects = [...document.querySelectorAll('.ig-node')].map(n => { const r = n.getBoundingClientRect(); return { t: n.textContent.slice(0, 16), x: r.x, y: r.y, r: r.right, b: r.bottom }; });
        const svg = document.querySelector('.deep-edges');
        const sr = svg.getBoundingClientRect();
        const hits = el => nodeRects.find(nr => el.x >= nr.x - 6 && el.x <= nr.r + 6 && el.y >= nr.y - 6 && el.y <= nr.b + 6);
        return [...svg.querySelectorAll('path')].map(p => {
          const d = p.getAttribute('d') || '';
          const nums = (d.match(/-?[\d.]+/g) || []).map(Number);
          const start = { x: sr.x + nums[0], y: sr.y + nums[1] };
          const end = { x: sr.x + nums[nums.length - 2], y: sr.y + nums[nums.length - 1] };
          // Ground truth: the RENDERED path box (honors any viewBox scaling/
          // centering the naive d-attr math above cannot see).
          const bb = p.getBoundingClientRect();
          const bbNodes = nodeRects.filter(nr => bb.x < nr.r && nr.x < bb.right && bb.y < nr.b && nr.y < bb.bottom).map(nr => nr.t);
          return { d: d.slice(0, 60), startOnNode: (hits(start) || {}).t || null, endOnNode: (hits(end) || {}).t || null,
            renderedBB: { x: Math.round(bb.x), w: Math.round(bb.width), h: Math.round(bb.height) }, renderedTouchesNodes: bbNodes };
        });
      })(),
      svgTruth: (() => {
        const svg = document.querySelector('.deep-edges');
        if (!svg) return null;
        const r = svg.getBoundingClientRect();
        return { viewBox: svg.getAttribute('viewBox'), rectW: Math.round(r.width), rectH: Math.round(r.height) };
      })(),
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      tiles: [...document.querySelectorAll('.deep-tile')].map(t => t.textContent.slice(0, 40)),
      restingStyles: (() => {
        const pick = sel => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); return { opacity: cs.opacity, border: cs.border, color: cs.color, bg: cs.backgroundColor }; };
        return { seedNode: pick('.ig-node.c-seed'), reportedNode: pick('.ig-node.c-reported'), edge: pick('.deep-edges path'), tile: pick('.deep-tile') };
      })(),
      keyframes: (() => {
        for (const s of document.styleSheets) { try { for (const r of s.cssRules) { if (r instanceof CSSKeyframesRule && r.name === 'ig-in') return r.cssText; } } catch (_) {} }
        return 'not found';
      })(),
      sidebar: (() => {
        const nav = document.querySelector('#module-nav'); const card = document.querySelector('.rail-bottom');
        if (!nav || !card) return null;
        const n = nav.getBoundingClientRect(), c = card.getBoundingClientRect();
        const items = [...nav.querySelectorAll('.nav-item')].map(i => { const r = i.getBoundingClientRect(); return { t: i.textContent.trim().slice(0, 22), y: Math.round(r.y), h: Math.round(r.height), clippedByNav: r.bottom > n.bottom + 1 || r.y < n.y - 1 }; });
        return { navRect: { y: Math.round(n.y), h: Math.round(n.height), scrollable: n.scrollHeight > n.clientHeight }, cardRect: { y: Math.round(c.y), h: Math.round(c.height) }, overlap: c.y < n.bottom && n.y < c.bottom, lastVisibleItem: items.filter(i => !i.clippedByNav).slice(-2), items };
      })(),
    };
  });
  console.log(JSON.stringify(geo, null, 1));
  await p.screenshot({ path: path.join(SHOT_DIR, 'lattice-deep-graph-inspect-full.png'), fullPage: true });
  await p.locator('.deep-graph-wrap').scrollIntoViewIfNeeded().catch(() => {});
  await p.screenshot({ path: path.join(SHOT_DIR, 'lattice-deep-graph-inspect.png') });

  // Sidebar overflow truth: raw scroll metrics + a scroll attempt + rail clip shot.
  const rail = await p.evaluate(() => {
    const n = document.querySelector('#module-nav');
    const before = { scrollTop: n.scrollTop, scrollHeight: n.scrollHeight, clientHeight: n.clientHeight, overflowY: getComputedStyle(n).overflowY };
    n.scrollTop = 999;
    const after = { scrollTop: n.scrollTop };
    n.scrollTop = 0;
    const last = [...n.querySelectorAll('.nav-item')].pop().getBoundingClientRect();
    const card = document.querySelector('.rail-bottom').getBoundingClientRect();
    return { before, after, lastBottom: Math.round(last.bottom), cardTop: Math.round(card.top), gap: Math.round(card.top - last.bottom) };
  });
  console.log('rail:', JSON.stringify(rail));
  await p.screenshot({ path: path.join(SHOT_DIR, 'lattice-deep-rail.png'), clip: { x: 0, y: 0, width: 250, height: 960 } });
  console.log('shots:', path.join(SHOT_DIR, 'lattice-deep-graph-inspect.png'), '+', path.join(SHOT_DIR, 'lattice-deep-graph-inspect-full.png'), '+', path.join(SHOT_DIR, 'lattice-deep-rail.png'));
  await browser.close();
  await new Promise(r => server.close(r));
})().catch(e => { console.error('FATAL', e); process.exit(1); });
