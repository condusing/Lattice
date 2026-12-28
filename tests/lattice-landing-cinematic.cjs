'use strict';
// Landing page contract: the cinematic redesign keeps its hard rules (FAQ
// cards, no "Open source" string, every entry point), registers its assets,
// and keeps motion safe: entrances only under html.lt-motion, a reduced-motion
// block for every raw keyframe, a hero canvas that pauses and idles.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('lattice.html');
const start = html.indexOf('<div id="landing-page"'), guide = html.indexOf('<main id="guide"');
const landing = html.slice(start, guide);
const footer = html.slice(html.indexOf('<footer class="ld-foot"'), html.indexOf('</footer>', html.indexOf('<footer class="ld-foot"')));

test('landing keeps its headline, entry points and anchors', () => {
  assert.ok(start > 0 && guide > start);
  assert.match(landing, /<h1[^>]*>Every source\.<br>One graph\.<\/h1>/);
  assert.doesNotMatch(landing, /Open source/i);
  for (const id of ['home', 'story', 'capabilities', 'how-it-works', 'limits', 'faq', 'contact']) assert.match(landing, new RegExp('id="' + id + '"'), id);
  for (const href of ['#capabilities', '#how-it-works', '#faq', '#limits', '#contact', '#guide', '#home']) assert.ok(landing.includes('href="' + href + '"'), href);
  assert.ok((landing.match(/href="#workbench"/g) || []).length >= 3, 'header, hero and closing panel open the workbench');
  assert.match(landing, /class="ld-btn" href="#workbench">Open the workbench</);
  assert.match(landing, /class="ld-cta-btn" href="#workbench">Open the workbench</);
  assert.match(landing, /class="ld-open" href="#workbench"/);
  assert.match(landing, /data-theme-toggle/);
  for (const id of ['ld-hero-graph', 'ld-hg-replay', 'ld-hg-inspect', 'ld-hg-log', 'ld-hg-step', 'ld-hg-tab-graph', 'ld-hg-tab-sources', 'ld-hg-tab-timeline']) assert.match(landing, new RegExp('id="' + id + '"'), id);
});

test('FAQ stays native <details> cards, collapsed by default, in a multiple of six', () => {
  const faq = landing.slice(landing.indexOf('<section class="ld-section ld-faq"'), landing.indexOf('<section class="ld-section ld-get"'));
  const cards = faq.match(/<details class="ld-faq-item"[^>]*>/g) || [];
  assert.ok(cards.length >= 6);
  assert.equal(cards.length % 6, 0, 'FAQ count divisible by 6');
  assert.ok(cards.every((c) => !/\sopen\b/.test(c)), 'no card starts open');
  assert.match(faq, /data-faq-default="collapsed"/);
  assert.equal((faq.match(/<summary>/g) || []).length, cards.length);
});

test('copyright names the Lattice developers; no banned locality strings in landing files', () => {
  assert.match(footer, /© \d{4} the Lattice developers/);
  const banned = [Buffer.from('TWlzc291cmk=', 'base64').toString(), Buffer.from('S2Fuc2FzIENpdHk=', 'base64').toString(), String(800 + 16)];
  const files = ['frontend/landing/landing.js', 'frontend/landing/hero-lattice.js', 'frontend/landing/hero-graph.js', 'frontend/landing/landing-story.js', 'frontend/styles/landing-motion.css', 'frontend/styles/landing-cinematic.css'];
  for (const f of files) { const s = read(f); for (const b of banned) assert.ok(!s.includes(b), f + ' must not contain a banned term'); }
  for (const b of banned) assert.ok(!landing.includes(b), 'landing markup must not contain a banned term');
});

test('landing assets are registered and linked once, in order', () => {
  const assets = require('../server/frontend-assets.cjs');
  for (const f of ['frontend/landing/landing-story.js', 'frontend/styles/landing-cinematic.css', 'frontend/landing/hero-lattice.js', 'frontend/styles/landing-motion.css']) {
    assert.equal(assets['/' + f], f); assert.ok(fs.existsSync(path.join(root, f)), f);
    assert.equal(html.split('"' + f + '"').length - 1, 1, f + ' linked once');
  }
  assert.ok(html.indexOf('frontend/styles/landing-cinematic.css') > html.indexOf('frontend/styles/theme.css'), 'cinematic sheet overrides the theme');
  assert.ok(html.indexOf('frontend/styles/landing-cinematic.css') < html.indexOf('frontend/styles/foundation.css'), 'foundation stays last');
  assert.ok(html.indexOf('frontend/landing/landing-story.js') > html.indexOf('frontend/landing/landing.js'));
  assert.ok(html.indexOf('frontend/runtime/motion.js') < html.indexOf('frontend/landing/landing-story.js'));
});

test('scroll-reveal uses the shared runtime; entrance states exist only under html.lt-motion', () => {
  assert.ok((landing.match(/data-reveal(?:="[a-z]+")?[\s>]/g) || []).length >= 40, 'sections build in as they scroll');
  assert.match(landing, /data-reveal-stagger="\d+"/);
  for (const f of ['frontend/styles/landing-cinematic.css', 'frontend/styles/landing-motion.css']) {
    const css = read(f);
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, f + ': tokens only, no raw hex');
    // Every rule that hides content for an entrance is gated on html.lt-motion.
    for (const rule of css.split('}')) {
      const sel = rule.split('{')[0];
      if (/:not\(\.is-revealed\)/.test(sel)) assert.match(sel, /html\.lt-motion/, f + ': ' + sel.trim());
    }
    const keyframes = (css.match(/@keyframes ([\w-]+)/g) || []).length;
    if (keyframes) assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, f + ': reduced-motion block for raw keyframes');
  }
  const motion = read('frontend/styles/landing-motion.css');
  assert.match(motion, /html\.lt-motion\[data-lattice-theme\] \.landing-page\.ld \.ld-hero h1\.is-kinetic \.ld-wi \{ animation:/);
});

test('the hero canvas pauses off screen, idles cheaply and stops under reduced motion', () => {
  const js = read('frontend/landing/hero-lattice.js');
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(js, /IntersectionObserver/);
  assert.match(js, /visibilitychange/);
  assert.match(js, /cancelAnimationFrame/);
  assert.match(js, /if \(idle && now - lastDraw < 31\) return;/, 'drops to ~30 fps when idle');
  assert.match(js, /Math\.min\(2, window\.devicePixelRatio \|\| 1\)/, 'DPR capped');
  const story = read('frontend/landing/landing-story.js');
  assert.match(story, /M\.enabled\(\)/, 'story motion defers to LatticeMotion');
  assert.match(story, /passive: true/);
  assert.match(story, /if \(land\.hidden\) return;/, 'no scroll work while the workbench is open');
  assert.doesNotMatch(story, /innerHTML/);
});
