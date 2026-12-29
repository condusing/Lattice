'use strict';
// Offline suite for the Crypto, Text, Image and Deep Dive modules and the
// shared identifier engine. Loads the real section files into a vm context
// with a mocked fetch (no network), so request counts and Local-only
// behaviour are asserted on the shipped code paths.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), nodeCrypto = require('node:crypto');
const { File } = require('node:buffer');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));

const FILES = ['frontend/engine/core-transport.js', 'frontend/engine/identifiers.js', 'frontend/modules/crypto.js', 'frontend/modules/text.js', 'frontend/modules/image.js', 'frontend/modules/deep-dive.js'];

// routes: [{ match: RegExp|fn, respond: (req) => ({status, body, headers}) }]
function makeEnv({ routes = [], keys = {}, exifr = null } = {}) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    if (url !== '/proxy') throw new Error('unexpected direct fetch: ' + url);
    const req = JSON.parse(opts.body);
    calls.push(req);
    const route = routes.find((r) => (typeof r.match === 'function' ? r.match(req) : r.match.test(req.url)));
    if (!route) return new Response(JSON.stringify({ error: 'unmocked' }), { status: 503, headers: { 'content-type': 'application/json' } });
    const out = route.respond(req);
    if (out && out.delay) await new Promise((r) => setTimeout(r, out.delay));
    return new Response(typeof out.body === 'string' ? out.body : JSON.stringify(out.body), { status: out.status || 200, headers: { 'content-type': 'application/json', ...(out.headers || {}) } });
  };
  const window = {
    __LatticeFrontend: null,
    LatticeRuntime: { hasLocalBackend: () => true },
    OSINTv6: { corsConfig: { enabled: true }, getKey: async (id) => keys[id] || '' },
    exifr,
  };
  const factories = [];
  window.__LatticeFrontend = { register: (_n, f) => factories.push(f) };
  // In a browser `window` is the global object; modules use both forms
  // (window.exifr and bare exifr), so the vm global doubles as window.
  const context = vm.createContext({ document: {}, location: {}, fetch, Response, Headers, URL, AbortController, setTimeout, clearTimeout, console, File, crypto: nodeCrypto.webcrypto, TextEncoder });
  Object.assign(context, window);
  context.window = context;
  for (const f of FILES) vm.runInContext(read(f), context, { filename: f });
  const env = Object.create(null);
  const inits = factories.map((f) => f(env));
  inits.forEach((i) => i && i());
  env.impl = { crypto: env.cryptoModule, text: env.text, image: env.image, deep: env.deep };
  return { env, calls, window: context, context };
}
const ctxFor = (env, module, query, options = {}) => env.context(module, query, { getKey: async () => '', ...options });

// Minimal bech32 encoder to build valid test vectors for any HRP.
function bech32Encode(hrp, version, program, m) {
  const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const poly = (v) => { const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let c = 1; for (const x of v) { const t = c >>> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((t >>> i) & 1) c ^= G[i]; } return c >>> 0; };
  const words = [version]; let acc = 0, bits = 0;
  for (const b of program) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { bits -= 5; words.push((acc >> bits) & 31); } }
  if (bits) words.push((acc << (5 - bits)) & 31);
  const exp = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];
  const mod = poly([...exp, ...words, 0, 0, 0, 0, 0, 0]) ^ (m ? 0x2bc830a3 : 1);
  const chk = []; for (let i = 0; i < 6; i++) chk.push((mod >> (5 * (5 - i))) & 31);
  return hrp + '1' + [...words, ...chk].map((x) => CH[x]).join('');
}

const BTC = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const ETH = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';

test('pure SHA-256, Keccak-256 and EIP-55 match reference vectors', () => {
  const { env } = makeEnv();
  for (const len of [0, 3, 55, 56, 64, 200]) {
    const buf = nodeCrypto.randomBytes(len);
    assert.equal(env.bytesToHex(env.sha256Bytes(new Uint8Array(buf))), nodeCrypto.createHash('sha256').update(buf).digest('hex'), 'sha256 len ' + len);
  }
  assert.equal(env.bytesToHex(env.keccak256Bytes(new Uint8Array())), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  for (const a of ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359', '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB', '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb'])
    assert.equal(env.eip55Checksum(a.toLowerCase()), a);
});

test('address validation covers base58check, bech32/bech32m, EIP-55, Solana and Monero format', () => {
  const { env } = makeEnv();
  const v = (a, c) => plain(env.validateCryptoAddress(a, c));
  assert.equal(v(BTC).valid, true);
  assert.equal(v(BTC).addressType, 'P2PKH (legacy)');
  assert.equal(v('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb').valid, false, 'one-character typo fails base58check');
  assert.equal(v('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy').addressType, 'P2SH (script)');
  assert.equal(v('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4').encoding, 'bech32');
  const taproot = v('bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0');
  assert.equal(taproot.valid, true); assert.equal(taproot.encoding, 'bech32m'); assert.match(taproot.addressType, /Taproot/);
  assert.equal(v('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5').valid, false, 'bad bech32 checksum');
  // A v0 program encoded with the bech32m constant is invalid (BIP-350).
  const prog = [...nodeCrypto.randomBytes(20)];
  assert.equal(v(bech32Encode('bc', 0, prog, true), 'bitcoin').valid, false);
  assert.equal(v(bech32Encode('bc', 0, prog, false), 'bitcoin').valid, true);
  assert.equal(v(bech32Encode('ltc', 0, prog, false)).chain, 'litecoin');
  assert.equal(v(bech32Encode('ltc', 0, prog, false)).valid, true);
  assert.equal(v('LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9').valid, true);
  assert.equal(v('MGxNPPB7eBoWPUaprtX9v9CXJZoD2465zN').valid, true);
  assert.equal(v('DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L').chain, 'dogecoin');
  assert.equal(v('DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L').valid, true);
  assert.equal(v('TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7').chain, 'tron');
  assert.equal(v('TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7').valid, true);
  assert.equal(v('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh').chain, 'ripple');
  assert.equal(v('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh').valid, true);
  assert.equal(v(ETH).checksum, 'valid');
  assert.equal(v(ETH.slice(0, -1) + 'D').valid, false, 'EIP-55 mixed-case typo');
  assert.equal(v(ETH.toLowerCase()).checksum, 'none', 'single-case address has no checksum, still valid');
  assert.equal(v('So11111111111111111111111111111111111111112').chain, 'solana');
  assert.equal(v('4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T').valid, true);
  const xmr = '4' + 'A'.repeat(94);
  assert.equal(v(xmr).chain, 'monero');
  assert.equal(v(xmr).valid, null, 'Monero is format-only: unknown, never negative');
  assert.equal(env.detectCryptoChain('not an address'), null);
  assert.equal(env.normalizeQuery('crypto', 'solana:4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T?amount=1'), '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T');
});

test('extraction keeps only checksum-valid crypto, refangs, and finds dates, platforms and handles', () => {
  const { env } = makeEnv();
  const ref = env.refangText('C2 at hxxps://evil[.]example[.]org/x and ops[@]example[.]net, 198.51.100[.]7');
  assert.ok(ref.replacements >= 4);
  const e = plain(env.extractEntities(ref.text + '\nBTC ' + BTC + ' bad 1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb ETH ' + ETH + ' TRX TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7 XRP rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh\nSeen 2024-05-01T10:00:00Z and March 3, 2023 on Telegram and GitHub. Ping u/fieldagent or @opsdesk. 3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'));
  assert.deepEqual(e.urls, ['https://evil.example.org/x']);
  assert.ok(e.emails.includes('ops@example.net'));
  assert.ok(e.ipv4.includes('198.51.100.7'));
  assert.deepEqual(e.bitcoin, [BTC, '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'], 'typo address dropped');
  assert.deepEqual(e.litecoin, [], 'a 3… address is not double-counted as Litecoin');
  assert.deepEqual(e.ethereum, [ETH]);
  assert.deepEqual(e.tron, ['TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7']);
  assert.deepEqual(e.ripple, ['rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh']);
  assert.ok(e.dates.includes('2024-05-01T10:00:00Z') && e.dates.includes('March 3, 2023'));
  assert.ok(e.platforms.includes('Telegram') && e.platforms.includes('GitHub'));
  assert.ok(e.handles.includes('fieldagent') && e.handles.includes('opsdesk'));
  assert.deepEqual(e.solana, [], 'checksum-bearing addresses are never re-read as Solana');
  // Guarantees still hold.
  const base = plain(env.extractEntities('Mail jane.doe@example.org about report.pdf on example.net'));
  assert.ok(!base.domains.includes('jane.doe') && !base.domains.includes('report.pdf'));
  assert.equal(plain(env.phoneCountryHint('+44 20 7946 0958')).countryHint, 'GB');
  assert.equal(plain(env.phoneCountryHint('(202) 555-0143')).e164, null);
});

test('Text module: local only, refang, phone hints, pivots, co-occurrence graph, zero requests', async () => {
  const { env, calls } = makeEnv();
  const ctx = ctxFor(env, 'text', 'Contact ops[@]example[.]org or +44 20 7946 0958 about ' + BTC + '\nUnrelated line with hxxp://cdn[.]example[.]net/a', { localOnly: false });
  await env.text(ctx);
  assert.equal(calls.length, 0, 'text extraction never makes a request');
  const l = plain(ctx.local);
  assert.equal(l.refang.applied, true);
  assert.equal(l.entityTotals.emails, 1);
  assert.equal(l.phoneHints[0].countryHint, 'GB');
  assert.equal(l.cryptoChecks[0].checksum, 'valid');
  assert.ok(l.defanged.urls[0].startsWith('hxxp://cdn[.]example[.]net'));
  assert.ok(l.pivots.some((p) => p.module === 'email' && p.value === 'ops@example.org'));
  assert.ok(l.pivots.some((p) => p.module === 'crypto' && p.value === BTC));
  assert.ok(l.pivots.some((p) => p.module === 'deep'), 'one Deep Dive pivot carries the identifiers together');
  const co = l.graph.links.filter((x) => x.label === 'co-occurs with');
  assert.ok(co.some((x) => [x.from.value, x.to.value].includes('ops@example.org') && [x.from.value, x.to.value].includes(BTC)), 'same-line identifiers linked');
  assert.ok(!co.some((x) => [x.from.value, x.to.value].includes('http://cdn.example.net/a') && [x.from.value, x.to.value].includes(BTC)), 'different lines are not linked');
  assert.ok(co.every((x) => x.kind === 'candidate'));
  assert.ok(l.graph.links.some((x) => x.label === 'mail domain' && x.to.value === 'example.org'));
  assert.equal(ctx.sources[0].name, 'Local entity extractor');
  assert.equal(ctx.sources[0].method, 'local');
});

function btcRoutes(extra = []) {
  return [
    ...extra,
    { match: /api\.blockchair\.com\/bitcoin/, respond: () => ({ body: { data: { [BTC]: { address: { balance: 100000000, received: 300000000, spent: 200000000, transaction_count: 3, first_seen_receiving: '2009-01-03 18:15:05', last_seen_spending: '2024-05-01 00:00:00' } } } } }) },
    { match: /mempool\.space\/api\/address\/[^/]+$/, respond: () => ({ body: { address: BTC, chain_stats: { funded_txo_count: 2, funded_txo_sum: 300000000, spent_txo_count: 1, spent_txo_sum: 200000000, tx_count: 3 }, mempool_stats: { tx_count: 0 } } }) },
    { match: /mempool\.space\/api\/address\/[^/]+\/txs$/, respond: () => ({ body: [1714521600, 1600000000, 1231006505].map((t) => ({ status: { confirmed: true, block_time: t } })) }) },
  ];
}

test('Crypto module: BTC via Blockchair + mempool.space, consolidated summary, graph address → chain', async () => {
  const { env, calls } = makeEnv({ routes: btcRoutes() });
  const ctx = ctxFor(env, 'crypto', BTC);
  await env.cryptoModule(ctx);
  assert.deepEqual(calls.map((c) => new URL(c.url).hostname), ['api.blockchair.com', 'mempool.space', 'mempool.space']);
  assert.equal(ctx.sources[0].name, 'Blockchair address summary');
  const l = plain(ctx.local);
  assert.equal(l.chain, 'bitcoin');
  assert.equal(l.validation.checksum, 'valid');
  assert.match(l.onChainSummary.balance.value, /^1 BTC/);
  assert.equal(l.onChainSummary.transactionCount.value, 3);
  const mp = plain(ctx.sources.find((s) => s.name === 'mempool.space address statistics').data);
  assert.equal(mp.transactionCount, 3);
  const page = ctx.sources.find((s) => s.name === 'mempool.space recent transactions');
  assert.equal(page.status, 'ok');
  assert.equal(page.data.firstSeen, '2009-01-03T18:15:05.000Z', 'whole history on one page → first seen known');
  assert.ok(l.graph.links.some((x) => x.label === 'on chain' && x.from.type === 'wallet' && x.to.type === 'chain' && x.to.value === 'Bitcoin'));
  assert.ok(ctx.links.some((x) => /mempool\.space\/address\//.test(x.url)));
});

test('Crypto module: an unavailable mempool.space falls back to Blockstream; an empty one does not', async () => {
  const down = makeEnv({ routes: btcRoutes([{ match: /mempool\.space/, respond: () => ({ status: 502, body: {} }) }, { match: /blockstream\.info\/api\/address\/[^/]+$/, respond: () => ({ body: { chain_stats: { funded_txo_sum: 5, spent_txo_sum: 0, tx_count: 30 }, mempool_stats: { tx_count: 1 } } }) }, { match: /blockstream\.info\/api\/address\/[^/]+\/txs$/, respond: () => ({ body: [{ status: { confirmed: true, block_time: 1714521600 } }] }) }]) });
  const ctx = ctxFor(down.env, 'crypto', BTC);
  await down.env.cryptoModule(ctx);
  const bs = ctx.sources.find((s) => s.name === 'Blockstream address statistics');
  assert.equal(bs.status, 'ok');
  const page = ctx.sources.find((s) => s.name === 'Blockstream recent transactions');
  assert.equal(page.data.firstSeen, null, 'history beyond the first page leaves first-seen unknown');
  assert.equal(page.data.lastSeen, '2024-05-01T00:00:00.000Z');
  const empty = makeEnv({ routes: btcRoutes([{ match: /mempool\.space\/api\/address\/[^/]+$/, respond: () => ({ body: {} }) }]) });
  const ctx2 = ctxFor(empty.env, 'crypto', BTC);
  await empty.env.cryptoModule(ctx2);
  assert.equal(empty.calls.filter((c) => /blockstream/.test(c.url)).length, 0, 'an empty answer is not overruled by a second provider');
});

test('Crypto module: Local-only makes no request and reports unknown, never zero', async () => {
  const { env, calls } = makeEnv({ routes: btcRoutes() });
  const ctx = ctxFor(env, 'crypto', BTC, { localOnly: true });
  await env.cryptoModule(ctx);
  assert.equal(calls.length, 0);
  assert.ok(ctx.sources.every((s) => s.status === 'not_checked'));
  assert.equal(ctx.local.onChainSummary.balance.value, null);
  assert.match(ctx.local.onChainSummary.balance.source, /Local-only/);
  assert.equal(ctx.local.validation.valid, true, 'local validation still runs');
});

test('Crypto module: failed checksum throws before any request; Monero is format-only with no request', async () => {
  const { env, calls } = makeEnv({ routes: btcRoutes() });
  await assert.rejects(env.cryptoModule(ctxFor(env, 'crypto', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb')), /fails local validation[\s\S]*No lookup was made/);
  await assert.rejects(env.cryptoModule(ctxFor(env, 'crypto', 'hello world')), /Enter a Bitcoin/);
  const x = ctxFor(env, 'crypto', '4' + 'A'.repeat(94));
  await env.cryptoModule(x);
  assert.equal(calls.length, 0);
  assert.equal(x.local.validation.checksum, 'format_only');
  assert.ok(x.notes.some((n) => /Monero hides balances/.test(n)));
});

test('Crypto module: ETH reverse ENS with forward match, keyed Etherscan only when a key is set', async () => {
  const routes = [
    { match: /blockchair\.com\/ethereum/, respond: () => ({ body: { data: {} } }) },
    { match: /api\.ensdata\.net\//, respond: () => ({ body: { ens_primary: 'example.eth', address: ETH.toLowerCase() } }) },
    { match: (r) => /api\.etherscan\.io/.test(r.url) && /action=balance/.test(r.url), respond: () => ({ body: { status: '1', message: 'OK', result: '2500000000000000000' } }) },
    { match: (r) => /api\.etherscan\.io/.test(r.url) && /sort=asc/.test(r.url), respond: () => ({ body: { status: '1', message: 'OK', result: [{ timeStamp: '1438269973' }] } }) },
    { match: (r) => /api\.etherscan\.io/.test(r.url) && /sort=desc/.test(r.url), respond: () => ({ body: { status: '1', message: 'OK', result: [{ timeStamp: '1714521600' }] } }) },
  ];
  const noKey = makeEnv({ routes });
  const a = ctxFor(noKey.env, 'crypto', ETH, { useKeyed: true });
  await noKey.env.cryptoModule(a);
  assert.equal(noKey.calls.filter((c) => /etherscan/.test(c.url)).length, 0);
  assert.equal(a.sources.find((s) => /Etherscan/.test(s.name)).status, 'not_configured', 'unconfigured is unknown, not negative');
  assert.equal(a.local.onChainSummary.ensName.value, 'example.eth');
  assert.ok(plain(a.local.graph).links.some((x) => x.label === 'reverse ENS name' && x.to.type === 'ens' && x.kind === 'provider'));
  const keyed = makeEnv({ routes });
  const b = ctxFor(keyed.env, 'crypto', ETH, { useKeyed: true, getKey: async (id) => (id === 'etherscan' ? 'K'.repeat(34) : '') });
  await keyed.env.cryptoModule(b);
  assert.equal(keyed.calls.filter((c) => /etherscan/.test(c.url)).length, 3);
  assert.match(b.local.onChainSummary.balance.value, /^2\.5 ETH/);
  assert.equal(b.local.onChainSummary.firstSeen.value, '2015-07-30T15:26:13.000Z');
  assert.ok(b.sources.every((s) => !/K{34}/.test(String(s.endpoint || ''))), 'API key is redacted from recorded endpoints');
});

test('Crypto module: Solana, Tron and XRP use their public endpoints; unactivated accounts are empty', async () => {
  const SOL = '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T';
  const routes = [
    { match: (r) => /solana\.com/.test(r.url) && /getBalance/.test(r.body), respond: () => ({ body: { jsonrpc: '2.0', result: { context: {}, value: 1500000000 } } }) },
    { match: (r) => /solana\.com/.test(r.url) && /getSignaturesForAddress/.test(r.body), respond: () => ({ body: { jsonrpc: '2.0', result: [{ signature: 'x', blockTime: 1714521600 }] } }) },
    { match: /api\.trongrid\.io/, respond: () => ({ body: { success: true, data: [{ balance: 2000000, create_time: 1600000000000, latest_opration_time: 1714521600000 }] } }) },
    { match: /xrplcluster\.com/, respond: () => ({ body: { result: { error: 'actNotFound', status: 'error' } } }) },
  ];
  const { env, calls } = makeEnv({ routes });
  const s = ctxFor(env, 'crypto', SOL); await env.cryptoModule(s);
  assert.match(s.local.onChainSummary.balance.value, /^1\.5 SOL/);
  assert.equal(s.local.onChainSummary.lastSeen.value, '2024-05-01T00:00:00.000Z');
  assert.ok(calls.every((c) => c.method === 'POST' || !/solana/.test(c.url)));
  const t = ctxFor(env, 'crypto', 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7'); await env.cryptoModule(t);
  assert.match(t.local.onChainSummary.balance.value, /^2 TRX/);
  assert.equal(t.local.onChainSummary.firstSeen.value, '2020-09-13T12:26:40.000Z');
  const x = ctxFor(env, 'crypto', 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh'); await env.cryptoModule(x);
  assert.equal(x.sources.find((r) => r.name === 'XRP Ledger account info').status, 'empty');
});

test('Nano: BLAKE2b, checksum validation, extraction and nano: URIs', () => {
  const { env } = makeEnv();
  for (const len of [0, 1, 32, 127, 128, 129, 300]) {
    const buf = nodeCrypto.randomBytes(len);
    assert.equal(env.bytesToHex(env.blake2bBytes(new Uint8Array(buf), 64)), nodeCrypto.createHash('blake2b512').update(buf).digest('hex'), 'blake2b len ' + len);
  }
  const NANO = 'nano_1natrium1o3z5519ifou7xii8crpxpk8y65qmkih8e8bpsjri651oza8imdd';
  const BURN = 'nano_1111111111111111111111111111111111111111111111111111hifc8npp';
  const v = (a, c) => plain(env.validateCryptoAddress(a, c));
  assert.equal(v(NANO).chain, 'nano');
  assert.equal(v(NANO).valid, true);
  assert.equal(v(NANO).checksum, 'valid');
  assert.equal(v(BURN).valid, true, 'all-zero public key');
  assert.equal(v(BURN.replace('nano_', 'xrb_')).addressType, 'Account (legacy xrb_ prefix)');
  assert.equal(v(NANO.slice(0, -1) + 'e').valid, false, 'one-character typo fails the Blake2b checksum');
  assert.equal(v(NANO.slice(0, -1) + 'e').chain, 'nano', 'a typo is still reported as a Nano address');
  assert.equal(env.normalizeQuery('crypto', 'nano:' + NANO + '?amount=1000000000000000000000000000000'), NANO);
  const e = plain(env.extractEntities('tips to ' + NANO + ', not ' + NANO.slice(0, -1) + 'e, legacy (' + BURN.replace('nano_', 'xrb_') + ')'));
  assert.deepEqual(e.nano, [NANO, BURN.replace('nano_', 'xrb_')], 'typo dropped');
  for (const k of ['bitcoin', 'litecoin', 'dogecoin', 'solana', 'tron', 'ripple', 'monero']) assert.deepEqual(e[k], [], 'no ' + k + ' false positive');
});

test('Crypto module: Nano reads account_info from a public node; an unopened account is empty', async () => {
  const NANO = 'nano_1natrium1o3z5519ifou7xii8crpxpk8y65qmkih8e8bpsjri651oza8imdd';
  const routes = [{
    match: (r) => /rainstorm\.city/.test(r.url),
    respond: (r) => JSON.parse(r.body).account === NANO
      ? { body: { balance: '2500000000000000000000000000000', confirmed_balance: '2000000000000000000000000000000', block_count: '13', confirmed_height: '12', modified_timestamp: '1714521600' } }
      : { body: { error: 'Account not found' } },
  }];
  const { env, calls } = makeEnv({ routes });
  const a = ctxFor(env, 'crypto', env.normalizeQuery('crypto', 'nano:' + NANO + '?amount=1'));
  await env.cryptoModule(a);
  const sent = calls.filter((c) => /rainstorm\.city/.test(c.url));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'POST');
  assert.deepEqual(JSON.parse(sent[0].body), { action: 'account_info', account: NANO, include_confirmed: 'true' });
  assert.match(a.local.onChainSummary.balance.value, /^2 XNO/, 'confirmed balance, not the unconfirmed frontier balance');
  assert.equal(a.local.onChainSummary.transactionCount.value, 12);
  assert.equal(a.local.onChainSummary.lastSeen.value, '2024-05-01T00:00:00.000Z');
  assert.equal(a.local.validation.checksum, 'valid');
  const b = ctxFor(env, 'crypto', 'nano_1111111111111111111111111111111111111111111111111111hifc8npp');
  await env.cryptoModule(b);
  assert.equal(b.sources.find((r) => r.name === 'Nano node account info').status, 'empty');
  await assert.rejects(env.cryptoModule(ctxFor(env, 'crypto', NANO.slice(0, -1) + 'e')), /fails local validation/);
  assert.equal(calls.filter((c) => /rainstorm\.city/.test(c.url)).length, 2, 'no request for a failed checksum');
});

test('perceptual hash helpers are stable and discriminating', () => {
  const { env } = makeEnv();
  const grad = Array.from({ length: 1024 }, (_, i) => (i % 32) * 8);
  const inv = grad.map((v) => 255 - v);
  const noisy = grad.map((v, i) => Math.max(0, Math.min(255, v + ((i * 7) % 5) - 2)));
  const a = plain(env.imagePerceptualHashes(grad)), b = plain(env.imagePerceptualHashes(inv)), c = plain(env.imagePerceptualHashes(noisy));
  assert.match(a.dHash, /^[0-9a-f]{16}$/); assert.match(a.aHash, /^[0-9a-f]{16}$/);
  assert.equal(env.imageHashDistance(a.dHash, c.dHash) <= 4, true, 'small noise keeps the dHash close');
  assert.equal(env.imageHashDistance(a.dHash, b.dHash), 64, 'inverted gradient flips every dHash bit');
  assert.equal(env.imageHashDistance('ab', 'abc'), null);
  const flat = plain(env.imagePerceptualHashes(new Array(1024).fill(137)));
  assert.equal(flat.aHash, '0000000000000000', 'a uniform image does not hash to a noise pattern');
  assert.equal(flat.dHash, '0000000000000000');
  assert.equal(env.exifDateIso('2024:05:01 14:03:22', '+02:00'), '2024-05-01T14:03:22+02:00');
  assert.equal(env.exifDateIso('2024:05:01 14:03:22', null), '2024-05-01T14:03:22');
  assert.equal(env.exifGpsUtc('2024:05:01', [12, 3, 22.5]), '2024-05-01T12:03:22Z');
});

function exifrMock(meta) {
  return { parse: async (_f, opts) => (opts && opts.mergeOutput === false ? { ifd0: { Make: meta.Make }, gps: { GPSImgDirection: meta.GPSImgDirection }, xmp: { History: meta.History } } : meta) };
}

test('Image module: extended EXIF/XMP/IPTC summary keeps risk-model fields and emits a graph', async () => {
  const meta = {
    latitude: 38.8977, longitude: -77.0365, GPSAltitude: 18.5, GPSAltitudeRef: 0,
    GPSImgDirection: 271.25, GPSImgDirectionRef: 'T', GPSDateStamp: '2024:05:01', GPSTimeStamp: [12, 3, 20],
    DateTimeOriginal: '2024:05:01 14:03:22', OffsetTimeOriginal: '+02:00', ModifyDate: '2024:05:02 09:00:00',
    Make: 'Canon', Model: 'EOS R5', LensModel: 'RF24-70mm F2.8 L IS USM', LensMake: 'Canon', BodySerialNumber: '012345678901',
    Software: 'Adobe Photoshop 25.0 (Windows)', Artist: 'J. Doe', Copyright: '© J. Doe', City: 'Washington', Country: 'United States',
    History: [{ action: 'created', when: '2024-05-01T14:03:22+02:00', softwareAgent: 'Adobe Photoshop Lightroom Classic 13.0' }, { action: 'saved', when: '2024-05-02T09:00:00+02:00', softwareAgent: 'Adobe Photoshop 25.0 (Windows)', changed: '/' }],
  };
  const { env, calls } = makeEnv({ exifr: exifrMock(meta) });
  const f = new File([Buffer.from('fake-jpeg-bytes')], 'photo.jpg', { type: 'image/jpeg' });
  const ctx = ctxFor(env, 'image', f, { localOnly: false });
  await env.image(ctx);
  assert.equal(calls.length, 0, 'no optional lookups selected → no request');
  const m = plain(ctx.local.metadataSummary);
  assert.equal(m.latitude.value, 38.8977); assert.equal(m.longitude.value, -77.0365);
  assert.equal(m.cameraMake.value, 'Canon'); assert.equal(m.cameraModel.value, 'EOS R5');
  assert.equal(m.gpsAltitudeMeters.value, 18.5);
  assert.equal(m.gpsImageDirectionDegrees.value, 271.25);
  assert.match(m.gpsImageDirectionDegrees.source, /true north/);
  assert.equal(m.gpsTimestampUtc.value, '2024-05-01T12:03:20Z');
  assert.equal(m.dateTakenWithOffset.value, '2024-05-01T14:03:22+02:00');
  assert.match(m.clockConsistency.value, /agree within 2 minutes/);
  assert.equal(m.cameraSerialNumber.value, '012345678901');
  assert.equal(m.lensMake.value, 'Canon');
  assert.match(m.editingSoftwareDetected.value, /^Yes — Adobe Photoshop/);
  assert.match(m.editHistory.source, /2 events/);
  assert.equal(m.iptcLocation.value, 'Washington, United States');
  assert.equal(ctx.local.editHistory.length, 2);
  assert.match(ctx.local.sha256, /^[0-9a-f]{64}$/);
  const g = plain(ctx.local.graph);
  assert.ok(g.links.some((l) => l.label === 'geotagged at (metadata)' && l.to.type === 'location'));
  assert.ok(g.links.some((l) => l.label === 'captured with (metadata)' && l.to.value === 'Canon EOS R5'));
  assert.ok(g.links.some((l) => l.label === 'file hash'));
  for (const n of ['Google Lens', 'Bing Visual Search', 'Yandex Images', 'TinEye']) assert.ok(ctx.links.some((l) => l.name.startsWith(n)), n + ' manual link');
  assert.ok(ctx.links.every((l) => l.verified === false));
});

test('Image module: Local-only skips hash lookups and reverse geocoding without a request', async () => {
  const { env, calls } = makeEnv({ exifr: exifrMock({ latitude: 1.5, longitude: 2.5 }) });
  const f = new File([Buffer.from('x')], 'p.jpg', { type: 'image/jpeg' });
  const ctx = ctxFor(env, 'image', f, { localOnly: true, checkCommons: true, checkHashlookup: true, reverseGeocode: true });
  await env.image(ctx);
  assert.equal(calls.length, 0);
  for (const n of ['Wikimedia Commons exact SHA-1 search', 'CIRCL Hashlookup exact SHA-1 search'])
    assert.equal(ctx.sources.find((s) => s.name === n).status, 'not_checked', n);
});

function deepEnv({ delay = 15, routes = [] } = {}) {
  const made = makeEnv({ routes: [...btcRoutes(), { match: /api\.ensdata\.net/, respond: () => ({ body: { ens_primary: 'example.eth', address: ETH.toLowerCase() } }) }, { match: /blockchair\.com\/ethereum/, respond: () => ({ body: { data: {} } }) }, ...routes] });
  const { env } = made;
  const track = { inFlight: 0, max: 0, ran: [] };
  const stub = (module, fill) => async (ctx) => {
    track.inFlight++; track.max = Math.max(track.max, track.inFlight); track.ran.push(module + ':' + ctx.query);
    await new Promise((r) => setTimeout(r, delay));
    if (!ctx.options.localOnly) ctx.sources.push({ name: 'stub ' + module, status: 'ok', requestedAt: env.stamp(), completedAt: env.stamp(), data: fill ? fill(ctx) : { note: 'stub' } });
    else ctx.sources.push({ name: 'stub ' + module, status: 'not_checked', data: null });
    track.inFlight--;
  };
  env.impl = {
    ...env.impl,
    username: stub('username', (c) => ({ createdAt: '2016-02-03T00:00:00Z', login: c.query })),
    email: stub('email'),
    phone: stub('phone'),
    ip: stub('ip', (c) => (/^\d/.test(c.query) ? { country: 'ZZ' } : null)),
  };
  // Domain children report an A record so the structured pivot has data.
  const ipStub = env.impl.ip;
  env.impl.ip = async (ctx) => { await ipStub(ctx); if (!/^\d/.test(ctx.query) && !ctx.options.localOnly) ctx.sources.push({ name: 'DNS A', status: 'ok', data: { records: [{ data: '192.0.2.10' }] } }); };
  return { ...made, track };
}

test('Deep Dive: typed seeds, bounded concurrency, ENS pivot, merged graph with sources and a timeline', async () => {
  const { env, track, calls } = deepEnv();
  const input = 'jane@corp-example.org\n' + BTC + '\n' + ETH + '\nhxxps://portal[.]corp-example[.]net/login\n' + 'd41d8cd98f00b204e9800998ecf8427e';
  const ctx = ctxFor(env, 'deep', input, { deepRounds: 2, deepBudget: 150, deepConcurrency: 2, deepWebSearch: false });
  await env.deep(ctx);
  const inv = plain(ctx.local.investigation);
  const seeds = inv.findings.filter((f) => inv.seeds.includes(f.id));
  const kinds = seeds.map((f) => f.kind + ':' + f.value);
  assert.ok(kinds.includes('crypto:' + BTC) && kinds.includes('crypto:' + ETH));
  assert.ok(kinds.includes('domain:portal.corp-example.net'), 'defanged URL host refanged into a domain seed');
  assert.ok(kinds.includes('hash:d41d8cd98f00b204e9800998ecf8427e'));
  assert.equal(inv.refang.applied, true);
  assert.equal(inv.concurrency, 2);
  assert.ok(track.max <= 2, 'never more than the configured children in flight: ' + track.max);
  assert.ok(track.max >= 2, 'children actually ran in parallel');
  const ens = inv.findings.find((f) => f.kind === 'ens');
  assert.ok(ens && ens.value === 'example.eth' && ens.confidence === 'reported', 'forward-verified ENS becomes a reported finding');
  const hash = inv.findings.find((f) => f.kind === 'hash');
  assert.notEqual(hash.checked, true, 'hashes are recorded, not looked up');
  assert.ok(inv.graph.links.some((l) => l.label === 'on chain' && l.from.value === BTC), 'crypto child graph merged');
  assert.ok(inv.graph.entities.find((e) => e.type === 'wallet' && e.value === BTC).sources.length >= 1, 'entities carry source attribution');
  assert.ok(inv.graph.links.some((l) => l.from.value === ETH && l.to.type === 'ens'));
  assert.ok(inv.timeline.some((e) => e.type === 'discovery'));
  assert.ok(inv.timeline.some((e) => e.type === 'activity' && /first seen|last seen/.test(e.label)), 'provider activity dates on the timeline');
  const ats = inv.timeline.map((e) => e.at || '');
  assert.deepEqual(ats, [...ats].sort(), 'timeline is chronological');
  assert.equal(inv.pivotHop.enabled, false, 'pivot hop is opt-in');
  // Existing contract fields stay.
  for (const k of ['seeds', 'findings', 'attributes', 'edges', 'log', 'provenanceLedger', 'rounds', 'budget', 'sweep', 'stoppedReason', 'honesty']) assert.ok(k in inv, k);
  for (const k of ['attempted', 'completed', 'notAttempted', 'pageFetchAttempts']) assert.ok(k in inv.budget.urlCatalog, k);
  for (const k of ['sitesAttempted', 'holeheAttempted', 'adapterRecords']) assert.ok(k in inv.sweep, k);
  assert.ok(calls.length > 0);
});

test('Deep Dive: opt-in pivot hop is capped; Local-only skips it and sends nothing', async () => {
  const { env, track } = deepEnv({ delay: 1 });
  const ctx = ctxFor(env, 'deep', 'jane@corp-example.org', { deepRounds: 1, deepConcurrency: 3, deepPivotHop: true, deepPivotHopCap: 1, deepWebSearch: false });
  await env.deep(ctx);
  const hop = plain(ctx.local.investigation.pivotHop);
  assert.equal(hop.enabled, true); assert.equal(hop.cap, 1); assert.equal(hop.ran, 1);
  const seedCount = ctx.local.investigation.seeds.length;
  assert.equal(track.ran.length, seedCount + 1, 'the seeds plus exactly one hop identifier');
  assert.ok(ctx.local.investigation.findings.filter((f) => f.round === 2 && !f.checked).length >= 1, 'other discoveries stay recorded but unchecked');
  const local = deepEnv({ delay: 1 });
  const lctx = ctxFor(local.env, 'deep', 'jane@corp-example.org\n' + BTC, { localOnly: true, deepRounds: 2, deepPivotHop: true, deepWebSearch: false });
  await local.env.deep(lctx);
  assert.equal(local.calls.length, 0, 'Local-only: no outbound request at all');
  assert.equal(lctx.local.investigation.pivotHop.skippedReason, 'Local-only mode');
});

test('Deep Dive: the soft budget still stops between children under concurrency', async () => {
  const { env } = deepEnv({ delay: 1 });
  const many = Array.from({ length: 30 }, (_, i) => 'user' + i + '@corp' + i + '-example.org').join('\n');
  const ctx = ctxFor(env, 'deep', many, { deepRounds: 1, deepBudget: 20, deepConcurrency: 4, deepWebSearch: false });
  await env.deep(ctx);
  assert.equal(ctx.local.investigation.stoppedReason, 'budget');
  assert.ok(ctx.sources.length < 30);
});

test('typedSeeds mirrors Deep Dive seeding for the seed chips (shared patch target)', () => {
  const { env } = makeEnv();
  const seeds = plain(env.typedSeeds('jane@gmail.com\n' + BTC + '\nTLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7\nexample[.]org\nJane Ann Smith'));
  const k = seeds.map((s) => s.kind + ':' + s.value);
  assert.ok(k.includes('email:jane@gmail.com'));
  assert.ok(!k.includes('domain:gmail.com'), 'freemail provider domains are not seeds');
  assert.ok(k.includes('crypto:TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7'));
  assert.equal(seeds.find((s) => s.value === BTC).chain, 'bitcoin');
  assert.ok(k.includes('domain:example.org'));
  assert.ok(k.includes('name:Jane Ann Smith'));
  assert.equal(env.deepClassify('d41d8cd98f00b204e9800998ecf8427e'), 'hash');
  assert.equal(env.deepClassify('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb'), 'handle', 'a checksum-failing string is not a crypto seed');
});

test('no stealer-log or credential-content access was added to these modules', () => {
  for (const f of ['frontend/modules/crypto.js', 'frontend/modules/text.js', 'frontend/modules/image.js', 'frontend/modules/deep-dive.js', 'frontend/engine/identifiers.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /include_stealer_logs:\s*true|stealer[_-]?logs?\s*[:=]\s*true|\/passwords?\b|combolist/i, f);
  }
});
