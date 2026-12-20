#!/usr/bin/env node
'use strict';
/*
 * Lattice accuracy harness: precision and recall of the profile-link
 * decisions (profile fingerprints + backlinks) on a labelled set of
 * identities whose owners are known.
 *
 *   node tools/accuracy.cjs [set.json ...] [--json]
 *
 * Default set: tests/fixtures/accuracy/synthetic-identities.json (invented
 * people, no real data). A set of real people may be used only with their
 * consent: the file must say "consent": "consented" (or "synthetic"), and it
 * stays on your machine; nothing is fetched. Each profile is a fingerprint
 * profile as the server reads it (site, url, displayName, links, avatar
 * hashes) plus "owner", the ground truth.
 *
 * Every cross-site pair of profiles is a decision: linked (a match at or
 * above a strength) or not. Truth: same owner. Reported per threshold
 * (weak, medium, strong): true/false positives, false negatives, precision,
 * recall, F1, and the pairs that went wrong. A pair with no signal is "not
 * linked", which is what Lattice shows (unknown, never "different people").
 */
const fs = require('node:fs'), path = require('node:path');
const FP = require('../server/profile-fingerprint.cjs');
const BL = require('../server/profile-backlinks.cjs');

const DEFAULT_SET = path.join(__dirname, '..', 'tests', 'fixtures', 'accuracy', 'synthetic-identities.json');
const RANK = { weak: 1, medium: 2, strong: 3 };
const CONSENT = new Set(['synthetic', 'consented']);

function loadSet(file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  return validate(d, file);
}
function validate(d, name) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.profiles)) throw new Error((name || 'set') + ': expected { consent, profiles: [] }');
  if (!CONSENT.has(d.consent)) throw new Error((name || 'set') + ': "consent" must be "synthetic" or "consented" (real people only with their consent)');
  const ids = new Set();
  d.profiles.forEach((p, i) => {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.owner !== 'string' || !p.owner) throw new Error((name || 'set') + ': profile ' + i + ' needs an id and an owner');
    if (ids.has(p.id)) throw new Error((name || 'set') + ': duplicate profile id ' + p.id);
    ids.add(p.id);
  });
  return d;
}

/* Links Lattice draws for a set: fingerprint matches, then backlinks on top. */
function decide(profiles) {
  const ps = profiles.map((p) => ({ status: 'read', links: [], ...p }));
  const matches = FP.compare(ps, []);
  const bl = BL.analyze({ profiles: ps, hits: [], matches });
  const best = new Map();
  for (const m of bl.matches) {
    const k = [m.a, m.b].sort().join('|'), s = RANK[m.strength] || 0;
    if (s > (best.get(k)?.rank || 0)) best.set(k, { rank: s, strength: m.strength, signals: (m.signals || []).map((x) => x.type) });
  }
  return best;
}

function evaluate(set) {
  const profiles = set.profiles, best = decide(profiles);
  const pairs = [];
  for (let i = 0; i < profiles.length; i++) for (let j = i + 1; j < profiles.length; j++) {
    const a = profiles[i], b = profiles[j];
    if (a.site && a.site === b.site) continue; // same-site pairs are never compared
    const k = [a.id, b.id].sort().join('|'), m = best.get(k);
    pairs.push({ a: a.id, b: b.id, same: a.owner === b.owner, rank: m ? m.rank : 0, strength: m ? m.strength : null, signals: m ? m.signals : [] });
  }
  const thresholds = {};
  for (const t of Object.keys(RANK)) {
    let tp = 0, fp = 0, fn = 0, tn = 0; const wrong = [];
    for (const p of pairs) {
      const linked = p.rank >= RANK[t];
      if (linked && p.same) tp++; else if (linked) { fp++; wrong.push({ type: 'false positive', a: p.a, b: p.b, strength: p.strength, signals: p.signals }); }
      else if (p.same) { fn++; wrong.push({ type: 'missed', a: p.a, b: p.b, strength: p.strength, signals: p.signals }); } else tn++;
    }
    const precision = tp + fp ? tp / (tp + fp) : null, recall = tp + fn ? tp / (tp + fn) : null;
    const f1 = precision && recall ? (2 * precision * recall) / (precision + recall) : (precision === 0 || recall === 0 ? 0 : null);
    thresholds[t] = { tp, fp, fn, tn, precision: round(precision), recall: round(recall), f1: round(f1), wrong };
  }
  return { schema: 'lattice-accuracy/1', consent: set.consent, profiles: profiles.length, owners: new Set(profiles.map((p) => p.owner)).size, pairs: pairs.length, samePairs: pairs.filter((p) => p.same).length, thresholds };
}
function round(x) { return x == null ? null : Math.round(x * 1000) / 1000; }
const pct = (x) => (x == null ? 'n/a' : (x * 100).toFixed(1) + '%');

function report(name, r) {
  const out = [name + ': ' + r.profiles + ' profiles, ' + r.owners + ' owners, ' + r.pairs + ' cross-site pairs (' + r.samePairs + ' same owner)', '  threshold  precision  recall  F1      TP FP FN'];
  for (const [t, x] of Object.entries(r.thresholds)) out.push('  ' + t.padEnd(9) + '  ' + pct(x.precision).padEnd(9) + '  ' + pct(x.recall).padEnd(6) + '  ' + pct(x.f1).padEnd(6) + '  ' + x.tp + '  ' + x.fp + '  ' + x.fn);
  const med = r.thresholds.medium.wrong;
  if (med.length) { out.push('  At medium:'); med.forEach((w) => out.push('    ' + w.type + ': ' + w.a + ' / ' + w.b + (w.signals.length ? ' (' + w.signals.join(', ') + ')' : ''))); }
  return out.join('\n');
}

if (require.main === module) {
  const args = process.argv.slice(2), json = args.includes('--json'), files = args.filter((a) => a !== '--json');
  const results = {};
  for (const f of files.length ? files : [DEFAULT_SET]) results[path.basename(f)] = evaluate(loadSet(f));
  if (json) process.stdout.write(JSON.stringify(results, null, 2) + '\n');
  else for (const [n, r] of Object.entries(results)) console.log(report(n, r));
}

module.exports = { DEFAULT_SET, RANK, loadSet, validate, decide, evaluate, report };
