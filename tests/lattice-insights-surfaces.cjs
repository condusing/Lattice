'use strict';
// Insights / Cases / graph surfaces: the presentation layer and its motion stay registered, token-timed,
// reduced-motion safe and free of scroll observers; class labels keep their line semantics; figures that
// count up never change the text the page reports.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const CSS = read('frontend/styles/insights-surfaces.css'), JS = read('frontend/insights/surface-motion.js');

test('the surfaces stylesheet and motion script are registered and linked in order', () => {
  const assets = require('../server/frontend-assets.cjs'), html = read('lattice.html');
  for (const f of ['frontend/styles/insights-surfaces.css', 'frontend/insights/surface-motion.js']) {
    assert.equal(assets['/' + f], f, f + ' is served');
    assert.ok(html.includes('"' + f + '"'), f + ' is linked');
  }
  const at = (s) => html.indexOf(s);
  assert.ok(at('insights-surfaces.css') > at('theme.css') && at('insights-surfaces.css') < at('foundation.css'), 'loaded after the older layers and before foundation.css');
  assert.ok(at('surface-motion.js') < at('frontend/insights/controller.js'), 'motion helper loads before the controller that calls it');
});

test('motion goes through LatticeMotion only, with no scroll observers, timers per frame or spinners', () => {
  assert.doesNotMatch(JS, /IntersectionObserver|spinner|status-dot/i);
  assert.match(JS, /LatticeMotion/);
  assert.match(JS, /reduced\(\)/, 'checks reduced motion before animating');
  assert.doesNotMatch(CSS, /@keyframes/, 'no raw keyframes: transitions are timed with --dur-* tokens');
  const durations = CSS.match(/transition:[^;]+/g) || [];
  for (const d of durations) assert.doesNotMatch(d, /\d+m?s\b/, 'transition timed by token: ' + d);
  assert.doesNotMatch(CSS, /#[0-9a-f]{3,8}\b/i, 'tokens, never raw hex');
});

test('class labels keep their meaning: candidates and inferred links are dashed, observed solid', () => {
  assert.match(CSS, /\.lg-edge-inferred path[^{]*\{[^}]*stroke-dasharray/);
  assert.match(CSS, /\.lg-edge-candidate path[^{]*\{[^}]*stroke-dasharray/);
  assert.doesNotMatch(CSS, /\.lg-edge-observed path[^{]*\{[^}]*stroke-dasharray/);
  assert.match(CSS, /data-finding-class="candidate"\] \.context-finding \{[^}]*border-style: dashed/);
  const graph = read('frontend/graph/entity-graph.js');
  assert.match(graph, /candidate: 'Candidate'/);
  assert.match(graph, /provider: 'Provider-reported'/);
  assert.doesNotMatch(graph, /candidate: '(Identity|Same person|Confirmed)/i);
});

test('afterRender and workspaceTab do nothing under reduced motion and never touch text', () => {
  const touched = [];
  const el = { children: [], textContent: '42', getBoundingClientRect: () => ({ width: 10, height: 10, top: 0 }), replaceChildren: () => touched.push('replace'), querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, closest: () => null, parentElement: null, contains: () => false, animate: () => touched.push('animate') };
  const win = { document: { createElement: () => ({ style: {}, setAttribute() {}, append() {} }) }, innerHeight: 800, LatticeMotion: { reduced: () => true, tokens: () => ({ durations: {}, easings: {}, stagger: 0 }), enter: () => touched.push('enter'), animate: () => touched.push('animate'), countUp: () => touched.push('count') } };
  vm.runInNewContext(JS, { window: win, Element: function () {}, setTimeout });
  const M = win.LatticeInsightsMotion;
  assert.equal(M.enabled(), false);
  const dash = { ...el, querySelectorAll: () => [el], querySelector: () => null };
  M.afterRender(dash, { changed: true, prevView: 'risk' });
  M.workspaceTab(dash, true);
  M.countUp(el);
  assert.deepEqual(touched, [], 'no animation and no DOM change under reduced motion');
  assert.equal(el.textContent, '42');
});
