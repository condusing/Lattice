'use strict';
// Archive (Wayback) snapshots for deleted links (shared/wayback.js). Offline:
// mock fetch answers only, no network.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const WB = require('../shared/wayback.js');
const fpRun = (profiles) => ({ source: 'username', query: 'wb-test', data: { sources: [], local: { profileFingerprints: { profiles } } } });
const answer = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const snap = (ts, status) => ({ url: 'https://example.test/wb', archived_snapshots: { closest: { available: true, url: 'http://web.archive.org/web/' + ts + '/https://example.test/wb', timestamp: ts, status: status || '200' } } });

test('gone links: only profiles that answered 404 or 410, clean http(s) URLs, deduplicated and capped', () => {
  const profiles = [
    { site: 'Alpha', url: 'https://alpha.example/wb', status: 'unknown', reason: 'http_404' },
    { site: 'Beta', url: 'https://beta.example/wb', status: 'unknown', reason: 'http_410' },
    { site: 'Dup', url: 'https://alpha.example/wb', status: 'unknown', reason: 'http_404' },
    { site: 'Busy', url: 'https://busy.example/wb', status: 'unknown', reason: 'http_503' },
    { site: 'Timeout', url: 'https://t.example/wb', status: 'unknown', reason: 'timeout' },
    { site: 'Read', url: 'https://read.example/wb', status: 'read' },
    { site: 'Creds', url: 'https://u:p@c.example/wb', status: 'unknown', reason: 'http_404' },
    { site: 'Js', url: 'javascript:alert(1)', status: 'unknown', reason: 'http_404' }, null,
  ];
  assert.deepEqual(WB.goneLinks(fpRun(profiles)).map((x) => [x.site, x.answer]), [['Alpha', 404], ['Beta', 410]]);
  assert.equal(WB.goneLinks(fpRun(Array.from({ length: 20 }, (_, i) => ({ url: 'https://g' + i + '.example/', status: 'unknown', reason: 'http_404' })))).length, WB.MAX);
  assert.deepEqual(WB.goneLinks(null), []);
  assert.equal(WB.calendarUrl('https://alpha.example/wb'), 'https://web.archive.org/web/*/https://alpha.example/wb');
  assert.equal(WB.calendarUrl('ftp://x.example/'), null);
});

test('availability answers: a 2xx capture is a copy; an archived error page or no capture is "none"; a bad shape throws', () => {
  assert.deepEqual(WB.parseAvailable(snap('20190405063012')), { state: 'archived', snapshot: { url: 'https://web.archive.org/web/20190405063012/https://example.test/wb', timestamp: '20190405063012', date: '2019-04-05' } });
  assert.deepEqual(WB.parseAvailable(snap('20190405063012', '404')), { state: 'none', archivedError: 404 });
  assert.deepEqual(WB.parseAvailable({ url: 'x', archived_snapshots: {} }), { state: 'none' });
  for (const bad of [null, [], { foo: 1 }, { archived_snapshots: { closest: { available: true, url: 'https://evil.example/web/2019/', timestamp: '20190405', status: '200' } } }, { archived_snapshots: { closest: { available: true, url: 'https://web.archive.org/web/20191340/x', timestamp: '20191340', status: '200' } } }]) assert.throws(() => WB.parseAvailable(bad), /Wayback/);
});

test('lookup: archived, none, rate limit, HTTP error, bad JSON and thrown fetch; failures are unknown, never negative', async () => {
  const links = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => ({ url: 'https://' + k + '.example/wb', site: k.toUpperCase(), answer: 404 }));
  const seen = [];
  const fetchMock = async (u) => {
    seen.push(u);
    const k = decodeURIComponent(u.split('url=')[1]).slice(8, 9);
    if (k === 'a') return answer(200, snap('20180101000000'));
    if (k === 'b') return answer(200, { archived_snapshots: {} });
    if (k === 'c') return answer(429, '');
    if (k === 'd') return answer(503, '');
    if (k === 'e') return answer(200, '<html>');
    throw new Error('network');
  };
  const out = await WB.lookup(links, fetchMock, { now: 'mock' });
  assert.deepEqual(out.items.map((x) => [x.site, x.state, x.reason || null]), [['A', 'archived', null], ['B', 'none', null], ['C', 'unknown', 'rate_limited'], ['D', 'unknown', 'http_503'], ['E', 'unknown', 'error'], ['F', 'unknown', 'error']]);
  assert.deepEqual(out.counts, { links: 6, archived: 1, none: 1, unknown: 4 });
  assert.ok(seen.every((u) => u.startsWith('https://archive.org/wayback/available?url=https%3A%2F%2F')));
  const ac = new AbortController(); ac.abort();
  const cancelled = await WB.lookup(links.slice(0, 2), fetchMock, { signal: ac.signal });
  assert.deepEqual(cancelled.items.map((x) => x.state + ':' + x.reason), ['unknown:cancelled', 'unknown:cancelled']);
  assert.deepEqual((await WB.lookup(links.slice(0, 1), null)).items[0].state, 'unknown');
});

test('saved data is re-validated; rendering escapes and links only archive URLs; exports carry the section', async () => {
  const w = await WB.lookup([{ url: 'https://a.example/<b>', site: '<img src=x onerror=1>', answer: 404 }], async () => answer(200, snap('20200202020202')));
  const r = { source: 'username', data: { local: { waybackSnapshots: w } } };
  const v = WB.forRun(r), h = WB.sectionHtml(v);
  assert.equal(v.items[0].state, 'archived');
  assert.doesNotMatch(h, /<img|<b>/);
  assert.match(h, /href="https:\/\/web\.archive\.org\/web\/20200202020202\//);
  assert.match(WB.markdownSection(v), /^## Archived copies/);
  assert.match(WB.htmlSection(v), /Captured 2020-02-02/);
  const forged = WB.forRun({ data: { local: { waybackSnapshots: { items: [{ url: 'https://a.example/', state: 'archived', snapshot: { url: 'https://evil.example/x', timestamp: '2020' } }, { url: 'javascript:1', state: 'archived' }] } } } });
  assert.deepEqual(forged.items.map((x) => x.state), ['unknown']);
  assert.equal(WB.forRun({ data: { local: {} } }), null);
  assert.equal(WB.sectionHtml(null), '');
});

test('wired into fingerprints, renderer, Changes view, exports and asset list', () => {
  assert.match(read('lattice.html'), /<script src="shared\/wayback\.js"><\/script>/);
  assert.match(read('server/frontend-assets.cjs'), /"\/shared\/wayback\.js": "shared\/wayback\.js"/);
  assert.match(read('frontend/modules/profile-fingerprints.js'), /LatticeWayback[\s\S]*waybackSnapshots = await WB\.lookup/);
  for (const f of ['frontend/workbench/result-renderer.js', 'frontend/workbench/exports-and-ai.js', 'frontend/features/html-report.js', 'frontend/insights/leads-and-changes.js']) assert.match(read(f), /LatticeWayback/, f);
  assert.ok(require('../server/catalog/registry.cjs') && /archive\.org/.test(read('server/catalog/registry.cjs')), 'archive.org stays an allowed proxy host');
});
