'use strict';
// Entity graph rendering in Chromium: malformed graphs draw without errors
// and disclose what was merged or skipped; a graph mounted while hidden fits
// once shown; resizing and theme switches re-fit without moving nodes;
// repeated mounts are identical; drawn labels do not overlap; a graph that
// cannot be drawn degrades to a message; large graphs are capped and quiet.
// Synthetic values only; every request outside the fixture server is blocked.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
const { chromium } = require('playwright');
const fixture = require('./helpers/fixture-server.cjs');
let server, base, browser, page, errors = [], external = [];

test.before(async () => {
  server = http.createServer(fixture); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })).newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (r) => { if (new URL(r.request().url()).origin === base) return r.continue(); external.push(r.request().url()); return r.abort(); });
  await page.goto(base + '/#workbench');
  await page.waitForFunction(() => window.LatticeGraph && document.documentElement.hasAttribute('data-lattice-theme'));
  await page.evaluate(() => {
    window.__mk = (id, width) => { const h = document.createElement('div'); h.id = id; h.style.width = (width || 900) + 'px'; h.style.position = 'relative'; document.body.prepend(h); return h; };
    window.__star = (n, label) => { const G = window.LatticeGraph, g = G.create({ origin: 'test' }), hub = G.addNode(g, 'alias', 'hub', { root: true }); for (let i = 0; i < n; i++) G.addEdge(g, hub, G.addNode(g, 'domain', (label || 'node') + i + '.example.test'), 'linked'); return g; };
    window.__inStage = (m) => { const st = m.root.querySelector('.lg-stage').getBoundingClientRect(); return [...m.root.querySelectorAll('.lg-node')].filter((n) => n.style.display !== 'none').every((n) => { const r = n.querySelector('.lg-shape').getBoundingClientRect(); return r.left >= st.left - 1 && r.right <= st.right + 1 && r.top >= st.top - 1 && r.bottom <= st.bottom + 1; }); };
  });
});
test.after(async () => { await browser?.close(); server?.close(); });

test('malformed graphs draw without errors and disclose merged and skipped items', async () => {
  const r = await page.evaluate(() => {
    const host = window.__mk('g-malformed');
    const m = window.LatticeGraph.mount(host, { meta: { origin: 'test' }, nodes: [
      { id: 'a', type: 'email', label: 'a@example.test', root: true, props: {} },
      { id: 'a', type: 'email', label: 'dup@example.test', props: {} },
      { id: 'b', type: 'domain', label: 'example.test', props: {} },
      { id: 'c', type: 'bogus', label: 'free text', props: {} },
    ], edges: [{ from: 'a', to: 'b', label: 'mail domain' }, { from: 'a', to: 'missing', label: 'x' }, { from: 'c', to: 'c', label: 'self' }, { from: 'b', to: 'c', label: 'mentions' }] }, { title: 'Malformed' });
    const out = { count: host.querySelector('.lg-count').textContent, nodes: host.querySelectorAll('.lg-node').length, edges: host.querySelectorAll('.lg-edge').length, drawn: [...host.querySelectorAll('.lg-edge path')].every((p) => /^M[\d.-]+,[\d.-]+Q/.test(p.getAttribute('d') || '')), inStage: window.__inStage(m), error: m.error ? String(m.error) : null };
    host.remove(); return out;
  });
  assert.equal(r.error, null);
  assert.equal(r.nodes, 3); assert.equal(r.edges, 2);
  assert.ok(r.drawn, 'every drawn link has a path between existing nodes');
  assert.match(r.count, /1 duplicate merged/); assert.match(r.count, /2 broken links skipped/);
  assert.ok(r.inStage, 'every node is inside the drawing');
});

test('a graph mounted while hidden is fitted once it becomes visible', async () => {
  await page.evaluate(() => { const host = window.__mk('g-hidden'); host.style.display = 'none'; window.__hidden = window.LatticeGraph.mount(host, window.__star(12), { title: 'Hidden' }); });
  await page.evaluate(() => { document.getElementById('g-hidden').style.display = ''; });
  await page.waitForFunction(() => window.__hidden.view().width > 600 && window.__inStage(window.__hidden), null, { timeout: 5000 });
  const v = await page.evaluate(() => { const v = window.__hidden.view(); document.getElementById('g-hidden').remove(); return v; });
  assert.ok(Number.isFinite(v.k) && v.k > 0);
});

test('resizing and switching theme re-fit the view without moving any node', async () => {
  await page.evaluate(() => { window.__rs = window.LatticeGraph.mount(window.__mk('g-resize', 1000), window.__star(16), { title: 'Resize' }); window.__before = window.__rs.positions(); });
  await page.evaluate(() => { document.getElementById('g-resize').style.width = '420px'; });
  await page.waitForFunction(() => window.__rs.view().width < 500, null, { timeout: 5000 });
  const r = await page.evaluate(async () => {
    const after = window.__rs.positions();
    const same = Object.keys(window.__before).every((k) => after[k].x === window.__before[k].x && after[k].y === window.__before[k].y);
    const inStageNarrow = window.__inStage(window.__rs);
    const strokes = {};
    for (const theme of ['dark', 'light']) {
      document.documentElement.setAttribute('data-lattice-theme', theme);
      await new Promise((r) => requestAnimationFrame(() => r()));
      const path = document.querySelector('#g-resize .lg-edge path'), cs = getComputedStyle(path);
      strokes[theme] = { stroke: cs.stroke, width: parseFloat(cs.strokeWidth), label: getComputedStyle(document.querySelector('#g-resize .lg-label')).fill };
    }
    const same2 = JSON.stringify(window.__rs.positions()) === JSON.stringify(after);
    document.getElementById('g-resize').remove();
    return { same, same2, inStageNarrow, strokes };
  });
  assert.ok(r.same, 'a resize must not move nodes'); assert.ok(r.same2, 'a theme switch must not move nodes');
  assert.ok(r.inStageNarrow, 'nodes stay inside the narrow drawing');
  for (const t of ['dark', 'light']) { assert.notEqual(r.strokes[t].stroke, 'none', t + ' links are stroked'); assert.ok(r.strokes[t].width > 0, t + ' links have width'); }
  assert.notEqual(r.strokes.dark.label, r.strokes.light.label, 'labels follow the theme');
});

test('repeated mounts of the same graph are identical, and drawn labels do not overlap', async () => {
  const r = await page.evaluate(() => {
    const a = window.LatticeGraph.mount(window.__mk('g-a'), window.__star(20, 'a-longer-subdomain-label-'), { title: 'A' });
    const b = window.LatticeGraph.mount(window.__mk('g-b'), window.__star(20, 'a-longer-subdomain-label-'), { title: 'B' });
    const same = JSON.stringify(a.positions()) === JSON.stringify(b.positions());
    const rects = [...document.querySelectorAll('#g-a .lg-label')].map((t) => t.getBoundingClientRect());
    let hits = 0;
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const x = Math.min(rects[i].right, rects[j].right) - Math.max(rects[i].left, rects[j].left), y = Math.min(rects[i].bottom, rects[j].bottom) - Math.max(rects[i].top, rects[j].top);
      if (x > 1 && y > 1) hits++;
    }
    const inStage = window.__inStage(a);
    document.getElementById('g-a').remove(); document.getElementById('g-b').remove();
    return { same, hits, labels: rects.length, inStage };
  });
  assert.ok(r.same); assert.equal(r.labels, 21); assert.equal(r.hits, 0, 'overlapping drawn labels'); assert.ok(r.inStage);
});

test('a graph that cannot be drawn shows a message instead of breaking the page', async () => {
  const r = await page.evaluate(() => {
    const host = window.__mk('g-broken');
    const bad = { meta: {}, get nodes() { throw new Error('synthetic failure'); }, edges: [] };
    let threw = false, m = null;
    try { m = window.LatticeGraph.mount(host, bad, { title: 'Broken' }); } catch (_) { threw = true; }
    const out = { threw, failed: !!host.querySelector('.lg-failed'), text: host.textContent, graphs: host.querySelectorAll('.lg').length, error: !!(m && m.error) };
    host.remove(); return out;
  });
  assert.equal(r.threw, false); assert.ok(r.failed); assert.ok(r.error); assert.equal(r.graphs, 1);
  assert.match(r.text, /could not be drawn \(synthetic failure\)/);
});

test('large graphs are capped, quiet about labels, zoomable and fitted', async () => {
  const r = await page.evaluate(() => {
    const t = performance.now();
    const m = window.LatticeGraph.mount(window.__mk('g-big', 1100), window.__star(220), { title: 'Big' });
    const ms = performance.now() - t;
    const k0 = m.view().k;
    m.root.querySelector('[aria-label="Zoom out"]').click(); m.root.querySelector('[aria-label="Zoom out"]').click();
    const k1 = m.view().k;
    [...m.root.querySelectorAll('.lg-btn')].find((b) => b.textContent === 'Fit').click();
    const k2 = m.view().k;
    const out = { ms, nodes: m.root.querySelectorAll('.lg-node').length, quiet: m.root.classList.contains('lg-quiet-labels'), count: m.root.querySelector('.lg-count').textContent, k0, k1, k2, inStage: window.__inStage(m) };
    document.getElementById('g-big').remove(); return out;
  });
  assert.equal(r.nodes, 150); assert.ok(r.quiet); assert.match(r.count, /71 less-connected hidden/);
  assert.ok(r.k1 < r.k0, 'zooming out below the fitted scale works'); assert.equal(r.k2, r.k0, 'Fit returns to the fitted view');
  assert.ok(r.inStage); assert.ok(r.ms < 4000, 'mount took ' + Math.round(r.ms) + ' ms');
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
});

test('a mouse click on an entity selects it; a drag moves it without selecting', async () => {
  await page.evaluate(() => {
    const G = window.LatticeGraph, g = G.create({ origin: 'test' }), hub = G.addNode(g, 'alias', 'clickhub', { root: true });
    for (let i = 0; i < 4; i++) G.addEdge(g, hub, G.addNode(g, 'domain', 'click' + i + '.example.test'), 'linked', { source: 'WhatsMyName content checks' });
    window.__clk = G.mount(window.__mk('g-click'), g, { title: 'Click' });
  });
  await page.waitForTimeout(300);
  const nodes = page.locator('#g-click .lg-node');
  await nodes.nth(1).click();
  assert.equal(await page.locator('#g-click .lg-sel').count(), 1, 'mouse click selects the entity');
  assert.ok(await page.locator('#g-click .lg-d-links li').count() >= 1, 'side panel lists its links');
  // Clicking empty stage clears the selection.
  const st = await page.locator('#g-click .lg-stage').boundingBox();
  await page.mouse.click(st.x + 6, st.y + 6);
  assert.equal(await page.locator('#g-click .lg-sel').count(), 0, 'empty-stage click clears the selection');
  // A drag moves the node and does not select it.
  const before = await page.evaluate(() => window.__clk.positions());
  const b = await nodes.nth(2).locator('.lg-shape').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 + 30, { steps: 5 }); await page.mouse.up();
  const after = await page.evaluate(() => window.__clk.positions());
  assert.notDeepEqual(after, before, 'drag moved a node');
  assert.equal(await page.locator('#g-click .lg-sel').count(), 0, 'a drag does not select');
  await page.evaluate(() => document.getElementById('g-click').remove());
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
});
