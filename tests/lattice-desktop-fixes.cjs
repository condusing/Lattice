'use strict';
// Offline: the results summary bar helpers, the generated-guess filter used
// by Leads and Bridges, sidebar order and cross-platform start copy.
// Synthetic example identifiers only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const summary = require('../frontend/workbench/run-summary.js');
const prov = require('../frontend/insights/lead-provenance.js');

test('summary bar query is one trimmed line, capped, and images show their file name', () => {
  assert.equal(summary.summaryQuery('text', '  first line\n\n second\tline  '), 'first line second line');
  const long = summary.summaryQuery('deep', 'a'.repeat(500));
  assert.equal(long.length, summary.MAX_QUERY);
  assert.ok(long.endsWith('\u2026'));
  assert.equal(summary.summaryQuery('username', 'alexr_demo'), 'alexr_demo');
  assert.equal(summary.summaryQuery('image', { name: 'photo.jpg' }), 'photo.jpg');
  assert.equal(summary.summaryQuery('image', null, 'scan.png'), 'scan.png');
  assert.equal(summary.summaryQuery('image', null), 'Image');
  assert.equal(summary.summaryQuery('email', ''), '');
});

test('only a run without an error folds the form', () => {
  assert.equal(summary.shouldCollapse({ source: 'email', data: {} }), true);
  assert.equal(summary.shouldCollapse({ source: 'email', error: 'Enter a valid email address.' }), false);
  assert.equal(summary.shouldCollapse(null), false);
});

test('every lookup run folds into the summary bar; module choice and New lookup reopen the form', () => {
  const lookup = read('frontend/workbench/lookup.js'), renderer = read('frontend/workbench/result-renderer.js'), html = read('lattice.html');
  assert.match(lookup, /__lattice_env\.collapseToResults\?\.\(result, val\)/, 'one shared submit path covers all eight modules');
  assert.match(renderer, /expandSearch\?\.\(\)/);
  const assets = require('../server/frontend-assets.cjs');
  for (const f of ['frontend/workbench/run-summary.js', 'frontend/styles/run-summary.css', 'frontend/insights/lead-provenance.js']) {
    assert.equal(assets['/' + f], f);
    assert.ok(html.includes('"' + f + '"'), f + ' referenced');
  }
  assert.ok(html.indexOf('frontend/workbench/run-summary.js') < html.indexOf('frontend/workbench/start.js'));
  assert.ok(html.indexOf('frontend/insights/lead-provenance.js') < html.indexOf('frontend/insights/leads-and-changes.js'));
  const css = read('frontend/styles/run-summary.css');
  assert.match(css, /#results:not\(\[hidden\]\)/, 'the form folds only while results are on screen');
});

test('splitFindings keeps provider-reported values and moves generated guesses aside', () => {
  const findings = {
    observed: [
      { category: 'observed', source: 'Synthetic profile source', rawData: { profile: 'mail reported@example.org' } },
      { category: 'observed', source: 'Local address permutation candidates', rawData: { candidates: ['perm@example.com'] } },
      { category: 'observed', source: 'Deep investigation', rawData: { findings: [
        { value: 'seed@example.com', confidence: 'reported' },
        { value: 'guessedhandle', confidence: 'candidate', viaText: 'email local part' },
        { value: 'namehandle', kind: 'nameVariant' },
      ], local: { usernameVariants: { generated: [{ username: 'alexr.demo' }] } } } },
    ],
    candidates: [
      { category: 'candidate', source: 'Maigret catalog checks', links: [{ url: 'https://forum.example.net/u/alexr' }] },
      { category: 'candidate', source: 'Username URL-status catalog', observation: 'shop.example.com' },
      { category: 'candidate', source: 'Public profile APIs', rawData: [{ name: 'Synthetic API', data: { login: 'alexr_demo' } }] },
    ],
    exposure: [],
  };
  const { reported, guessed } = prov.splitFindings(findings);
  const r = JSON.stringify(reported), g = JSON.stringify(guessed);
  for (const v of ['reported@example.org', 'seed@example.com', 'alexr_demo']) assert.ok(r.includes(v), v + ' stays reported');
  for (const v of ['perm@example.com', 'guessedhandle', 'namehandle', 'alexr.demo', 'forum.example.net', 'shop.example.com']) {
    assert.ok(g.includes(v), v + ' is a guess');
    assert.ok(!r.includes(v), v + ' is not in the reported part');
  }
  assert.equal(reported.candidates.length, 1, 'provider profile matches are reported, catalog candidates are guesses');
  assert.deepEqual(prov.splitFindings(null), { reported: {}, guessed: [] });
});

test('guess detection covers finding sources and value labels', () => {
  assert.equal(prov.isGuessFinding({ source: 'WhatsMyName variant checks', category: 'observed' }), true);
  assert.equal(prov.isGuessFinding({ source: 'WhatsMyName content checks', category: 'candidate' }), true);
  assert.equal(prov.isGuessFinding({ source: 'Holehe email checks', category: 'candidate' }), false);
  assert.equal(prov.isGuessFinding({ source: 'GitHub', category: 'candidate' }), false);
  assert.equal(prov.isGuessObject({ confidence: 'inferred' }), true);
  assert.equal(prov.isGuessObject({ confidence: 'reported' }), false);
  assert.equal(prov.isGuessObject({ guessed: true }), true);
  assert.equal(prov.isGuessObject(['candidate']), false);
});

test('Leads and Bridges hide guesses by default and show them only on request', () => {
  const items = [{ value: 'a', guess: false }, { value: 'b', guess: true }, { value: 'c' }];
  assert.deepEqual(prov.visibleLeads(items, false).map((x) => x.value), ['a', 'c']);
  assert.deepEqual(prov.visibleLeads(items, true).map((x) => x.value), ['a', 'b', 'c']);
  assert.deepEqual(prov.visibleLeads(null, true), []);
  const leads = read('frontend/insights/leads-and-changes.js');
  assert.match(leads, /leadsShowGuesses === true/, 'guesses are off unless turned on');
  assert.match(leads, /Show generated guesses/);
  assert.match(leads, /lx-flag lx-guess[^>]*>Guess</);
  assert.match(leads, /const leads = all\.filter/);
  assert.match(leads, /const bridges = all\.filter/);
  assert.match(leads, /const all = visible\(everything, showGuesses\)/, 'Leads and Bridges both read the filtered list');
});

test('Risk Intelligence and Cases come right after Findings in the sidebar Review group', () => {
  const nav = read('frontend/insights/navigation.js');
  const order = [...nav.matchAll(/navButton\("([^"]+)",\s*"[a-z]+"\)/g)].map((m) => m[1]);
  assert.deepEqual(order.slice(0, 4), ['History', 'Findings', 'Risk Intelligence', 'Cases']);
  for (const n of ['Leads', 'Changes', 'Analytics', 'Provider health']) assert.ok(order.includes(n), n);
  // one rail spec: nav items keep 44px targets and #module-nav scrolls instead of compressing or hiding the footer
  const theme = read('frontend/styles/theme.css');
  assert.match(theme, /\.rail \.nav-item \{ min-height: 44px; \}/);
  assert.match(theme, /\.rail #module-nav \{[^}]*min-height: 0;[^}]*overflow-y: auto/);
  assert.doesNotMatch(theme, /\.rail \.mode-box, html\[data-lattice-theme\] \.rail \.rail-footer \{ display: none/);
});

test('landing Guide and FAQ describe Windows, macOS and Linux starts without overclaiming testing', () => {
  const html = read('lattice.html');
  assert.doesNotMatch(html, /packaged for Windows|A Windows PC|no macOS or Linux launcher|ships as a Windows package/);
  const faq = html.slice(html.indexOf('Does Lattice run on a Mac or Linux?'), html.indexOf('What is Holehe, and how do I install it?'));
  assert.match(faq, /start\.bat/); assert.match(faq, /\.\/start\.sh/); assert.match(faq, /node launch\.cjs/); assert.match(faq, /Node\.js 20 or newer/);
  assert.match(faq, /built and tested on Linux/); assert.match(faq, /not yet been tested on a real Windows or macOS machine/);
  assert.match(html, /install-holehe\.sh/);
  assert.match(html, /Python 3\.11\.5 or newer/);
  const need = html.slice(html.indexOf('<h3>What you need</h3>'), html.indexOf('<h3>Install Lattice</h3>'));
  assert.match(need, /Windows, macOS or Linux/); assert.match(need, /not yet been tested on a real Windows or macOS machine/);
  const launch = html.slice(html.indexOf('<h3>Launch Lattice</h3>'), html.indexOf('<h3>First run</h3>'));
  assert.match(launch, /start\.bat/); assert.match(launch, /\.\/start\.sh/);
  assert.doesNotMatch(html, /Open source/);
});

test('the status dot is gone from markup, styles and scripts; the mode text labels stay', () => {
  const html = read('lattice.html');
  assert.doesNotMatch(html, /class="(?:live|mode|status)-dot"/);
  assert.match(html, /<b id="mode-title">Browser mode<\/b>/);
  assert.match(html, /<span id="mode-top">Browser mode<\/span>/);
  const fs = require('node:fs'), path = require('node:path');
  const dir = path.join(__dirname, '..', 'frontend');
  const files = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'vendor') walk(f); } else if (/\.(css|js)$/.test(e.name)) files.push(f); } })(dir);
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /\.(?:live|mode|status)-dot\b|["'](?:live|mode|status)-dot["']|@keyframes lt-live/, path.relative(dir, f));
  }
});

test('loading uses a pulsing indicator, never a spinning circle, and stops for reduced motion', () => {
  const html = read('lattice.html');
  assert.doesNotMatch(html, /class="spinner"/);
  assert.match(html, /<span class="pulse-indicator" aria-hidden="true"><i><\/i><i><\/i><i><\/i><\/span>/);
  const css = ['base-layout', 'product-workspace', 'workbench', 'theme', 'results'].map((n) => read('frontend/styles/' + n + '.css')).join('\n');
  assert.doesNotMatch(css, /\.spinner\b|@keyframes spin\b|rotate\(360deg\)/);
  const results = read('frontend/styles/results.css');
  assert.match(results, /\.pulse-indicator i \{[^}]*background: var\(--accent/);
  assert.match(results, /@keyframes lt-pulse/);
  const reduced = results.slice(results.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /\.pulse-indicator i, \.is-pulsing \{ animation: none;/);
  assert.match(reduced, /\.run-progress\.is-indeterminate \.run-progress-bar \{ animation: none;/);
});

test('coverage bar shows checked sources only, so its fill matches the percentage', () => {
  const layout = read('frontend/workbench/result-layout.js');
  assert.match(layout, /for \(const \[key, value\] of \[\["found", c\.found\], \["not-found", c\.notFound\], \["unknown", c\.unknown\]\]\)/);
  assert.match(layout, /not checked" : ""\)/);
  assert.match(read('frontend/styles/results.css'), /\.rv \.rv-overview \{[^}]*box-shadow: none/);
});
