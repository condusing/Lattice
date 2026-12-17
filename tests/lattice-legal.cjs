'use strict';
// Offline: the Terms of Service and Privacy Policy exist as docs and as the
// in-app #terms / #privacy pages generated from them, carry the required
// sections, and every contact address is the support address.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const CONTACT = 'latticetechsupport@gmail.com';

test('docs/TERMS.md and docs/PRIVACY.md cover the required terms', () => {
  const terms = read('docs/TERMS.md'), privacy = read('docs/PRIVACY.md');
  for (const doc of [terms, privacy]) {
    assert.match(doc, /Effective date: 17 December 2026/);
    assert.match(doc, /the Lattice developers/);
    assert.match(doc, /dual-licensed under Apache-2\.0 or GPL-3\.0, at your option \(see LICENSE\)/);
    assert.ok(doc.includes(CONTACT));
    // IPv4 dotted quads (for example 127.0.0.1) are addresses, not versions.
    const noIps = doc.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>');
    assert.doesNotMatch(noIps, /\bv?\d+\.\d+\.\d+\b/, 'no version numbers in the legal text');
  }
  for (const h of ['Acceptable use', 'Results are leads, not facts', 'Third-party providers', 'API keys', 'No warranty', 'Limitation of liability', 'Indemnity', 'Governing law', 'Changes to these Terms', 'Contact'])
    assert.match(terms, new RegExp('^## \\d+\\. ' + h, 'm'), h);
  for (const x of [/stalk/, /dox/, /stealer logs/, /metadata only/, /no telemetry/i, /no Lattice-operated servers/, /at least 18/])
    assert.match(terms, x);
  assert.match(terms, /governed by the federal laws of the United States and, where federal law does not apply, the laws of the State of Delaware, United States, without regard to conflict-of-laws rules/, 'governing law is set');
  assert.match(terms, /a court of competent jurisdiction in the United States, except where the law of your country of residence/, 'venue is set, residents keep local proceedings');
  for (const doc of [terms, privacy]) assert.doesNotMatch(doc, /TO BE COMPLETED|\*\*\[/, 'no owner placeholders remain');
  for (const h of ['Information we collect', 'What happens when you run a lookup', 'API keys', 'Information stored on your device', 'Deleting your data', 'Children', 'Changes to this policy', 'Contact'])
    assert.match(privacy, new RegExp('^## \\d+\\. ' + h, 'm'), h);
  for (const x of [/no telemetry/i, /may log/, /Windows DPAPI/, /macOS Keychain/, /Secret Service/, /%LOCALAPPDATA%\\Lattice/, /~\/\.local\/share\/Lattice/, /metadata only/])
    assert.match(privacy, x);
});

test('the in-app #terms and #privacy pages are generated from the docs and routed by the landing shell', () => {
  const { apply, render } = require('../tools/build-legal.cjs');
  const html = read('index.html');
  assert.equal(apply(html), html, 'index.html legal pages are stale; run node tools/build-legal.cjs');
  assert.match(html, /<main id="legal" class="lp" hidden>/);
  assert.match(html, /data-legal-page="terms"/);
  assert.match(html, /data-legal-page="privacy"/);
  assert.doesNotMatch(html, /lp-fill|TO BE COMPLETED/, 'no placeholders on the in-app legal pages');
  assert.match(html, /laws of the State of Delaware, United States/);
  // Rendering escapes markup and keeps only safe link targets.
  const out = render('terms', '# T\n\nEffective date: x\n\n## 1. A\n\n<script>x</script> [bad](javascript:alert(1)) [ok](PRIVACY.md) **b**\n\n- one\n- two\n');
  assert.doesNotMatch(out, /<script>/);
  assert.match(out, /&lt;script&gt;/);
  assert.doesNotMatch(out, /javascript:/);
  assert.match(out, /<a href="#privacy">ok<\/a>/);
  assert.match(out, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  const landing = read('frontend/landing/landing.js');
  assert.match(landing, /\^#\(terms\|privacy\)/);
  assert.doesNotMatch(landing, /legal-dialog|data-legal\]/, 'the old draft dialog is gone');
  assert.doesNotMatch(html, /id="legal-dialog"|data-legal="/);
  for (const href of ['#terms', '#privacy']) assert.ok((html.match(new RegExp('href="' + href + '"', 'g')) || []).length >= 3, href + ' linked from the landing footer, workbench footer and Settings');
  const assets = require('../server/frontend-assets.cjs');
  assert.ok(assets['/frontend/styles/legal.css']);
});

test('every contact address in the app and docs is the support address', () => {
  const files = ['index.html', 'README.md', '.github/SECURITY.md', '.github/CONTRIBUTING.md', 'docs/TERMS.md', 'docs/PRIVACY.md', 'frontend/landing/landing.js', 'frontend/workbench/settings.js'];
  for (const f of files) assert.doesNotMatch(read(f), /OsintEngine/i, f);
  const html = read('index.html');
  const mails = [...html.matchAll(/href="mailto:([^"?]+)/g)].map((m) => m[1]);
  assert.ok(mails.length >= 5);
  assert.deepEqual([...new Set(mails)], [CONTACT]);
  for (const f of ['README.md', '.github/SECURITY.md', '.github/CONTRIBUTING.md']) assert.ok(read(f).includes(CONTACT), f);
  // Only README.md sits at the root; the legal docs live in docs/.
  assert.deepEqual(fs.readdirSync(root).filter((f) => /\.md$/i.test(f)), ['README.md']);
});
