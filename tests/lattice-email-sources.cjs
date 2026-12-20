'use strict';
// Offline: the public email exposure/registration sources added to the Email
// module. Parsers keep breach metadata only, directory hits feed "Registered
// on", failures stay unknown, and no new source duplicates the domain of an
// existing email source. Synthetic data throughout; no network.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));
function load() {
  const factories = [];
  const box = { console, URL, TextEncoder, setTimeout, clearTimeout, AbortController, crypto: globalThis.crypto, fetch: async () => { throw new Error('no network'); }, __LatticeFrontend: { register: (_n, f) => factories.push(f) } };
  box.window = box;
  vm.createContext(box);
  for (const f of ['frontend/modules/email.js', 'frontend/providers/breach-context.js']) vm.runInContext(read(f), box, { filename: f });
  const env = { isLocalPage: true, stamp: () => 'Tue 2026-12-15 6:00 PM CST (UTC-06:00)' };
  factories.map((f) => f(env)).forEach((i) => i && i());
  return { env, box };
}
const NEW = { 'email.leakcheck': 'LeakCheck public breach index', 'email.openpgp': 'keys.openpgp.org verified key', 'email.ubuntu-keyserver': 'Ubuntu keyserver OpenPGP key', 'email.orcid': 'ORCID public researcher record' };

test('LeakCheck parser keeps breach names, months and field labels only', () => {
  const { env } = load();
  const out = plain(env.parseLeakCheckPublic({ success: true, found: 3, fields: ['username', 'password', 'phone', '<script>'], sources: [{ name: 'Example.com', date: '2019-04' }, { name: 'Sample Forum', date: '' }, { bogus: 1 }], password: 'hunter2', lines: ['a:b'] }, 'jane@example.org'));
  assert.equal(out.exposureStatus, 'positive');
  assert.deepEqual(out.records.map((r) => [r.provider, r.breachName, r.breachDate]), [['LeakCheck', 'Example.com', '2019-04'], ['LeakCheck', 'Sample Forum', null]]);
  assert.deepEqual(out.exposedFieldNames, ['username', 'password', 'phone']);
  assert.doesNotMatch(JSON.stringify(out), /hunter2|a:b/);
  assert.equal(env.parseLeakCheckPublic({ success: false, error: 'Not found' }, 'x@example.org'), null, 'not found is empty, not an error');
  assert.throws(() => env.parseLeakCheckPublic({ success: false, error: 'Limit reached' }, 'x@example.org'), /schema/, 'other failures stay unknown');
});

test('HKP index parser counts only keys whose user ID carries the exact address', () => {
  const { env } = load();
  const text = ['info:1:3', 'pub:AAAABBBBCCCCDDDDEEEEFFFF0000111122223333:1:4096:1483235450::', 'uid:Jane%20Doe%20%3Cjane@example.org%3E:1483235450::',
    'pub:1111222233334444555566667777888899990000:22:256:1600000000::r', 'uid:Other%20%3Cjanet@example.org%3E:1600000000::'].join('\n');
  const out = plain(env.parseHkpIndex(text, 'Jane@Example.org', 'https://keys.openpgp.org/search?q=x'));
  assert.equal(out.matches, 1);
  assert.equal(out.keys[0].fingerprint, 'AAAABBBBCCCCDDDDEEEEFFFF0000111122223333');
  assert.equal(out.keys[0].created, '2017-01-01');
  assert.deepEqual(out.keys[0].uids, ['Jane Doe <jane@example.org>']);
  assert.deepEqual(out.keys[0].otherUids, []);
  const two = plain(env.parseHkpIndex('pub:AAAABBBBCCCCDDDDEEEEFFFF0000111122223333:1:4096:1483235450::\nuid:Jane%20Doe%20%3Cjane@example.org%3E:::\nuid:Jane%20Doe%20%3Cjd@work.example%3E:::\n', 'jane@example.org'));
  assert.deepEqual(two.keys[0].otherUids, ['Jane Doe <jd@work.example>'], 'other user IDs on a matching key are kept');
  assert.equal(env.parseHkpIndex('info:1:0\n', 'jane@example.org'), null);
});

test('ORCID parser keeps public record ids, names and institutions', () => {
  const { env } = load();
  const out = plain(env.parseOrcidSearch({ 'num-found': 1, 'expanded-result': [{ 'orcid-id': '0000-0002-1825-0097', 'given-names': 'Josiah', 'family-names': 'Carberry', 'institution-name': ['Brown University'], email: ['x'] }] }));
  assert.deepEqual(out.records, [{ orcid: '0000-0002-1825-0097', name: 'Josiah Carberry', institutions: ['Brown University'], otherNames: [], emails: [] }]);
  const more = plain(env.parseOrcidSearch({ 'expanded-result': [{ 'orcid-id': '0000-0002-1825-0097', 'given-names': 'Josiah', 'other-name': ['J. S. Carberry', 7], email: ['Josiah@Example.org', 'not an address'] }] }));
  assert.deepEqual([more.records[0].otherNames, more.records[0].emails], [['J. S. Carberry'], ['josiah@example.org']]);
  assert.equal(out.url, 'https://orcid.org/0000-0002-1825-0097');
  assert.equal(env.parseOrcidSearch({ 'num-found': 0, 'expanded-result': null }), null);
});

test('directory hits are registrations; empty is negative for that directory; errors stay unknown', () => {
  const { box } = load();
  const reg = plain(box.LatticeEmailIntel.buildRegistrations([
    { name: 'keys.openpgp.org verified key', status: 'ok', data: { matches: 1, url: 'https://keys.openpgp.org/search?q=jane%40example.org' } },
    { name: 'Ubuntu keyserver OpenPGP key', status: 'empty', data: null },
    { name: 'ORCID public researcher record', status: 'unavailable', data: null },
  ], 'jane@example.org'));
  const by = Object.fromEntries(reg.sites.map((s) => [s.site, s]));
  assert.equal(by['keys.openpgp.org'].state, 'reported');
  assert.equal(by['keys.openpgp.org'].confidence, 'high');
  assert.equal(by['Ubuntu keyserver'].state, 'negative');
  assert.equal(by.ORCID.state, 'unknown', 'an unavailable directory is unknown, never negative');
});

test('LeakCheck results join the breach summary as metadata', () => {
  const { box } = load();
  const s = plain(box.LatticeEmailIntel.summarizeBreaches([{ name: 'LeakCheck public breach index', status: 'ok', data: { records: [{ provider: 'LeakCheck', breachName: 'Example.com', breachDate: '2019-04' }] } }]));
  assert.equal(s.breachCount, 1);
  assert.equal(s.breaches[0].name, 'Example.com');
  assert.equal(s.status, 'exposed');
});

test('new email sources are allowlisted, wired in the module and never share a domain with another email source', () => {
  const { catalog } = require('../server/catalog/registry.cjs');
  const email = catalog.filter((e) => e.module === 'email');
  const base = (h) => h.split('.').slice(-2).join('.');
  for (const [id, name] of Object.entries(NEW)) {
    const e = email.find((x) => x.id === id);
    assert.ok(e, id);
    assert.equal(e.name, name);
    assert.equal(e.credential, 'none');
    const others = email.filter((x) => !Object.keys(NEW).includes(x.id)).flatMap((x) => x.hosts.map(base));
    for (const h of e.hosts) assert.ok(!others.includes(base(h)), id + ' duplicates an existing email source domain');
  }
  const src = read('frontend/modules/email.js');
  for (const name of Object.values(NEW)) assert.ok(src.includes('"' + name + '"'), name);
  // Breach metadata only: no stealer-log or credential endpoints were added.
  assert.doesNotMatch(src + read('frontend/providers/breach-context.js'), /hudsonrock|proxynova|dehashed|snusbase|breachdirectory|include_stealer_logs:\s*true/i);
});
