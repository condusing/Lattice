'use strict';
// Contradiction flags (shared/contradictions.js). Offline only: pure
// functions plus the server profile extractor; synthetic identities only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const CX = require('../shared/contradictions.js');
const SX = require('../shared/score-explain.js');
const R = require('../shared/correlation/relationships.js');
const FP = require('../server/profile-fingerprint.cjs');

const prof = (id, site, displayName, declared, extra) => ({ id, site, url: 'https://' + site.toLowerCase() + '.example/condusing-test', kind: 'site', status: 'read', displayName, declared, ...(extra || {}) });
function runWith(profiles, matches, extraLocal) {
  return { source: 'username', query: 'condusing-test', data: { local: { profileFingerprints: { profiles, matches: matches || [] }, ...(extraLocal || {}) } } };
}

test('display names: formatting, initials, short forms and nicknames are compatible; different people conflict', () => {
  const ok = [['Jon Smith', 'Jonathan Smith'], ['J. Smith', 'John Smith'], ['john smith', 'JOHN  SMITH'], ['Jos\u00e9 N\u00fa\u00f1ez', 'jose nunez'], ['Bob Martin', 'Robert Martin'],
    ['Alice', 'Alice Wu'], ['Dr. Mary-Jane O\u2019Brien', 'mary jane obrien'], ['Wu, Alice', 'Alice Wu'], ['Alex Kim', 'Alexander Kim'], ['\uff2a\uff4f\uff4e Smith', 'Jon Smith']];
  for (const [a, b] of ok) assert.equal(CX.compareNames(a, b).result, 'compatible', a + ' / ' + b);
  const major = CX.compareNames('Alice Wu', 'Bob Martin');
  assert.equal(major.result, 'conflict'); assert.equal(major.severity, 'major');
  assert.deepEqual([CX.compareNames('Alice Wu', 'Grace Wu').severity, CX.compareNames('Alice Wu', 'Bob').severity], ['minor', 'minor']);
  // Too little to tell, or not comparable: never a conflict.
  for (const [a, b] of [['Alice', 'Bob'], ['mike123', 'Alice Wu'], ['\u0418\u0432\u0430\u043d \u041f\u0435\u0442\u0440\u043e\u0432', 'Ivan Petrov'], ['', 'Alice Wu'], [null, 'Alice Wu'], ['  ', ' '], ['Mr.', 'Alice Wu']])
    assert.equal(CX.compareNames(a, b).result, 'unknown', String(a) + ' / ' + b);
});

test('locations: country-level comparison of self-reported text, no geolocation', () => {
  assert.equal(CX.compareLocations('Berlin, Germany', 'DE').result, 'compatible');
  assert.equal(CX.compareLocations('Berlin', 'Deutschland').result, 'compatible');
  assert.equal(CX.compareLocations('\ud83c\udde9\ud83c\uddea', 'M\u00fcnchen, Germany').result, 'compatible');
  const c = CX.compareLocations('Berlin, Germany', 'Tokyo');
  assert.equal(c.result, 'conflict'); assert.equal(c.severity, 'minor');
  assert.equal(CX.compareLocations('Berlin / Tokyo', 'Tokyo, Japan').result, 'compatible', 'two places listed: any shared country agrees');
  assert.equal(CX.compareLocations('London, Canada', 'Toronto').result, 'compatible', 'a named country wins over a city name');
  // Unreadable, not a place, or a bare region abbreviation after an unknown town: unknown.
  for (const [a, b] of [['Earth', 'Tokyo'], ['Remote', 'Berlin'], ['the internet', 'Japan'], ['Springfield, CA', 'Canada'], ['Somewhere nice', 'Tokyo'], ['', 'Tokyo'], [undefined, 'Tokyo']])
    assert.equal(CX.compareLocations(a, b).result, 'unknown', String(a) + ' / ' + b);
  assert.deepEqual(CX.parseLocation('Berlin, Germany').countries, ['DE']);
  assert.equal(CX.parseLocation('Earth'), null);
});

test('languages, pronouns and gender only when stated; missing values never conflict', () => {
  assert.equal(CX.compareLanguages(['English', 'de'], 'en-US').result, 'compatible');
  assert.equal(CX.compareLanguages('Japanese', ['fr']).result, 'conflict');
  assert.equal(CX.compareLanguages('Klingon', 'fr').result, 'unknown');
  assert.equal(CX.comparePronouns('he/him', 'she/her').result, 'conflict');
  assert.equal(CX.comparePronouns('she/they', 'they/them').result, 'compatible');
  assert.equal(CX.comparePronouns('any pronouns', 'he/him').result, 'compatible');
  assert.equal(CX.comparePronouns('ask me', 'he/him').result, 'unknown');
  assert.equal(CX.compareGender('Male', 'https://schema.org/Female').result, 'conflict');
  assert.equal(CX.compareGender('non-binary', 'male').result, 'unknown');
  // Pairs and summaries with values missing on one side: nothing.
  assert.deepEqual(CX.comparePair({ id: 'a', source: 'A', attrs: { name: 'Alice Wu', location: 'Berlin' } }, { id: 'b', source: 'B', attrs: { location: null, name: '' } }), []);
  assert.deepEqual(CX.summarize([{ id: 'a', source: 'A', attrs: { name: 'Alice Wu' } }, { id: 'b', source: 'B', attrs: {} }, { id: 'c', source: 'C', attrs: { location: 'Earth' } }, null, 'x']), []);
  // A display name that repeats the handle is not compared; unread profiles are skipped.
  const run = CX.forRun(runWith([prof('p1', 'GitHub', 'Alice Wu'), prof('p2', 'GitLab', 'Bob Martin', null, { nameIsHandle: true }), { id: 'p3', site: 'x.example', status: 'unknown', reason: 'timeout', displayName: 'Carol Diaz' }]));
  assert.equal(run.items.length, 0);
});

test('summary groups agreeing values and keeps the disagreeing ones side by side', () => {
  const profiles = [
    prof('p1', 'GitHub', 'Alice Wu', { location: 'Berlin, Germany' }),
    prof('p2', 'GitLab', 'A. Wu', { location: 'DE' }),
    prof('p3', 'Codeberg', 'Bob Martin', { location: 'Tokyo' }),
    { id: 'g1', kind: 'email', email: 'person@example.org', status: 'read', displayName: 'Alice', declared: { pronouns: 'she/her' } },
  ];
  const matches = [{ a: 'p1', b: 'p3', signals: [{ type: 'avatar', label: 'same avatar', strength: 'strong', distance: 2 }], strength: 'strong' }];
  const r = runWith(profiles, matches);
  const run = CX.forRun(r);
  assert.equal(run.schema, 'lattice-conflicts/1');
  assert.equal(run.compared, 4);
  const name = run.items.find((c) => c.attribute === 'display name'), loc = run.items.find((c) => c.attribute === 'location');
  assert.ok(name && loc);
  assert.equal(name.severity, 'major');
  for (const c of run.items) {
    assert.deepEqual(Object.keys(c).slice(0, 5), ['attribute', 'values', 'severity', 'note', 'refs']);
    assert.ok(['minor', 'major'].includes(c.severity));
    for (const v of c.values) { assert.equal(typeof v.value, 'string'); assert.equal(typeof v.source, 'string'); assert.ok('family' in v); }
  }
  // Never merged: each source keeps its own value; groups are the columns.
  const groups = CX.groupsOf(name).map((g) => g.map((v) => v.value));
  assert.deepEqual(groups, [['Alice Wu', 'A. Wu', 'Alice'], ['Bob Martin']]);
  assert.equal(name.values.find((v) => v.value === 'Alice Wu').family, 'GitHub (site data)');
  assert.deepEqual(CX.groupsOf(loc).map((g) => g.map((v) => v.value)), [['Berlin, Germany', 'DE'], ['Tokyo']]);
  // Per-link conflicts for the scored match, and refs for row badges.
  const mc = CX.forMatch(run, matches[0]);
  assert.deepEqual(mc.map((c) => c.attribute).sort(), ['display name', 'location']);
  assert.equal(CX.forRef(run, 'profile:p3').length, 2);
  assert.equal(CX.forRef(run, 'profile:g1').length, 1);
  // Inputs untouched, cached per result.
  assert.equal(profiles[0].displayName, 'Alice Wu');
  assert.equal(CX.forRun(r), run);
});

test('Deep Dive: only profile names and free-text locations of handle/email/name findings', () => {
  const inv = {
    findings: [{ id: 'n1', kind: 'handle', value: 'condusing-test' }, { id: 'n2', kind: 'email', value: 'person@example.org' }, { id: 'n3', kind: 'ip', value: '192.0.2.10' }, { id: 'n4', kind: 'domain', value: 'example.org' }],
    attributes: [
      { label: 'display name', value: 'Alice Wu', seedId: 'n1', seedValue: 'condusing-test', source: 'GitHub' },
      { label: 'display name', value: 'Bob Martin', seedId: 'n2', seedValue: 'person@example.org', source: 'Gravatar' },
      { label: 'location', value: 'Berlin, Germany', seedId: 'n1', seedValue: 'condusing-test', source: 'GitHub' },
      { label: 'country (reported)', value: 'Japan', seedId: 'n3', seedValue: '192.0.2.10', source: 'IP geolocation' },
      { label: 'location', value: 'Tokyo', seedId: 'n3', seedValue: '192.0.2.10', source: 'IP provider' },
      { label: 'display name', value: 'Registrant Example Org', seedId: 'n4', seedValue: 'example.org', source: 'RDAP' },
    ],
  };
  const run = CX.forRun({ source: 'deep', query: 'x', data: { local: { investigation: inv } } });
  assert.deepEqual(run.items.map((c) => c.attribute), ['display name']);
  assert.deepEqual(run.items[0].refs, ['attr:0', 'attr:1']);
});

test('side-by-side rendering is escaped and never merges values', () => {
  const evil = '<img src=x onerror=alert(x)>"\'&';
  const list = CX.comparePair({ id: 'a', source: 'Site <b>A</b>', family: 'F&F', attrs: { name: evil + ' Wu' } }, { id: 'b', source: 'B', attrs: { name: 'Bob Martin' } });
  assert.equal(list.length, 1);
  const html = CX.badgeHtml(list) + CX.sectionHtml({ compared: 2, items: list }) + CX.htmlSection(list);
  assert.ok(!/<img|<b>A/.test(html), 'no raw markup from values or sources');
  assert.match(html, /&lt;img src=x onerror=alert\(x\)&gt;&quot;&#39;&amp;/);
  assert.match(html, /<summary class="lt-conflict-badge"[^>]*aria-label="Conflict: display name/);
  assert.equal((CX.cardHtml(list[0]).match(/class="lt-conflict-col"/g) || []).length, 2, 'one column per side');
  assert.match(CX.cardHtml(list[0]), /lt-conflict-vs/);
  const md = CX.markdownSection(list);
  assert.match(md, /^## Conflicts/);
  assert.ok(md.includes('\\<img') && !/(^|[^\\])<img/.test(md), 'markup escaped in Markdown');
  assert.equal(CX.badgeHtml([]), '');
  assert.equal(CX.sectionHtml({ compared: 1, items: [] }), '', 'nothing compared: no section');
  assert.match(CX.sectionHtml({ compared: 3, items: [] }), /No conflicting self-reported values/);
});

test('Why? integration: conflicts on the scored link are cautions with no points', () => {
  const profiles = [prof('p1', 'GitHub', 'Alice Wu', { location: 'Berlin' }), prof('p3', 'Codeberg', 'Bob Martin', { location: 'Tokyo' })];
  const m = { a: 'p1', b: 'p3', signals: [{ type: 'avatar', label: 'same avatar', strength: 'strong', distance: 2 }], strength: 'strong' };
  const r = runWith(profiles, [m]);
  const plain = SX.fromFingerprintMatch(m), withC = SX.fromFingerprintMatch(m, { conflicts: CX.forMatch(CX.forRun(r), m) });
  assert.equal(withC.score, plain.score); assert.equal(withC.scoreText, plain.scoreText);
  assert.ok(SX.valid(withC) && SX.consistent(withC));
  const cautions = withC.lowered.filter((e) => /^Conflict \(caution, not scored\)/.test(e.text));
  assert.equal(cautions.length, 2);
  assert.ok(cautions.every((e) => e.delta === null));
  assert.ok(cautions.some((e) => e.text.includes('\u201cAlice Wu\u201d (GitHub) vs \u201cBob Martin\u201d (Codeberg), major')));
  assert.match(SX.html(withC), /Conflict \(caution, not scored\)/);
  // forRun with the contradictions dependency adds the cautions to the match.
  const all = SX.forRun(r, { contradictions: CX });
  const fx = all.find((x) => x.kind === 'fingerprint');
  assert.ok(fx.lowered.some((e) => /Conflict/.test(e.text)));
  // Case links: identity-type link between two people with clearly different names.
  const ents = { 'person:alice wu': { key: 'person:alice wu', type: 'person', value: 'alice wu', display: 'Alice Wu', sources: ['analyst'] }, 'person:bob martin': { key: 'person:bob martin', type: 'person', value: 'bob martin', display: 'Bob Martin', sources: ['analyst'] }, 'person:alice': { key: 'person:alice', type: 'person', value: 'alice', display: 'Alice', sources: ['analyst'] } };
  const rel = { id: 'r1', source: 'person:alice wu', target: 'person:bob martin', type: 'possible same person', classification: 'candidate', provenance: [], evidence: [] };
  const lc = CX.forCaseLink(rel, ents[rel.source], ents[rel.target], R.isIdentityType);
  assert.equal(lc.length, 1); assert.equal(lc[0].severity, 'major');
  assert.deepEqual(CX.forCaseLink({ ...rel, type: 'knows' }, ents[rel.source], ents[rel.target], R.isIdentityType), [], 'a non-identity link between two people is not a contradiction');
  assert.deepEqual(CX.forCaseLink({ ...rel, target: 'person:alice' }, ents[rel.source], ents['person:alice'], R.isIdentityType), []);
  const conf = { score: 0.3, label: 'low', factors: [{ id: 'classification', delta: 0.3, detail: 'Candidate' }] };
  const ex = SX.fromRelationship(conf, rel, { conflicts: lc });
  assert.equal(ex.score, 0.3); assert.ok(SX.consistent(ex));
  assert.ok(ex.lowered.some((e) => e.delta === null && /Conflict/.test(e.text)));
});

test('exports carry conflicts: JSON, Markdown, HTML report and case dossier', () => {
  const profiles = [prof('p1', 'GitHub', 'Alice Wu'), prof('p3', 'Codeberg', 'Bob Martin')];
  const r = runWith(profiles, []);
  globalThis.LatticeContradictions = CX;
  try {
    const out = SX.withExplanations(r, []);
    assert.equal(out.conflicts.schema, 'lattice-conflicts/1');
    assert.equal(out.conflicts.items[0].attribute, 'display name');
    assert.equal(r.conflicts, undefined, 'the result itself is not mutated');
    assert.equal(JSON.parse(JSON.stringify(out)).conflicts.items[0].values.length, 2);
  } finally { delete globalThis.LatticeContradictions; }
  // Browser export wiring.
  assert.match(read('frontend/workbench/exports-and-ai.js'), /CX\.markdownSection\(CX\.forRun\(r\)\.items\)/);
  assert.match(read('frontend/features/html-report.js'), /CX\.htmlSection\(CX\.forRun\(r\)\.items\)/);
  assert.match(read('frontend/features/evidence-exports.js'), /withExplanations/, 'redacted export goes through withExplanations, so the same redaction covers conflicts');
  // Case dossier: conflicts per identity link, in JSON and HTML.
  const M = require('../frontend/investigations/model.js'), D = require('../frontend/investigations/dossier.js');
  const inv = M.create({ id: 'case-cx', title: 'Conflict test' }, '2026-11-30T18:00:00.000Z');
  const a = M.addManualEntity(inv, 'person', 'Alice Wu', '2026-11-30T18:00:00.000Z'), b = M.addManualEntity(inv, 'person', 'Bob Martin', '2026-11-30T18:00:00.000Z');
  M.addManualRelationship(inv, a.key, b.key, 'possible same person', 'candidate', 'test', '2026-11-30T18:00:00.000Z');
  const d = D.build(inv, { now: '2026-11-30T18:00:00.000Z' });
  const rel = d.relationships[0];
  assert.equal(rel.conflicts.length, 1);
  assert.ok(rel.explanation.lowered.some((e) => /Conflict/.test(e.text)));
  assert.match(D.toHTML(d), /lt-conflict-card/);
});

test('server: self-declared profile fields only when published; wiring, guide and styles', () => {
  const html = '<html><head><title>x</title><script type="application/ld+json">' + JSON.stringify({ '@type': 'Person', name: 'Alice Wu', homeLocation: { '@type': 'Place', address: { addressLocality: 'Berlin', addressCountry: 'DE' } }, knowsLanguage: ['English', { name: 'German' }], gender: 'Female' }) + '</script></head></html>';
  const p = FP.extractProfile(html, 'https://social.example/@condusing-test', 'social.example');
  assert.deepEqual(p.declared, { location: 'Berlin, DE', languages: ['English', 'German'], gender: 'Female' });
  const bare = FP.extractProfile('<html><head><meta property="og:title" content="Alice Wu"></head></html>', 'https://social.example/a', 'social.example');
  assert.equal(bare.declared, undefined, 'nothing declared: nothing invented');
  const srv = read('server/profile-fingerprint.cjs');
  assert.match(srv, /clean\(d\.location, 120\)/);
  assert.match(srv, /declared\.pronouns = pro/);
  // Frontend registration and wiring.
  assert.equal(require('../server/frontend-assets.cjs')['/shared/contradictions.js'] || require('../server/frontend-assets.cjs').FRONTEND_ASSETS?.['/shared/contradictions.js'], 'shared/contradictions.js');
  const page = read('lattice.html');
  assert.ok(page.indexOf('src="shared/contradictions.js"') > 0 && page.indexOf('src="shared/contradictions.js"') < page.indexOf('src="shared/score-explain.js"'));
  assert.match(page, /<h3 id="g-conflicts">Conflict flags<\/h3>/);
  assert.match(page, /Missing is never a conflict/);
  assert.match(read('frontend/workbench/result-renderer.js'), /CX\.sectionElement\(CX\.forRun\(r\)\)/);
  assert.match(read('frontend/modules/profile-fingerprints.js'), /CX\.forMatch\(crun, m\)/);
  assert.match(read('frontend/modules/profile-fingerprints.js'), /conflicts: mc/);
  assert.match(read('frontend/workbench/deep-graph.js'), /LatticeContradictions/);
  assert.match(read('frontend/investigations/workspace.js'), /CX\.forCaseLink\(r, inv\.entities\[r\.source\], inv\.entities\[r\.target\], R\.isIdentityType\)/);
  const css = read('frontend/styles/results.css');
  for (const sel of ['.lt-conflict > summary', '.lt-conflict-vals', '.lt-conflict-col', '.lt-conflicts .lt-conflict-list', '@media (max-width: 480px)']) assert.ok(css.includes(sel), sel);
  assert.ok(!/style="--cols/.test(read('shared/contradictions.js')), 'no inline style attributes');
});

test('review: namesake towns, state codes and other scripts are unknown, never conflicts', () => {
  // A city only counts when the whole field is known cities; namesakes elsewhere stay unknown.
  for (const [a, b] of [['Paris, TX', 'Austin, USA'], ['London, Ontario', 'Canada'], ['Athens, GA', 'United States'], ['Berlin, NH', 'USA'], ['Dublin, Ohio', 'United States']])
    assert.notEqual(CX.compareLocations(a, b).result, 'conflict', a + ' / ' + b);
  assert.equal(CX.parseLocation('Paris, TX').countries.length, 0);
  assert.deepEqual(CX.parseLocation('Paris').countries, ['FR']);
  assert.deepEqual(CX.parseLocation('Berlin / Munich').countries, ['DE']);
  // Two-letter fields that are also US state or Canadian province codes are not read as countries.
  for (const code of ['CA', 'IN', 'GA', 'PA', 'ON']) assert.equal(CX.parseLocation(code).countries.length, 0, code);
  assert.deepEqual(CX.parseLocation('JP').countries, ['JP']);
  assert.deepEqual(CX.parseLocation('FR').countries, ['FR']);
  assert.equal(CX.compareLocations('CA', 'Germany').result, 'unknown');
  // Names in two different non-Latin scripts, or mixed scripts, are not compared.
  for (const [a, b] of [['\u0418\u0432\u0430\u043d \u041f\u0435\u0442\u0440\u043e\u0432', '\u738b \u5c0f\u660e'], ['\u0418\u0432\u0430\u043d Smith', 'Bob Martin'], ['\u05d3\u05d5\u05d3 \u05db\u05d4\u05df', '\u0418\u0432\u0430\u043d \u041f\u0435\u0442\u0440\u043e\u0432']])
    assert.equal(CX.compareNames(a, b).result, 'unknown', a + ' / ' + b);
  // Same non-Latin script is still compared.
  assert.equal(CX.compareNames('\u0418\u0432\u0430\u043d \u041f\u0435\u0442\u0440\u043e\u0432', '\u0418\u0432\u0430\u043d \u041f\u0435\u0442\u0440\u043e\u0432').result, 'compatible');
  assert.equal(CX.compareNames('\u0418\u0432\u0430\u043d \u041f\u0435\u0442\u0440\u043e\u0432', '\u041e\u043b\u044c\u0433\u0430 \u0421\u043c\u0438\u0440\u043d\u043e\u0432\u0430').result, 'conflict');
});

test('review: many profiles stay fast and bounded', () => {
  const names = ['Alice Wu', 'Bob Martin', 'Carol Diaz', 'Dan Okafor', 'Eve Laine', 'Femi Ade'];
  const recs = Array.from({ length: 400 }, (_, i) => ({ id: 'r' + i, source: 'S' + i, attrs: { name: names[i % 6] + (i % 2 ? '' : ' Jr'), location: ['Berlin', 'Tokyo', 'Paris', 'Earth'][i % 4], languages: ['en', 'fr'][i % 2] } }));
  const t0 = Date.now(); const out = CX.summarize(recs); const ms = Date.now() - t0;
  assert.ok(ms < 1500, 'summarize took ' + ms + ' ms');
  assert.ok(out.length >= 1 && out.length <= 40);
  out.forEach((c) => assert.ok(c.values.length <= 12));
});
