'use strict';
// Score explanations (shared/score-explain.js). Offline only: pure functions,
// plus browser modules loaded in node:vm. Synthetic identifiers only; no
// request leaves the process.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const SX = require('../shared/score-explain.js');
const SF = require('../shared/source-families.js');
const RU = require('../shared/username-rarity.js');
const R = require('../shared/correlation/relationships.js');
const BL = require('../server/profile-backlinks.cjs');
const NOW = Date.parse('2026-12-01T00:00:00Z');

// The browser username module, for mergeSites() rows.
function usernameIntel() {
  const box = { console, URL, __LatticeFrontend: { register: () => {} }, LatticeProviderAdapters: { profileSites: () => [], usernameApiNames: () => new Set() }, LatticeUsernameRarity: RU };
  box.window = box; vm.createContext(box);
  for (const f of ['frontend/catalog/username-catalog.js', 'frontend/modules/username.js']) vm.runInContext(read(f), box, { filename: f });
  return box.LatticeUsernameIntel;
}
const UI = usernameIntel();
function usernameRun(handle) {
  const wmn = [], mai = [], sher = [];
  wmn.push({ name: 'Alpha', status: 'candidate', profileUrl: 'https://alpha.example/' + handle, evidence: 'content_marker' });
  mai.push({ name: 'Alpha', status: 'candidate', profileUrl: 'https://alpha.example/' + handle });
  mai.push({ name: 'Beta', status: 'candidate', profileUrl: 'https://beta.example/' + handle });
  sher.push({ name: 'Beta', status: 'not_found' });
  sher.push({ name: 'Gamma', status: 'candidate', profileUrl: 'https://gamma.example/' + handle });
  wmn.push({ name: 'Delta', status: 'inconclusive', reason: 'catch_all' });
  wmn.push({ name: 'Epsilon', status: 'blocked' });
  for (let i = 0; i < 12; i++) sher.push({ name: 'Quiet' + i, status: 'not_found' });
  return {
    source: 'username', query: handle,
    data: { local: {}, sources: [
      { name: 'GitHub', status: 'ok', data: { url: 'https://github.com/' + handle } },
      { name: 'WhatsMyName content checks', status: 'ok', data: { results: wmn } },
      { name: 'Maigret catalog checks', status: 'ok', data: { results: mai } },
      { name: 'Sherlock catalog checks', status: 'ok', data: { results: sher } },
    ] },
  };
}
const FAMILY_SETS = [[], ['GitHub'], ['GitHub', 'GitHub'], ['WhatsMyName content checks', 'Maigret catalog checks'], ['GitHub', 'Have I Been Pwned', 'DNS'], [{ name: 'GitHub' }, { name: 'your input', family: 'analyst-input' }, 'XposedOrNot', 'LeakCheck']];
function rels() {
  const mk = (o) => R.create(Object.assign({ evidence: [{ summary: 'synthetic' }], observedAt: '2026-11-20T00:00:00Z' }, o));
  const a = mk({ source: 'alias:mike123', target: 'url:https://github.com/mike123', type: 'profile on', kind: 'observed', provider: 'GitHub' });
  const b = R.merge(a, mk({ source: 'alias:mike123', target: 'url:https://github.com/mike123', type: 'profile on', kind: 'observed', provider: 'Have I Been Pwned' }));
  const c = R.merge(b, mk({ source: 'alias:mike123', target: 'url:https://github.com/mike123', type: 'profile on', kind: 'observed', provider: 'DNS' }));
  const id = R.merge(mk({ source: 'alias:xq7vortal', target: 'email:xq7vortal@example.org', type: 'possible same person', kind: 'observed', provider: 'GitHub' }), mk({ source: 'alias:xq7vortal', target: 'email:xq7vortal@example.org', type: 'possible same person', kind: 'observed', provider: 'Gravatar', evidence: [{ summary: 'second' }] }));
  const old = mk({ source: 'domain:example.org', target: 'ip:192.0.2.1', type: 'resolves to', kind: 'observed', provider: 'DNS', evidence: [], observedAt: '2024-01-01T00:00:00Z' });
  const disputed = R.dispute(c, { by: 'analyst', note: 'n' });
  const confirmed = R.confirm(id, { by: 'analyst' });
  return [a, b, c, id, old, disputed, confirmed];
}
function fpMatches() {
  const prof = (id, site, url, links) => ({ id, kind: 'account', site, url, status: 'read', displayName: null, links, avatar: null });
  const profiles = [prof('p0', 'GitHub', 'https://github.com/jane', ['https://x.com/jane', 'https://jane.example/']), prof('p1', 'X / Twitter', 'https://twitter.com/jane', ['https://www.github.com/Jane/', 'https://jane.example']), prof('p2', 'GitLab', 'https://gitlab.com/jdoe', [])];
  const r = BL.analyze({ profiles, hits: profiles.map((p) => ({ site: p.site, url: p.url })) });
  const synth = [
    { a: 'p0', b: 'p2', urlA: 'https://github.com/jane', urlB: 'https://gitlab.com/jdoe', signals: [{ type: 'display_name', label: 'similar display name', strength: 'weak', detail: 'Jane / Jane D' }] },
    { a: 'p1', b: 'p2', signals: [{ type: 'avatar', label: 'same avatar', strength: 'medium', distance: 5 }, { type: 'shared_link', label: 'shared link', strength: 'medium', links: ['https://jane.example/'] }] },
    { a: 'p0', b: 'p1', signals: [{ type: 'avatar', label: 'same avatar', strength: 'strong', distance: 2 }] },
  ].map((m) => Object.assign(m, { strength: BL.strengthOf(m.signals) }));
  return { profiles, matches: (r.matches || []).concat(synth) };
}
function riskScores() {
  // Shaped exactly as frontend/insights/risk-model.js scoreRaw() returns them.
  const hit = (id, points) => ({ id, title: 'Rule ' + id, points, source: 'Synthetic source', observation: 'Observed <b>' + id + '</b>' });
  const scored = (hits, extra) => ({ scored: true, score: Math.min(100, hits.reduce((s, h) => s + h.points, 0)), level: 'Moderate', hits, drivers: hits.map((h) => ({ label: h.title, matchedRule: true, points: h.points, source: h.source, observation: h.observation, ruleId: h.id })).concat(extra || []), reason: 'Configurable matched signals only.' });
  const unavailable = { label: 'Unavailable checks (not scored)', points: 0, source: 'Coverage', observation: 'Unavailable checks remain unknown and do not lower or raise the score.' };
  return [
    scored([hit('email-hibp', 24)]),
    scored([hit('a', 40), hit('b', 50), hit('c', 30)], [unavailable]),
    { scored: false, score: null, level: 'Not scored — insufficient data', drivers: [], hits: [], reason: 'No completed or meaningful local check supports a review-priority score.' },
  ];
}
function deepFindings() {
  return [
    { id: 'f1', kind: 'email', value: 'jane@example.org', confidence: 'seed', round: 1, via: [{ module: 'input', source: 'pasted input' }] },
    { id: 'f2', kind: 'ip', value: '192.0.2.7', confidence: 'reported', round: 2, via: [{ source: 'DNS', module: 'ip', exactMatch: true }] },
    { id: 'f3', kind: 'handle', value: 'jdoe', confidence: 'candidate', round: 3, via: [{ source: 'WhatsMyName content checks', status: 'rate_limited' }] },
  ];
}
function allExplanations() {
  const out = [];
  const sum = UI.mergeSites({ query: 'mike123', sources: usernameRun('mike123').data.sources, local: {} }, { allRows: true });
  const rar = RU.score('mike123', { scan: sum.rarity.scan });
  FAMILY_SETS.forEach((s) => { out.push([SF.score(s), SX.fromIndependence(SF.score(s))]); const w = RU.weigh(SF.score(s), rar); out.push([w, SX.fromIndependence(w)]); });
  ['john', 'condusing', 'xq7vortal', 'mike123'].forEach((h) => { const r = RU.score(h); out.push([r, SX.fromRarity(r)]); });
  out.push([rar, SX.fromRarity(rar)]);
  sum.sites.filter((x) => x.status !== 'not_found').forEach((x) => out.push([x, SX.fromAccountRow(x, { rarity: rar })]));
  fpMatches().matches.forEach((m) => out.push([m, SX.fromFingerprintMatch(m)]));
  rels().forEach((r) => { const c = R.confidence(r, NOW); out.push([c, SX.fromRelationship(c, r)]); });
  riskScores().forEach((s) => out.push([s, SX.fromRisk(s, { tiers: { moderate: 25, elevated: 50, high: 75 }, profile: 'Balanced' })]));
  deepFindings().forEach((f) => out.push([f, SX.fromDeepFinding(f)]));
  return out;
}

test('every scorer returns a well-formed explanation', () => {
  const all = allExplanations();
  assert.ok(all.length >= 35, 'covers every scorer: ' + all.length);
  const kinds = new Set();
  for (const [, ex] of all) {
    assert.ok(SX.valid(ex), JSON.stringify(ex));
    assert.equal(ex.schema, 'lattice-score-explain/1');
    assert.equal(ex.descriptive, true);
    assert.ok(['sum', 'count', 'steps', 'label'].includes(ex.basis));
    assert.ok(ex.raised.length + ex.lowered.length + ex.unknown.length + ex.notes.length > 0, 'says something: ' + ex.title);
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(ex)));
    kinds.add(ex.kind);
  }
  assert.deepEqual([...kinds].sort(), ['account', 'case-link', 'deep-finding', 'fingerprint', 'independence', 'rarity', 'risk']);
  for (const f of ['fromIndependence', 'fromRarity', 'fromAccountRow', 'fromFingerprintMatch', 'fromRelationship', 'fromRisk', 'fromDeepFinding']) assert.equal(SX[f](null), null, f + '(null)');
  assert.equal(SX.html(null), '');
  assert.equal(SX.html({ title: 'x' }), '', 'malformed input renders nothing');
});

test('explanation totals agree with the displayed score', () => {
  for (const [src, ex] of allExplanations()) {
    assert.ok(SX.consistent(ex), ex.kind + ' ' + ex.title + ': total ' + SX.total(ex) + ' vs score ' + ex.score);
    if (ex.kind === 'independence') { assert.equal(ex.score, src.count); assert.equal(SX.total(ex), src.count); assert.match(ex.scoreText, new RegExp('^' + src.label)); }
    if (ex.kind === 'case-link') { assert.equal(ex.score, src.score); assert.equal(SX.total(ex), src.score); assert.match(ex.scoreText, new RegExp('^' + src.label)); }
    if (ex.kind === 'risk') { assert.equal(ex.score, src.scored ? src.score : null); if (src.scored) assert.equal(SX.total(ex), src.score); }
    if (ex.kind === 'account' && src.status === 'found') assert.equal(['low', 'medium', 'high'][ex.score], src.confidence);
    if (ex.kind === 'fingerprint') assert.equal(['', 'weak', 'medium', 'strong'][ex.score], src.strength);
    if (ex.kind === 'rarity') assert.equal(ex.score, src.score);
  }
  // A capped risk score explains the cap as a lowering entry.
  const capped = SX.fromRisk(riskScores()[1]);
  assert.equal(capped.score, 100);
  assert.ok(capped.lowered.some((e) => /Capped at 100 \(raw total 120\)/.test(e.text) && e.delta === -20));
  // The identity cap and staleness show as lowering factors with their deltas.
  const conf = rels().map((r) => R.confidence(r, NOW));
  const old = SX.fromRelationship(conf[4]);
  assert.ok(old.lowered.some((e) => /Last observed/.test(e.text) && e.delta === -0.1));
  assert.ok(old.lowered.some((e) => /No supporting evidence/.test(e.text)));
});

test('scores are unchanged: snapshot of every scorer on fixtures, and inputs are not mutated', () => {
  // Values recorded from the scorers before explanations existed (commit 15fa6df).
  const snap = {
    families: FAMILY_SETS.map((s) => SF.score(s).count),
    rarity: ['john', 'condusing', 'xq7vortal', 'mike123'].map((h) => [RU.score(h).id, RU.score(h).score]),
    accounts: UI.mergeSites({ query: 'mike123', sources: usernameRun('mike123').data.sources, local: {} }, { allRows: true }).sites.map((x) => x.site + ':' + x.status + ':' + (x.confidence || '-')),
    links: rels().map((r) => R.confidence(r, NOW).score),
    fingerprints: fpMatches().matches.map((m) => m.strength),
  };
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), {
    families: [0, 1, 1, 1, 3, 2],
    rarity: [['common', 0.12], ['distinctive', 0.53], ['very-distinctive', 0.83], ['common', 0.22]],
    accounts: ['Alpha:found:high', 'GitHub:found:high', 'Beta:found:low', 'Gamma:found:low', 'Delta:unknown:-', 'Epsilon:unknown:-'].concat(['0', '1', '10', '11', '2', '3', '4', '5', '6', '7', '8', '9'].map((i) => 'Quiet' + i + ':not_found:-')),
    links: [0.7, 0.73, 0.76, 0.45, 0.5, 0.05, 1],
    fingerprints: ['strong', 'weak', 'strong', 'strong'],
  });
  // Explaining never mutates the scorer's output.
  for (const [src] of allExplanations()) {
    const before = JSON.stringify(src);
    if (src && src.families) SX.fromIndependence(src);
    else if (src && src.factors) SX.fromRelationship(src);
    else if (src && src.signals) SX.fromFingerprintMatch(src);
    else if (src && src.hits) SX.fromRisk(src);
    else if (src && src.sources) SX.fromAccountRow(src);
    else if (src && src.via) SX.fromDeepFinding(src);
    else if (src && src.reason) SX.fromRarity(src);
    assert.equal(JSON.stringify(src), before);
  }
  // No candidate is promoted: account rows, deep findings and links keep their status.
  const sum = UI.mergeSites({ query: 'mike123', sources: usernameRun('mike123').data.sources, local: {} });
  const links = UI.buildGraphLinks('mike123', sum);
  assert.ok(links.filter((l) => l.to.props.site !== 'GitHub' && l.to.props.site !== 'Alpha').every((l) => l.kind === 'candidate'));
});

test('unknown is never listed as lowering a score', () => {
  const UNK = /\b(unknown|unavailable|blocked|rate.limited|not run|not checked|catch-all|inconclusive)\b/i;
  for (const [, ex] of allExplanations()) {
    for (const e of ex.lowered) assert.doesNotMatch(e.text, UNK, ex.kind + ' lowered: ' + e.text);
  }
  const sum = UI.mergeSites({ query: 'mike123', sources: usernameRun('mike123').data.sources, local: {} });
  const delta = SX.fromAccountRow(sum.sites.find((x) => x.site === 'Delta'));
  assert.equal(delta.score, null);
  assert.match(delta.unknown[0].text, /Catch-all site.*random control username.*set to unknown/);
  assert.equal(delta.lowered.length, 0);
  const eps = SX.fromAccountRow(sum.sites.find((x) => x.site === 'Epsilon'));
  assert.match(eps.unknown[0].text, /blocked, unavailable or inconclusive \(unknown, not negative\)/);
  const risk = SX.fromRisk(riskScores()[1]);
  assert.ok(risk.unknown.some((u) => /Unavailable checks/.test(u.text)));
  assert.equal(risk.lowered.filter((e) => /Unavailable/.test(e.text)).length, 0);
  const deep = SX.fromDeepFinding(deepFindings()[2]);
  assert.ok(deep.unknown.some((u) => /rate limited/.test(u.text)));
  // make() moves an entry flagged unknown out of lowered.
  const m = SX.make({ title: 'T', score: 1, lowered: [{ text: 'Source X unavailable', unknown: true }, { text: 'Common handle', delta: null }] });
  assert.deepEqual(m.lowered.map((e) => e.text), ['Common handle']);
  assert.deepEqual(m.unknown.map((e) => e.text), ['Source X unavailable']);
  // Weighted handle and single family read as lowering; repeats are notes.
  const w = SX.fromIndependence(RU.weigh(SF.score(['GitHub']), RU.score('john')));
  assert.ok(w.lowered.some((e) => /Common handle \u00d70\.35/.test(e.text)));
  assert.ok(w.lowered.some((e) => /Single source family/.test(e.text)));
});

test('escaping: hostile values render as text, links only for safe http(s) URLs', () => {
  const evil = '<img src=x onerror=alert(1)>"\'&';
  const sc = SF.score([{ name: evil }]);
  const ex = SX.fromIndependence(sc, { title: evil, url: 'javascript:alert(1)' });
  const h = SX.html(ex);
  assert.doesNotMatch(h, /<img|onerror=alert\(1\)>|javascript:/i);
  assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;&quot;&#39;&amp;/);
  assert.match(h, /^<details class="lt-why" data-why-kind="independence" data-why-score="1"><summary class="lt-why-btn" aria-label="Why /);
  const row = SX.fromAccountRow({ site: evil, url: 'https://user:pw@evil.example/', status: 'found', confidence: 'low', bestEvidence: 'status_only', sources: [{ source: evil, status: 'found', evidence: 'status_only' }] });
  assert.doesNotMatch(SX.html(row), /<img|href="https:\/\/user/);
  const ok = SX.fromAccountRow({ site: 'Alpha', url: 'https://alpha.example/a"b', status: 'found', confidence: 'low', bestEvidence: 'status_only', sources: [{ source: 'Maigret', status: 'found', evidence: 'status_only' }] });
  assert.match(SX.html(ok), /<a href="https:\/\/alpha\.example\/a%22b" target="_blank" rel="noopener noreferrer">/);
  const md = SX.markdown(SX.fromRisk(riskScores()[0]));
  assert.match(md, /Observed \\<b\\>email-hibp\\<\/b\\>/, 'Markdown escapes HTML');
  assert.doesNotMatch(SX.htmlBlock(SX.fromRisk(riskScores()[0])), /<b>email-hibp/);
  // Sizes are bounded.
  const big = SX.make({ title: 'x'.repeat(500), raised: Array.from({ length: 100 }, (_, i) => ({ text: 'r' + i, delta: 1 })) });
  assert.ok(big.title.length <= 120 && big.raised.length <= 40);
});

test('exports include explanations (JSON, Markdown, HTML, dossier)', () => {
  const run = usernameRun('mike123');
  run.data.local.profileFingerprints = fpMatches();
  run.data.local.investigation = { findings: deepFindings() };
  const risk = riskScores()[0];
  const list = SX.forRun(run, { sourceFamilies: SF, usernameRarity: RU, usernameIntel: UI, risk });
  const kinds = new Set(list.map((x) => x.kind));
  for (const k of ['risk', 'rarity', 'account', 'fingerprint', 'deep-finding', 'independence']) assert.ok(kinds.has(k), 'export has ' + k);
  assert.ok(list.every(SX.valid));
  assert.ok(list.some((x) => x.kind === 'account' && /Catch-all/.test(JSON.stringify(x.unknown))), 'catch-all site explained');
  // JSON export: a copy with scoreExplanations; the result itself is unchanged.
  const before = JSON.stringify(run);
  const j = JSON.parse(JSON.stringify(SX.withExplanations(run, list)));
  assert.equal(JSON.stringify(run), before);
  assert.equal(j.scoreExplanations.schema, 'lattice-score-explain/1');
  assert.equal(j.scoreExplanations.items.length, list.length);
  assert.deepEqual(j.data, JSON.parse(before).data);
  // Markdown and HTML sections.
  const md = SX.markdownSection(list);
  assert.match(md, /^## Why these scores/);
  assert.match(md, /\*\*Review priority\*\*: 24 \/ 100/);
  assert.match(md, /- Unknown \(not counted against it\): .*Catch-all/);
  assert.equal(SX.markdownSection([]), '');
  const hs = SX.htmlSection(list);
  assert.match(hs, /^<h2>Why these scores<\/h2>/);
  assert.match(hs, /class="lt-why-block" data-why-kind="fingerprint"/);
  // The browser exports call these helpers.
  assert.match(read('frontend/workbench/exports-and-ai.js'), /SX\.markdownSection\(SX\.forRunWithGlobals\(r\)\)/);
  assert.match(read('frontend/workbench/exports-and-ai.js'), /SX\.withExplanations\(r\)/);
  assert.match(read('frontend/features/html-report.js'), /SX\.htmlSection\(SX\.forRunWithGlobals\(r\)\)/);
  assert.equal((read('frontend/workbench/result-renderer.js').match(/JSON\.stringify\(__lattice_env\.exportWithWhy\(r\), null, 2\)/g) || []).length, 2);
  // Dossier: each relationship carries its explanation in JSON and HTML.
  const D = require('../frontend/investigations/dossier.js'), M = require('../frontend/investigations/model.js');
  const src = fs.readFileSync(path.join(root, 'frontend/investigations/dossier.js'), 'utf8');
  assert.match(src, /explanation: SX \? SX\.fromRelationship\(x\.c, r, \{ conflicts: lc \}\) : null/);
  assert.equal(typeof D.build, 'function'); assert.ok(M);
});

test('frontend wiring: shared asset registered, one renderer used by every view, guide section', () => {
  const assets = require('../server/frontend-assets.cjs'), html = read('lattice.html');
  assert.equal(assets['/shared/score-explain.js'], 'shared/score-explain.js');
  assert.ok(html.indexOf('<script src="shared/score-explain.js"></script>') > html.indexOf('<script src="shared/username-rarity.js"></script>'));
  assert.ok(html.indexOf('<script src="shared/score-explain.js"></script>') < html.indexOf('<script src="frontend/investigations/dossier.js"></script>'));
  const uses = {
    'frontend/modules/username.js': /SX\.fromAccountRow\(x, \{ rarity: rar \}\)[\s\S]*SX\.fromAccountRow\(x\)/,
    'frontend/modules/profile-fingerprints.js': /SX\.fromFingerprintMatch\(m,/,
    'frontend/insights/insight-ui.js': /SX\.fromIndependence\(sc,/,
    'frontend/insights/risk-view.js': /LatticeScoreExplain\.fromRisk\(score,/,
    'frontend/investigations/workspace.js': /SX\.fromRelationship\(c, r, \{ conflicts: lc \}\)/,
    'frontend/graph/entity-graph.js': /SX\.fromIndependence\(li2,/,
    'frontend/workbench/deep-graph.js': /fromDeepFinding\(f\)[\s\S]*/,
  };
  for (const [f, re] of Object.entries(uses)) assert.match(read(f), re, f);
  const deep = read('frontend/workbench/deep-graph.js');
  assert.equal((deep.match(/fromIndependence\(/g) || []).length, 3, 'edge, attribute and node strength');
  assert.match(deep, /fromRarity\(rar\)/);
  // No view builds its own Why markup: the class comes from the shared renderer only.
  for (const f of Object.keys(uses)) assert.doesNotMatch(read(f), /lt-why-pop|"lt-why"|'lt-why'/, f);
  // Guide section.
  assert.match(html, /<h3 id="g-why">Why\? breakdowns<\/h3>/);
  assert.match(html, /Unknown is never listed as lowering a score/);
  assert.match(html, /scoreExplanations/);
  // Styles: light and dark tokens only, 390px rule present.
  const css = read('frontend/styles/results.css');
  assert.match(css, /\.lt-why > summary \{[^}]*min-height: 24px/);
  assert.match(css, /@media \(max-width: 480px\) \{\s*\.lt-why-pop, \.lt-why-block \{ max-width: 100%; \}/);
  assert.doesNotMatch(css.slice(css.indexOf('/* Score explanations')), /#[0-9a-f]{3,6}\b/i, 'theme tokens, no literal colors');
});

test('review: redacted JSON export carries explanations and redacts their text too', () => {
  let saved = null, factory = null;
  const box = { console, URL, JSON, LatticeScoreExplain: SX, __LatticeFrontend: { register: (n, f) => { if (n === 'advanced') factory = f; } } };
  box.window = box; vm.createContext(box);
  vm.runInContext(read('frontend/features/evidence-exports.js'), box, { filename: 'evidence-exports.js' });
  const env = {}; factory(env);
  env.saveEvidenceFile = (name, text) => { saved = { name, text }; };
  env.toast = () => { throw new Error('export failed'); };
  // A finding whose value carries coordinates: they show up in an explanation title.
  const r = usernameRun('mike123');
  r.data.local.investigation = { findings: [{ value: 'spot 38.8977, -77.0365', confidence: 'candidate', round: 2, via: [{ source: 'GitHub' }] }] };
  // The page's scorers, as the browser has them on window.
  Object.assign(globalThis, { LatticeUsernameRarity: RU, LatticeUsernameIntel: UI, LatticeSourceFamilies: SF });
  try { env.exportRedacted(r); } finally { delete globalThis.LatticeUsernameRarity; delete globalThis.LatticeUsernameIntel; delete globalThis.LatticeSourceFamilies; }
  assert.ok(saved, 'export written');
  const out = JSON.parse(saved.text);
  assert.equal(out.schema, 'lattice-redacted-export/1');
  assert.equal(out.result.scoreExplanations.schema, SX.SCHEMA);
  const kinds = out.result.scoreExplanations.items.map((x) => x.kind);
  assert.ok(kinds.includes('account') && kinds.includes('rarity') && kinds.includes('deep-finding'), kinds.join());
  assert.doesNotMatch(saved.text, /38\.8977/, 'coordinates in explanation text are redacted');
  assert.match(saved.text, /\[coordinates redacted\]/);
  // The original result is untouched and keeps its old shape.
  assert.equal(r.scoreExplanations, undefined);
});

test('review: element() builds the breakdown only when first opened (long lists stay light)', () => {
  // Minimal DOM: template parsing is recorded, not executed.
  const listeners = {};
  function node(html) { return { html, open: false, children: [], appendChild(c) { this.children.push(c); }, addEventListener(t, f) { listeners[t] = f; } }; }
  const doc = { createElement: () => { const t = { content: {} }; Object.defineProperty(t, 'innerHTML', { set(h) { t.content.firstElementChild = h ? node(h) : null; } }); return t; } };
  const ex = SX.fromRarity(RU.score('mike123'));
  const det = SX.element(ex, null, doc);
  assert.match(det.html, /^<details class="lt-why" data-why-kind="rarity"[^>]*><summary class="lt-why-btn" aria-label="Why Handle rarity: [^"]+"[^>]*>Why\?<\/summary><\/details>$/);
  assert.doesNotMatch(det.html, /lt-why-pop/, 'closed: no breakdown built yet');
  assert.equal(det.children.length, 0);
  listeners.toggle(); // toggle while closed does nothing
  assert.equal(det.children.length, 0);
  det.open = true; listeners.toggle();
  assert.equal(det.children.length, 1);
  assert.equal(det.children[0].html, SX.html(ex).replace(/^<details[^>]*><summary[^>]*>[^<]*<\/summary>/, '').replace(/<\/details>$/, ''), 'same breakdown as the eager renderer');
  det.open = false; listeners.toggle(); det.open = true; listeners.toggle();
  assert.equal(det.children.length, 1, 'built once');
  assert.equal(SX.element({ bogus: true }, null, doc), null);
  // Weighted count stated even when the scorer left weighted out.
  const w = SX.fromIndependence({ count: 2, label: '2 independent families', families: [{ label: 'A', sources: ['a'] }, { label: 'B', sources: ['b'] }], excluded: [], usernameRarity: { weight: 0.35, label: 'Common handle' } });
  assert.doesNotMatch(w.scoreText + JSON.stringify(w.lowered), /undefined/);
  assert.match(w.scoreText, /weighs 0\.7$/);
});
