'use strict';
// Accuracy test set (tools/accuracy.cjs + tests/fixtures/accuracy). Offline:
// synthetic identities only, no network. Floors guard against regressions in
// the link decisions; raise them when the decisions get better, never lower
// them to make a change pass.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const ACC = require('../tools/accuracy.cjs');

test('the synthetic set is synthetic: consent flag, reserved hosts or zz-synth handles, owners on every profile', () => {
  const set = ACC.loadSet(ACC.DEFAULT_SET);
  assert.equal(set.consent, 'synthetic');
  for (const p of set.profiles) {
    assert.ok(p.owner && p.id, p.id);
    for (const u of [p.url, ...p.links]) assert.match(new URL(u).hostname + new URL(u).pathname, /(\.example$|\.example\/|zz-synth-)/, u);
  }
  assert.doesNotMatch(fs.readFileSync(ACC.DEFAULT_SET, 'utf8'), /@(?!example)[a-z0-9-]+\.(com|org|net)/i, 'no real email addresses');
});

test('a set without consent, owners or unique ids is refused', () => {
  assert.throws(() => ACC.validate({ consent: 'scraped', profiles: [] }), /consent/);
  assert.throws(() => ACC.validate({ profiles: [] }), /consent/);
  assert.throws(() => ACC.validate({ consent: 'consented', profiles: [{ id: 'a' }] }), /owner/);
  assert.throws(() => ACC.validate({ consent: 'consented', profiles: [{ id: 'a', owner: 'x' }, { id: 'a', owner: 'y' }] }), /duplicate/);
  assert.throws(() => ACC.validate(null), /expected/);
});

test('counting: same-site pairs skipped, unlinked pairs are not linked (not "different"), precision/recall/F1 math', () => {
  const av = { status: 'hashed', dhash: 'f0e1d2c3b4a59687', ahash: 'f0e1d2c3b4a59687' };
  const r = ACC.evaluate({ consent: 'synthetic', profiles: [
    { id: 'a1', owner: 'a', site: 'GitHub', url: 'https://github.com/zz-synth-a', displayName: 'Ana Zed', avatar: av },
    { id: 'a2', owner: 'a', site: 'GitLab', url: 'https://gitlab.com/zz-synth-a', displayName: 'Ana Zed', avatar: av },
    { id: 'a3', owner: 'a', site: 'GitHub', url: 'https://github.com/zz-synth-a2', displayName: 'Other Name' },
    { id: 'b1', owner: 'b', site: 'DEV', url: 'https://dev.to/zz-synth-b', displayName: 'Bo Q' },
  ] });
  assert.equal(r.pairs, 5, 'a1/a3 share a site and are not compared');
  assert.equal(r.samePairs, 2);
  assert.deepEqual([r.thresholds.strong.tp, r.thresholds.strong.fp, r.thresholds.strong.fn], [1, 0, 1]);
  assert.deepEqual([r.thresholds.strong.precision, r.thresholds.strong.recall, r.thresholds.strong.f1], [1, 0.5, 0.667]);
  assert.equal(ACC.evaluate({ consent: 'synthetic', profiles: [{ id: 'x', owner: 'x', site: 'A' }, { id: 'y', owner: 'y', site: 'B' }] }).thresholds.weak.precision, null, 'no links: precision unknown, not zero');
});

test('synthetic set floors: strong links stay precise; medium keeps its recall', () => {
  const r = ACC.evaluate(ACC.loadSet(ACC.DEFAULT_SET));
  assert.equal(r.owners, 8);
  assert.equal(r.thresholds.strong.precision, 1, 'no strong link between different people');
  assert.ok(r.thresholds.strong.recall >= 0.5, 'strong recall ' + r.thresholds.strong.recall);
  assert.ok(r.thresholds.medium.precision >= 0.75, 'medium precision ' + r.thresholds.medium.precision);
  assert.ok(r.thresholds.medium.recall >= 0.75, 'medium recall ' + r.thresholds.medium.recall);
  assert.match(ACC.report('set', r), /threshold\s+precision\s+recall/);
});
