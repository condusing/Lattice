'use strict';
// Entity graph reliability, offline: malformed input (duplicate ids and keys,
// links to missing nodes, self-links), deterministic layouts independent of
// insertion order, every node inside the frame for empty, tiny, disconnected
// and large graphs, separate connected parts that never overlap, and label
// boxes that do not pile up. Synthetic values only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');

function loadGraph() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'frontend/graph/entity-graph.js'), 'utf8'), { window, URL, Math, Object, JSON, String, Array, Number, Date, isNaN, isFinite });
  return window.LatticeGraph;
}
const G = loadGraph();

function star(order, spokes, label) {
  const g = G.create(), hub = G.addNode(g, 'alias', 'hub', { root: true });
  const names = Array.from({ length: spokes }, (_, i) => (label || 'spoke') + i + '.example.test');
  for (const n of order === 'reverse' ? names.slice().reverse() : names) G.addEdge(g, hub, G.addNode(g, 'domain', n), 'linked');
  return g;
}
function byLabel(g, pos) { const out = {}; for (const n of g.nodes) out[n.label] = pos[n.id]; return out; }
function inside(g, pos, w, h) { for (const n of g.nodes) { const p = pos[n.id]; assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), 'finite position for ' + n.label); assert.ok(p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h, n.label + ' inside the frame: ' + JSON.stringify(p)); } }
function overlaps(g, pos) {
  let count = 0, worst = 0;
  for (let i = 0; i < g.nodes.length; i++) for (let j = i + 1; j < g.nodes.length; j++) {
    const a = g.nodes[i], b = g.nodes[j], pa = pos[a.id], pb = pos[b.id], fa = G.labelBox(a), fb = G.labelBox(b);
    const ox = Math.min(pa.x + fa.hw, pb.x + fb.hw) - Math.max(pa.x - fa.hw, pb.x - fb.hw);
    const oy = Math.min(pa.y + fa.down, pb.y + fb.down) - Math.max(pa.y - fa.up, pb.y - fb.up);
    if (ox > 1 && oy > 1) { count++; worst = Math.max(worst, Math.min(ox, oy)); }
  }
  return { count, worst };
}

test('sanitize merges duplicate ids and keys, drops links to missing nodes and self-links', () => {
  const raw = {
    meta: {},
    nodes: [
      { id: 'a', type: 'email', label: 'a@example.test', root: true },
      { id: 'a', type: 'email', label: 'other@example.test' },
      { id: 'b', type: 'domain', label: 'example.test' },
      { id: 'b2', type: 'domain', label: 'EXAMPLE.test' },
      { id: 'c', type: 'nonsense', label: 'free text' },
      { id: 'd', type: 'alias', label: '   ' },
      null,
    ],
    edges: [
      { from: 'a', to: 'b', label: 'mail domain' },
      { from: 'a', to: 'b2', label: 'mail domain' },
      { from: 'a', to: 'ghost', label: 'linked' },
      { from: 'c', to: 'c', label: 'self' },
      null,
      { from: 'b', to: 'c', weight: -3 },
    ],
  };
  const { graph, issues } = G.sanitize(raw);
  assert.deepEqual(Array.from(graph.nodes, (n) => n.id), ['a', 'b', 'c']);
  assert.equal(graph.nodes.find((n) => n.id === 'c').type, 'phrase', 'unknown types render as Phrase');
  assert.equal(issues.duplicateIds, 1);
  assert.equal(issues.duplicateKeys, 1);
  assert.equal(issues.invalidNodes, 2);
  assert.equal(issues.danglingEdges, 2);
  assert.equal(issues.selfLoops, 1);
  const ab = graph.edges.filter((e) => e.from === 'a' && e.to === 'b');
  assert.equal(ab.length, 1, 'the link through the duplicate key is folded into the first node');
  assert.equal(ab[0].weight, 2);
  assert.equal(graph.edges.find((e) => e.from === 'b').weight, 1, 'invalid weights fall back to 1');
  for (const e of graph.edges) assert.ok(graph.nodes.some((n) => n.id === e.from) && graph.nodes.some((n) => n.id === e.to));
  assert.equal(G.sanitize(null).graph.nodes.length, 0);
  assert.equal(G.sanitize({ nodes: 'x', edges: 5 }).graph.edges.length, 0);
});

test('layouts are deterministic and do not depend on insertion order', () => {
  for (const kind of ['organic', 'hierarchy', 'circular']) {
    const f = G.frameFor(25);
    const a = star('forward', 24), b = star('reverse', 24);
    const pa = byLabel(a, G.layout[kind](a, f.w, f.h)), pb = byLabel(b, G.layout[kind](b, f.w, f.h));
    const again = byLabel(a, G.layout[kind](a, f.w, f.h));
    for (const k of Object.keys(pa)) {
      assert.deepEqual({ ...again[k] }, { ...pa[k] }, kind + ': the same graph lays out the same way twice');
      assert.ok(Math.abs(pa[k].x - pb[k].x) < 1e-6 && Math.abs(pa[k].y - pb[k].y) < 1e-6, kind + ': ' + k + ' moved when nodes were added in another order');
    }
  }
});

test('every node lands inside the frame for empty, tiny, disconnected and large graphs', () => {
  const cases = [];
  cases.push(G.create());
  const one = G.create(); G.addNode(one, 'email', 'solo@example.test', { root: true }); cases.push(one);
  const two = G.create(); G.addEdge(two, G.addNode(two, 'email', 'x@example.test'), G.addNode(two, 'domain', 'example.test'), 'mail domain'); cases.push(two);
  const islands = G.create(); for (let i = 0; i < 12; i++) G.addNode(islands, 'ip', '192.0.2.' + i); cases.push(islands);
  const big = G.create(); const hub = G.addNode(big, 'alias', 'hub', { root: true });
  for (let i = 0; i < 149; i++) { const n = G.addNode(big, 'url', 'https://site' + i + '.example.test/profile/with/a/long/path'); G.addEdge(big, i % 3 ? hub : big.nodes[Math.max(1, i - 1)], n, 'profile'); }
  cases.push(big);
  for (const g of cases) for (const kind of ['organic', 'hierarchy', 'circular']) {
    const f = G.frameFor(g.nodes.length), pos = G.layout[kind](g, f.w, f.h);
    assert.equal(Object.keys(pos).length, g.nodes.length, kind + ' positions every node');
    inside(g, pos, f.w, f.h);
  }
});

test('separate connected parts are packed apart instead of on top of each other', () => {
  const g = G.create();
  for (let c = 0; c < 4; c++) {
    const hub = G.addNode(g, 'email', 'person' + c + '@example.test', { root: c === 0 });
    for (let i = 0; i < 5; i++) G.addEdge(g, hub, G.addNode(g, 'domain', 'part' + c + '-' + i + '.example.test'), 'linked');
  }
  const parts = G.components(g);
  assert.equal(parts.length, 4);
  assert.ok(parts[0].some((n) => n.root), 'the part with the starting point comes first');
  const f = G.frameFor(g.nodes.length), pos = G.layout.organic(g, f.w, f.h);
  const boxes = parts.map((p) => { const xs = p.map((n) => pos[n.id].x), ys = p.map((n) => pos[n.id].y); return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; });
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    const apart = a[1] < b[0] || b[1] < a[0] || a[3] < b[2] || b[3] < a[2];
    assert.ok(apart, 'parts ' + i + ' and ' + j + ' overlap: ' + JSON.stringify([a, b]));
  }
});

test('labels do not pile up on a crowded star or after the layout is contained', () => {
  for (const spokes of [8, 20, 40]) {
    const g = star('forward', spokes, 'a-fairly-long-subdomain-label-'), f = G.frameFor(g.nodes.length, g);
    for (const kind of ['organic', 'hierarchy']) {
      const pos = G.layout[kind](g, f.w, f.h), o = overlaps(g, pos);
      // Up to 20 entities no label box may touch another; at 40 a few
      // padded boxes may still graze (under 12 px, inside the padding).
      if (spokes <= 20 || kind === 'hierarchy') assert.equal(o.count, 0, kind + ' with ' + spokes + ' spokes leaves overlapping labels');
      else assert.ok(o.count <= spokes / 2 && o.worst < 12, kind + ' with ' + spokes + ' spokes: ' + JSON.stringify(o));
    }
  }
});

test('limit keeps roots and only links between kept nodes', () => {
  const g = star('forward', 60);
  const { graph, dropped } = G.limit(g, 20);
  assert.equal(graph.nodes.length, 20); assert.equal(dropped, 41);
  assert.ok(graph.nodes.some((n) => n.root));
  const ids = new Set(graph.nodes.map((n) => n.id));
  for (const e of graph.edges) assert.ok(ids.has(e.from) && ids.has(e.to));
});
