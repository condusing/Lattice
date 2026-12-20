'use strict';
// Email "Registered on" and Username cross-catalog merge. Offline only:
// frontend files run in a vm sandbox with stubbed engine helpers and a fetch
// spy; server adapters run against fake runners. Synthetic data throughout.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

function sandbox(fetchImpl) {
  const factories = [];
  const fetchCalls = [];
  const box = {
    console, URL, TextEncoder, setTimeout, clearTimeout, AbortController,
    crypto: globalThis.crypto,
    fetch: async (...args) => { fetchCalls.push(args); if (!fetchImpl) throw new Error('unexpected fetch'); return fetchImpl(...args); },
    __LatticeFrontend: { register: (name, f) => factories.push({ name, f }) },
    LatticeProviderAdapters: { profileSites: () => [], usernameApiNames: () => new Set() },
  };
  box.window = box;
  vm.createContext(box);
  for (const f of ['frontend/catalog/username-catalog.js', 'frontend/modules/username.js', 'frontend/modules/email.js', 'frontend/providers/catalog-integrations.js'])
    vm.runInContext(read(f), box, { filename: f });
  const env = { isLocalPage: true, stamp: () => '2026-12-16T00:00:00.000Z' };
  const inits = factories.map((x) => x.f(env));
  inits.forEach((i) => i());
  return { box, env, fetchCalls };
}
function jsonResponse(status, body) { return { ok: status >= 200 && status < 300, status, json: async () => body }; }
const plain = (x) => JSON.parse(JSON.stringify(x));

test('site categories map catalog vocabularies onto one set', () => {
  const { box } = sandbox();
  const c = box.LatticeSiteCategories;
  assert.equal(c.normalize('xx NSFW xx', 'Some site').id, 'adult');
  assert.equal(c.normalize(['ru', 'forum'], 'Board').id, 'forum');
  assert.equal(c.normalize('social_media', 'Twitter').id, 'social');
  assert.equal(c.normalize('public', 'Pornhub').id, 'adult');
  assert.equal(c.normalize('programing', 'Replit').id, 'dev');
  assert.equal(c.normalize(null, 'Unheard-of').id, 'other');
});

test('email normalization handles plus-addressing and Gmail dots without changing what is checked', () => {
  const { box } = sandbox();
  const n = box.LatticeEmailIntel.normalizeAddress('J.Doe+news@googlemail.com');
  assert.equal(n.canonical, 'jdoe@gmail.com');
  assert.equal(n.plusTag, 'news');
  assert.equal(n.changed, true);
  assert.equal(n.consumerProvider, 'Gmail');
  const o = box.LatticeEmailIntel.normalizeAddress('first.last+x@outlook.com');
  assert.equal(o.canonical, 'first.last@outlook.com', 'dots are only ignored by Gmail');
  assert.equal(box.LatticeEmailIntel.normalizeAddress('a@example.org').changed, false);
});

test('provider detection reads MX first, SPF second, and labels consumer vs organization', () => {
  const { box } = sandbox();
  const I = box.LatticeEmailIntel;
  assert.equal(I.detectMailProvider('acme.example', ['aspmx.l.google.com'], null).id, 'google');
  assert.equal(I.detectMailProvider('acme.example', ['aspmx.l.google.com'], null).kind, 'organization');
  assert.equal(I.detectMailProvider('corp.example', ['corp-example.mail.protection.outlook.com'], null).id, 'microsoft');
  assert.equal(I.detectMailProvider('gmail.com', ['gmail-smtp-in.l.google.com'], null).kind, 'consumer');
  const spf = I.parseSpf([{ data: '"v=spf1 include:spf.protection.outlook.com include:sendgrid.net -all"' }]);
  assert.deepEqual(plain(spf.includes), ['spf.protection.outlook.com', 'sendgrid.net']);
  assert.equal(spf.allPolicy, 'fail (strict)');
  const gw = I.detectMailProvider('corp.example', ['eu-smtp-inbound-1.mimecast.com'], spf);
  assert.equal(gw.id, 'microsoft');
  assert.match(gw.label, /behind Mimecast/);
  assert.deepEqual(plain(gw.bulkSenders), ['SendGrid']);
  const d = I.parseDmarc([{ data: 'v=DMARC1; p=quarantine; pct=50; rua=mailto:dmarc@reports.example' }]);
  assert.equal(d.policy, 'quarantine'); assert.equal(d.pct, 50); assert.deepEqual(plain(d.aggregateReportDomains), ['reports.example']);
  assert.equal(I.parseDmarc([]).present, false);
  assert.equal(I.detectMailProvider('x.example', [], null).kind, 'unknown');
});

test('breach summary keeps names, dates and data classes only', () => {
  const { box } = sandbox();
  const sources = [
    { name: 'XposedOrNot email exposure check', status: 'ok', data: { exposureStatus: 'positive', records: [{ provider: 'XposedOrNot', breachName: 'ExampleBreach', breachDate: null, exposedDataCategories: null, password: 'hunter2', passwordHash: 'abc123' }] } },
    { name: 'Have I Been Pwned breach search', status: 'ok', data: { records: [{ provider: 'Have I Been Pwned', breachName: 'examplebreach', breachDate: '2019-01-01', exposedDataCategories: ['Email addresses', 'Passwords'], sessionCookie: 'sid=1' }] } },
    { name: 'IntelBase.is email intelligence', status: 'not_configured', data: null },
  ];
  const s = box.LatticeEmailIntel.summarizeBreaches(sources);
  assert.equal(s.breachCount, 1, 'case-insensitive merge across providers');
  assert.equal(s.breaches[0].date, '2019-01-01');
  assert.deepEqual(plain(s.breaches[0].providers), ['XposedOrNot', 'Have I Been Pwned']);
  assert.deepEqual(Object.keys(s.breaches[0]).sort(), ['addedDate', 'dataClasses', 'date', 'name', 'providers']);
  const text = JSON.stringify(s);
  assert.doesNotMatch(text, /hunter2|abc123|sid=1/);
  assert.equal(s.status, 'exposed');
  assert.equal(box.LatticeEmailIntel.summarizeBreaches([]).status, 'unknown', 'no provider checked is unknown, not clean');
});

function holeheSource(status = 'ok') {
  return { name: 'Holehe email checks', status, completedAt: 'now', data: { catalogCount: 5, results: [
    { platform: 'twitter', state: 'reported', contract: 'content', attempted: true, method: 'm', reason: 'content', category: 'social_media', domain: 'twitter.com' },
    { platform: 'pornhub', state: 'reported', contract: 'content', attempted: true, method: 'm', reason: 'content', category: 'porn', domain: 'pornhub.com' },
    { platform: 'spotify', state: 'negative', contract: 'content', attempted: true, method: 'm', reason: 'content', category: 'music' },
    { platform: 'amazon', state: 'unknown', contract: 'content', attempted: true, method: 'Provider rate-limited the check; unknown', reason: 'rate_limited', category: 'shopping' },
    { platform: 'nike', state: 'unknown', contract: 'status', attempted: true, method: 'Status-only module', category: 'products' },
    { platform: 'facebook', state: 'unknown', contract: 'content', attempted: false, method: 'Module unavailable', category: 'social_media' },
  ] } };
}

test('Registered on merges Holehe with provider reports, groups by category and counts honestly', () => {
  const { box } = sandbox();
  const sources = [
    holeheSource(),
    { name: 'IntelBase.is email intelligence', status: 'ok', data: { registeredServices: ['Twitter', 'Duolingo'] } },
    { name: 'Gravatar public profile', status: 'ok', data: { displayName: 'Synthetic', profile: 'https://gravatar.com/synthetic' } },
    { name: 'GitHub public email search', status: 'ok', data: { users: [{ login: 'synthetic', profile: 'https://github.com/synthetic' }] } },
  ];
  const reg = plain(box.LatticeEmailIntel.buildRegistrations(sources, 'synthetic@example.com'));
  const by = Object.fromEntries(reg.sites.map((x) => [x.site, x]));
  assert.equal(by.Twitter.state, 'reported');
  assert.equal(by.Twitter.confidence, 'high');
  assert.equal(by.Twitter.agreeingSources, 2, 'Holehe and IntelBase agree on one row');
  assert.equal(by.Twitter.category, 'social');
  assert.equal(by.Pornhub.category, 'adult');
  assert.equal(by.Duolingo.confidence, 'medium');
  assert.equal(by.Gravatar.confidence, 'high');
  assert.equal(by.GitHub.confidence, 'low');
  assert.equal(by.Spotify.state, 'negative');
  assert.equal(by.Amazon.state, 'unknown');
  assert.deepEqual(by.Amazon.unknownReasons, ['rate_limited']);
  assert.deepEqual(by.Nike.unknownReasons, ['status_only']);
  assert.equal(by.Facebook.state, 'not_checked');
  assert.deepEqual(reg.counts, { checked: 8, registered: 5, notRegistered: 1, unknown: 2, notChecked: 1, highConfidence: 3 });
  assert.ok(reg.groups.some((g) => g.id === 'social' && g.sites.includes('Twitter')));
  assert.equal(reg.holehe.state, 'ok');
});

test('unavailable Holehe is unknown, never negative, and carries setup guidance', async () => {
  const { box, env, fetchCalls } = sandbox(async (url) => { assert.equal(url, '/holehe-check'); return jsonResponse(503, { error: 'Holehe is not installed.', code: 'HOLEHE_NOT_INSTALLED' }); });
  const ctx = { module: 'email', query: 'synthetic@example.com', options: { useHolehe: true }, sources: [], notes: [], links: [], local: {}, log: null };
  await env.holeheLookup(ctx);
  assert.equal(fetchCalls.length, 1);
  const rec = ctx.sources.find((x) => x.name === 'Holehe email checks');
  assert.equal(rec.status, 'unavailable');
  assert.equal(rec.code, 'HOLEHE_NOT_INSTALLED');
  assert.match(rec.setup, /Python 3\.11\.5/);
  assert.equal(ctx.local.registeredOn.counts.notRegistered, 0);
  assert.equal(ctx.local.registeredOn.holehe.state, 'unavailable');
  assert.match(ctx.local.registeredOn.holehe.setup, /start\.bat/);
});

test('Local-only sends nothing from Holehe or any catalog pass, and the merged views still build', async () => {
  const { env, fetchCalls } = sandbox();
  const email = { module: 'email', query: 'a@example.com', options: { localOnly: true, useHolehe: true }, sources: [], notes: [], links: [], local: {} };
  await env.holeheLookup(email);
  assert.ok(email.local.registeredOn);
  assert.equal(email.local.registeredOn.holehe.state, 'not_run');
  const user = { module: 'username', query: 'synthetic', options: { localOnly: true, useWmn: true, useMaigret: true, useSherlock: true }, sources: [], notes: [], links: [], local: { usernameVariants: { generated: [{ username: 'synthetic_' }] } } };
  await env.wmnLookup(user); await env.integratedCatalogLookup(user, 'maigret'); await env.integratedCatalogLookup(user, 'sherlock');
  assert.equal(fetchCalls.length, 0);
  assert.equal(user.sources.length, 0);
  assert.equal(user.local.siteSummary.counts.found, 0);
});

test('email module: provider, mail policy, canonical pivot and graph links (stubbed transport)', async () => {
  const { env } = sandbox();
  const dns = { MX: { dnsStatus: 0, records: [{ type: 15, data: '1 aspmx.l.google.com.' }] }, A: { dnsStatus: 0, records: [] }, AAAA: { dnsStatus: 0, records: [] } };
  Object.assign(env, {
    emailQuery: (q) => q,
    dnsQuery: async (ctx, name, type) => type === 'TXT' ? { dnsStatus: 0, records: [{ data: name.startsWith('_dmarc') ? 'v=DMARC1; p=none' : 'v=spf1 include:_spf.google.com ~all' }] } : dns[type],
    cloudflareDns: async () => null,
    source: async (ctx, name, url, opts, transform) => {
      const fixtures = {
        'XposedOrNot email exposure check': { breaches: [['SyntheticBreach']] },
        'GitHub public email search': { total_count: 1, items: [{ login: 'synth', html_url: 'https://github.com/synth' }] },
      };
      const rec = { name, status: 'empty', data: null };
      ctx.sources.push(rec);
      if (fixtures[name]) { rec.data = transform(fixtures[name]); rec.status = rec.data ? 'ok' : 'empty'; }
      return rec.data;
    },
    keyed: async () => null, optionalKeyHeaders: async () => ({}), keyedPost: async () => null, omitted: () => {}, link: () => {},
    enrichProfileSources: async () => {},
    parseXon: (d, q) => ({ breachCategories: d.breaches.flat(), records: d.breaches.flat().map((n) => ({ provider: 'XposedOrNot', queriedIdentifier: q, breachName: n, breachDate: null, exposedDataCategories: null })) }),
    parseHibp: () => null, parseIntelbase: () => null,
    isLocalPage: false,
  });
  env.gravatarCheck = async () => null;
  const ctx = { module: 'email', query: 'J.Doe+x@acme.example', options: {}, sources: [], notes: [], links: [], local: {}, key: async () => null };
  await env.email(ctx);
  const l = plain(ctx.local);
  assert.equal(l.mailProvider.id, 'google');
  assert.equal(l.mailProvider.kind, 'organization');
  assert.equal(l.mailPolicy.spf.allPolicy, 'softfail');
  assert.equal(l.mailPolicy.spoofable, true);
  assert.equal(l.addressNormalization.canonical, 'j.doe@acme.example');
  assert.equal(l.breachExposure.breachCount, 1);
  assert.ok(l.registeredOn.sites.some((x) => x.site === 'GitHub' && x.confidence === 'low'));
  assert.ok(l.graphLinks.some((x) => x.to.type === 'breach' && x.label === 'exposed in'));
  assert.ok(l.graphLinks.some((x) => x.to.type === 'organization' && x.label === 'mail hosted by'));
  assert.ok(l.graphLinks.some((x) => x.label === 'registered on GitHub'));
  assert.ok(l.entities.domains.includes('acme.example'));
  // Existing hooks other code relies on are unchanged.
  for (const k of ['email', 'domain', 'mxStatus', 'mxHosts', 'disposableDomain']) assert.ok(k in l, k);
  assert.ok(ctx.sources.find((x) => x.name === 'XposedOrNot email exposure check').data.breachCategories.length);
});

test('username variants: separators, digits, case and suffixes, bounded and valid', () => {
  const { box } = sandbox();
  const v = plain(box.LatticeUsernameIntel.generateVariants('John.Doe99', { max: 8 })).map((x) => x.username);
  assert.ok(v.includes('john_doe99') && v.includes('johndoe99'));
  assert.ok(v.includes('john.doe'), 'trailing digits removed');
  assert.ok(v.length <= 8);
  assert.ok(v.every((x) => /^[A-Za-z0-9_.-]{1,64}$/.test(x) && x.toLowerCase() !== 'john.doe99'));
  assert.deepEqual(plain(box.LatticeUsernameIntel.generateVariants('bad handle!')), []);
  assert.ok(plain(box.LatticeUsernameIntel.generateVariants('JaneSmith', { max: 3 })).some((x) => x.username === 'jane_smith'));
});

test('username merge: one row per site, agreeing-source confidence, status-only flagged low, conflicts downgraded', () => {
  const { box } = sandbox();
  const sources = [
    { name: 'GitHub', status: 'ok', data: { login: 'synth', url: 'https://github.com/synth' } },
    { name: 'Keybase', status: 'empty', data: null },
    { name: 'WhatsMyName content checks', status: 'ok', data: { results: [
      { id: 1, name: 'GitHub', status: 'candidate', url: 'https://github.com/synth', category: 'coding', evidence: 'content_marker' },
      { id: 2, name: 'Mixcloud', status: 'candidate', url: 'https://www.mixcloud.com/synth/', category: 'music', evidence: 'content_marker' },
      { id: 3, name: 'BlockedSite', status: 'blocked', url: 'https://blocked.example/synth' },
    ] } },
    { name: 'Maigret catalog checks', status: 'ok', data: { results: [
      { id: 10, name: 'Github', status: 'candidate', url: 'https://github.com/synth', evidence: 'status_only', tags: ['coding'] },
      { id: 11, name: 'OnlyStatus', status: 'candidate', url: 'https://onlystatus.example/synth', evidence: 'status_only', tags: ['forum'] },
      { id: 12, name: 'MixCloud', status: 'candidate', url: 'https://mixcloud.com/synth', evidence: 'content_marker' },
    ] } },
    { name: 'Sherlock catalog checks', status: 'ok', data: { results: [
      { id: 20, name: 'Mixcloud', status: 'not_found', url: 'https://www.mixcloud.com/synth/' },
      { id: 21, name: 'BlockedSite', status: 'unavailable' },
    ] } },
  ];
  const local = { catalogScan: { candidateMatches: [{ site: 'GitHub', category: 'dev', url: 'https://github.com/synth', confidence: 'probable', evidence: { title: 'x' } }], likelyAbsent: ['Keybase'] } };
  const sum = plain(box.LatticeUsernameIntel.mergeSites({ query: 'synth', sources, local }));
  const by = Object.fromEntries(sum.sites.map((x) => [x.site, x]));
  assert.equal(sum.sites.filter((x) => x.site.toLowerCase() === 'github').length, 1, 'GitHub/Github merged');
  assert.equal(by.GitHub.agreeingSources, 4);
  assert.equal(by.GitHub.confidence, 'high');
  assert.equal(by.GitHub.category, 'dev');
  assert.equal(by.OnlyStatus.confidence, 'low');
  assert.equal(by.OnlyStatus.statusOnly, true);
  assert.equal(by.Mixcloud.conflict, true, 'Sherlock disagrees');
  assert.equal(by.Mixcloud.confidence, 'medium', 'two content matches downgraded one tier by the conflict');
  assert.equal(by.BlockedSite.status, 'unknown', 'blocked/unavailable never negative');
  assert.equal(by.Keybase, undefined, 'not-found rows are counted, not stored');
  assert.equal(sum.counts.notFound, 1);
  const links = plain(box.LatticeUsernameIntel.buildGraphLinks('synth', sum));
  assert.ok(links.every((l) => l.from.type === 'alias' && l.to.type === 'url'));
  assert.ok(links.some((l) => l.label === 'profile on GitHub' && l.kind === 'provider'));
});

test('catalog passes attach evidence/category and rebuild the merged view after Sherlock', async () => {
  const fetchImpl = async (url, opts) => {
    if (url === '/wmn-catalog') return jsonResponse(200, { totalDefinitions: 2, sites: [{ id: 1, name: 'Mixcloud', category: 'music' }, { id: 2, name: 'Down', category: 'social' }] });
    if (url === '/wmn-probe') { const b = JSON.parse(opts.body); if (b.id === 2) return jsonResponse(502, {}); return jsonResponse(200, { id: 1, name: 'Mixcloud', category: 'music', status: b.username === 'synth' ? 'candidate' : 'not_found', url: 'https://www.mixcloud.com/' + b.username + '/' }); }
    if (url.startsWith('/integrated-catalog')) return jsonResponse(200, { totalDefinitions: 1, unsupported: 0, limited: 0, sites: [{ id: 5, name: 'Mixcloud', checkType: 'status_code', method: 'GET', evidence: 'status_only', tags: ['music'] }] });
    if (url === '/integrated-probe') return jsonResponse(200, { id: 5, name: 'Mixcloud', status: 'candidate', url: 'https://www.mixcloud.com/synth/' });
    throw new Error('unexpected ' + url);
  };
  const { env, fetchCalls } = sandbox(fetchImpl);
  const ctx = { module: 'username', query: 'synth', options: { useWmn: true, useMaigret: true, useSherlock: true }, sources: [], notes: [], links: [], local: { usernameVariants: { generated: [{ username: 'synth_' }], checked: false } }, log: null };
  await env.wmnLookup(ctx); await env.integratedCatalogLookup(ctx, 'maigret'); await env.integratedCatalogLookup(ctx, 'sherlock');
  const wmn = ctx.sources.find((x) => x.name === 'WhatsMyName content checks');
  assert.equal(wmn.status, 'ok');
  assert.equal(wmn.data.results.find((x) => x.id === 1).evidence, 'content_marker');
  assert.equal(wmn.data.results.find((x) => x.id === 2).status, 'unavailable');
  const variant = ctx.sources.find((x) => x.name === 'WhatsMyName variant checks');
  assert.ok(variant && variant.data.results.every((x) => x.username === 'synth_'));
  assert.equal(ctx.local.usernameVariants.checked, true);
  // Variant results never count toward the entered handle's WMN candidates.
  assert.equal(wmn.data.results.filter((x) => x.status === 'candidate').length, 1);
  const m = ctx.sources.find((x) => x.name === 'Maigret catalog checks');
  assert.equal(m.data.results[0].evidence, 'status_only');
  assert.deepEqual(plain(m.data.results[0].tags), ['music']);
  const row = ctx.local.siteSummary.sites.find((x) => x.site === 'Mixcloud');
  assert.equal(row.agreeingSources, 3, 'WMN + Maigret + Sherlock');
  assert.equal(row.confidence, 'high');
  assert.ok(fetchCalls.length >= 6);
});

test('server: integrated catalog summary exposes evidence kind and tags; WMN profile URLs are https', () => {
  const ic = require('../server/integrated-catalogs.cjs');
  assert.equal(ic.evidenceKind('message', false), 'content_marker');
  assert.equal(ic.evidenceKind('message', true), 'absence_marker');
  assert.equal(ic.evidenceKind('status_code', false), 'status_only');
  assert.equal(ic.evidenceKind('response_url', false), 'redirect');
  const s = ic.summary('maigret');
  assert.ok(s.sites.every((x) => typeof x.evidence === 'string' && Array.isArray(x.tags) && x.tags.length <= 4));
  for (const key of ['id', 'name', 'checkType', 'method']) assert.ok(key in s.sites[0], key);
  const w = require('../server/wmn.cjs');
  const u = w.profileUrl(w.sites[0].id, 'synthetic');
  assert.match(u, /^https:\/\//);
  assert.equal(w.profileUrl(w.sites[0].id, 'bad handle'), null);
});

test('server: Holehe adapter keeps bounded display metadata and drops anything else', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-holehe-'));
  const response = JSON.stringify({ results: [
    { platform: 'twitter', state: 'reported', contract: 'content', attempted: true, method: 'm', reason: 'content', category: 'social_media', domain: 'twitter.com', emailrecovery: 'ex****@gmail.com', phoneNumber: '+1 ** 99' },
    { platform: 'odd', state: 'unknown', contract: 'status', attempted: true, method: 'm', reason: 'weird', category: 'Bad Category!', domain: 'not a domain' },
  ], catalogCount: 2, contractCounts: { content: 1, status: 1, excluded: 0 }, notChecked: 0, rejected: 0 });
  const file = path.join(dir, process.platform === 'win32' ? 'fake.cmd' : 'fake');
  if (process.platform === 'win32') fs.writeFileSync(file, '@echo off\r\nfindstr /r ".*" >nul\r\necho ' + response + '\r\n');
  else fs.writeFileSync(file, "#!/bin/sh\ncat >/dev/null\nprintf '%s\\n' '" + response + "'\n", { mode: 0o700 });
  process.env.LATTICE_HOLEHE_PYTHON = file;
  const { holeheCheck, holeheStatus } = require('../server/holehe.cjs');
  try {
    const r = await holeheCheck('synthetic@example.com');
    assert.deepEqual(r.results[0], { platform: 'twitter', state: 'reported', contract: 'content', attempted: true, method: 'm', reason: 'content', category: 'social_media', domain: 'twitter.com' });
    assert.equal(r.results[1].category, undefined);
    assert.equal(r.results[1].domain, undefined);
    assert.equal(r.results[1].reason, undefined);
    assert.doesNotMatch(JSON.stringify(r), /ex\*\*\*\*|\*\* 99/);
    assert.equal(holeheStatus().installed, true);
  } finally { delete process.env.LATTICE_HOLEHE_PYTHON; fs.rmSync(dir, { recursive: true, force: true }); }
  process.env.LATTICE_HOLEHE_PYTHON = path.join(os.tmpdir(), 'lattice-no-such-python');
  try { const st = require('../server/holehe.cjs').holeheStatus(); assert.equal(st.installed, false); assert.match(st.setup, /Python 3\.11\.5/); }
  finally { delete process.env.LATTICE_HOLEHE_PYTHON; }
});

test('runner source: categories, bounded concurrency and no recovery-hint forwarding', () => {
  const py = read('server/holehe_full_runner.py');
  assert.match(py, /CONCURRENCY=10/);
  assert.match(py, /Semaphore\(CONCURRENCY\)/);
  assert.match(py, /'category':CATEGORIES\.get/);
  assert.doesNotMatch(py, /emailrecovery'\]|phoneNumber'\]/);
  // The redaction module is untouched by these modules.
  assert.doesNotMatch(read('frontend/modules/email.js'), /include_stealer_logs:\s*true/);
  assert.match(read('frontend/modules/email.js'), /include_stealer_logs: false/);
});
