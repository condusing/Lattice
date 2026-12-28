'use strict';
// Whole-case HTML report (frontend/features/case-report.js), built with the
// per-run report's own esc/valueBlock helpers (frontend/features/html-report.js).
// Offline; synthetic data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const CR = require('../frontend/features/case-report.js');

// The per-run report's helpers, loaded the way the app loads them.
function reportKit() {
  const factories = [];
  const window = { __LatticeFrontend: { register: (name, f) => { if (name === 'advanced') factories.push(f); } } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'frontend/features/html-report.js'), 'utf8'), { window });
  const state = Object.create(null);
  factories.forEach((f) => f(state)());
  assert.equal(typeof window.LatticeReportKit.esc, 'function');
  assert.equal(window.LatticeReportKit.esc, state.esc);
  return window.LatticeReportKit;
}
const KIT = reportKit();
const AT = Date.UTC(2027, 0, 5, 9, 30);
const XSS = '"><img src=x onerror=alert(1)><script>alert(2)</script>';

function fixture() {
  const runs = [
    { id: 'run-1', at: AT, module: 'email', query: 'alex@example.com', status: 'PARTIAL', data: 3, empty: 1, unavailable: 1, notChecked: 0, findingDetailsSaved: true,
      sourceStatus: [{ name: 'XposedOrNot email exposure check', group: 'data' }, { name: 'EmailRep', group: 'unavailable' }, { name: 'GitHub', group: 'data' }],
      breaches: [{ name: 'ExampleForum', date: '2021-03-01', added: '2021-04-01', categories: ['Email addresses', 'Passwords'], providers: ['XposedOrNot'], sources: ['XposedOrNot email exposure check'] }],
      findings: {
        observed: [{ category: 'observed', title: 'Structured result returned', source: 'GitHub', observation: 'Returned fields — Login: alexr; password: hunter2; token=abc123secret; hash $2b$12$abcdefghijklmnopqrstuv', observedAt: new Date(AT).toISOString(), links: [{ label: 'Profile', url: 'https://code.example.com/alexr' }, { label: 'bad', url: 'javascript:alert(3)' }] }],
        exposure: [{ category: 'exposure', title: 'Cross-module breach exposure context returned', source: 'XposedOrNot email exposure check', observation: 'Returned fields — Breaches: 1 entry', observedAt: new Date(AT).toISOString(),
          rawData: { records: [{ provider: 'XposedOrNot', breachName: 'ExampleForum', password: 'hunter2', passwordHash: '5f4dcc3b5aa765d61d8327deb882cf99', cookies: 'sid=stolen-cookie-value', stealerLog: 'machine-dump' }] } }],
        candidates: [{ category: 'candidate', title: 'Unverified profile candidates returned', source: 'Username URL-status catalog', observation: XSS, observedAt: new Date(AT).toISOString(), links: [{ label: XSS, url: 'https://forum.example.com/u/alexr?x="><b>' }] }],
        coverage: {} } },
    { id: 'run-2', at: AT + 86400000, module: 'email', query: 'alex@example.com', status: 'COMPLETE', data: 2, empty: 0, unavailable: 0, notChecked: 0, findingDetailsSaved: false, findings: { observed: [], exposure: [], candidates: [], coverage: {} } },
    { id: 'run-3', at: AT, module: 'username', query: 'alexr_demo', status: 'PARTIAL', data: 1, empty: 0, unavailable: 0, notChecked: 1, findingDetailsSaved: true, sourceStatus: [{ name: 'GitHub user API', group: 'data' }, { name: 'Keybase', group: 'not_checked' }],
      findings: { observed: [], exposure: [], candidates: [{ title: 'Unverified profile candidates returned', source: 'Username URL-status catalog', observation: 'ExampleCode', observedAt: new Date(AT).toISOString() }], coverage: {} } },
    // An older run saved before source names were recorded.
    { id: 'run-4', at: AT, module: 'ip', query: XSS, status: 'COMPLETE', data: 4, empty: 2, unavailable: 1, notChecked: 3, findingDetailsSaved: true,
      findings: { observed: [], exposure: [{ title: 'Breach context', source: 'Old provider', rawData: { records: [{ breachName: 'LegacyLeak', breachDate: '2019-01-01', provider: 'Old provider', password: 'old-secret-pass', hash: 'e99a18c428cb38d5f260853678922e03' }] } }], candidates: [], coverage: {} } },
  ];
  const dossier = { entities: [{ key: 'email:alex@example.com', value: 'alex@example.com' }, { key: 'username:alexr_demo', value: 'alexr_demo' }],
    relationships: [{ source: 'email:alex@example.com', target: 'username:alexr_demo', type: 'same-handle-pattern', classification: 'inferred', confidence: { label: 'Low', score: 22 } },
      { source: 'email:alex@example.com', target: 'username:alexr_demo', type: XSS, classification: 'candidate', confidence: { label: 'Low', score: 10 } }] };
  return { caseRecord: { id: 'case-1', title: 'Case ' + XSS, runIds: ['run-1', 'run-2', 'run-3', 'run-4', 'gone-run'] }, runs, missingRunIds: ['gone-run'], dossier, version: '1.1.0', now: AT + 2 * 86400000 };
}
const HTML = CR.build(fixture(), KIT);
// A compact "does not match" for a long document: reports only the surroundings.
const none = (re, msg) => { const i = HTML.search(re); assert.ok(i < 0, (msg || 'unexpected ' + re) + (i < 0 ? '' : ' near: ' + HTML.slice(Math.max(0, i - 60), i + 60))); };

test('escaping: titles, queries, findings, link labels and relationship types cannot inject markup', () => {
  none(/<script/i, 'no script element at all');
  none(/<img/i);
  assert.ok(!HTML.includes('?x="'), 'no attribute break-out from a link URL');
  none(/<[^>]*\son[a-z]+=/i, 'no event-handler attribute on any element');
  none(/javascript:/i, 'unsafe link dropped');
  assert.match(HTML, /&lt;script&gt;alert\(2\)&lt;\/script&gt;/, 'shown as text');
  assert.match(HTML, /<title>Case &quot;&gt;&lt;img/, 'title escaped');
  assert.match(HTML, /href="https:\/\/forum\.example\.com\/u\/alexr\?x=%22%3E%3Cb%3E"/, 'link URL normalised and attribute-safe');
  // Every attribute value is quoted and contains no raw quote or angle bracket.
  for (const m of HTML.matchAll(/\s(href|class|lang|name|content|charset|data-l)="([^"]*)"/g)) assert.doesNotMatch(m[2], /[<>]/, m[0]);
});

test('no credential fields: breach metadata only; credential-like text in summaries is removed', () => {
  for (const secret of ['hunter2', 'abc123secret', '$2b$12$abcdefghijklmnopqrstuv', '5f4dcc3b5aa765d61d8327deb882cf99', 'stolen-cookie-value', 'machine-dump', 'old-secret-pass', 'e99a18c428cb38d5f260853678922e03'])
    assert.ok(!HTML.includes(secret), 'leaked ' + secret);
  assert.match(HTML, /password: \[removed\]/);
  assert.match(HTML, /ExampleForum/);
  assert.match(HTML, /LegacyLeak/, 'older runs: breach name from allowlisted record fields');
  assert.match(HTML, /2021-03-01/);
  assert.match(HTML, /Passwords/, 'a data category name is metadata, not a credential');
  none(/passwordHash|stealerLog|cookies/i);
  assert.match(HTML, /Credential contents, hashes and stealer data are never collected or included/);
  const brs = CR.breachesOf(fixture().runs[3]);
  assert.deepEqual(Object.keys(brs[0]).sort(), ['added', 'categories', 'date', 'name', 'providers']);
});

test('disclaimer present: leads, not proof; unavailable is unknown', () => {
  assert.match(HTML, /Source results are leads, not identity verification/);
  assert.match(HTML, /unavailable sources are unknown, not negative/);
  assert.match(HTML, /not established links or identities/);
  assert.match(HTML, /Unavailable \(unknown\)/);
  assert.match(HTML, /Finding details were not saved for this run/);
});

test('self-contained: no external assets, scripts or frames; CSP blocks loading; prints and fits 390px', () => {
  assert.ok(!/<[^>]*\ssrc=/i.test(HTML), 'no src attribute on any element');
  none(/<link\b/i);
  none(/<(iframe|object|embed|video|audio|picture|source|base)\b/i);
  none(/url\(|@import|@font-face/i);
  assert.match(HTML, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:/);
  // The only URLs are source links on anchors (http/https), never assets.
  const urls = [...HTML.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);
  const hrefs = new Set([...HTML.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')));
  for (const u of urls) assert.ok([...hrefs].some((h) => h.startsWith(u) || u.startsWith(h)) || /Returned fields|example\.(com|net|org)/.test(u), 'unexpected URL ' + u);
  assert.match(HTML, /@media print\{/);
  assert.match(HTML, /@page\{margin/);
  assert.match(HTML, /break-inside:avoid/);
  assert.match(HTML, /@media \(max-width:600px\)/);
  assert.match(HTML, /name="viewport" content="width=device-width, initial-scale=1"/);
  const src = fs.readFileSync(path.join(root, 'frontend/features/case-report.js'), 'utf8');
  assert.doesNotMatch(src, /jspdf|pdfmake|html2canvas|pdf-lib/i, 'no PDF library');
});

test('all subjects included, with cover, summary counts, relationships and the sources appendix', () => {
  assert.match(HTML, /Lattice case report/);
  assert.match(HTML, /Lattice 1\.1\.0/);
  assert.match(HTML, /Generated 2027-01-07 09:30 UTC/);
  assert.match(HTML, /3 subjects/);
  assert.match(HTML, /4 saved runs/);
  assert.match(HTML, /alex@example\.com/);
  assert.match(HTML, /alexr_demo/);
  assert.match(HTML, /&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;/, 'the IP subject with a hostile query is still listed');
  assert.equal((HTML.match(/<article class="subject">/g) || []).length, 3);
  assert.match(HTML, /<th>Observed<\/th><td>1<\/td>/);
  assert.match(HTML, /<th>Provider-reported<\/th><td>2<\/td>/);
  assert.match(HTML, /<th>Inferred<\/th><td>1 /, 'inferred links from the case graph');
  assert.match(HTML, /<th>Candidate<\/th><td>2<\/td>/);
  assert.match(HTML, /Relationships · 2/);
  assert.match(HTML, /class="pill c-candidate">Candidate</);
  assert.match(HTML, /1 linked run is no longer in History/);
  assert.match(HTML, /Appendix · sources checked/);
  assert.match(HTML, /Keybase<\/td><td data-l="Status"><span class="g-not_checked">Not checked/);
  assert.match(HTML, /Source names were not saved for 2 older runs/);
  assert.match(CR.fileName('Demo: forum tip', AT), /^lattice-case-report-demo-forum-tip-2027-01-05\.html$/);
  for (const b of [Buffer.from('TWlzc291cmk=', 'base64').toString(), Buffer.from('S2Fuc2FzIENpdHk=', 'base64').toString()]) assert.ok(!HTML.includes(b), 'no banned term');
});
