'use strict';
// Motion foundation: frontend/runtime/motion.js API, reduced-motion guard, and the CSS contract it relies on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const SRC = read('frontend/runtime/motion.js');

function fakeEl(tag) {
  const classes = new Set();
  const attrs = {};
  const style = new Map();
  return {
    nodeType: 1, tagName: tag || 'DIV', parentElement: null, textContent: '', animated: [],
    classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    style: { setProperty: (k, v) => style.set(k, v), removeProperty: (k) => style.delete(k), getPropertyValue: (k) => style.get(k) || '' },
    getAttribute: (k) => (k in attrs ? attrs[k] : null), setAttribute: (k, v) => { attrs[k] = String(v); },
    matches: (sel) => sel === '[data-reveal]' && 'data-reveal' in attrs,
    closest: () => null, contains: () => false, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
    animate(frames, opts) { const a = { frames, opts, finished: Promise.resolve() }; this.animated.push(a); return a; },
    _classes: classes,
  };
}

function load({ reduce = false, io = true } = {}) {
  const html = fakeEl('HTML');
  const items = [fakeEl(), fakeEl(), fakeEl()];
  items.forEach((e) => e.setAttribute('data-reveal', ''));
  const observed = [];
  const doc = {
    nodeType: 9, readyState: 'complete', documentElement: html,
    querySelectorAll: (sel) => (sel === '[data-reveal]' ? items : []),
    addEventListener() {},
  };
  const win = {
    document: doc,
    matchMedia: (q) => ({ matches: reduce && /reduce/.test(q), media: q, addEventListener() {} }),
    addEventListener() {},
    requestAnimationFrame: null,
    performance: { now: () => 0 },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  };
  if (io) win.IntersectionObserver = function (cb, opts) { this.cb = cb; this.opts = opts; this.observe = (el) => observed.push(el); this.unobserve = () => {}; win.__io = this; };
  const ctx = vm.createContext({ window: win, globalThis: win, getComputedStyle: () => ({ getPropertyValue: () => '' }), setTimeout, clearTimeout, Promise });
  vm.runInContext(SRC, ctx, { filename: 'motion.js' });
  return { api: win.LatticeMotion, html, items, observed, win };
}

test('motion runtime exposes one frozen API with the documented helpers', () => {
  const { api } = load();
  assert.ok(Object.isFrozen(api));
  for (const k of ['reduced', 'enabled', 'onReducedChange', 'tokens', 'keyframesFor', 'animate', 'enter', 'stagger', 'reveal', 'revealNow', 'watch', 'countUp']) assert.equal(typeof api[k], 'function', k);
  assert.equal(JSON.stringify(api.VARIANTS), JSON.stringify(['rise', 'fade', 'scale', 'left', 'right']));
  const t = api.tokens();
  assert.equal(t.durations.reveal, 720);
  assert.equal(t.easings.expensive, 'cubic-bezier(0.16, 1, 0.3, 1)');
  assert.equal(JSON.stringify(api.keyframesFor('fade')), JSON.stringify([{ opacity: 0 }, { opacity: 1 }]));
  assert.equal(api.keyframesFor('rise', 10)[0].transform, 'translate3d(0,10px,0)');
});

test('with motion allowed, <html> gets .lt-motion and [data-reveal] elements are observed, then revealed with a stagger', async () => {
  const { api, html, items, observed, win } = load();
  assert.equal(api.reduced(), false);
  assert.ok(html.classList.contains('lt-motion'));
  assert.equal(observed.length, 3);
  const parent = fakeEl(); parent.setAttribute('data-reveal-stagger', '50');
  items.forEach((e) => { e.parentElement = { closest: () => parent }; e.compareDocumentPosition = (o) => (items.indexOf(o) > items.indexOf(e) ? 4 : 2); });
  parent.contains = () => true;
  win.__io.cb(items.map((target) => ({ target, isIntersecting: true })));
  assert.ok(items.every((e) => e.classList.contains('is-revealed')));
  assert.deepEqual(items.map((e) => e.style.getPropertyValue('--reveal-delay')), ['', '50ms', '100ms']);
  const el = fakeEl();
  await api.enter([el, fakeEl()], { variant: 'scale', stagger: 30 });
  assert.equal(el.animated.length, 1);
  assert.equal(el.animated[0].opts.fill, 'backwards');
});

test('under prefers-reduced-motion nothing animates and everything is shown at once', async () => {
  const { api, html, items, observed } = load({ reduce: true });
  assert.equal(api.reduced(), true);
  assert.equal(html.classList.contains('lt-motion'), false);
  assert.equal(observed.length, 0);
  assert.ok(items.every((e) => e.classList.contains('is-revealed') && e.classList.contains('is-reveal-done')));
  const el = fakeEl();
  assert.equal(api.animate(el, [{ opacity: 0 }, { opacity: 1 }]), null);
  await api.enter(el);
  assert.equal(el.animated.length, 0);
  const n = fakeEl();
  await api.countUp(n, 42);
  assert.equal(n.textContent, '42');
});

test('without IntersectionObserver content is never hidden', () => {
  const { html, items } = load({ io: false });
  assert.equal(html.classList.contains('lt-motion'), false);
  assert.ok(items.every((e) => e.classList.contains('is-revealed')));
});

test('motion and foundation assets are registered, linked early, and collapse under reduced motion', () => {
  const assets = require('../server/frontend-assets.cjs');
  const html = read('lattice.html');
  for (const f of ['frontend/runtime/motion.js', 'frontend/styles/foundation.css']) { assert.equal(assets['/' + f], f); assert.ok(html.includes('"' + f + '"'), f); }
  assert.ok(html.indexOf('frontend/runtime/motion.js') < html.indexOf('</head>'), 'motion runtime loads in <head> so .lt-motion is set before first paint');
  assert.ok(html.indexOf('foundation.css') > html.indexOf('frontend/styles/theme.css'), 'foundation loads after theme');
  const theme = read('frontend/styles/theme.css');
  for (const t of ['--ease-expensive:', '--ease-standard:', '--dur-reveal:', '--space-4:', '--fs-base:', '--elev-3:', '--divider:']) assert.ok(theme.includes(t), t);
  assert.match(theme, /@media \(prefers-reduced-motion: reduce\) \{\s*html\[data-lattice-theme\] \{\s*--dur-instant: 1ms;/);
  const css = read('frontend/styles/foundation.css');
  assert.match(css, /html\.lt-motion \[data-reveal\]:not\(\.is-revealed\) \{ opacity: 0;/);
  const reducedBlock = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reducedBlock, /html\.lt-motion \[data-reveal\] \{ opacity: 1 !important; transform: none !important; transition: none !important; \}/);
  assert.match(css, /@media print \{ \[data-reveal\] \{ opacity: 1 !important;/);
  // no network fonts, no CDNs
  assert.doesNotMatch(css + theme + SRC, /url\(\s*["']?https?:|@import|fonts\.googleapis|<link[^>]+https?:/);
});
