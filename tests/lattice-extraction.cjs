'use strict';
// Offline: identifier extraction and disambiguation shared by the Text
// module, Deep Dive seeding and Leads. Loads the real engine sections into a
// vm context; no network. Synthetic example identifiers only (documentation
// ranges, example.* domains, 555 numbers, published test-vector addresses).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), nodeCrypto = require('node:crypto');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const FILES = ['frontend/engine/core-transport.js', 'frontend/engine/identifiers.js', 'frontend/modules/text.js', 'frontend/modules/deep-dive.js'];
function load() {
  const factories = [];
  const context = vm.createContext({ document: {}, location: {}, fetch: async () => { throw new Error('no network in this suite'); }, Response, Headers, URL, AbortController, setTimeout, clearTimeout, console, crypto: nodeCrypto.webcrypto, TextEncoder });
  Object.assign(context, { __LatticeFrontend: { register: (_n, f) => factories.push(f) }, LatticeRuntime: { hasLocalBackend: () => true }, OSINTv6: { corsConfig: { enabled: true }, getKey: async () => '' } });
  context.window = context;
  for (const f of FILES) vm.runInContext(read(f), context, { filename: f });
  const env = Object.create(null);
  factories.map((f) => f(env)).forEach((i) => i && i());
  return env;
}
const env = load();
const ex = (text) => plain(env.extractEntities(text));
const BTC = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const ETH = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';

test('handles: @mentions, profile URLs and u/name are found; labels, code annotations and domains are not', () => {
  const e = ex([
    'Ping @alice_ops or u/fieldagent.',
    'Profiles: https://x.com/bob_k https://www.youtube.com/@carolvids https://bsky.app/profile/dave.bsky.social',
    'https://lichess.org/@/erinplays https://www.linkedin.com/in/frank-lee https://www.chess.com/member/gwenmoves',
    'Scheme-less: github.com/hank-dev and threads.net/@ivy.posts',
  ].join('\n'));
  for (const h of ['alice_ops', 'fieldagent', 'bob_k', 'carolvids', 'dave.bsky.social', 'erinplays', 'frank-lee', 'gwenmoves', 'hank-dev', 'ivy.posts']) assert.ok(e.handles.includes(h), h);
  const neg = ex([
    'Patterns covered: social handles (@name, u/name, profile URLs).',
    '@everyone @here see @param {string} and @Override; {"@type":"Person","@context":"https://schema.org"}',
    'Mail jane@example.org, write @example.org, install @babel/core, item @2.',
    'https://x.com/i/status/123 https://twitter.com/intent/tweet https://www.facebook.com/profile.php?id=4',
  ].join('\n'));
  for (const bad of ['name', 'everyone', 'here', 'param', 'Override', 'type', 'context', 'example', 'example.org', 'babel', '2', 'i', 'intent', 'profile.php', 'jane'])
    assert.ok(!neg.handles.includes(bad), 'not a handle: ' + bad);
  assert.equal(env.isPlausibleHandle('name'), false);
  assert.equal(env.isPlausibleHandle('real_person'), true);
});

test('fediverse handles are handles, not emails; emails are not read as handles', () => {
  const e = ex('Follow @gina@mastodon.social or mail gina.r@example.com');
  assert.ok(e.handles.includes('gina'));
  assert.deepEqual(e.emails, ['gina.r@example.com']);
  assert.ok(!e.handles.includes('gina.r') && !e.handles.includes('example.com'));
});

test('obfuscated emails are normalised; asset names and SSH remotes are not emails', () => {
  const e = ex([
    'jane [at] example [dot] com',
    'bob(at)corp(dot)co(dot)uk',
    'carl AT example DOT org',
    'dana at example dot net',
    'erin {at} mail {dot} example {dot} io',
  ].join('\n'));
  for (const v of ['jane@example.com', 'bob@corp.co.uk', 'carl@example.org', 'dana@example.net', 'erin@mail.example.io']) assert.ok(e.emails.includes(v), v);
  const n = ex('Meet at noon. Assets: logo@2x.png icon@3x.webp. Remote git@github.com:org/repo.git. Bad: a..b@example.com');
  assert.deepEqual(n.emails, [], JSON.stringify(n.emails));
});

test('phones: E.164 and national formats are found; dates, IPs, prices, IDs and timestamps are not', () => {
  const e = ex('Call +44 20 7946 0958 or (202) 555-0143, office 202.555.0147, tel: 2025550188, intl 0049 30 1234 5678');
  for (const v of ['+44 20 7946 0958', '(202) 555-0143', '202.555.0147', '2025550188', '0049 30 1234 5678']) assert.ok(e.phones.includes(v), v + ' in ' + JSON.stringify(e.phones));
  const n = ex([
    'Released 2024-05-01 and 12/05/2024; host 192.168.100.200; build v10.0.19041.1',
    'Order #2025550143, invoice 4111111111, price $1234567890, epoch 1714521600, total 1,234,567.89',
    'https://example.com/item/20255501430 and ?id=2025550143',
  ].join('\n'));
  assert.deepEqual(n.phones, [], JSON.stringify(n.phones));
});

test('IPv4 versus version numbers and user-agent tokens', () => {
  const e = ex('Source 198.51.100.7 and http://203.0.113.9/admin. Chrome/131.0.0.0 Safari, v1.2.3.4, version 10.0.0.1, OID 1.3.6.1.4.1, dated 010.001.002.003');
  assert.ok(e.ipv4.includes('198.51.100.7') && e.ipv4.includes('203.0.113.9'));
  for (const bad of ['131.0.0.0', '1.2.3.4', '10.0.0.1', '1.3.6.1', '6.1.4.1', '010.001.002.003']) assert.ok(!e.ipv4.includes(bad), bad);
  const v6 = ex('Seen 2001:db8::1 at 12:30:45 from 00:1A:2B:3C:4D:5E');
  assert.deepEqual(v6.ipv6, ['2001:db8::1']);
});

test('domains: real TLDs only, never the host inside an email or URL, never file names', () => {
  const e = ex('Visit example.net, see https://cdn.example.com/x and mail ops@example.org; files report.pdf app.min.js; jquery.min e.g. config.local v1.2.app');
  assert.deepEqual(e.domains, ['example.net']);
  assert.deepEqual(e.urls, ['https://cdn.example.com/x']);
  // Deep Dive seeding still gets the URL host and the work mail domain once.
  const seeds = plain(env.typedSeeds('ops@corp.example.com\nhttps://cdn.example.com/x\nexample.net'));
  const k = seeds.map((s) => s.kind + ':' + s.value);
  for (const want of ['email:ops@corp.example.com', 'domain:corp.example.com', 'domain:cdn.example.com', 'domain:example.net']) assert.ok(k.includes(want), want);
  assert.equal(k.filter((x) => x === 'domain:corp.example.com').length, 1);
});

test('crypto: checksum-valid addresses only, each in exactly one chain', () => {
  const badEth = ETH.slice(0, -1) + (ETH.endsWith('d') ? 'D' : 'd');
  const e = ex('BTC ' + BTC + ' typo 1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb ETH ' + ETH + ' bad ' + badEth + ' https://etherscan.io/address/' + ETH);
  assert.deepEqual(e.bitcoin, [BTC]);
  assert.deepEqual(e.ethereum, [ETH]);
  assert.deepEqual(e.solana, []);
  assert.deepEqual(e.litecoin, []);
});

test('saved Text runs never produce the bogus username lead "name"', async () => {
  const ctx = env.context('text', 'Contact ops@example.org or @realhandle', { getKey: async () => '' });
  await env.text(ctx);
  // Leads read saved findings as JSON; the extractor's own pattern list
  // ("social handles (@name, u/name, profile URLs)") is part of that blob.
  const blob = JSON.stringify({ sources: ctx.sources, local: ctx.local, notes: ctx.notes });
  assert.match(blob, /u\/name/);
  const e = ex(blob);
  assert.ok(!e.handles.includes('name') && !e.handles.includes('username'), JSON.stringify(e.handles));
  assert.ok(e.handles.includes('realhandle'));
});

test('Deep Dive classification of typed seeds', () => {
  assert.equal(env.deepClassify('@alice'), 'handle');
  assert.equal(env.deepClassify('@alice@mastodon.social'), 'handle');
  assert.equal(env.deepClassify('alice@example.org'), 'email');
  assert.equal(env.deepClassify('198.51.100.7'), 'ip');
  assert.equal(env.deepClassify('example.org'), 'domain');
  assert.equal(env.deepClassify('+44 20 7946 0958'), 'phone');
});
