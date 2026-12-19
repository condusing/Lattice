'use strict';
// Timeline sanity checks (shared/timeline.js). Offline only, mock data only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const TL = require('../shared/timeline.js');
const SX = require('../shared/score-explain.js');
const FP = require('../server/profile-fingerprint.cjs');
const NOW = Date.UTC(2026, 5, 1);
const opts = { now: NOW };
const src = (name, data, status) => ({ name, status: status || 'ok', data });

function usernameRun(sources, local) { return { source: 'username', query: 'tl-test', data: { sources, local: local || {} } }; }

test('dates: precision, UTC, and unreadable values are unknown', () => {
  assert.deepEqual([TL.parseDate('2012-06-05').date, TL.parseDate('2012-06-05').precision], ['2012-06-05', 'day']);
  assert.equal(TL.parseDate('2016').precision, 'year');
  assert.equal(TL.parseDate('2019-03').date, '2019-03');
  assert.equal(TL.parseDate('2020-01-01T23:30:00-05:00').date, '2020-01-02', 'converted to UTC');
  assert.equal(TL.parseDate(1325376000).date, '2012-01-01');
  for (const v of [null, '', 'yesterday', '1970-01-01T00:00:00Z', 0, '2020-02-30', '12/05/2019', true, '2200-01-01']) assert.equal(TL.parseDate(v), null, String(v));
  assert.equal(TL.siteKey('Mastodon.social candidate'), 'mastodon');
  assert.equal(TL.siteKey('LinkedIn Scrape'), 'linkedin');
  assert.equal(TL.siteKey('Example Forum'), null);
});

test('username: account before the site existed and future dates are major; a sane run has no flags; missing dates add nothing', () => {
  const ok = TL.forRun(usernameRun([src('GitHub', { login: 'tl-test', createdAt: '2014-02-03T10:00:00Z' }), src('Mastodon.social candidate', { createdAt: '2018-07-01T00:00:00Z' }), src('GitLab', { login: 'x' }), src('Keybase', { createdAt: '2016-01-01' }, 'unknown')]), opts);
  assert.equal(ok.events.length, 2);
  assert.deepEqual(ok.events.map((e) => e.date), ['2014-02-03', '2018-07-01'], 'sorted, YYYY-MM-DD');
  assert.equal(ok.items.length, 0);
  const bad = TL.forRun(usernameRun([src('GitHub', { createdAt: '2005-04-01T00:00:00Z' }), src('Mastodon.social candidate', { createdAt: '2027-01-01T00:00:00Z' })]), opts);
  assert.deepEqual(bad.items.map((x) => x.check + ':' + x.severity).sort(), ['before-site:major', 'future:major']);
  const none = TL.forRun(usernameRun([src('GitLab', { login: 'x' })]), opts);
  assert.deepEqual([none.events.length, none.items.length, TL.sectionHtml(none)], [0, 0, '']);
  assert.deepEqual(TL.forRun(null, opts).events, []);
  assert.deepEqual(TL.forRun({ source: 'username', data: { sources: 'x', local: { profileFingerprints: { profiles: [null, 3] } } } }, opts).events, []);
});

test('email: breach dated before the site existed (major), breach before the account on that site (minor), profile created dates read', () => {
  const r = { source: 'email', query: 'tl@example.test', data: { sources: [], local: {
    breachExposure: { breaches: [{ name: 'LinkedIn', date: '2001-05-05', providers: ['Mock breach index'] }, { name: 'GitHub', date: '2010-03-01', providers: ['Mock breach index'] }, { name: 'Undated', date: null, providers: [] }] },
    profileFingerprints: { profiles: [{ id: 'p1', site: 'GitHub', status: 'read', via: ['GitHub API'], created: '2015-09-09T00:00:00.000Z' }, { id: 'p2', site: 'Lichess', status: 'unknown', created: '2001-01-01' }] } } } };
  const t = TL.forRun(r, opts);
  assert.equal(t.events.length, 3, 'undated breach and unread profile are left out');
  assert.deepEqual(t.items.map((x) => x.check + ':' + x.severity), ['before-site:major', 'breach-before-account:minor']);
  assert.match(t.items[1].text, /older or re-created account/);
  // Year-only breach in the founding year is not before the site existed.
  assert.equal(TL.forRun({ source: 'email', data: { local: { breachExposure: { breaches: [{ name: 'LinkedIn', date: '2003' }] } } } }, opts).items.length, 0);
});

test('Deep Dive: created after last activity (major), first seen after last seen, domain registered after an account using it (minor), linked lifetimes that never overlap (minor)', () => {
  const findings = [{ id: 'f1', kind: 'email', value: 'tl@example.test' }, { id: 'f2', kind: 'domain', value: 'example.test' }, { id: 'f3', kind: 'handle', value: 'tl-test' }, { id: 'f4', kind: 'crypto', value: 'bc1qmock' }, { id: 'f5', kind: 'handle', value: 'gone', excluded: true }];
  const attributes = [
    { label: 'account created', value: '2011-01-01T00:00:00Z', seedId: 'f1', seedValue: 'tl@example.test', source: 'Mock provider' },
    { label: 'registered', value: '2019-04-04T00:00:00Z', seedId: 'f2', seedValue: 'example.test', source: 'Domain registry RDAP' },
    { label: 'account created', value: '2020-06-01T00:00:00Z', seedId: 'f3', seedValue: 'tl-test', source: 'GitHub' },
    { label: 'last seen', value: '2019-01-01T00:00:00Z', seedId: 'f3', seedValue: 'tl-test', source: 'GitHub' },
    { label: 'first seen', value: '2023-02-01T00:00:00Z', seedId: 'f4', seedValue: 'bc1qmock', source: 'Mock chain' },
    { label: 'last seen', value: '2024-02-01T00:00:00Z', seedId: 'f4', seedValue: 'bc1qmock', source: 'Mock chain' },
    { label: 'account created', value: '2001-01-01', seedId: 'f5', seedValue: 'gone', source: 'GitHub' },
    { label: 'registered', value: '2001-01-01', seedId: 'f3', seedValue: 'tl-test', source: 'Other' },
    { label: 'display name', value: 'Mock Person', seedId: 'f3', seedValue: 'tl-test', source: 'GitHub' }];
  const r = { source: 'deep', query: 'tl@example.test', data: { local: { investigation: { findings, attributes, edges: [{ from: 'f3', to: 'f4' }, { from: 'zz', to: 'f4' }] } } } };
  const before = JSON.stringify(r);
  const t = TL.forRun(r, opts);
  assert.equal(JSON.stringify(r), before, 'input not mutated');
  assert.equal(t.events.length, 6, 'excluded findings and non-domain "registered" are left out');
  const checks = t.items.map((x) => x.check + ':' + x.severity).sort();
  assert.deepEqual(checks, ['created-after-activity:major', 'domain-after-account:minor', 'no-overlap:minor']);
  assert.equal(t.items[0].severity, 'major', 'major first');
  assert.ok(t.items.every((x) => x.refs.every((id) => t.events.some((e) => e.id === id))));
});

test('domain: RDAP dates, record changed before registration, expiry in the future is fine', () => {
  const reg = (o) => ({ source: 'ip', query: 'example.test', data: { local: { registration: { domain: 'example.test', source: 'Domain registry RDAP (mock)', ...o } } } });
  const ok = TL.forRun(reg({ registered: '2010-01-01T00:00:00Z', updated: '2025-01-01T00:00:00Z', expires: '2030-01-01T00:00:00Z' }), opts);
  assert.deepEqual([ok.events.length, ok.items.length], [3, 0]);
  const bad = TL.forRun(reg({ registered: '2024-01-01T00:00:00Z', updated: '2020-01-01T00:00:00Z' }), opts);
  assert.deepEqual(bad.items.map((x) => x.check), ['order']);
  assert.equal(TL.forRun({ source: 'phone', data: { local: { registration: { domain: 'x.test', registered: '2010-01-01' } } } }, opts).events.length, 0, 'only domain results read registration');
});

test('Why?: timeline lines are support/caution with no delta; other explanations unchanged; JSON export carries timeline', () => {
  const r = usernameRun([src('GitHub', { createdAt: '2005-04-01T00:00:00Z' })]);
  const withT = SX.forRun(r, { timeline: TL }), without = SX.forRun(r, {});
  const tx = withT.filter((x) => x.kind === 'timeline');
  assert.equal(tx.length, 1);
  assert.equal(tx[0].score, null);
  assert.ok(SX.valid(tx[0]));
  assert.ok(tx[0].lowered.length >= 1 && tx[0].lowered.every((l) => l.delta == null) && tx[0].raised.every((l) => l.delta == null));
  assert.deepEqual(JSON.stringify(withT.filter((x) => x.kind !== 'timeline')), JSON.stringify(without));
  const sane = SX.fromTimeline(TL.forRun(usernameRun([src('GitHub', { createdAt: '2014-01-01T00:00:00Z' }), src('Mastodon.social candidate', { createdAt: '2019-01-01T00:00:00Z' })]), opts), { timeline: TL });
  assert.match(sane.raised[0].text, /support, not scored/);
  assert.equal(SX.fromTimeline(TL.forRun(usernameRun([]), opts)), null);
  globalThis.LatticeTimeline = TL;
  try {
    const x = SX.withExplanations(r, []);
    assert.equal(x.timeline.schema, 'lattice-timeline/1');
    assert.equal(x.timeline.items[0].check, 'before-site');
    assert.equal(SX.withExplanations({ source: 'phone', data: { local: {} } }, []).timeline, undefined);
  } finally { delete globalThis.LatticeTimeline; }
});

test('render and exports escape every string; profile fingerprints read created dates', () => {
  const evil = '<img src=x onerror=alert(1)>"\'&';
  const t = TL.forRun(usernameRun([src(evil, { createdAt: '2014-01-01T00:00:00Z' }), src('GitHub', { createdAt: '2005-01-01' })]), opts);
  const html = TL.sectionHtml(t) + TL.htmlSection(t);
  assert.ok(!/<img/.test(html) && html.includes('&lt;img'));
  assert.match(TL.sectionHtml(t), /class="result-section lt-timeline" data-flags="1"/);
  assert.match(TL.sectionHtml(t), /lt-conflict-card lt-timeline-card/);
  const md = TL.markdownSection(t);
  assert.match(md, /^## Timeline/);
  assert.ok(md.includes('\\<img') && !/[^\\]<img/.test(md));
  assert.match(md, /2005-01-01 Account created: GitHub/);
  const page = '<html><script type="application/ld+json">{"@type":"ProfilePage","dateCreated":"2016-05-04T00:00:00Z","mainEntity":{"@type":"Person","name":"Mock Person"}}</script></html>';
  assert.equal(FP.extractProfile(page, 'https://site.example/u/tl', 'Site').created, '2016-05-04T00:00:00.000Z');
  assert.equal(FP.extractProfile('<script type="application/ld+json">{"@type":"Person","name":"A","dateCreated":"soon"}</script>', 'https://site.example/', 'Site').created, undefined);
});

test('wiring: assets registered, loaded before score-explain, rendered on four result types, in exports; no banned terms', () => {
  assert.match(read('server/frontend-assets.cjs'), /"\/shared\/timeline\.js": "shared\/timeline\.js"/);
  const h = read('lattice.html');
  assert.ok(h.indexOf('shared/timeline.js') > 0 && h.indexOf('shared/timeline.js') < h.indexOf('shared/score-explain.js'));
  const rr = read('frontend/workbench/result-renderer.js');
  assert.match(rr, /r\.source === "username" \|\| r\.source === "email" \|\| r\.source === "ip" \|\| r\.source === "deep"\) \{\s*try \{\s*const TL = window\.LatticeTimeline/);
  assert.match(read('frontend/features/html-report.js'), /TL\.htmlSection\(TL\.forRun\(r\)\)/);
  assert.match(read('frontend/workbench/exports-and-ai.js'), /TL\.markdownSection\(TL\.forRun\(r\)\)/);
  assert.match(read('frontend/styles/results.css'), /\.lt-timeline-list/);
  const banned = [Buffer.from('TWlzc291cmk=', 'base64').toString(), Buffer.from('S2Fuc2FzIENpdHk=', 'base64').toString(), String(800 + 16)];
  for (const f of ['shared/timeline.js', 'tests/lattice-timeline.cjs']) for (const b of banned) assert.ok(!read(f).includes(b), f + ' must not contain a banned term');
});
