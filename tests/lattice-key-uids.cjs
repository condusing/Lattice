'use strict';
// Key and ORCID IDs as evidence (shared/key-uids.js). Offline, mock provider
// responses only (no network).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const KU = require('../shared/key-uids.js');
const FP1 = 'AAAABBBBCCCCDDDDEEEEFFFF0000111122223333', FP2 = '1111222233334444555566667777888899990000';
const src = (name, data, status) => ({ name, status: status || 'ok', data });
const run = (sources, q) => ({ source: 'email', query: q || 'jane@example.org', data: { sources } });
const OPENPGP = 'keys.openpgp.org verified key', UBUNTU = 'Ubuntu keyserver OpenPGP key', ORCID = 'ORCID public researcher record';

test('user IDs parse into name, comment and address', () => {
  assert.deepEqual(KU.parseUid('Jane Doe (work) <JD@Work.Example>'), { name: 'Jane Doe', comment: 'work', email: 'jd@work.example' });
  assert.deepEqual(KU.parseUid('jane@example.org'), { name: null, comment: null, email: 'jane@example.org' });
  assert.deepEqual(KU.parseUid('<not an address>'), { name: null, comment: null, email: null });
  assert.equal(KU.parseUid('"Jané Q. Doe" <j@x.example>').name, 'Jané Q. Doe');
});

test('keys.openpgp.org: other addresses on the key are verified; names stay claims; the queried address is not repeated', () => {
  const t = KU.forRun(run([src(OPENPGP, { keys: [{ fingerprint: FP1, created: '2017-01-01', uids: ['Jane Doe <jane@example.org>'], otherUids: ['Jane Doe <jd@work.example>'] }] })]));
  const by = Object.fromEntries(t.evidence.map((e) => [e.kind + ':' + e.value, e.strength]));
  assert.deepEqual(by, { ['key:' + FP1]: 'verified', 'email:jd@work.example': 'verified', 'name:Jane Doe': 'claimed' });
  assert.deepEqual(t.counts, { keys: 1, records: 0, evidence: 3 });
  assert.equal(t.names.state, 'single');
});

test('Ubuntu keyserver user IDs are claims; revoked keys are history; ORCID iDs, names and public emails are public records', () => {
  const t = KU.forRun(run([
    src(UBUNTU, { keys: [{ fingerprint: FP1, uids: ['Jane Doe <jane@example.org>'], otherUids: ['J Doe <old@example.net>'] }, { fingerprint: FP2, revoked: true, uids: ['jane@example.org'], otherUids: ['<gone@example.net>'] }] }),
    src(ORCID, { records: [{ orcid: '0000-0002-1825-0097', name: 'Jane Doe', otherNames: ['Jane Alice Doe'], emails: ['jane@example.org', 'jdoe@uni.example'] }, { orcid: 'bad' }] }),
  ]));
  const by = Object.fromEntries(t.evidence.map((e) => [e.kind + ':' + e.value, e.strength]));
  assert.equal(by['email:old@example.net'], 'claimed');
  assert.equal(by['email:gone@example.net'], 'revoked');
  assert.equal(by['key:' + FP2], 'revoked');
  assert.equal(by['orcid:0000-0002-1825-0097'], 'record');
  assert.equal(by['email:jdoe@uni.example'], 'record');
  assert.equal(by['name:Jane Doe'], 'record', 'the stronger strength wins when two sources report one name');
  assert.equal(t.records.length, 1, 'malformed iDs are dropped');
  assert.equal(t.names.state, 'agree', 'Jane Doe / Jane Alice Doe agree; J Doe (an initial) is not a disagreement');
});

test('different names are not comparable, never a conflict', () => {
  const t = KU.forRun(run([src(OPENPGP, { keys: [{ fingerprint: FP1, uids: ['Jane Doe <jane@example.org>'] }] }), src(ORCID, { records: [{ orcid: '0000-0002-1825-0097', name: 'Robin Smith' }] })]));
  assert.equal(t.names.state, 'not-comparable');
  assert.doesNotMatch(JSON.stringify(t), /"conflict"/);
  assert.equal(KU.forRun(run([src(OPENPGP, { keys: [{ uids: ['Jane Doe <jane@example.org>'], otherUids: ['Doe <d@example.net>'] }] })])).names.state, 'unclear');
});

test('no key, empty directory or failed source is unknown, never a negative; other modules are ignored', () => {
  const t = KU.forRun(run([src(OPENPGP, null, 'empty'), src(UBUNTU, null, 'error'), src(ORCID, null, 'rate_limited')]));
  assert.deepEqual([t.evidence.length, KU.sectionHtml(t), KU.markdownSection(t), KU.htmlSection(t)], [0, '', '', '']);
  assert.deepEqual(t.sources.map((s) => s.state), ['none', 'unknown', 'unknown']);
  assert.deepEqual(KU.explainLines(t).unknown.length, 2);
  assert.equal(KU.forRun({ source: 'username', query: 'x', data: { sources: [src(OPENPGP, { keys: [{ uids: ['a <x@y.example>'] }] })] } }).evidence.length, 0);
  for (const bad of [null, {}, { source: 'email' }, { source: 'email', data: { sources: 'x' } }, run([src(OPENPGP, { keys: 'x' }), src(ORCID, { records: [null, 3] }), null])]) assert.equal(KU.forRun(bad).evidence.length, 0);
});

test('rendering escapes provider text and caps the list; exports carry the section', () => {
  const uids = Array.from({ length: 11 }, (_, i) => '<b>x</b> ' + i + ' <u' + i + '@example.net>');
  const t = KU.forRun(run([src(UBUNTU, { keys: [{ fingerprint: FP1, uids: ['<script>alert(1)</script> <jane@example.org>'], otherUids: uids }] })]));
  const h = KU.sectionHtml(t);
  assert.doesNotMatch(h, /<script>|<b>x/);
  assert.match(h, /more in exports/);
  assert.match(KU.markdownSection(t), /^## Key and ORCID IDs/);
  assert.ok(t.evidence.length <= 40);
  const SX = require('../shared/score-explain.js');
  globalThis.LatticeKeyUids = KU;
  try { assert.ok(SX.withExplanations(t && run([src(OPENPGP, { keys: [{ fingerprint: FP1, uids: ['jane@example.org'], otherUids: ['<b@example.net>'] }] })]), []).keyUids.evidence.length); } finally { delete globalThis.LatticeKeyUids; }
});

test('wired into the page, renderer, exports and asset list', () => {
  assert.match(read('lattice.html'), /<script src="shared\/key-uids\.js"><\/script>/);
  assert.match(read('server/frontend-assets.cjs'), /"\/shared\/key-uids\.js": "shared\/key-uids\.js"/);
  assert.match(read('frontend/workbench/result-renderer.js'), /LatticeKeyUids/);
  assert.match(read('frontend/workbench/exports-and-ai.js'), /LatticeKeyUids/);
  assert.match(read('frontend/features/html-report.js'), /LatticeKeyUids/);
});
