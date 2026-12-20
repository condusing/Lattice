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

const TRAPS = require('node:path').join(__dirname, 'fixtures', 'accuracy', 'false-positive-traps.json');
test('false-positive traps: shared full name, employer site, friend link page, stock avatar never reach medium; same-owner pairs still link', () => {
  const r = ACC.evaluate(ACC.loadSet(TRAPS));
  assert.equal(r.consent, 'synthetic');
  assert.equal(r.thresholds.medium.fp, 0, 'no medium link between different people: ' + JSON.stringify(r.thresholds.medium.wrong));
  assert.equal(r.thresholds.strong.fp, 0);
  assert.equal(r.thresholds.medium.recall, 1, 'name + personal domain and a handle-matched link page still link');
  const set = ACC.loadSet(TRAPS);
  for (const p of set.profiles) for (const u of [p.url, ...p.links]) assert.match(new URL(u).hostname + new URL(u).pathname, /(\.example$|\.example\/|zz-synth-)/, u);
});

test('the synthetic set: the "Alex Kim" pair (same full name, nothing else) is weak, never medium', () => {
  const r = ACC.evaluate(ACC.loadSet(ACC.DEFAULT_SET));
  assert.ok(!r.thresholds.medium.wrong.some((w) => w.type === 'false positive'), 'no medium false positives');
  assert.equal(r.thresholds.medium.precision, 1);
});

test('corroboration rules: weak kinds need a second independent kind; context and subsumed signals never count', () => {
  const BL = require('../server/profile-backlinks.cjs');
  const s = (type, strength, extra) => Object.assign({ type, strength }, extra || {});
  assert.equal(BL.strengthOf([s('display_name', 'weak')]), 'weak');
  assert.equal(BL.strengthOf([s('display_name', 'weak'), s('shared_link', 'weak')]), 'medium');
  assert.equal(BL.strengthOf([s('display_name', 'weak'), s('shared_link', 'weak', { context: true })]), 'weak', 'an employer site is context only');
  assert.equal(BL.strengthOf([s('shared_link', 'weak'), s('shared_link', 'weak')]), 'weak', 'two of one kind are not independent');
  assert.equal(BL.strengthOf([s('avatar', 'medium'), s('display_name', 'weak')]), 'medium');
  assert.equal(BL.strengthOf([s('avatar', 'medium'), s('claimed_link', 'medium')]), 'strong');
  assert.equal(BL.strengthOf([s('avatar', 'strong')]), 'strong');
  assert.equal(BL.strengthOf([]), 'weak');
});
