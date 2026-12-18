'use strict';
// Offline: Leads > Look up reads every phone lead as one valid E.164 number
// (or says why it cannot), the extractor keeps DNS and table number rows out
// of phone leads, and every other lead type maps to its own module. Loads the
// real engine and insights sections into a node:vm realm; no network.
// Synthetic example identifiers only (555-01xx fictional numbers, example.*
// domains, documentation IP ranges).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const FILES = ['frontend/vendor/libphonenumber.js', 'frontend/engine/phone-numbering.js', 'frontend/engine/core-transport.js', 'frontend/engine/identifiers.js', 'frontend/insights/lead-provenance.js', 'frontend/insights/leads-and-changes.js'];

function load(language) {
  const factories = [];
  const sandbox = {
    console, URL, URLSearchParams, Headers, Response, AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    crypto: globalThis.crypto, Intl,
    document: { querySelector: () => null }, location: { protocol: 'http:', hostname: '127.0.0.1', href: 'http://127.0.0.1/' },
    localStorage: { getItem: () => null, setItem() {} }, navigator: { language },
    fetch: async () => { throw new Error('no network in this suite'); },
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.LatticeRuntime = { hasLocalBackend: () => true };
  sandbox.OSINTv6 = { corsConfig: { enabled: true }, getKey: () => '' };
  sandbox.__LatticeFrontend = { register: (name, f) => factories.push([name, f]) };
  vm.createContext(sandbox);
  for (const f of FILES) vm.runInContext(read(f), sandbox, { filename: f });
  const envs = { engine: Object.create(null), insights: Object.create(null) };
  factories.map(([n, f]) => f(envs[n])).forEach((i) => i && i());
  sandbox.LatticeEngine = { extractEntities: envs.engine.extractEntities };
  return { engine: envs.engine, insights: envs.insights, win: sandbox };
}
const { engine, insights } = load('en-US');

test('extractor: DNS SOA timers and number rows are not phone numbers; real phone numbers still are', () => {
  const soa = 'Name: example.org.; Type: 6; Ttl: 1800; Data: ns1.example.net. dns.example.net. 2422149896 10000 2400 604800 1800; Note: none';
  assert.deepEqual(plain(engine.extractEntities(soa).phones), [], 'no phone from an SOA record');
  assert.deepEqual(plain(engine.extractEntities('retry 3600 604800 1800 86400').phones), []);
  const real = plain(engine.extractEntities('phone +1 202-555-0147, alt phone +1 312-555-0188').phones);
  assert.deepEqual(real, ['+1 202-555-0147', '+1 312-555-0188']);
  assert.deepEqual(plain(engine.extractEntities('Phones: 202-555-0147 312-555-0188').phones), ['202-555-0147', '312-555-0188'], 'a list of numbers with a phone label keeps both');
  assert.deepEqual(plain(engine.extractEntities('office line 415-555-0132').phones), ['415-555-0132']);
});

test('phone leads: international numbers normalise to E.164 with no assumption', () => {
  for (const [raw, e164] of [['+1 202-555-0147', '+12025550147'], ['+1 (312) 555-0188', '+13125550188'], ['+44 20 7946 0958', '+442079460958'], ['0044 20 7946 0958', '+442079460958']]) {
    const t = plain(insights.leadTarget({ type: 'phone', value: raw }));
    assert.deepEqual(t, { module: 'phone', value: e164, assumed: null }, raw);
  }
});

test('phone leads: national numbers read with an assumed country that is labelled', () => {
  const t = plain(insights.leadTarget({ type: 'phone', value: '415-555-0132' }));
  assert.equal(t.module, 'phone'); assert.equal(t.value, '+14155550132'); assert.equal(t.assumed, 'US');
  assert.ok(!t.blocked);
  const gb = load('en-GB').insights;
  const u = plain(gb.leadTarget({ type: 'phone', value: '020 7946 0958' }));
  assert.equal(u.value, '+442079460958'); assert.equal(u.assumed, 'GB');
});

test('phone leads: values that are not valid numbers are blocked with a reason, never sent as a number', () => {
  for (const raw of ['+999 1234 5678', '+1 555 0100', '12345678']) {
    const t = plain(insights.leadTarget({ type: 'phone', value: raw }));
    assert.equal(t.blocked, true, raw + ' is blocked');
    assert.equal(t.value, raw, 'the original value is kept for display');
    assert.ok(typeof t.reason === 'string' && t.reason.length > 10, raw + ' has a reason: ' + t.reason);
  }
  assert.match(insights.leadTarget({ type: 'phone', value: '+999 1234 5678' }).reason, /country calling code/);
  assert.match(insights.leadTarget({ type: 'phone', value: '12345678' }).reason, /No country code/);
  assert.equal(insights.leadPhoneE164('+999 1234 5678'), '', 'no digits-only fallback for an invalid number');
});

test('other lead types map to their own module with a normalised value', () => {
  const t = (type, value) => plain(insights.leadTarget({ type, value }));
  assert.deepEqual(t('email', 'Alex.Rivera@Example.com'), { module: 'email', value: 'alex.rivera@example.com' });
  assert.deepEqual(t('username', '@@alexr_demo'), { module: 'username', value: 'alexr_demo' });
  assert.deepEqual(t('domain', 'Alexr.Example.net.'), { module: 'ip', value: 'alexr.example.net' });
  assert.deepEqual(t('ip', '[2001:db8::1]'), { module: 'ip', value: '2001:db8::1' });
  assert.deepEqual(t('ip', '192.0.2.44'), { module: 'ip', value: '192.0.2.44' });
  assert.deepEqual(t('crypto', '0x52908400098527886E0F7030069857D2E4169EE7'), { module: 'crypto', value: '0x52908400098527886E0F7030069857D2E4169EE7' });
  assert.equal(insights.leadTarget({ type: 'hash', value: 'abc' }), null);
  assert.equal(insights.leadTarget({ type: 'email', value: '  ' }), null);
});
