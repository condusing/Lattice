'use strict';
// Offline: profile fingerprints (server/image-hash.cjs,
// server/profile-fingerprint.cjs, frontend/modules/profile-fingerprints.js).
// Avatar hashing and distance, default-avatar suppression, display-name
// similarity, shared-link detection, graph edges that stay observed evidence,
// the Settings > Search switch and the per-lookup cap. Every HTTP exchange is
// a stub and every image is synthetic or a local fixture; no network.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const ih = require('../server/image-hash.cjs');
const pf = require('../server/profile-fingerprint.cjs');
const SP = require('../frontend/runtime/search-prefs.js');

// A synthetic avatar: background, disc and bar (the same drawing as
// tests/fixtures/avatar-a.jpg / .gif), at any size, as RGBA.
function drawA(size, shift = 0) {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4, cx = size / 2, r = size * 0.34;
    let c = [240, 200, 80];
    if ((x - cx) ** 2 + (y - cx) ** 2 <= r * r) c = [30, 60, 160];
    if (Math.abs(x + 0.5 - cx - shift) <= size * 0.08) c = [200, 30, 30];
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  return d;
}
function drawB(size) {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4, inside = y >= size - 2 * Math.abs(x - size / 2) * (size / size) && y > size * 0.1;
    const v = inside ? 250 : 20; d[o] = v; d[o + 1] = v; d[o + 2] = v; d[o + 3] = 255;
  }
  return d;
}
const png = (rgba, size) => ih.encodePng(size, size, rgba, 4);
const flatPng = (size, v = 200) => png(new Uint8Array(size * size * 4).fill(v), size);

test('avatar hashes: stable across runs and formats, close for resized copies, far for different images', () => {
  const a128 = png(drawA(128), 128), a64 = png(drawA(64), 64);
  const f1 = ih.fingerprintImage(a128), f2 = ih.fingerprintImage(a128);
  assert.equal(f1.decoded, true);
  assert.match(f1.dhash, /^[0-9a-f]{16}$/, '64-bit dHash as 16 hex digits');
  assert.match(f1.ahash, /^[0-9a-f]{16}$/);
  assert.equal(f1.dhash, f2.dhash, 'same bytes, same hash');
  assert.equal(f1.flat, false);
  assert.match(f1.thumb, /^data:image\/png;base64,/, 'thumbnail re-encoded as PNG');
  // The thumbnail is itself a valid PNG that decodes to 48x48.
  const t = ih.decode(Buffer.from(f1.thumb.split(',')[1], 'base64'));
  assert.equal(t.width, 48); assert.equal(t.height, 48);
  const small = ih.fingerprintImage(a64);
  assert.ok(ih.hamming(f1.dhash, small.dhash) <= pf.LIMITS.avatarHamming, 'resized copy within the match threshold');
  const jpg = ih.fingerprintImage(fs.readFileSync(path.join(__dirname, 'fixtures/avatar-a.jpg')));
  const gif = ih.fingerprintImage(fs.readFileSync(path.join(__dirname, 'fixtures/avatar-a.gif')));
  assert.equal(jpg.format, 'jpeg'); assert.equal(jpg.decoded, true, 'JPEG decodes through the vendored decoder');
  assert.equal(gif.format, 'gif'); assert.equal(gif.decoded, true, 'interlaced GIF decodes');
  assert.ok(ih.hamming(small.dhash, jpg.dhash) <= pf.LIMITS.avatarHamming, 'PNG and JPEG of one drawing match');
  assert.ok(ih.hamming(small.dhash, gif.dhash) <= pf.LIMITS.avatarHamming, 'PNG and GIF of one drawing match');
  const other = ih.fingerprintImage(png(drawB(128), 128));
  assert.ok(ih.hamming(f1.dhash, other.dhash) > 16, 'a different image is far away');
  // Distance basics.
  assert.equal(ih.hamming('0000000000000000', 'ffffffffffffffff'), 64);
  assert.equal(ih.hamming('0000000000000000', '0000000000000001'), 1);
  assert.equal(ih.hamming('00', 'zz'), Infinity, 'malformed hashes never match');
  assert.equal(ih.hamming(null, '00'), Infinity);
  // Unsupported or malformed input yields no hash (unknown, not a mismatch).
  assert.equal(ih.fingerprintImage(Buffer.from('RIFF0000WEBPVP8 0000000000')).decoded, false);
  assert.equal(ih.fingerprintImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).format, 'svg');
  assert.equal(ih.fingerprintImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9])).decoded, false);
  assert.equal(ih.fingerprintImage(Buffer.from('not an image at all')).decoded, false);
});

// Stub transport: pages and images by URL; anything else times out.
function stub(routes, log = []) {
  let inflight = 0, peak = 0;
  const send = async (url, opts) => {
    log.push({ url, opts });
    inflight++; peak = Math.max(peak, inflight);
    try {
      await new Promise((r) => setTimeout(r, 2));
      const hit = routes[url] || (typeof routes['*'] === 'function' ? routes['*'](url) : null);
      if (!hit) throw new Error('Upstream timeout');
      if (opts.allowHost) assert.equal(opts.allowHost(new URL(url).hostname), true, 'avatar host gate holds for ' + url);
      return { status: hit.status || 200, headers: hit.headers || {}, body: Buffer.isBuffer(hit.body) ? hit.body : Buffer.from(hit.body || ''), finalUrl: url };
    } finally { inflight--; }
  };
  return { send, log, peak: () => peak };
}
const page = (title, avatar, extra = '') => ({ headers: { 'content-type': 'text/html; charset=utf-8' }, body: `<!doctype html><html><head><title>${title}</title>${avatar ? `<meta property="og:image" content="${avatar}">` : ''}${extra}</head><body></body></html>` });

test('extraction: JSON-LD Person, Open Graph, rel="me" links and title clean-up', () => {
  const html = `<html><head><title>Jane Doe (@jdoe) / Example</title>
    <meta content="Jane on Example" property="og:title"><meta name="description" content="Maker &amp; writer">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"ProfilePage","mainEntity":{"@type":"Person","name":"Jane Q. Doe","description":"Writes code","image":{"url":"/img/jane.png"},"sameAs":["https://janedoe.dev/","https://example.com/about"]}}</script>
    </head><body><a rel="me noopener" href="https://mastodon.social/@jane">m</a><a rel="nofollow" href="https://ads.example.net">x</a></body></html>`;
  const p = pf.extractProfile(html, 'https://example.com/jdoe', 'Example');
  assert.equal(p.displayName, 'Jane Q. Doe');
  assert.equal(p.bio, 'Writes code');
  assert.equal(p.avatarUrl, 'https://example.com/img/jane.png');
  assert.deepEqual(p.links, ['https://mastodon.social/@jane', 'https://janedoe.dev/'], 'rel=me and sameAs kept; same-site and non-me links dropped');
  assert.ok(p.via.includes('JSON-LD'));
  const q = pf.extractProfile('<title>Jane Doe (@jdoe) / X</title><meta property="og:description" content="Bio here">', 'https://x.example/jdoe', 'X');
  assert.equal(q.displayName, 'Jane Doe');
  assert.equal(q.bio, 'Bio here');
  assert.equal(pf.extractProfile('<title>Sign in</title>', 'https://a.example/u', 'A').displayName, null, 'generic titles are not names');
  assert.equal(pf.extractProfile('<title>Example</title>', 'https://example.com/u', 'Example').displayName, null, 'the site name is not a display name');
  assert.equal(pf.isGithubProfile('https://github.com/octo-cat'), 'octo-cat');
  assert.equal(pf.isGithubProfile('https://github.com/settings'), null);
});

test('display-name similarity: normalized, token based, and names that repeat the handle are skipped', () => {
  assert.equal(pf.nameSimilarity('Jane Doe', 'jane_doe'), 1);
  assert.equal(pf.nameSimilarity('Jane Doe', 'JaneDoe'), 1, 'camelCase splits into tokens');
  assert.equal(pf.nameSimilarity('José Núñez', 'Jose Nunez'), 1, 'diacritics folded');
  assert.equal(pf.nameSimilarity('Dr. Jane Doe', 'Jane Doe'), 1, 'titles dropped');
  assert.ok(pf.nameSimilarity('Jane Doe', 'Jane Does') >= pf.LIMITS.nameThreshold, 'close spelling');
  assert.ok(pf.nameSimilarity('Jane Doe', 'John Smith') < 0.4);
  assert.equal(pf.nameSimilarity('', 'Jane'), 0);
  assert.equal(pf.nameIsHandle('jdoe', ['jdoe']), true);
  assert.equal(pf.nameIsHandle('J.Doe', ['j_doe']), true, 'separators ignored');
  assert.equal(pf.nameIsHandle('Jane Doe', ['jdoe']), false);
  // Two accounts whose display name is just the handle are not a name match.
  const mk = (id, site, name) => ({ id, site, kind: 'account', url: 'https://' + site + '/jdoe', status: 'read', displayName: name, nameIsHandle: pf.nameIsHandle(name, ['jdoe']), links: [] });
  assert.equal(pf.compare([mk('p0', 'a.example', 'jdoe'), mk('p1', 'b.example', 'jdoe')], ['jdoe']).length, 0);
  const m = pf.compare([mk('p0', 'a.example', 'Jane Doe'), mk('p1', 'b.example', 'jane doe')], ['jdoe']);
  assert.equal(m.length, 1);
  assert.equal(m[0].signals[0].type, 'display_name');
  assert.equal(m[0].signals[0].label, 'same display name');
  assert.equal(m[0].strength, 'medium', 'a name alone is never strong');
});

test('shared links: normalized (www, trailing slash, case) and only links to other sites', () => {
  assert.equal(pf.normLink('https://WWW.JaneDoe.dev/'), pf.normLink('http://janedoe.dev'));
  assert.deepEqual(pf.tidyLinks(['https://a.example/x', 'https://sub.a.example/y', 'https://b.example/', 'https://www.b.example'], 'https://a.example/jdoe'), ['https://b.example/']);
  const mk = (id, site, links) => ({ id, site, kind: 'account', url: 'https://' + site + '/jdoe', status: 'read', displayName: null, links });
  const m = pf.compare([mk('p0', 'a.example', ['https://janedoe.dev/']), mk('p1', 'b.example', ['https://www.janedoe.dev']), mk('p2', 'c.example', ['https://other.example'])], ['jdoe']);
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].a, m[0].b], ['p0', 'p1']);
  assert.equal(m[0].signals[0].type, 'shared_link');
  assert.equal(m[0].signals[0].label, 'shared link');
  assert.deepEqual(m[0].signals[0].links, ['https://janedoe.dev/']);
});

test('end to end with a stub transport: same avatar across sites, Gravatar for the email, unknown stays unknown', async () => {
  const A = png(drawA(96), 96);
  const routes = {
    'https://one.example/jdoe': page('Jane Doe | One', 'https://one.example/u/jdoe.png'),
    'https://one.example/u/jdoe.png': { body: A },
    'https://two.example/jdoe': page('Jane Doe - Two', 'https://cdn.two.example/a.png'),
    'https://cdn.two.example/a.png': { body: png(drawA(64), 64) },
    'https://api.github.com/users/jdoe': { body: JSON.stringify({ name: 'Jane Doe', bio: 'hi', blog: 'janedoe.dev', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' }) },
    'https://avatars.githubusercontent.com/u/1?v=4': { body: fs.readFileSync(path.join(__dirname, 'fixtures/avatar-a.jpg')) },
    'https://three.example/jdoe': page('Someone Else', 'https://evil-cdn.example.net/x.png'),
  };
  const s = stub(routes);
  const out = await pf.fingerprints({
    usernames: ['jdoe'], emails: ['Jane@Example.org'], registry: pf.createRegistry(),
    hits: [
      { site: 'One', url: 'https://one.example/jdoe', confidence: 'high' },
      { site: 'Two', url: 'https://two.example/jdoe', confidence: 'medium' },
      { site: 'GitHub', url: 'https://github.com/jdoe', confidence: 'high' },
      { site: 'Three', url: 'https://three.example/jdoe', confidence: 'low' },
      { site: 'Down', url: 'https://down.example/jdoe', confidence: 'low' },
      { site: 'Gone', url: 'https://gone.example/jdoe', status: 'not_found' },
      { site: 'Catch', url: 'https://catch.example/jdoe', catchAll: true },
    ],
    send: s.send,
  });
  const by = (site) => out.profiles.find((p) => p.site === site);
  assert.equal(out.requested, 6, 'not-found and catch-all rows are never read; one email + five hits');
  assert.equal(by('Gravatar').email, 'jane@example.org');
  assert.ok(s.log.some((c) => /^https:\/\/api\.gravatar\.com\/v3\/profiles\/[0-9a-f]{64}$/.test(c.url)), 'Gravatar profile by SHA-256 of the address');
  assert.ok(s.log.some((c) => /^https:\/\/gravatar\.com\/avatar\/[0-9a-f]{64}\?s=96&d=404$/.test(c.url)), 'Gravatar avatar requested with d=404');
  assert.equal(by('Gravatar').status, 'read');
  assert.equal(by('Gravatar').avatar.status, 'unknown', 'a Gravatar that did not answer is unknown');
  assert.equal(by('GitHub').via[0], 'GitHub API', 'structured source preferred over the page');
  assert.ok(!s.log.some((c) => c.url === 'https://github.com/jdoe'), 'the GitHub page itself is not fetched');
  assert.equal(by('Three').avatar.status, 'unknown');
  assert.equal(by('Three').avatar.reason, 'host_not_allowed', 'avatar on an unrelated host is not fetched');
  assert.ok(!s.log.some((c) => c.url.includes('evil-cdn')), 'no request to an unrelated image host');
  assert.equal(by('Down').status, 'unknown'); assert.equal(by('Down').reason, 'timeout');
  // Every profile page went out as one GET on the catalog probe lane, with the Search timeout.
  for (const c of s.log.filter((c) => c.url.endsWith('/jdoe') && !c.url.startsWith('https://api.'))) { assert.equal(c.opts.method, 'GET'); assert.equal(c.opts.probe, true); assert.equal(c.opts.timeoutMs, 5000); assert.ok(!c.opts.headers.cookie && !c.opts.headers.authorization, 'no credentials'); }
  const pair = (x, y) => out.matches.find((m) => [m.siteA, m.siteB].sort().join() === [x, y].sort().join());
  for (const [x, y] of [['One', 'Two'], ['One', 'GitHub'], ['Two', 'GitHub']]) {
    const m = pair(x, y);
    assert.ok(m, x + ' and ' + y + ' match');
    assert.ok(m.signals.some((sg) => sg.type === 'avatar' && sg.label === 'same avatar' && sg.distance <= 10), 'same avatar');
    assert.ok(m.signals.some((sg) => sg.type === 'display_name'), 'and the same display name');
  }
  assert.equal(pair('One', 'Three'), undefined, 'different name, no avatar: no match');
  assert.equal(out.counts.matches, out.matches.length);
});

test('default avatars are suppressed: known URLs, blank images and a hash shared by unrelated searches', async () => {
  const reg = pf.createRegistry();
  const stock = png(drawB(80), 80);
  const run = (user) => {
    const routes = {
      ['https://a.example/' + user]: page('A', 'https://a.example/static/default-avatar.png'),
      ['https://b.example/' + user]: page('B', 'https://b.example/img/u-' + user + '.png'),
      ['https://b.example/img/u-' + user + '.png']: { body: flatPng(64) },
      ['https://c.example/' + user]: page('C', 'https://c.example/av/' + user + '.png'),
      ['https://c.example/av/' + user + '.png']: { body: stock },
      ['https://d.example/' + user]: page('D', 'https://d.example/p/' + user + '.png'),
      ['https://d.example/p/' + user + '.png']: { body: stock },
    };
    const s = stub(routes);
    return pf.fingerprints({ usernames: [user], registry: reg, send: s.send, hits: ['a', 'b', 'c', 'd'].map((x) => ({ site: x.toUpperCase(), url: 'https://' + x + '.example/' + user, confidence: 'medium' })) }).then((out) => ({ out, s }));
  };
  const first = await run('alice');
  const a = first.out.profiles.find((p) => p.site === 'A');
  assert.equal(a.avatar.status, 'default'); assert.equal(a.avatar.reason, 'default_url');
  assert.ok(!first.s.log.some((c) => c.url.includes('default-avatar')), 'a known default URL is not even fetched');
  const b = first.out.profiles.find((p) => p.site === 'B');
  assert.equal(b.avatar.status, 'default'); assert.equal(b.avatar.reason, 'blank_image');
  // C and D share one image in this search: that is a match (one person can reuse an avatar).
  assert.ok(first.out.matches.some((m) => m.signals.some((s) => s.type === 'avatar')));
  await run('bob');
  const third = await run('carol');
  for (const site of ['C', 'D']) {
    const p = third.out.profiles.find((x) => x.site === site);
    assert.equal(p.avatar.status, 'default', site + ': stock avatar seen for three unrelated searches');
    assert.equal(p.avatar.reason, 'shared_by_unrelated_searches');
    assert.equal(p.avatar.thumb, undefined, 'no thumbnail for a default avatar');
  }
  assert.ok(!third.out.matches.some((m) => m.signals.some((s) => s.type === 'avatar')), 'default avatars never produce a match');
  assert.equal(third.out.counts.defaultAvatars, 4);
  // The same search repeated does not count as unrelated.
  const reg2 = pf.createRegistry();
  for (let i = 0; i < 4; i++) reg2.note('0123456789abcdef', 'alice');
  assert.equal(reg2.groups('0123456789abcdef'), 1);
  assert.match('https://x.example/avatars/default_profile.png', pf.DEFAULT_AVATAR_URL);
  assert.match('https://www.gravatar.com/avatar/abc?d=mp', pf.DEFAULT_AVATAR_URL);
  assert.doesNotMatch('https://avatars.githubusercontent.com/u/12345?v=4', pf.DEFAULT_AVATAR_URL);
});

test('cap: at most 40 profiles per lookup, strongest first, and a bounded number in flight', async () => {
  const hits = [];
  for (let i = 0; i < 60; i++) hits.push({ site: 'Site' + i, url: 'https://s' + i + '.example/jdoe', confidence: i % 3 === 0 ? 'high' : i % 3 === 1 ? 'medium' : 'low' });
  const s = stub({ '*': (url) => (url.endsWith('/jdoe') ? page('P', null) : null) });
  const out = await pf.fingerprints({ usernames: ['jdoe'], hits, send: s.send, registry: pf.createRegistry() });
  assert.equal(out.requested, 40);
  assert.equal(out.capped, 20);
  assert.equal(s.log.length, 40, 'one request per profile (no avatar declared)');
  const ranks = out.profiles.map((p) => p.confidence);
  assert.equal(ranks.filter((r) => r === 'high').length, 20, 'every high-confidence hit was kept');
  assert.equal(ranks.filter((r) => r === 'low').length, 0, 'the lowest tier was cut first');
  assert.ok(s.peak() <= pf.LIMITS.concurrency, 'in-flight profiles bounded by the concurrency limit');
  // Emails take their room from the same cap; duplicates are read once.
  const s2 = stub({ '*': (url) => (url.endsWith('/jdoe') ? page('P', null) : null) });
  const out2 = await pf.fingerprints({ usernames: ['jdoe'], emails: ['a@b.example', 'A@B.example', 'c@d.example'], hits: hits.concat(hits), send: s2.send, registry: pf.createRegistry() });
  assert.equal(out2.requested, 40);
  assert.equal(out2.profiles.filter((p) => p.kind === 'email').length, 2);
  // An overall time budget stops the pass; what was not read is unknown.
  const slow = async (url, opts) => new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true }); });
  const out3 = await pf.fingerprints({ hits: hits.slice(0, 3), send: slow, overallMs: 1000, registry: pf.createRegistry() });
  assert.equal(out3.timedOut, true);
  assert.ok(out3.profiles.every((p) => p.status === 'unknown' && p.reason === 'time_budget'));
  // Per-request timeouts follow Settings > Search and are clamped.
  const s4 = stub({});
  await pf.fingerprints({ hits: hits.slice(0, 1), send: s4.send, timeoutMs: 999999, registry: pf.createRegistry() });
  assert.equal(s4.log[0].opts.timeoutMs, 10000);
});

// Frontend half in a node:vm sandbox.
function sandbox(fetchImpl) {
  const factories = [];
  const box = { console, URL, setTimeout, clearTimeout, AbortController, JSON, fetch: async (...a) => fetchImpl(...a), __LatticeFrontend: { register: (n, fn) => factories.push(fn) } };
  box.window = box;
  vm.createContext(box);
  for (const f of ['frontend/modules/profile-fingerprints.js', 'frontend/graph/entity-graph.js']) vm.runInContext(read(f), box, { filename: f });
  const env = { isLocalPage: true };
  factories.map((fn) => fn(env)).forEach((i) => typeof i === 'function' && i());
  return { box, env };
}
const FP = {
  profiles: [
    { id: 'p0', kind: 'account', site: 'One', url: 'https://one.example/jdoe', status: 'read', displayName: 'Jane Doe', links: [] },
    { id: 'p1', kind: 'account', site: 'Two', url: 'https://two.example/jdoe', status: 'read', displayName: 'Jane Doe', links: [] },
  ],
  matches: [{ a: 'p0', b: 'p1', siteA: 'One', siteB: 'Two', strength: 'strong', signals: [{ type: 'avatar', label: 'same avatar', strength: 'strong', distance: 1 }, { type: 'display_name', label: 'same display name', strength: 'medium' }] }],
  counts: { read: 2, matches: 1 },
};

test('Settings > Search switch: on by default, persisted, and off sends no profile requests', async () => {
  assert.equal(SP.DEFAULTS.readProfiles, true);
  assert.equal(SP.normalize(null).readProfiles, true);
  assert.equal(SP.normalize({ readProfiles: false }).readProfiles, false);
  assert.equal(SP.normalize({ readProfiles: 'no' }).readProfiles, true, 'non-boolean ignored');
  assert.equal(SP.toEngineOptions({ readProfiles: false }).readProfiles, false);
  const calls = [];
  const { env } = sandbox(async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => FP }; });
  const hits = [{ site: 'One', url: 'https://one.example/jdoe', confidence: 'high' }];
  const off = { options: { readProfiles: false }, local: {}, query: 'jdoe' };
  assert.equal(await env.profileFingerprints(off, { hits, usernames: ['jdoe'] }), null);
  assert.equal(calls.length, 0, 'switch off: nothing is fetched');
  assert.equal(off.local.profileFingerprints, undefined);
  assert.equal(await env.profileFingerprints({ options: { localOnly: true }, local: {} }, { hits }), null);
  assert.equal(await env.profileFingerprints({ options: {}, local: {} }, { hits: [] }), null);
  assert.equal(calls.length, 0, 'local-only and empty hit lists send nothing');
  const on = { options: { usernameTimeoutMs: 3000 }, local: { graphLinks: [] }, query: 'jdoe' };
  await env.profileFingerprints(on, { hits, usernames: ['jdoe'] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/profile-fingerprints');
  assert.equal(calls[0].body.timeoutMs, 3000, 'per-site timeout from Search settings');
  assert.ok(on.local.profileFingerprints);
  env.isLocalPage = false;
  assert.equal(await env.profileFingerprints({ options: {}, local: {} }, { hits }), null, 'browser mode: no local server, nothing fetched');
  assert.equal(calls.length, 1);
  // The switch is in the Search pane and documented in the guide.
  const html = read('lattice.html');
  assert.match(html, /id="search-readProfiles"[^>]*data-search-pref="readProfiles"/);
  const guide = html.slice(html.indexOf('id="g-settings"'), html.indexOf('id="g-exporting"'));
  assert.match(guide, /Read public profile details on hits/);
  assert.match(read('server/frontend-assets.cjs'), /"\/frontend\/modules\/profile-fingerprints\.js"/);
  assert.match(html, /<script src="frontend\/modules\/profile-fingerprints\.js"><\/script>/);
});

test('graph: fingerprint matches are observed edges from "profile fingerprint" and never change confidence or identity', async () => {
  const { box, env } = sandbox(async () => ({ ok: true, json: async () => FP }));
  const links = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks(FP)));
  assert.equal(links.length, 1);
  assert.equal(links[0].kind, 'observed');
  assert.equal(links[0].source, 'profile fingerprint');
  assert.match(links[0].label, /^fingerprint: same avatar, same display name$/);
  assert.deepEqual([links[0].from.type, links[0].to.type], ['url', 'url']);
  // Through the engine hook: the run's summary rows keep their confidence.
  const summary = { sites: [{ site: 'One', url: 'https://one.example/jdoe', status: 'found', confidence: 'low' }, { site: 'Two', url: 'https://two.example/jdoe', status: 'found', confidence: 'medium' }] };
  const before = JSON.stringify(summary);
  const ctx = { options: {}, query: 'jdoe', local: { siteSummary: summary, graphLinks: [{ from: { type: 'alias', value: 'jdoe' }, to: { type: 'url', value: 'https://one.example/jdoe' }, label: 'profile on One', kind: 'candidate', source: 'Sherlock' }] } };
  await env.profileFingerprints(ctx, { hits: box.LatticeFingerprints.hitsFromSummary(summary), usernames: ['jdoe'] });
  assert.equal(JSON.stringify(ctx.local.siteSummary), before, 'confidence untouched');
  assert.equal(ctx.local.graphLinks.length, 2);
  assert.equal(ctx.local.graphLinks[0].kind, 'candidate', 'existing candidate edge stays a candidate');
  // A second pass replaces, never duplicates, fingerprint edges.
  await env.profileFingerprints(ctx, { hits: box.LatticeFingerprints.hitsFromSummary(summary), usernames: ['jdoe'] });
  assert.equal(ctx.local.graphLinks.filter((l) => l.source === 'profile fingerprint').length, 1);
  // In the entity graph the edge is observed evidence between two profile URLs.
  const g = box.LatticeGraph.fromRun({ source: 'username', query: 'jdoe', data: { local: ctx.local, sources: [] } });
  const edges = g.edges.filter((e) => (e.sources || []).includes('profile fingerprint'));
  assert.equal(edges.length, 1);
  assert.equal(edges[0].kind, 'observed');
  assert.ok(g.edges.every((e) => ['observed', 'provider', 'candidate'].includes(e.kind)), 'no identity edge kind exists');
  const nodes = g.nodes.filter((n) => n.type === 'url');
  assert.ok(nodes.every((n) => n.type !== 'person'), 'no person node is created');
  // Deep Dive adds the same observed edges and leaves findings alone.
  const deep = read('frontend/modules/deep-dive.js');
  assert.match(deep, /g\.link\(a, b, l\.label, \{ kind: "observed", source: l\.source \}\)/);
  assert.doesNotMatch(deep.slice(deep.indexOf('---- Profile fingerprints ----'), deep.indexOf('function buildDeepGraph')), /confidence\s*=/, 'the fingerprint pass assigns no confidence');
  // hitsFromSummary reads only found rows with a profile URL, catch-alls excluded.
  const hs = box.LatticeFingerprints.hitsFromSummary({ sites: [{ site: 'A', url: 'https://a.example/u', status: 'found', confidence: 'low' }, { site: 'B', url: 'https://b.example/u', status: 'unknown' }, { site: 'C', url: 'https://c.example/u', status: 'found', confidence: 'high' }, { site: 'D', url: 'https://d.example/u', status: 'found', catchAll: true }, { site: 'E', status: 'found' }] });
  assert.deepEqual(hs.map((x) => x.site), ['C', 'A']);
});

test('route: same-origin POST, bounded input, and avatar hosts gated in the transport', () => {
  const proxy = read('local-proxy.cjs');
  const i = proxy.indexOf("pathname==='/profile-fingerprints'");
  assert.ok(i > 0);
  const route = proxy.slice(i, proxy.indexOf("pathname==='/integrated-probe'"));
  assert.match(route, /assertSameOrigin\(req\)/);
  assert.match(route, /d\.hits\.length>500/);
  const { hostAllowed } = require('../server/request.cjs');
  assert.equal(hostAllowed('evil.example.net', {}), false);
  assert.equal(hostAllowed('evil.example.net', { allowHost: () => true }), true);
  assert.equal(hostAllowed('evil.example.net', { allowHost: () => 'yes' }), false, 'only a strict true opens a host');
  assert.equal(pf.avatarHostAllowed('cdn.two.example', 'two.example'), true, 'same registrable domain');
  assert.equal(pf.avatarHostAllowed('avatars.githubusercontent.com', 'github.com'), true, 'known avatar CDN');
  assert.equal(pf.avatarHostAllowed('img.other.example', 'two.example'), false);
  assert.equal(pf.siteOf('a.b.example.co.uk'), 'example.co.uk');
  // Licenses for the vendored decoder ship with it.
  assert.match(read('THIRD_PARTY_NOTICES.txt'), /jpeg-js/);
  assert.ok(fs.existsSync(path.join(root, 'licenses/jpeg-js-LICENSE.txt')));
  assert.match(read('server/vendor/jpeg-js-decoder.cjs'), /Licensed under the Apache License, Version 2\.0/);
});
