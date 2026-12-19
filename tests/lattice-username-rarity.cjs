'use strict';
// Username rarity weighting (shared/username-rarity.js). Offline only: pure
// functions, plus browser modules loaded in node:vm. Synthetic handles only;
// no request leaves the process.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const RU = require('../shared/username-rarity.js');
const SF = require('../shared/source-families.js');
const R = require('../shared/correlation/relationships.js');
const rank = { common: 0, moderate: 1, distinctive: 2, 'very-distinctive': 3 };

test('common handles are common, distinctive ones distinctive or better', () => {
  for (const h of ['john', 'mike123', 'alex1990', 'qwerty', 'JOHN', '@john', 'asdf1234', 'realjohn', 'the_official_mike', 'aaaa', '12345', 'jsmith', 'darkwolf', 'ninja']) {
    const r = RU.score(h);
    assert.equal(r.id, 'common', h + ' -> ' + r.id + ' (' + r.score + ', ' + r.reason + ')');
    assert.ok(r.score < 0.3);
  }
  for (const h of ['condusing', 'xq7vortal']) {
    const r = RU.score(h);
    assert.ok(rank[r.id] >= rank.distinctive, h + ' -> ' + r.id + ' (' + r.score + ')');
  }
  assert.equal(RU.score('xq7vortal').id, 'very-distinctive');
  // Reasons name the pattern.
  assert.equal(RU.score('john').reason, 'Common first name');
  assert.equal(RU.score('mike123').reason, 'First name + a short number');
  assert.equal(RU.score('alex1990').reason, 'First name + a year');
  assert.equal(RU.score('qwerty').reason, 'Keyboard walk or sequence');
  assert.equal(RU.score('realjohn').reason, 'Common first name with "real"');
  assert.equal(RU.score('john_smith').reason, 'First name + surname');
  assert.ok(rank[RU.score('kristin84729').id] <= rank.moderate, 'name + long number stays at most moderate');
  // Years only count inside 1950-2030.
  assert.equal(RU.score('alex1949').reason, 'First name + a long number');
  assert.equal(RU.score('alex2030').reason, 'First name + a year');
  // Empty or oversized input has no estimate.
  for (const h of ['', '   ', null, undefined, '@', '._-', 'x'.repeat(65)]) assert.equal(RU.score(h), null);
});

test('deterministic: same input, same output, memo and fresh computation agree', () => {
  for (const h of ['condusing', 'mike123', 'Zq_9.k', 'kevinmitnick']) {
    const a = RU.score(h), b = RU.score(h), c = RU.score(h, { scan: { found: 1, checked: 10 } });
    assert.deepEqual(a, b);
    assert.equal(a, b, 'handle-only scores are memoized');
    assert.deepEqual({ ...c, scan: null }, { ...a }, 'a scan below the minimum changes nothing');
    assert.ok(Object.isFrozen(a));
  }
  const v = vm.runInNewContext(read('shared/username-words.js') + ';' + read('shared/username-rarity.js') + ';globalThis.LatticeUsernameRarity.score("condusing")', {});
  assert.deepEqual(JSON.parse(JSON.stringify(v)), JSON.parse(JSON.stringify(RU.score('condusing'))), 'browser build scores the same');
});

test('scan-frequency signal only lowers the score and ignores unknown sites', () => {
  const base = RU.score('condusing');
  const rare = RU.score('condusing', { scan: { found: 12, checked: 1400 } });
  assert.equal(rare.score, base.score, 'a low share never raises or lowers');
  const wide = RU.score('condusing', { scan: { found: 600, checked: 1400 } });
  assert.equal(wide.id, 'common');
  assert.match(wide.reason, /^Reported on 43% of checked sites$/);
  assert.deepEqual(wide.scan, { found: 600, checked: 1400, share: 0.429 });
  const mid = RU.score('condusing', { scan: { found: 140, checked: 1400 } });
  assert.ok(mid.score < base.score && mid.score > wide.score, 'monotonic in the share');
  // Too few checks, or inconsistent counts: no signal.
  assert.equal(RU.scanSignal({ found: 20, checked: 39 }), null);
  assert.equal(RU.scanSignal({ found: 50, checked: 40 }), null);
  assert.equal(RU.scanSignal(null), null);
  // From a site summary: unknown sites are left out of the denominator.
  assert.deepEqual(RU.scanSignal({ counts: { found: 10, notFound: 90, unknown: 5000 } }), { found: 10, checked: 100, share: 0.1 });
  for (let i = 0; i <= 100; i += 5) { const s = RU.score('xq7vortal', { scan: { found: i * 10, checked: 1000 } }).score; assert.ok(s <= RU.score('xq7vortal').score); }
});

test('weights only ever reduce, unknown weighs 1, labels and matches read right', () => {
  assert.equal(RU.weightOf(null), 1);
  assert.equal(RU.weightOf({ id: 'nonsense' }), 1);
  for (const id of Object.keys(RU.WEIGHTS)) assert.ok(RU.WEIGHTS[id] > 0 && RU.WEIGHTS[id] <= 1);
  assert.equal(RU.weightOf(RU.score('john')), 0.35);
  assert.equal(RU.weightOf(RU.score('xq7vortal')), 1);
  assert.equal(RU.matchNote(RU.score('john')), 'Common handle, a match here is weak on its own.');
  const sc = SF.score(['GitHub', 'Breach indexes', 'Keybase']);
  const w = RU.weigh(sc, RU.score('john'));
  assert.equal(w.count, sc.count, 'the family count is never changed');
  assert.equal(w.label, sc.label);
  assert.equal(w.weighted, Math.round(sc.count * 0.35 * 100) / 100);
  assert.equal(RU.weigh(sc, null), sc, 'unknown rarity leaves the score as is');
  assert.equal(sc.usernameRarity, undefined, 'weigh() copies');
});

test('rendering escapes and shows the label, reason and weak-match note', () => {
  const r = { ...RU.score('john'), reason: '<img src=x onerror=alert(1)>', id: 'common"><b>' };
  const h = RU.html(r);
  assert.doesNotMatch(h, /<img|<b>/);
  assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;/);
  const ok = RU.html(RU.score('mike123'));
  assert.match(ok, /^<span class="lt-rarity lt-rarity-common" data-rarity="common" data-rarity-score="0\.22">/);
  assert.match(ok, /<span class="lt-rarity-chip"[^>]*>Common handle<\/span>/);
  assert.match(ok, /<small class="lt-rarity-why">First name \+ a short number \u00b7 Common handle, a match here is weak on its own\.<\/small>/);
  assert.doesNotMatch(RU.html(RU.score('mike123'), { reason: false }), /lt-rarity-why/);
  assert.equal(RU.html(null), '');
  assert.equal(RU.html({ ...RU.score('john'), score: 'x' }).includes('NaN'), false, 'a malformed saved score does not break rendering');
  // In an independence chip.
  const chip = SF.html(RU.weigh(SF.score(['GitHub']), { ...RU.score('john'), reason: '<script>x</script>' }));
  assert.match(chip, /data-username-rarity="common"/);
  assert.match(chip, /Single source \u00b7 common handle<\/span>/);
  assert.match(chip, /<li class="lt-indep-rarity" data-rarity="common"><b>Common handle \u00b7 weight 0\.35<\/b>/);
  assert.doesNotMatch(chip, /<script>/);
  assert.match(SF.summary(RU.weigh(SF.score(['GitHub']), RU.score('john'))), /Common handle, a match here is weak on its own\.$/);
  assert.doesNotMatch(SF.html(RU.weigh(SF.score(['GitHub']), RU.score('xq7vortal'))), /common handle|lt-indep-weak-handle/);
});

test('no identity promotion: case links, username summaries and graph links', () => {
  // A case link on a common handle: corroboration is weighed down, never up,
  // and the classification never changes.
  const mk = (alias, provider) => R.create({ source: 'alias:' + alias, target: 'url:https://github.com/' + alias, type: 'profile on', kind: 'candidate', provider, evidence: [{ summary: provider }] });
  const link = (alias) => R.merge(R.merge(mk(alias, 'GitHub'), mk(alias, 'Keybase')), mk(alias, 'profile fingerprint'));
  const common = R.confidence(link('john')), rare = R.confidence(link('xq7vortal'));
  assert.equal(link('john').classification, 'candidate');
  assert.equal(common.independence.usernameRarity.id, 'common');
  assert.equal(rare.independence.usernameRarity.id, 'very-distinctive');
  assert.equal(common.independence.count, rare.independence.count);
  const corr = (c) => (c.factors.find((f) => f.id === 'corroboration') || { delta: 0 }).delta;
  assert.ok(corr(rare) > 0);
  assert.ok(corr(common) < corr(rare) && corr(common) > 0);
  assert.match(common.factors.find((f) => f.id === 'corroboration').detail, /weighed 0\.35: common handle/);
  assert.ok(common.score <= rare.score);
  // Non-username links are untouched.
  const em = R.create({ source: 'alias:john', target: 'email:john@example.org', type: 'possible same person', kind: 'candidate', provider: 'GitHub', evidence: [{ summary: 'x' }] });
  assert.equal(R.confidence(em).independence.usernameRarity, undefined);

  // Username summary: rarity is saved, links stay candidates, the scan share
  // counts found vs not found only.
  const box = { console, URL, __LatticeFrontend: { register: () => {} }, LatticeProviderAdapters: { profileSites: () => [], usernameApiNames: () => new Set() }, LatticeUsernameRarity: RU };
  box.window = box; vm.createContext(box);
  for (const f of ['frontend/catalog/username-catalog.js', 'frontend/modules/username.js']) vm.runInContext(read(f), box, { filename: f });
  const results = [];
  for (let i = 0; i < 60; i++) results.push({ id: i, name: 'Site' + i, status: i < 30 ? 'candidate' : 'not_found', profileUrl: 'https://s' + i + '.example/john', evidence: 'content_marker' });
  for (let i = 60; i < 400; i++) results.push({ id: i, name: 'Site' + i, status: 'blocked' });
  const sum = box.LatticeUsernameIntel.mergeSites({ query: 'condusing', sources: [{ name: 'WhatsMyName content checks', status: 'ok', data: { results } }], local: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(sum.rarity.scan)), { found: 30, checked: 60, share: 0.5 }, 'blocked sites are not in the denominator');
  assert.equal(sum.rarity.id, 'common', 'found on half the checked sites');
  const links = box.LatticeUsernameIntel.buildGraphLinks('condusing', sum);
  assert.ok(links.length > 0 && links.every((l) => l.kind === 'candidate'));
  assert.ok(links.every((l) => l.to.props.handleRarity === 'common'));
  const few = box.LatticeUsernameIntel.mergeSites({ query: 'condusing', sources: [], local: {} });
  assert.equal(few.rarity.scan, null, 'no checks: no scan signal, handle-only estimate');
  assert.equal(few.rarity.id, RU.score('condusing').id);

  // Entity graph: username-only links carry the weight; kinds never change.
  const window = { LatticeSourceFamilies: SF, LatticeUsernameRarity: RU };
  vm.runInNewContext(read('frontend/graph/entity-graph.js'), { window, URL, Math, Object, JSON, String, Array, Number, Date, isNaN, isFinite, WeakMap, Map, Set });
  const LG = window.LatticeGraph, g = LG.create({ origin: 'test' });
  const a = LG.addNode(g, 'alias', 'john'), u = LG.addNode(g, 'url', 'https://github.com/john'), e = LG.addNode(g, 'email', 'john@example.org');
  LG.addEdge(g, a, u, 'profile on', { source: 'GitHub', kind: 'candidate' });
  LG.addEdge(g, a, e, 'reported with', { source: 'GitHub', kind: 'candidate' });
  const out = LG.toJSON(g).links;
  const pl = out.find((l) => l.label === 'profile on'), el = out.find((l) => l.label === 'reported with');
  assert.equal(pl.kind, 'candidate');
  assert.equal(pl.independence.usernameRarity, 'common');
  assert.equal(el.independence.usernameRarity, undefined, 'alias to email is not username-only');
});

test('wired into Username, Deep Dive, case links and the guide; assets and notices', () => {
  const html = read('lattice.html');
  const i = html.indexOf('<script src="shared/username-words.js"></script><script src="shared/username-rarity.js"></script>');
  assert.ok(i > html.indexOf('<script src="shared/source-families.js"></script>') && i < html.indexOf('<script src="shared/correlation/relationships.js"></script>'));
  assert.ok(i < html.indexOf('<script src="frontend/graph/entity-graph.js"></script>'));
  assert.match(html, /<h3 id="g-rarity">Username rarity<\/h3>/);
  assert.match(html, /never promotes a candidate/);
  const assets = require('../server/frontend-assets.cjs');
  assert.equal(assets['/shared/username-words.js'], 'shared/username-words.js');
  assert.equal(assets['/shared/username-rarity.js'], 'shared/username-rarity.js');
  assert.match(read('shared/correlation/worker.js'), /importScripts\('\.\.\/source-families\.js', '\.\.\/username-words\.js', '\.\.\/username-rarity\.js', 'entities\.js'/);
  assert.match(read('frontend/modules/username.js'), /"ua-rarity"/);
  assert.match(read('frontend/modules/username.js'), /common handle, weak on its own/);
  assert.match(read('frontend/workbench/deep-graph.js'), /"Handle rarity"/);
  assert.match(read('frontend/modules/deep-dive.js'), /RU\.weigh\(ed\.independence, hf\.rarity\)/);
  assert.match(read('frontend/styles/results.css'), /\.lt-rarity-chip/);
  // Word list: small, licensed, credited.
  const words = require('../shared/username-words.js');
  const n = (s) => s.split(' ').length;
  assert.ok(n(words.words) > 1000 && n(words.names) > 1500 && n(words.surnames) > 900);
  assert.ok(fs.statSync(path.join(root, 'shared/username-words.js')).size < 40000, 'word list stays small');
  for (const k of ['words', 'names', 'surnames']) assert.match(words[k], /^[a-z]{3,12}( [a-z]{3,12})*$/);
  assert.match(read('THIRD_PARTY_NOTICES.txt'), /shared\/username-words\.js[\s\S]*Public domain \(`licenses\/username-words-PUBLIC-DOMAIN\.txt`\)/);
  assert.match(read('licenses/username-words-PUBLIC-DOMAIN.txt'), /Moby[\s\S]*public domain[\s\S]*Census/);
});

test('review: accents, full-width and styled letters fold to Latin; other scripts are never weighed down', () => {
  assert.equal(RU.score('jos\u00e9').id, 'common');
  assert.equal(RU.score('JOS\u00c91990').reason, 'First name + a year');
  assert.equal(RU.score('\uff4a\uff4f\uff48\uff4e').id, 'common', 'full-width john');
  assert.equal(RU.score('john\u200bsmith').reason, 'First name + surname', 'zero-width characters ignored');
  for (const h of ['\u043c\u0430\u0440\u0438\u044f', '\u738b\u4f1f', '\u0645\u062d\u0645\u062f', '\ud83d\ude00\ud83d\ude00\ud83d\ude00\ud83d\ude00', '\u05e9\u05dc\u05d5\u05dd123', '\ufdfa'.repeat(10)]) {
    const r = RU.score(h);
    assert.ok(r, h);
    assert.equal(r.id, 'distinctive', h + ' -> ' + r.id);
    assert.equal(r.weight, 1, 'unchecked scripts weigh like no estimate');
    assert.match(r.reason, /other scripts are not checked against the word lists$/);
    assert.ok(Number(r.reason.split(' ')[0]) <= 10, 'length in characters as typed: ' + r.reason);
  }
  assert.equal(RU.score('\u{1F600}'.repeat(4)).reason.split(' ')[0], '4');
  assert.equal(RU.score('\u0301\u0301'), null, 'marks only: no estimate');
  assert.equal(RU.score('a'.repeat(64)).id, 'common');
  assert.equal(RU.score('\u00e9'.repeat(65)), null, '65 characters as typed: no estimate');
});

test('review: repeated patterns, name + fragment reason, odd input never throws or echoes markup', () => {
  assert.equal(RU.score('xyzxyzxyz').reason, 'Repeated pattern');
  assert.equal(RU.score('abc'.repeat(20)).id, 'common');
  assert.equal(RU.score('kevinmitnick').reason, 'Common first name + a less common part');
  assert.equal(RU.score('bigredcar').reason, 'Three common words joined');
  for (const h of ['<img src=x onerror=alert(1)>', '"><script>', '__proto__', 'constructor', 'toString', 'a'.repeat(10000), '\u202eevil', {}, 42, 'x\u0000y']) {
    let r;
    assert.doesNotThrow(() => { r = RU.score(h); }, String(h).slice(0, 20));
    if (r) {
      assert.ok(!/[<>"]/.test(r.reason), 'reason never carries the handle');
      assert.ok(!/<script|onerror/.test(RU.html(r)));
    }
  }
  const t0 = Date.now();
  for (let i = 0; i < 2000; i++) RU.score('q' + i + 'w'.repeat(i % 60), { scan: { found: i % 50, checked: 100 } });
  assert.ok(Date.now() - t0 < 3000, 'fast on 64-character handles');
});
