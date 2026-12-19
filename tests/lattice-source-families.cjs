'use strict';
// Independent-source score per edge and finding (shared/source-families.js).
// Offline only: pure functions, plus the browser modules loaded in node:vm.
// Synthetic identifiers only; no request leaves the process.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const SF = require('../shared/source-families.js');
const SP = require('../frontend/runtime/search-prefs.js');
const PA = require('../shared/provider-adapters.js');
const registry = require('../server/catalog/registry.cjs');
const R = require('../shared/correlation/relationships.js');

function known(src, why) {
  const f = SF.resolve(src);
  assert.ok(f, 'no family for ' + why);
  assert.equal(f.known, true, 'family registry lacks ' + why + ' (resolved to ' + f.id + ')');
  return f;
}

test('every provider and source id maps to a known family', () => {
  // Settings provider switches ("module:id").
  for (const [mod, list] of Object.entries(SP.PROVIDERS)) for (const [id, label] of list) {
    const fam = SF.providerIdFamily(mod + ':' + id);
    assert.ok(fam, 'Settings provider ' + mod + ':' + id + ' lacks a family');
    known({ providerId: mod + ':' + id, name: label }, 'Settings provider ' + mod + ':' + id);
  }
  // Adapter ids and requested profile sites.
  for (const a of PA.adapters) assert.equal(known({ providerId: a.id }, 'adapter ' + a.id).id.startsWith('site:'), true);
  for (const s of PA.profileSites()) known({ providerId: s.id }, 'profile site ' + s.id);
  // Server catalog registry: every integrated provider, by id+name and by name alone.
  const entries = Array.isArray(registry.catalog) ? registry.catalog : registry.catalog.entries;
  assert.ok(entries.length > 50);
  for (const e of entries) {
    known({ providerId: e.adapterId || e.id, name: e.name }, 'registry ' + e.id);
    known(e.name, 'registry name ' + e.name);
  }
  // Server provider functions.
  const providers = require('../server/providers.cjs');
  for (const fn of ['ftcDailyCheck', 'runExifTool', 'platformFootprint', 'nvidiaSummary']) {
    assert.equal(typeof providers[fn], 'function');
    known({ providerId: 'server:' + fn, name: fn }, 'server provider ' + fn);
  }
  // Every literal source name the frontend records.
  const names = new Set();
  const walk = (d) => { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== 'vendor') walk(p); } else if (p.endsWith('.js')) {
    const s = read(p);
    for (const m of s.matchAll(/__lattice_env\.source\(\s*\w+,\s*"([^"]{3,100})"\s*,/g)) names.add(m[1]);
    for (const m of s.matchAll(/sources\.push\(\{[^}]{0,300}?name:\s*"([^"]{3,100})"/gs)) names.add(m[1]);
  } } };
  walk('frontend');
  assert.ok(names.size >= 40, 'source-name scan found ' + names.size);
  for (const n of names) known(n, 'frontend source "' + n + '"');
  // Built names and catalog/fingerprint/canary sources.
  for (const n of ['DNS A', 'Cloudflare DNS MX', 'RIPEstat AS overview (AS64500)', 'RIPEstat prefix/ASN for resolved address 192.0.2.1', 'Blockchair Bitcoin recent transactions',
    'WhatsMyName content checks', 'Maigret catalog checks', 'Sherlock catalog checks', 'URL catalog', 'profile fingerprint', 'Holehe email checks', 'Digital Footprint']) known(n, n);
  // Every family referenced from the id table exists.
  for (const fam of Object.values(SF.PROVIDER_IDS)) if (!fam.startsWith('site:')) assert.ok(SF.FAMILIES[fam], fam);
});

test('sources that share upstream data count once', () => {
  const site = SF.score([
    { name: 'WhatsMyName content checks', url: 'https://github.com/synthetic-user' },
    { name: 'Maigret catalog checks', site: 'GitHub' },
    { name: 'Sherlock catalog checks', url: 'https://www.github.com/synthetic-user' },
    'GitHub',
    { name: 'URL catalog', url: 'https://github.com/synthetic-user', calibrated: true },
  ]);
  assert.equal(site.count, 1);
  assert.equal(site.families[0].id, 'site:github');
  assert.equal(site.families[0].sources.length, 5);
  const breach = SF.score(['Have I Been Pwned breach search', 'IntelBase.is email intelligence', 'LeakCheck public breach index', 'XposedOrNot email exposure check']);
  assert.equal(breach.count, 1);
  assert.equal(breach.families[0].id, 'breach-corpus');
  assert.equal(SF.score(['keys.openpgp.org verified key', 'Ubuntu keyserver OpenPGP key']).count, 1);
  assert.equal(SF.score(['DNS A', 'Cloudflare DNS A']).count, 1);
  assert.equal(SF.score(['Blockchair address summary', 'Etherscan account activity (keyed)', 'ENS reverse name (ENS data)']).count, 1);
  assert.equal(SF.score(['Local EXIF parser (exifr)', 'ExifTool (local optional)']).count, 1);
  // Payload repetition is not corroboration.
  assert.equal(SF.score(['Shodan', 'Shodan', 'shodan', { name: 'Shodan' }]).count, 1);
  // Different catalog sites are different families; distinct named breach datasets are too.
  assert.equal(SF.score([{ name: 'WhatsMyName content checks', url: 'https://github.com/a' }, { name: 'Maigret catalog checks', url: 'https://gitlab.com/a' }]).count, 2);
  assert.equal(SF.score([{ name: 'Have I Been Pwned', dataset: 'Synthetic 2019' }, { name: 'LeakCheck', dataset: 'synthetic-2019' }]).count, 1);
});

test('edge and finding counts, strength labels and contributing families', () => {
  const one = SF.score(['GitHub']);
  assert.deepEqual([one.count, one.strength, one.label], [1, 'single', 'Single source']);
  const two = SF.score(['GitHub', { name: 'Maigret catalog checks', url: 'https://github.com/x' }, 'Gravatar public profile']);
  assert.deepEqual([two.count, two.strength, two.label], [2, 'two', '2 independent sources']);
  assert.deepEqual(two.families.map((f) => f.id), ['site:github', 'gravatar']);
  const three = SF.score(['GitHub', 'Have I Been Pwned', 'keys.openpgp.org verified key', 'LeakCheck public breach index']);
  assert.deepEqual([three.count, three.strength, three.label], [3, 'three-plus', '3 independent sources']);
  assert.equal(SF.score(['GitHub', 'Gravatar', 'ORCID public researcher record', 'Shodan']).label, '4 independent sources');
  assert.equal(three.descriptive, true);
  // Relationship provenance uses the same families.
  const rel = R.merge(
    R.create({ source: 'alias:synthetic', target: 'url:https://github.com/synthetic', type: 'profile on', kind: 'observed', provider: 'WhatsMyName content checks', evidence: [{ summary: 'a' }] }),
    R.create({ source: 'alias:synthetic', target: 'url:https://github.com/synthetic', type: 'profile on', kind: 'observed', provider: 'Maigret catalog checks', evidence: [{ summary: 'b' }] }));
  const c = R.confidence(rel);
  assert.equal(c.independence.count, 1, 'two catalogs are one family');
  assert.ok(!c.factors.some((f) => f.id === 'corroboration'), 'same-family sources add no corroboration');
  assert.equal(R.independence(rel).count, 1);
});

test('unknown and unavailable sources contribute nothing, never negative', () => {
  const base = SF.score(['GitHub']);
  for (const status of ['unknown', 'unavailable', 'blocked', 'rate_limited', 'timeout', 'not_checked', 'skipped', 'empty', 'catch-all', 'error'])
    assert.equal(SF.score(['GitHub', { name: 'Shodan', status }]).count, base.count, status);
  assert.equal(SF.score([{ name: 'Veriphone', requestStatus: 'unavailable' }]).count, 0);
  assert.equal(SF.score([{ name: 'Holehe', supports: false, status: '3 platform(s) reported not registered' }]).count, 0);
  assert.equal(SF.score([null, undefined, '', {}]).count, 0);
  const none = SF.score([]);
  assert.deepEqual([none.count, none.strength, none.label, none.families.length], [0, 'none', 'No independent source', 0]);
  for (const sc of [none, SF.score([{ name: 'X', status: 'unavailable' }])]) assert.ok(sc.count >= 0 && !('negative' in sc));
  // Input, guesses, rules and unattributed links are listed but never counted.
  const ex = SF.score(['pasted input', 'Local address permutation candidates', 'WhatsMyName variant checks', 'rule:shared-email', 'email module', 'NVIDIA AI summary', 'Manual reverse-image search links']);
  assert.equal(ex.count, 0);
  assert.deepEqual(ex.excluded.map((f) => f.id).sort(), ['analyst-input', 'lattice-guess', 'lattice-rule', 'manual-links', 'nvidia-summary', 'unattributed']);
  // An unmapped source counts as its own family and is marked unknown to the registry.
  const un = SF.resolve('Synthetic New Provider');
  assert.deepEqual([un.id, un.known, un.counts], ['source:syntheticnewprovider', false, true]);
});

test('the score never promotes a candidate or an identity link', () => {
  const rel = ['GitHub', 'Have I Been Pwned', 'keys.openpgp.org verified key', 'Gravatar public profile'].reduce((acc, provider) => {
    const r = R.create({ source: 'alias:synthetic', target: 'email:synthetic@example.org', type: 'possible same person', kind: 'observed', provider, evidence: [{ summary: provider }] });
    return acc ? R.merge(acc, r) : r;
  }, null);
  const c = R.confidence(rel);
  assert.equal(c.independence.count, 4);
  assert.notEqual(rel.classification, 'analyst-confirmed');
  assert.equal(rel.classification, 'inferred');
  assert.ok(c.score <= 0.45, 'identity cap holds');
  const cand = R.create({ source: 'alias:a', target: 'alias:b', type: 'linked', kind: 'candidate', provider: 'GitHub', evidence: [{ summary: 'x' }] });
  const merged = R.merge(cand, R.create({ source: 'alias:a', target: 'alias:b', type: 'linked', kind: 'candidate', provider: 'Gravatar', evidence: [{ summary: 'y' }] }));
  assert.equal(merged.classification, 'candidate');
  assert.equal(R.confidence(merged).independence.count, 2);
  // score() leaves its inputs untouched (a finding keeps its own confidence).
  const via = [{ module: 'username', source: 'GitHub', status: 'reported this handle' }, { module: 'email', source: 'Gravatar' }];
  const before = JSON.stringify(via);
  SF.score(via);
  assert.equal(JSON.stringify(via), before);
  // Deep Dive records the score but never upgrades a finding with it.
  const deep = read('frontend/modules/deep-dive.js');
  const block = deep.slice(deep.indexOf('// ---- Independent-source score ----'), deep.indexOf('ctx.local.investigation = {'));
  assert.match(block, /f\.independence = SF\.score/);
  assert.doesNotMatch(block, /confidence\s*=|nodeType\s*=|classification/);
});

test('rendering text: chip, tooltip summary and family popover', () => {
  const sc = SF.score(['GitHub', 'Gravatar public profile', 'pasted input', '<b>Synthetic</b>']);
  assert.equal(sc.count, 3);
  assert.equal(SF.summary(SF.score(['GitHub', 'Gravatar'])), '2 independent sources: GitHub (site data), Gravatar');
  assert.match(SF.summary(sc), /^3 independent sources: GitHub \(site data\), Gravatar, <b>Synthetic<\/b> \(not counted: Your input\)$/);
  const h = SF.html(sc);
  assert.match(h, /^<details class="lt-indep lt-indep-three-plus" data-independent-count="3">/);
  assert.match(h, /<span class="lt-indep-chip">3 independent sources<\/span>/);
  assert.match(h, /<li><b>GitHub \(site data\)<\/b><small>GitHub<\/small><\/li>/);
  assert.match(h, /<li class="lt-indep-excl"><b>Your input<\/b><small>not counted<\/small><\/li>/);
  assert.match(h, /&lt;b&gt;Synthetic&lt;\/b&gt;/);
  assert.doesNotMatch(h, /<b>Synthetic<\/b>/);
  assert.match(h, /Sources that share upstream data count once/);
  assert.match(SF.html(SF.score([])), /lt-indep-none[\s\S]*No independent source[\s\S]*No external source supports this yet/);
  // The entity graph exports the score with each link and shows it in tooltips.
  const window = { LatticeSourceFamilies: SF };
  vm.runInNewContext(read('frontend/graph/entity-graph.js'), { window, URL, Math, Object, JSON, String, Array, Number, Date, isNaN, isFinite });
  const LG = window.LatticeGraph, g = LG.create({ origin: 'test' });
  const a = LG.addNode(g, 'alias', 'synthetic'), b = LG.addNode(g, 'url', 'https://github.com/synthetic');
  LG.addEdge(g, a, b, 'profile on', { source: 'WhatsMyName content checks', kind: 'candidate' });
  LG.addEdge(g, a, b, 'profile on', { source: 'GitHub', kind: 'candidate' });
  LG.addEdge(g, a, b, 'profile on', { source: 'profile fingerprint', kind: 'candidate' });
  // The link ends on a github.com URL: the catalog probe and the GitHub API are one family.
  const link = LG.toJSON(g).links[0];
  assert.deepEqual([link.independence.count, link.independence.label], [2, '2 independent sources']);
  assert.deepEqual(link.independence.families, ['GitHub (site data)', 'Profile fingerprint comparison']);
  assert.equal(LG.independence(g.edges[0], g).count, 2);
  assert.equal(LG.independence(g.edges[0]).count, 3, 'without the URL the catalog family stays separate');
  const eg = read('frontend/graph/entity-graph.js');
  assert.match(eg, /SFx\.summary\(ind\)/);
  assert.match(eg, /LatticeSourceFamilies\.element\(li2\)/);
  // Deep Dive, Findings and case links surface it; the guide explains it.
  assert.match(read('frontend/workbench/deep-graph.js'), /"Independent sources"[\s\S]*"Evidence strength"|"Evidence strength"[\s\S]*"Independent sources"/);
  assert.match(read('frontend/workbench/deep-graph.js'), /identifiers backed by 2\+ independent source families/);
  assert.match(read('frontend/insights/insight-ui.js'), /Evidence strength<\/dt>/);
  assert.match(read('frontend/investigations/workspace.js'), /SF\.element\(c\.independence\)/);
  const html = read('lattice.html');
  assert.match(html, /<h3 id="g-independent">Independent sources<\/h3>/);
  assert.match(html, /Sources that share upstream data count once/);
  assert.doesNotMatch(html, /Lattice does not check whether the sources are independent/);
});

test('the module loads before correlation and is a registered asset', () => {
  const html = read('lattice.html');
  const i = html.indexOf('<script src="shared/source-families.js"></script>');
  assert.ok(i > 0 && i < html.indexOf('<script src="shared/correlation/relationships.js"></script>'));
  assert.ok(i < html.indexOf('<script src="frontend/graph/entity-graph.js"></script>'));
  assert.equal(require('../server/frontend-assets.cjs')['/shared/source-families.js'], 'shared/source-families.js');
  assert.match(read('shared/correlation/worker.js'), /importScripts\('\.\.\/source-families\.js', '\.\.\/username-words\.js', '\.\.\/username-rarity\.js', 'entities\.js'/);
});

test('review: a catalog record names its sites, so it never overcounts against the site\'s own API', () => {
  // One named site: the catalog record is that site's family.
  assert.deepEqual(SF.score(['GitHub', { name: 'WhatsMyName content checks', sites: [{ site: 'GitHub', url: 'https://github.com/synthetic' }] }]).families.map((f) => f.id), ['site:github']);
  assert.equal(SF.score(['GitHub', { name: 'URL catalog', sites: ['https://github.com/synthetic'] }]).count, 1);
  assert.equal(SF.score(['Reddit', { name: 'Holehe', sites: ['reddit'] }]).count, 1);
  // Several sites, all already covered by their own APIs: adds nothing, source is listed under the site.
  const cov = SF.score(['GitHub', 'GitLab', { name: 'Maigret catalog checks', sites: [{ site: 'GitHub', url: 'https://github.com/s' }, { site: 'GitLab', url: 'https://gitlab.com/s' }] }]);
  assert.equal(cov.count, 2);
  assert.ok(cov.families[0].sources.includes('Maigret catalog checks'));
  // Several sites, some not covered: one more family (the other sites), never one per site.
  const more = SF.score(['GitHub', { name: 'Sherlock catalog checks', sites: ['https://github.com/s', 'https://www.reddit.com/user/s', 'https://t.me/s'] }]);
  assert.deepEqual(more.families.map((f) => f.id), ['site:github', 'username-catalogs']);
  // Without a site list the old, conservative behaviour holds.
  assert.equal(SF.score(['GitHub', 'WhatsMyName content checks']).count, 2);
  assert.equal(SF.siteSlug(null, 'https://t.me/synthetic'), 'telegram');
  // Deep Dive attaches the sites to catalog and Holehe discovery records.
  const deep = read('frontend/modules/deep-dive.js');
  assert.match(deep, /source: "URL catalog", status: [^\n]*sites: scan\.candidateMatches/);
  assert.match(deep, /unverified candidate site\(s\)", sites: cands/);
  assert.match(deep, /reported this address — unverified", sites: reported/);
});

test('review: case-link corroboration counts families; input and rules never corroborate; URL links narrow like the graph', () => {
  const mk = (provider, target) => R.create({ source: 'alias:synthetic', target: target || 'email:synthetic@example.org', type: 'linked', kind: 'observed', provider, evidence: [{ summary: provider }] });
  // A rule plus one provider: previously two names, now one family, so no corroboration factor.
  const ruled = R.merge(mk('rule:shared-email'), mk('GitHub'));
  const c1 = R.confidence(ruled);
  assert.equal(c1.independence.count, 1);
  assert.ok(!c1.factors.some((f) => f.id === 'corroboration'));
  assert.deepEqual(c1.independence.excluded.map((f) => f.id), ['lattice-rule']);
  // Two families: the factor detail and the chip agree.
  const two = R.confidence(R.merge(mk('GitHub'), mk('Gravatar public profile')));
  const fac = two.factors.find((f) => f.id === 'corroboration');
  assert.ok(fac && fac.detail.startsWith(two.independence.count + ' independent'));
  assert.equal(two.independence.count, 2);
  // Breach indexes share dumps: no corroboration between them.
  assert.equal(R.confidence(R.merge(mk('Have I Been Pwned'), mk('LeakCheck public breach index'))).independence.count, 1);
  // A link ending on a URL: a catalog probe of that site and the site's API are one family (as on the graph).
  const url = 'url:https://github.com/synthetic';
  assert.equal(R.confidence(R.merge(mk('WhatsMyName content checks', url), mk('GitHub', url))).independence.count, 1);
  // Unavailable or disputed never lowers anything below the classification base.
  const disputed = R.dispute ? R.confidence(R.dispute(R.merge(mk('GitHub'), mk('Gravatar public profile')), { by: 'analyst', note: 'x' })) : null;
  if (disputed) assert.ok(!disputed.factors.some((f) => f.id === 'corroboration'));
});
