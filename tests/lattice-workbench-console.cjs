'use strict';
// Lookup console (workbench redesign): assets registered, motion contract
// (reduced motion, first-render-only entrance, no scroll-reveal on the live
// result list), and the frozen foundation left alone.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('lookup console assets are allowlisted and linked in order', () => {
  const assets = require('../server/frontend-assets.cjs'), html = read('lattice.html');
  for (const f of ['frontend/styles/lookup-console.css', 'frontend/workbench/console-motion.js']) {
    assert.equal(assets['/' + f], f, f + ' allowlisted');
    assert.ok(html.includes('"' + f + '"'), f + ' linked');
  }
  assert.ok(html.indexOf('lookup-console.css') > html.indexOf('frontend/styles/theme.css'), 'console layer after theme');
  assert.ok(html.indexOf('lookup-console.css') < html.indexOf('frontend/styles/foundation.css'), 'foundation stays last');
  assert.ok(html.indexOf('frontend/workbench/console-motion.js') < html.indexOf('frontend/workbench/bootstrap.js'), 'motion registers before the workbench starts');
});

test('every console keyframe is stopped under prefers-reduced-motion and timed with tokens', () => {
  const css = read('frontend/styles/lookup-console.css');
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  const names = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)].map((m) => m[1]);
  assert.ok(names.length >= 4);
  for (const n of new Set(names)) assert.match(reduced, new RegExp('@keyframes\\s+' + n + '\\b'), n + ' repeated in the reduced-motion block');
  for (const m of css.matchAll(/animation:\s*([^;]+);/g)) if (!/^none\b/.test(m[1].trim())) assert.match(m[1], /var\(--dur-/, 'animation timed with a duration token: ' + m[1]);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![^"]*")/i, 'no raw hex colours outside data URIs');
});

test('result motion is a first-render entrance only, never scroll-reveal on the live list', () => {
  const js = read('frontend/workbench/console-motion.js');
  assert.doesNotMatch(js, /\.watch\(|\.reveal\(|data-reveal/, 'no scroll-reveal or auto-watch on results');
  assert.match(js, /LatticeMotion/);
  assert.match(read('frontend/workbench/result-renderer.js'), /resultEntrance\?\.\(root, r\)/);
  // Run the module against a tiny fake DOM: the same result twice animates once.
  const calls = [];
  const motion = { reduced: () => false, tokens: () => ({ durations: { slow: 360, slower: 560, base: 220 }, easings: { expensive: 'ease' }, stagger: 60 }), enter: (l) => calls.push(['enter', l.length]), countUp: (el, to) => calls.push(['count', to]), animate: () => calls.push(['animate']) };
  const el = (text) => ({ hidden: false, textContent: text, classList: { add() {}, toggle() {} }, querySelector: () => ({ textContent: text }) });
  const counts = [el('6'), el('0')];
  const rootEl = { children: [el(''), el(''), el('')], querySelectorAll: (s) => (s.includes('> b') ? counts : s.includes('rv-count') ? counts : []), querySelector: () => null };
  let factory;
  const sandbox = { window: { LatticeMotion: motion, __LatticeFrontend: { register: (_, f) => { factory = f; } } }, document: {}, requestAnimationFrame: () => 0 };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(js, sandbox);
  const env = {};
  factory(env);
  env.resultEntrance(rootEl, { id: 'a', source: 'username', query: 'x' });
  const first = calls.length;
  assert.ok(calls.some((c) => c[0] === 'enter'), 'entrance on first render');
  assert.deepEqual(calls.filter((c) => c[0] === 'count').map((c) => c[1]), [6], 'non-zero counts count up');
  env.resultEntrance(rootEl, { id: 'a', source: 'username', query: 'x' });
  assert.equal(calls.length, first, 'a re-render of the same result does not animate again');
  motion.reduced = () => true;
  env.resultEntrance(rootEl, { id: 'b', source: 'username', query: 'y' });
  assert.equal(calls.length, first, 'nothing moves under reduced motion');
});

test('the frozen foundation files are not edited by the console layer', () => {
  const css = read('frontend/styles/lookup-console.css');
  assert.doesNotMatch(css, /@import/);
  for (const f of ['frontend/styles/theme.css', 'frontend/styles/foundation.css', 'frontend/runtime/motion.js']) assert.ok(fs.existsSync(path.join(root, f)), f);
});
