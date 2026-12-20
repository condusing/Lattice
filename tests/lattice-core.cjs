'use strict';
// Offline suite: entity graph model, input normalization, Local-only
// wiring, BYOK settings, docs cleanup and the no-credential-contents rule.
// No browser, no network.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
// Values built inside a vm context come from another realm; compare as JSON.
const same = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);

function loadGraph() {
  const window = {};
  vm.runInNewContext(read('frontend/graph/entity-graph.js'), { window, URL, Math, Object, JSON, String, Array, Number, Date, isNaN });
  return window.LatticeGraph;
}

// Run a loader-registered section file and return its private state (the
// functions it defines at registration time, before initializeSection).
function loadSection(file, extra) {
  const factories = [];
  const window = { __LatticeFrontend: { register: (_n, f) => factories.push(f) } };
  vm.runInNewContext(read(file), { window, URL, Math, Object, JSON, String, Array, Number, Set, Map, Error, RegExp, decodeURIComponent, globalThis: {}, ...(extra || {}) });
  const state = Object.create(null);
  factories.forEach((f) => f(state));
  return state;
}

test('entity graph dedupes typed entities and normalizes values per type', () => {
  const G = loadGraph(), g = G.create();
  const a = G.addNode(g, 'email', 'Jane@Example.org'), b = G.addNode(g, 'email', 'jane@example.org');
  assert.equal(a, b);
  assert.equal(G.addNode(g, 'alias', '@janedoe'), G.addNode(g, 'alias', 'janedoe'));
  assert.equal(G.addNode(g, 'domain', 'www.Example.org.'), G.addNode(g, 'domain', 'example.org'));
  assert.notEqual(G.addNode(g, 'alias', 'example.org'), G.addNode(g, 'domain', 'example.org'));
  const e1 = G.addEdge(g, a, G.addNode(g, 'domain', 'example.org'), 'mail domain', { source: 'x' });
  const e2 = G.addEdge(g, a, G.addNode(g, 'domain', 'example.org'), 'mail domain', { source: 'y' });
  assert.equal(e1, e2); assert.equal(e1.weight, 2); same(e1.sources, ['x', 'y']);
  assert.equal(G.addEdge(g, a, a, 'self'), null);
  assert.equal(G.typeFor('handles'), 'alias'); assert.equal(G.typeFor('ipv6'), 'ip'); assert.equal(G.typeFor('bitcoin'), 'wallet');
  same(G.transformsFor('email').map((t) => t[0]), ['email', 'deep']);
  assert.equal(G.transformsFor('breach').length, 0, 'breach entities offer no transforms');
});

test('Deep Dive investigations become typed graphs with seeds as roots and attributes as properties', () => {
  const G = loadGraph();
  const inv = {
    seeds: ['n1'],
    findings: [
      { id: 'n1', kind: 'email', value: 'jane@example.org', round: 1, confidence: 'seed' },
      { id: 'n2', kind: 'handle', value: 'janedoe', round: 2, confidence: 'reported' },
      { id: 'n3', kind: 'domain', value: 'example.org', round: 2, confidence: 'candidate' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', relation: 'Discovered-by', via: 'GitHub', exactMatch: true, round: 2 },
      { id: 'e2', from: 'n1', to: 'n3', relation: 'Discovered-by', via: 'syntax', confidence: 'candidate', round: 2 },
    ],
    attributes: [{ label: 'Name', value: 'Jane', seedId: 'n1', source: 'GitHub' }],
  };
  const g = G.fromDeep(inv, 'jane@example.org');
  assert.equal(g.nodes.length, 3); assert.equal(g.edges.length, 2);
  const seed = g.nodes.find((n) => n.type === 'email');
  assert.equal(seed.root, true);
  assert.ok(seed.props.attributes[0].includes('Name: Jane'));
  assert.equal(g.edges.find((e) => e.to === g.nodes.find((n) => n.type === 'alias').id).kind, 'observed');
  assert.equal(g.edges.find((e) => e.to === g.nodes.find((n) => n.type === 'domain').id).kind, 'candidate');
});

test('breach entities carry exposure metadata only, never credential fields', () => {
  const G = loadGraph();
  const r = { source: 'email', query: 'jane@example.org', data: { local: {}, sources: [{ name: 'Have I Been Pwned', status: 'ok', data: { records: [
    { provider: 'Have I Been Pwned', queriedIdentifier: 'jane@example.org', breachName: 'ExampleForum', breachDate: '2019-01-01', exposedDataCategories: ['Email addresses', 'Passwords'], password: 'hunter2', hash: 'abc', cookie: 'sid=1' },
  ] } }] } };
  const g = G.fromRun(r);
  const breach = g.nodes.find((n) => n.type === 'breach');
  assert.ok(breach, 'breach entity created');
  same(Object.keys(breach.props).sort(), ['breachDate', 'dataCategories', 'provider']);
  const json = JSON.stringify(G.toJSON(g));
  assert.doesNotMatch(json, /hunter2|sid=1/);
  assert.equal(g.edges.find((e) => e.to === breach.id).label, 'exposed in');
});

test('per-run graphs link a root to extracted entities, URL hosts and mail domains', () => {
  const G = loadGraph();
  const g = G.fromRun({ source: 'text', query: 'pasted text', data: { local: {}, sources: [] } }, { emails: ['a@example.org'], urls: ['https://example.net/x'], handles: ['jd'] });
  const types = g.nodes.map((n) => n.type).sort();
  same(types, ['alias', 'document', 'domain', 'domain', 'email', 'url']);
  assert.ok(g.edges.some((e) => e.label === 'hosted on'));
  assert.ok(g.edges.some((e) => e.label === 'mail domain'));
});

test('cross-run graph bridges runs through shared identifiers and filters provider infrastructure', () => {
  const G = loadGraph();
  const extract = (t) => ({ emails: (t.match(/[a-z.]+@[a-z.]+\.[a-z]+/g) || []), domains: (t.match(/\b[a-z]+\.(?:org|com)\b/g) || []) });
  const runs = [
    { id: 'r1', at: 1797400000000, module: 'email', query: 'jane@example.org', findings: { observed: [{ observation: 'seen on api.github.com' }] } },
    { id: 'r2', at: 1797400100000, module: 'text', query: 'pasted…', findings: { observed: [{ observation: 'jane@example.org appears' }] } },
  ];
  const g = G.fromRuns(runs, extract);
  const email = g.nodes.find((n) => n.type === 'email' && n.label === 'jane@example.org');
  const runIds = g.edges.filter((e) => e.to === email.id).map((e) => e.from);
  assert.equal(new Set(runIds).size, 2, 'both runs link to the shared email');
  assert.ok(!g.nodes.some((n) => n.label === 'github.com'), 'provider host filtered');
});

test('case graphs keep legacy untyped nodes and render typed ones', () => {
  const G = loadGraph();
  const g = G.fromCase({ name: 'c', graph: { nodes: [{ id: 'a', label: 'Jane' }, { id: 'b', label: 'jane@example.org', type: 'email' }, { id: 'c', label: 'x', type: 'bogus' }], edges: [{ id: 'e', from: 'a', to: 'b', kind: 'inferred', label: 'uses', note: '', runId: '' }] } });
  same(g.nodes.map((n) => n.type), ['phrase', 'email', 'phrase']);
  assert.equal(g.edges[0].kind, 'inferred');
});

test('exports escape XML and guard spreadsheet formulas; large graphs keep roots', () => {
  const G = loadGraph(), g = G.create();
  const r = G.addNode(g, 'alias', '<root&"x">', { root: true });
  const f = G.addNode(g, 'phrase', '=HYPERLINK("http://evil")');
  G.addEdge(g, r, f, 'mentions');
  const xml = G.toGraphML(g);
  assert.match(xml, /&lt;root&amp;&quot;x&quot;&gt;/); assert.doesNotMatch(xml, /<root&/);
  assert.match(G.toCSV(g), /"'=HYPERLINK/);
  for (let i = 0; i < 300; i++) G.addEdge(g, G.addNode(g, 'email', 'u' + i + '@example.org'), f, 'mentions');
  const lim = G.limit(g, 50);
  assert.equal(lim.graph.nodes.length, 50); assert.ok(lim.graph.nodes.includes(r)); assert.equal(lim.dropped, g.nodes.length - 50);
  assert.ok(lim.graph.edges.every((e) => lim.graph.nodes.some((n) => n.id === e.from) && lim.graph.nodes.some((n) => n.id === e.to)));
});

test('layouts place every entity inside the frame', () => {
  const G = loadGraph(), g = G.create();
  const hub = G.addNode(g, 'alias', 'hub', { root: true });
  for (let i = 0; i < 40; i++) G.addEdge(g, hub, G.addNode(g, 'domain', 'd' + i + '.example'), 'linked');
  for (let i = 0; i < 6; i++) G.addNode(g, 'ip', '10.0.0.' + i);
  for (const kind of ['organic', 'hierarchy', 'circular']) {
    const pos = G.layout[kind](g, 900, 500);
    for (const n of g.nodes) { const p = pos[n.id]; assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), kind + ' ' + n.label); assert.ok(p.x >= 0 && p.x <= 900 && p.y >= 0 && p.y <= 1000, kind); }
  }
});

test('input normalization accepts pasted profile URLs, mailto links, display names and payment URIs', () => {
  const env = loadSection('frontend/engine/identifiers.js');
  const n = env.normalizeQuery;
  assert.equal(n('username', 'https://github.com/janedoe/repo'), 'janedoe');
  assert.equal(n('username', 'https://www.reddit.com/user/jane_d/'), 'jane_d');
  assert.equal(n('username', 'tiktok.com/@jane.d'), 'jane.d');
  assert.equal(n('username', '@janedoe'), 'janedoe');
  assert.equal(n('username', 'https://example.org/janedoe'), 'https://example.org/janedoe', 'unknown hosts are left for validation');
  assert.equal(n('email', 'mailto:Jane@Example.ORG?subject=hi'), 'Jane@example.org');
  assert.equal(n('email', 'Jane Doe <jane@example.org>'), 'jane@example.org');
  assert.equal(n('crypto', 'bitcoin:1BoatSLRHtKNngkdXEeobR76b53LETtpyT?amount=1'), '1BoatSLRHtKNngkdXEeobR76b53LETtpyT');
  assert.equal(n('crypto', 'ethereum:0x52908400098527886E0F7030069857D2E4169EE7@1'), '0x52908400098527886E0F7030069857D2E4169EE7');
  assert.equal(n('ip', ' example.org '), ' example.org ', 'other modules unchanged');
  assert.equal(env.emailQuery('jane@example.org'), 'jane@example.org');
  for (const bad of ['mailto:jane@example.org', 'a..b@example.org', 'x@y@z.com', 'jane@localhost', '.a@example.org']) assert.throws(() => env.emailQuery(bad), /complete email/, bad);
});

test('text extraction no longer turns email local parts or file names into domains', () => {
  const env = loadSection('frontend/engine/identifiers.js');
  const e = env.extractEntities('Mail jane.doe@example.org about report.pdf and app.js on example.net');
  same(e.emails, ['jane.doe@example.org']);
  assert.ok(!e.domains.includes('jane.doe'));
  assert.ok(!e.domains.includes('report.pdf') && !e.domains.includes('app.js'));
  // The mail host belongs to the email (no double count); a standalone
  // mention is still a domain.
  assert.ok(!e.domains.includes('example.org') && e.domains.includes('example.net'));
  same(env.extractEntities('Write to jane.doe@example.org or visit example.org').domains, ['example.org']);
});

test('case annotations accept typed entities and reject unknown types', () => {
  const env = loadSection('frontend/insights/case-graph.js');
  const base = { graph: { nodes: [{ id: 'a', label: 'Jane' }, { id: 'b', label: 'jane@example.org', type: 'email' }], edges: [] } };
  assert.equal(env.validCaseExtras(base), true);
  assert.equal(env.validCaseExtras({ graph: { nodes: [{ id: 'a', label: 'x', type: 'stealer-log' }], edges: [] } }), false);
  assert.ok(env.CASE_ENTITY_TYPES.includes('breach') && env.CASE_ENTITY_TYPES.includes('alias'));
});

test('Local-only mode is removed from the UI; lookups always run online', () => {
  const html = read('lattice.html'), lookup = read('frontend/workbench/lookup.js'), settings = read('frontend/workbench/settings.js');
  assert.doesNotMatch(html, /id="opt-local-only"/);
  assert.doesNotMatch(html, /id="settings-local-only"/);
  assert.match(lookup, /const localOnly = false;/);
  assert.match(lookup, /useBreachChecks: online,/);
  assert.match(settings, /localOnlyActive = function localOnlyActive\(\) \{ return false; \}/);
  for (const f of ['frontend/providers/breach-context.js', 'frontend/providers/catalog-integrations.js', 'frontend/engine/core-transport.js']) assert.match(read(f), /localOnly/, f);
});

test('BYOK settings cover every key field with grouping, masking, per-key removal and opt-in persistence', () => {
  const html = read('lattice.html'), settings = read('frontend/workbench/settings.js');
  for (const id of ['settings-tab-keys', 'settings-tab-network', 'settings-tab-appearance', 'settings-tab-about', 'key-list', 'remember-keys', 'byok-filter', 'byok-import', 'byok-export', 'provider-test-btn', 'provider-test-select', 'settings-clear']) assert.match(html, new RegExp('id="' + id + '"'), id);
  const fields = [...settings.matchAll(/\["([a-z]+)", "[^"]+"\],?\n/g)].map((m) => m[1]);
  assert.equal(fields.length, 19);
  for (const id of fields) assert.match(settings, new RegExp('\\n    ' + id + ': \\{ group: '), 'provider registry entry for ' + id);
  assert.match(settings, /keyStorage = "lattice\.keys\.v1"/, 'existing remembered keys still load');
  assert.match(settings, /"••••" \+ s\.slice\(-4\)/);
  assert.match(settings, /contains your API keys in plain text\. Continue\?/);
  assert.match(settings, /a\.rel = "noopener noreferrer"/);
  assert.doesNotMatch(settings, /innerHTML/);
});

test('hard constraint: no stealer-log or raw credential access is requested or retained', () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (!['node_modules', 'vendor', 'tests', '.lattice-holehe'].includes(f.name)) walk(p); } else if (/\.(c?js|html)$/.test(f.name)) files.push(p); } };
  walk('frontend'); walk('server'); walk('shared'); files.push('lattice.html', 'local-proxy.cjs');
  for (const f of files) {
    const s = read(f);
    assert.doesNotMatch(s, /include_stealer_logs:\s*true/, f);
    assert.doesNotMatch(s, /stealer[-_ ]?logs?\s*[:=]\s*(?:true|1)/i, f);
  }
  assert.match(read('frontend/providers/breach-context.js'), /include_stealer_logs: false/);
  const { sanitizeIntelbase } = require('../server/breach-redaction.cjs');
  const raw = Buffer.from(JSON.stringify({ data_breaches: { amount: 1, results: [{ source: { name: 'Forum', date: '2019' }, password: 'hunter2', hash: 'deadbeef', cookies: 'sid=1' }] }, stealer_logs: [{ url: 'x', password: 'p' }] }));
  const out = sanitizeIntelbase(raw).toString();
  assert.doesNotMatch(out, /hunter2|deadbeef|sid=1|stealer/);
  assert.match(out, /"name":"Forum"/);
});

test('new assets are allowlisted and loaded; the neon console skin is gone', () => {
  const assets = require('../server/frontend-assets.cjs'), html = read('lattice.html');
  for (const f of ['frontend/graph/entity-graph.js', 'frontend/styles/workbench.css', 'frontend/styles/graph.css', 'frontend/styles/landing.css']) {
    assert.equal(assets['/' + f], f); assert.ok(fs.existsSync(path.join(root, f)), f); assert.ok(html.includes('"' + f + '"'), f + ' referenced');
  }
  assert.ok(!fs.existsSync(path.join(root, 'frontend/styles/console-theme.css')));
  assert.ok(!Object.keys(assets).some((k) => k.includes('console-theme')));
  assert.ok(html.indexOf('frontend/graph/entity-graph.js') < html.indexOf('frontend/features/entity-map.js'));
});

test('project root holds no stale version logs and README links only to files that exist', () => {
  const mds = fs.readdirSync(root).filter((f) => /\.md$/i.test(f));
  assert.deepEqual(mds, ['README.md']);
  for (const f of ['legacy', 'verification']) assert.ok(!fs.existsSync(path.join(root, f)), f);
  assert.deepEqual(fs.readdirSync(root).filter((f) => /^(TREE|REFACTOR|CHANGELOG)-/i.test(f)), []);
  const readme = read('README.md');
  for (const m of readme.matchAll(/`([A-Za-z0-9_./-]+\.md)`/g)) assert.ok(fs.existsSync(path.join(root, m[1])), 'README references ' + m[1]);
  assert.doesNotMatch(readme, /REFACTOR-[^`\s]*\.md/);
});

test('Risk Intelligence: renamed view, tiers, categories cover every rule, profiles', () => {
  const model = read('frontend/insights/risk-model.js'), view = read('frontend/insights/risk-view.js'), nav = read('frontend/insights/navigation.js'), html = read('lattice.html');
  assert.match(nav, /navButton\("Risk Intelligence",\s*"risk"\)/);
  assert.doesNotMatch(nav + read('frontend/insights/insight-ui.js') + html, /Risk Score/);
  assert.match(html, /frontend\/styles\/risk-intelligence\.css/);
  assert.match(model, /RISK_TIER_STORE = "lattice\.riskTiers\.v1"/);
  assert.match(model, /const level = __lattice_env\.tierFor\(score\)/);
  const ids = [...model.matchAll(/id: "([a-z-]+)",\n\s+module/g)].map((m) => m[1]);
  const cats = model.slice(model.indexOf('RISK_CATEGORIES = ['), model.indexOf('categoryOf ='));
  assert.ok(ids.length >= 27);
  for (const id of ids) assert.ok(cats.includes('"' + id + '"'), 'category for ' + id);
  for (const hook of ['data-risk-tier', 'data-risk-profile', 'data-risk-rule-slider', 'data-risk-rule-search', 'data-risk-export', 'data-risk-reset', 'risk-hero', 'risk-driver']) assert.ok(view.includes(hook), hook);
  // tier normalisation keeps thresholds strictly ordered
  const env = {}; const tiersSrc = model.slice(model.indexOf('__lattice_env.DEFAULT_TIERS'), model.indexOf('__lattice_env.loadRiskTiers'));
  vm.runInNewContext('const __lattice_env = env;' + tiersSrc, { env });
  same(env.normalizeTiers({ moderate: 60, elevated: 40, high: 30 }), { moderate: 60, elevated: 61, high: 62 });
  same(env.normalizeTiers({}), { moderate: 25, elevated: 50, high: 75 });
});

test('Lattice is dual-licensed Apache-2.0 OR GPL-3.0 with a NOTICE file; third-party licenses stay listed', () => {
  const lic = read('LICENSE');
  assert.match(lic, /SPDX-License-Identifier: Apache-2\.0 OR GPL-3\.0-only/);
  assert.match(lic, /LICENSE-APACHE/);
  assert.match(lic, /LICENSE-GPL/);
  assert.match(lic, /Copyright 2026 the Lattice developers/);
  const apache = read('LICENSE-APACHE');
  assert.match(apache, /^\s*Apache License\s+Version 2\.0, January 2004/);
  assert.match(apache, /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION/);
  assert.match(apache, /Copyright 2026 the Lattice developers/);
  assert.doesNotMatch(apache, /\[yyyy\]|Permission is hereby granted/);
  const gpl = read('LICENSE-GPL');
  assert.match(gpl, /^\s*GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
  assert.match(gpl, /END OF TERMS AND CONDITIONS/);
  assert.match(read('NOTICE'), /^Lattice\nCopyright 2026 the Lattice developers/);
  assert.match(read('NOTICE'), /Apache-2\.0 OR GPL-3\.0-only/);
  const readme = read('README.md');
  assert.match(readme, /\[Apache License 2\.0\]\(LICENSE-APACHE\)/);
  assert.match(readme, /\[GNU General Public License v3\]\(LICENSE-GPL\)/);
  assert.match(read('.github/CONTRIBUTING.md'), /Apache License 2\.0 or the GNU General Public License v3/);
  const tpn = read('THIRD_PARTY_NOTICES.txt');
  assert.match(tpn, /Apache License 2\.0 or the GNU GPL v3/);
  assert.match(tpn, /Holehe[^\n]*GPL-3\.0/);
  assert.match(tpn, /not bundled as linked code/);
  assert.doesNotMatch(tpn, /Lattice's own code is under the MIT/);
});
