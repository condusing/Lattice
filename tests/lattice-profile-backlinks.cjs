'use strict';
// Offline: profile backlinks (server/profile-backlinks.cjs, wired through
// server/profile-fingerprint.cjs, frontend/modules/profile-fingerprints.js,
// shared/source-families.js, shared/username-rarity.js). URL normalization,
// mutual vs one-way links, shared link vs backlink counted once, the
// "Self-asserted profile links" family, rarity never lowering a backlink,
// candidate leads that stay candidates, and escaping. Every HTTP exchange is
// a stub; no network.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const bl = require('../server/profile-backlinks.cjs');
const pf = require('../server/profile-fingerprint.cjs');
const SF = require('../shared/source-families.js');
const UR = require('../shared/username-rarity.js');

const key = (u) => bl.canonical(u) && bl.canonical(u).key;
const prof = (id, site, url, links, extra = {}) => ({ id, kind: 'account', site, url, status: 'read', links, ...extra });

test('URL normalization: scheme, www, trailing slash, host case and known aliases', () => {
  const same = [
    ['https://github.com/JaneDoe', 'http://www.github.com/janedoe/', 'HTTPS://GITHUB.COM/janedoe//', 'https://github.com/janedoe?tab=repositories#top'],
    ['https://twitter.com/jane', 'https://x.com/Jane', 'https://mobile.twitter.com/jane/', 'http://twitter.com/#!/jane', 'https://www.x.com/@jane'],
    ['https://www.reddit.com/user/jane', 'https://old.reddit.com/u/Jane/', 'https://reddit.com/user/jane'],
    ['https://mastodon.social/@jane', 'https://mastodon.social/users/jane'],
    ['https://www.facebook.com/profile.php?id=42', 'https://m.facebook.com/profile.php?id=42&ref=bookmarks'],
    ['https://de.linkedin.com/in/jane', 'https://www.linkedin.com/in/jane/'],
  ];
  for (const group of same) for (const u of group) assert.equal(key(u), key(group[0]), u + ' = ' + group[0]);
  // Different things stay different.
  assert.notEqual(key('https://facebook.com/profile.php?id=42'), key('https://facebook.com/profile.php?id=43'));
  assert.notEqual(key('https://github.com/jane'), key('https://gitlab.com/jane'));
  assert.notEqual(key('https://github.com/jane'), key('https://github.com/jane/repo'));
  assert.notEqual(key('https://youtube.com/channel/UCAbC'), key('https://youtube.com/channel/UCabc'), 'YouTube channel ids keep their case');
  assert.notEqual(key('https://example.com/users/jane'), key('https://example.com/@jane'), '/users/ folds to /@ only on fediverse servers');
  // GitHub Pages: an alias for the GitHub account of the same name, root only.
  assert.equal(key('https://Jane.github.io/'), 'jane.github.io');
  assert.deepEqual(bl.aliasKeys(bl.canonical('https://jane.github.io/')).map((a) => a.key), ['github.com/jane']);
  assert.deepEqual(bl.aliasKeys(bl.canonical('https://jane.github.io/blog/post')), [], 'a Pages sub-path is not the account');
  assert.deepEqual(bl.aliasKeys(bl.canonical('https://github.com/jane')).map((a) => a.key), ['jane.github.io']);
  assert.deepEqual(bl.aliasKeys(bl.canonical('https://github.com/jane/repo')), []);
  // Handles only from profile-shaped URLs.
  assert.equal(bl.canonical('https://x.com/Jane_Doe').handle, 'jane_doe');
  assert.equal(bl.canonical('https://bsky.app/profile/jane.bsky.social').handle, 'jane');
  assert.equal(bl.canonical('https://jane.tumblr.com/').handle, 'jane');
  assert.equal(bl.canonical('https://twitter.com/intent/tweet').handle, null);
  assert.equal(bl.canonical('https://facebook.com/profile.php?id=42').handle, null);
  assert.equal(bl.canonical('https://example.com/').handle, null);
  // Junk and non-web schemes are ignored.
  for (const bad of ['', 'not a url', 'javascript:alert(1)', 'ftp://x.example/a', 'https://user:pw@x.example/a', null]) assert.equal(bl.canonical(bad), null, String(bad));
});

test('mutual vs one-way: both directions are self-asserted, one direction is a claim', () => {
  const profiles = [
    prof('p0', 'GitHub', 'https://github.com/jane', ['https://x.com/jane', 'https://gitlab.com/jdoe']),
    prof('p1', 'X / Twitter', 'https://twitter.com/jane', ['https://www.github.com/Jane/']),
    prof('p2', 'GitLab', 'https://gitlab.com/jdoe', []),
    { id: 'p3', kind: 'account', site: 'Keybase', url: 'https://keybase.io/jane', status: 'unknown', reason: 'timeout' },
    prof('p4', 'DEV', 'https://dev.to/jane', ['https://keybase.io/jane']),
  ];
  const r = bl.analyze({ profiles, hits: profiles.map((p) => ({ site: p.site, url: p.url })) });
  const pair = (a, b) => r.matches.find((m) => [m.a, m.b].sort().join() === [a, b].sort().join());
  const mu = pair('p0', 'p1');
  assert.equal(mu.backlink, 'mutual');
  const ms = mu.signals.find((s) => s.type === 'mutual_backlink');
  assert.equal(ms.relation, 'self-asserted'); assert.equal(ms.strength, 'strong'); assert.equal(mu.strength, 'strong');
  assert.match(ms.detail, /self-asserted by the account owner\(s\), still not proof of a real-world identity/);
  const one = pair('p0', 'p2');
  assert.equal(one.backlink, 'claims');
  const cs = one.signals.find((s) => s.type === 'claimed_link');
  assert.equal(cs.relation, 'claims'); assert.equal(cs.from, 'p0'); assert.equal(cs.to, 'p2');
  assert.equal(cs.backCheck, 'no_backlink', 'GitLab was read and links nowhere back');
  assert.equal(one.strength, 'medium', 'a one-way claim alone is never strong');
  const unread = pair('p4', 'p3').signals.find((s) => s.type === 'claimed_link');
  assert.equal(unread.backCheck, 'not_read', 'the way back from an unread profile is unknown, not negative');
  assert.match(unread.detail, /unknown/);
  assert.equal(r.counts.mutual, 1); assert.equal(r.counts.claims, 2);
  assert.equal(r.matches[0], mu, 'mutual backlinks sort first');
  // GitHub Pages alias makes a mutual pair, and says how.
  const gp = bl.analyze({ profiles: [prof('a', 'GitHub', 'https://github.com/jane', ['https://mastodon.social/@jane']), prof('b', 'Mastodon', 'https://mastodon.social/@jane', ['https://jane.github.io/'])] });
  assert.equal(gp.matches[0].backlink, 'mutual');
  assert.match(gp.matches[0].signals[0].alias, /GitHub Pages/);
  // A profile linking to itself, or to another account on its own site, is no backlink.
  const self = bl.analyze({ profiles: [prof('a', 'Site', 'https://a.example/jane', ['https://a.example/jane/'])] });
  assert.equal(self.matches.length, 0);
});

test('shared link vs backlink: declared links of a pair count once', () => {
  // Through the real comparison: both declare janedoe.dev (shared) and link to each other.
  const profiles = [
    prof('p0', 'GitHub', 'https://github.com/jane', ['https://x.com/jane', 'https://janedoe.dev/']),
    prof('p1', 'X / Twitter', 'https://twitter.com/jane', ['https://github.com/jane', 'https://www.janedoe.dev']),
  ];
  const fpMatches = pf.compare(profiles, ['jane']);
  assert.equal(fpMatches.length, 1);
  assert.deepEqual(fpMatches[0].signals.map((s) => s.type), ['shared_link'], 'only the third-party site is a shared link; the profile links are not');
  const r = bl.analyze({ profiles, matches: fpMatches });
  const m = r.matches[0];
  assert.deepEqual(m.signals.map((s) => s.type), ['mutual_backlink', 'shared_link']);
  const sh = m.signals.find((s) => s.type === 'shared_link');
  assert.equal(sh.subsumed, true); assert.equal(sh.countedIn, 'mutual_backlink');
  // One-way claim + shared link stays medium: two medium signals would read
  // as strong, but they are the same owner's declarations.
  const p2 = [prof('a', 'GitHub', 'https://github.com/jane', ['https://gitlab.com/jane', 'https://janedoe.dev']), prof('b', 'GitLab', 'https://gitlab.com/jane', ['https://janedoe.dev'])];
  const r2 = bl.analyze({ profiles: p2, matches: pf.compare(p2, ['jane']) });
  assert.equal(r2.matches[0].backlink, 'claims');
  assert.equal(r2.matches[0].strength, 'medium', 'shared link is not counted on top of the claim');
  assert.equal(bl.strengthOf([{ strength: 'medium' }, { strength: 'medium' }]), 'strong');
  assert.equal(bl.strengthOf([{ strength: 'medium' }, { strength: 'medium', subsumed: true }]), 'medium');
  // A "shared link" that is itself a found profile is two claims to that
  // profile, never a third-party link between the two declarers.
  const p4 = [prof('a', 'Keybase', 'https://keybase.io/jane', ['https://github.com/jane', 'https://janedoe.dev']), prof('b', 'DEV', 'https://dev.to/jane', ['https://github.com/jane/']), prof('c', 'GitHub', 'https://github.com/jane', [])];
  const r4 = bl.analyze({ profiles: p4, matches: pf.compare(p4, ['jane']) });
  assert.equal(r4.matches.find((m) => [m.a, m.b].sort().join() === 'a,b'), undefined, 'no Keybase/DEV shared-link match through the GitHub profile');
  assert.equal(r4.matches.filter((m) => m.backlink === 'claims').length, 2);
  // Graph: one backlink edge, and no fingerprint edge when the shared link was its only signal.
  const { box } = sandbox();
  const links = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks({ profiles, matches: r.matches, leads: [] })));
  assert.equal(links.length, 1);
  assert.deepEqual([links[0].label, links[0].source, links[0].relation, links[0].kind], ['Mutual backlink', 'profile backlink', 'self-asserted', 'observed']);
  // Avatar + backlink: two edges, two families, the shared link left out of the fingerprint label.
  r.matches[0].signals.push({ type: 'avatar', label: 'same avatar', strength: 'strong', distance: 2 });
  const l2 = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks({ profiles, matches: r.matches, leads: [] })));
  assert.deepEqual(l2.map((l) => l.label).sort(), ['Mutual backlink', 'fingerprint: same avatar']);
  // A one-way claim edge points from the profile that declares it.
  const p3 = [prof('a', 'A', 'https://a.example/jane', []), prof('b', 'B', 'https://b.example/jane', ['https://a.example/jane'])];
  const l3 = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks({ profiles: p3, ...bl.analyze({ profiles: p3 }) })));
  assert.equal(l3[0].label, 'Claims link'); assert.equal(l3[0].from.value, 'https://b.example/jane'); assert.equal(l3[0].relation, 'claims');
});

test('independence: backlinks are their own family, distinct from the fingerprint family', () => {
  const f = SF.resolve('profile backlink');
  assert.equal(f.id, 'self-asserted-links'); assert.equal(f.label, 'Self-asserted profile links'); assert.equal(f.counts, true);
  assert.equal(SF.resolve({ name: 'profile backlink', url: 'https://github.com/jane' }).id, 'self-asserted-links', 'a URL does not narrow it to a site family');
  assert.equal(SF.resolve('profile fingerprint').id, 'profile-fingerprint');
  assert.equal(SF.providerIdFamily('server:profileBacklinks'), 'self-asserted-links');
  const sc = SF.score(['profile backlink', 'profile backlink', 'profile fingerprint']);
  assert.equal(sc.count, 2, 'repeats add nothing; backlink and fingerprint are two families');
  assert.match(SF.FAMILIES['self-asserted-links'].upstream, /count once/);
  assert.match(SF.FAMILIES['profile-fingerprint'].upstream, /shared third-party links/, 'fingerprint family covers only shared third-party links');
});

test('rarity never lowers a backlink; it still weighs username-only evidence', () => {
  const common = UR.score('mike123');
  assert.ok(common.weight < 1);
  const back = UR.weigh(SF.score(['profile backlink']), common);
  assert.equal(back.weighted, back.count, 'mutual backlink keeps its full weight');
  assert.equal(back.usernameRarity, undefined);
  assert.match(back.rarityExempt, /declare this link themselves/);
  const mixed = UR.weigh(SF.score(['profile backlink', 'WhatsMyName']), common);
  assert.equal(mixed.weighted, mixed.count, 'a link that includes a backlink is not weighed down');
  const plain = UR.weigh(SF.score(['WhatsMyName']), common);
  assert.ok(plain.weighted < plain.count, 'username-only evidence is still weighed');
  // The entity graph scores a backlink edge (two profile URLs) at full weight.
  const { box } = sandbox();
  box.LatticeSourceFamilies = SF; box.LatticeUsernameRarity = UR;
  const g = box.LatticeGraph.fromRun({ source: 'username', query: 'mike123', data: { local: { graphLinks: [
    { from: { type: 'url', value: 'https://github.com/mike123' }, to: { type: 'url', value: 'https://twitter.com/mike123' }, label: 'Mutual backlink', kind: 'observed', source: 'profile backlink', relation: 'self-asserted' },
  ] } } });
  const j = box.LatticeGraph.toJSON(g);
  const e = j.links.find((l) => l.label === 'Mutual backlink');
  assert.equal(e.kind, 'observed');
  assert.equal(e.properties.relation, 'self-asserted');
  assert.deepEqual(e.independence.families, ['Self-asserted profile links']);
  assert.equal(e.independence.usernameRarity, undefined);
});

test('candidate leads: declared links to sites not found stay candidates; never found, never identity', async () => {
  const profiles = [
    prof('p0', 'GitHub', 'https://github.com/jane', ['https://x.com/janeq', 'https://gitlab.com/someoneelse', 'https://janedoe.dev/', 'https://twitter.com/intent/tweet']),
    prof('p1', 'Codeberg', 'https://codeberg.org/jane', ['https://x.com/JaneQ/'], { candidate: true }),
  ];
  const hits = profiles.map((p) => ({ site: p.site, url: p.url })).concat([{ site: 'GitLab', url: 'https://gitlab.com/jane' }]);
  const r = bl.analyze({ profiles, hits });
  assert.equal(r.matches.length, 0, 'leads are not matches');
  const byKey = Object.fromEntries(r.leads.map((l) => [l.key, l]));
  assert.ok(byKey['twitter.com/janeq']); assert.deepEqual(byKey['twitter.com/janeq'].from, ['p0', 'p1'], 'deduped across profiles');
  assert.equal(byKey['twitter.com/janeq'].kind, 'account'); assert.equal(byKey['twitter.com/janeq'].handle, 'janeq');
  assert.equal(byKey['janedoe.dev'].kind, 'website'); assert.equal(byKey['janedoe.dev'].handle, null);
  assert.equal(byKey['gitlab.com/someoneelse'], undefined, 'a site already found is not a lead');
  for (const l of r.leads) assert.equal(l.candidate, true);
  assert.equal(r.counts.leads, r.leads.length);
  // Through fingerprints(): the response carries leads and counts; nothing extra is fetched.
  const log = [];
  const send = async (url) => {
    log.push(url);
    const pages = {
      'https://a.example/jane': `<html><head><title>Jane</title></head><body><a rel="me" href="https://b.example/jane">b</a><a rel="me" href="https://elsewhere.example/@janeq">e</a></body></html>`,
      'https://b.example/jane': `<html><head><title>Jane</title></head><body><a rel="me" href="https://A.example/jane/">a</a></body></html>`,
    };
    if (!pages[url]) throw new Error('Upstream timeout');
    return { status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from(pages[url]), finalUrl: url };
  };
  const out = await pf.fingerprints({ usernames: ['jane'], send, registry: pf.createRegistry(), hits: [{ site: 'A', url: 'https://a.example/jane', confidence: 'high' }, { site: 'B', url: 'https://b.example/jane', confidence: 'high' }] });
  assert.deepEqual(log.sort(), ['https://a.example/jane', 'https://b.example/jane'], 'one read per hit, no fetch for backlinks or leads');
  assert.equal(out.counts.mutualBacklinks, 1); assert.equal(out.counts.leads, 1);
  assert.equal(out.leads[0].key, 'elsewhere.example/@janeq'); assert.equal(out.leads[0].candidate, true);
  assert.match(out.note, /candidate leads, not found accounts/);
  // Frontend: a lead is a candidate edge; the profile list never shows it as found.
  const { box } = sandbox();
  const links = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks(out)));
  const lead = links.find((l) => l.label === 'declares link (lead)');
  assert.equal(lead.kind, 'candidate'); assert.equal(lead.source, 'profile backlink'); assert.equal(lead.to.props.lead, true);
  assert.equal(links.find((l) => l.label === 'Mutual backlink').kind, 'observed');
  // A pair involving an unverified catalog candidate stays a candidate edge.
  const candOut = { profiles: out.profiles.map((p) => (p.site === 'B' ? { ...p, candidate: true } : p)), matches: out.matches, leads: [] };
  assert.equal(JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks(candOut)))[0].kind, 'candidate');
  // Deep Dive: account leads become candidate handle findings with a candidate edge (source wired, capped, never found).
  const dd = read('frontend/modules/deep-dive.js');
  assert.match(dd, /addFinding\("handle", l\.handle, leadRound, "candidate"/);
  assert.match(dd, /confidence: "candidate", exactMatch: false/);
  assert.match(dd, /backlinkLeads\.length >= 6/);
});

test('escaping: hostile URLs and labels never reach markup unescaped', () => {
  // Hostile declared links: non-web schemes are dropped; the rest are plain data.
  const nasty = 'https://evil.example/"><img src=x onerror=alert(1)>';
  const profiles = [prof('p0', '<b>Site</b>', 'https://a.example/jane', ['javascript:alert(1)', 'data:text/html,<script>1</script>', nasty])];
  const r = bl.analyze({ profiles });
  assert.equal(r.leads.length, 1);
  assert.equal(r.leads[0].handle, null, 'markup in a path is never a handle');
  const { box } = sandbox();
  const links = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks({ profiles, matches: [], leads: [...r.leads, { url: 'javascript:alert(1)', from: ['p0'] }] })));
  assert.equal(links.length, 1, 'a non-https lead never becomes a link');
  assert.ok(!/[<>"]/.test(links[0].to.value), 'URL is normalized by the URL parser (percent-encoded)');
  // The renderer builds every lead and chip with textContent/attributes, never innerHTML.
  const src = read('frontend/modules/profile-fingerprints.js');
  assert.ok(!/innerHTML/.test(src), 'no innerHTML in the fingerprint/backlink renderer');
  // Source-family html escapes the family label and upstream text.
  const html = SF.html(SF.score(['profile backlink']));
  assert.match(html, /Self-asserted profile links/);
  const hostile = SF.html(SF.score([{ name: '<img src=x onerror=alert(1)> profile backlink' }]));
  assert.ok(!/<img/.test(hostile) && /&lt;img/.test(hostile), 'a hostile source name is escaped in the chip');
  // The guide documents the feature.
  const guide = read('lattice.html');
  assert.match(guide, /id="g-backlinks"/);
  assert.match(guide, /Mutual backlink/); assert.match(guide, /Claims link/); assert.match(guide, /never a found account/);
});

test('review: link wrappers, shorteners, queries, IDN and percent-encoding', () => {
  // Site-added wrappers unwrap to the link the owner placed (nothing fetched).
  assert.equal(key('https://l.facebook.com/l.php?u=https%3A%2F%2Fgithub.com%2FJane&h=AT0'), 'github.com/jane');
  assert.equal(key('https://www.youtube.com/redirect?q=https://x.com/jane&event=video'), 'twitter.com/jane');
  assert.equal(key('https://www.google.com/url?q=https://gitlab.com/jane&sa=D'), 'gitlab.com/jane');
  assert.equal(key('https://steamcommunity.com/linkfilter/?url=https://github.com/jane'), 'github.com/jane');
  assert.equal(key('https://href.li/?https://github.com/jane'), 'github.com/jane');
  assert.equal(key('https://l.facebook.com/l.php?u=' + encodeURIComponent('https://www.youtube.com/redirect?q=https://github.com/jane')), 'github.com/jane', 'nested wrappers');
  assert.equal(bl.canonical('https://l.facebook.com/l.php?u=https%3A%2F%2Fgithub.com%2Fjane').url, 'https://github.com/jane');
  assert.equal(bl.canonical('https://l.facebook.com/l.php?u=javascript%3Aalert(1)'), null, 'a wrapper around javascript: is no link');
  assert.equal(bl.canonical('https://www.google.com/url?q=data:text/html,x'), null);
  // An arbitrary ?url= on another site is that site's own page, never unwrapped (no faked backlink).
  assert.match(key('https://evil.example/go?url=https://github.com/jane'), /^evil\.example\/go\?url=/);
  assert.match(key('https://t.co/redirect?url=https://github.com/jane'), /^t\.co\//);
  // Shorteners are opaque: kept as-is (case-sensitive code), never a handle.
  const tc = bl.canonical('https://t.co/AbC123');
  assert.equal(tc.opaque, true); assert.equal(tc.key, 't.co/AbC123'); assert.equal(tc.handle, null);
  assert.notEqual(key('https://bit.ly/AbC'), key('https://bit.ly/abc'));
  // Non-profile URLs keep their non-tracking query; profile URLs drop it.
  assert.notEqual(key('https://www.youtube.com/watch?v=AAA'), key('https://www.youtube.com/watch?v=BBB'));
  assert.equal(key('https://youtube.com/watch?v=AAA&feature=share&si=x'), key('https://m.youtube.com/watch?v=AAA'));
  assert.equal(key('https://example.com/?utm_source=x&b=2&a=1'), 'example.com?a=1&b=2');
  assert.equal(key('https://github.com/jane?utm_source=x'), 'github.com/jane');
  // IDN: Unicode and punycode hosts are one host; a look-alike host is not the real site.
  assert.equal(key('https://b\u00fccher.example/jane'), key('https://xn--bcher-kva.example/jane'));
  assert.notEqual(key('https://g\u0456thub.com/jane'), key('https://github.com/jane'));
  assert.equal(bl.canonical('https://g\u0456thub.com/jane').site, 'xn--gthub-n2e.com');
  // Unicode paths: encoded and raw forms match, hex case does not matter; reserved characters stay encoded.
  assert.equal(key('https://example.com/caf%C3%A9'), key('https://example.com/caf\u00e9'));
  assert.equal(key('https://example.com/caf%c3%a9'), key('https://example.com/CAF%C3%89'));
  assert.notEqual(key('https://example.com/a%2Fb'), key('https://example.com/a/b'), '%2F is not a path separator');
  assert.equal(key('https://example.com/%E0%A4%A'), 'example.com/%e0%a4%a', 'broken escapes kept as sent');
  // Ports and credentials.
  assert.equal(key('https://github.com:443/jane'), 'github.com/jane');
  assert.equal(bl.canonical('https://github.com@evil.example/jane'), null, 'userinfo URLs are rejected');
  assert.notEqual(key('https://evil.example/go?url=https://a.example/x'), key('https://evil.example/go?url=https://b.example/y'), 'single-segment redirects keep their target');
});

test('review: shared links only for the same page; wrappers deduped and unwrapped when read', () => {
  // Two profiles linking to different videos (or different wrapped targets) share nothing.
  const a = prof('a', 'GitHub', 'https://github.com/jane', ['https://www.youtube.com/watch?v=AAA']);
  const b = prof('b', 'GitLab', 'https://gitlab.com/jane', ['https://www.youtube.com/watch?v=BBB']);
  assert.equal(pf.compare([a, b], ['jane']).length, 0);
  const same = pf.compare([a, { ...b, links: ['https://youtube.com/watch?v=AAA&si=share'] }], ['jane']);
  assert.deepEqual(same[0].signals.map((s) => s.type), ['shared_link']);
  // tidyLinks unwraps site wrappers (even on the wrapper's own site) and keeps distinct targets.
  const t = pf.tidyLinks(['https://l.facebook.com/l.php?u=https%3A%2F%2Fgithub.com%2Fjane', 'https://l.facebook.com/l.php?u=https%3A%2F%2Fgitlab.com%2Fjane', 'https://github.com/jane/'], 'https://www.facebook.com/jane');
  assert.deepEqual(t, ['https://github.com/jane', 'https://gitlab.com/jane']);
  const p1 = prof('p1', 'Facebook', 'https://www.facebook.com/jane', ['https://l.facebook.com/l.php?u=https%3A%2F%2Fgithub.com%2Fjane']);
  const p2 = prof('p2', 'GitHub', 'https://github.com/jane', ['https://facebook.com/jane']);
  assert.equal(bl.analyze({ profiles: [p1, p2] }).matches[0].backlink, 'mutual', 'a wrapped link back still counts');
});

test('review: a link back that may be hidden is unknown, never negative', () => {
  const many = Array.from({ length: 12 }, (_, i) => 'https://site' + i + '.example/');
  const shortened = ['https://t.co/AbC'];
  for (const [links, want] of [[[], 'no_backlink'], [many, 'links_capped'], [shortened, 'shortened_links']]) {
    const r = bl.analyze({ profiles: [prof('a', 'A', 'https://a.example/jane', ['https://b.example/jane']), prof('b', 'B', 'https://b.example/jane', links)] });
    const s = r.matches[0].signals[0];
    assert.equal(s.backCheck, want);
    assert.ok(s.detail.endsWith(bl.BACK_TEXT[want]));
    if (want !== 'no_backlink') assert.match(s.detail, /unknown/);
  }
  assert.match(bl.BACK_TEXT.no_backlink, /not evidence against/);
  assert.doesNotMatch(bl.BACK_TEXT.no_backlink, /declares no link back/);
  // Shortened links are neither backlinks nor leads.
  const r = bl.analyze({ profiles: [prof('a', 'A', 'https://a.example/jane', ['https://bit.ly/xyz', 'https://t.co/q'])] });
  assert.equal(r.leads.length, 0);
});

test('review: links to found hits that were not read draw a claims edge, not a lead', () => {
  const profiles = [prof('a', 'GitHub', 'https://github.com/jane', ['https://gitlab.com/jane', 'https://codeberg.org/jane']), prof('b', 'Keybase', 'https://keybase.io/jane', ['https://GitLab.com/jane/'])];
  const hits = [{ site: 'GitHub', url: 'https://github.com/jane' }, { site: 'Keybase', url: 'https://keybase.io/jane' }, { site: 'GitLab', url: 'https://gitlab.com/jane' }];
  const r = bl.analyze({ profiles, hits });
  assert.equal(r.hitClaims.length, 2); assert.equal(r.counts.hitClaims, 2);
  assert.ok(r.hitClaims.every((c) => c.url === 'https://gitlab.com/jane' && c.backCheck === 'not_read' && c.relation === 'claims'));
  assert.deepEqual(r.leads.map((l) => l.key), ['codeberg.org/jane']);
  assert.equal(r.matches.length, 0, 'no shared-link pair between the two declarers either');
  const { box } = sandbox();
  const links = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks({ profiles, ...r })));
  const claims = links.filter((l) => l.label === 'Claims link');
  assert.equal(claims.length, 2);
  assert.ok(claims.every((l) => l.to.value === 'https://gitlab.com/jane' && l.relation === 'claims' && l.source === 'profile backlink'));
  // From an unverified candidate profile, the edge stays a candidate.
  const rc = bl.analyze({ profiles: [{ ...profiles[0], candidate: true }], hits });
  const lc = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks({ profiles: [{ ...profiles[0], candidate: true }], ...rc })));
  assert.equal(lc.find((l) => l.label === 'Claims link').kind, 'candidate');
});

test('review: the fingerprint edge keeps its own strength, not the backlink\'s', () => {
  const profiles = [prof('a', 'GitHub', 'https://github.com/jane', ['https://x.com/jane']), prof('b', 'X', 'https://x.com/jane', ['https://github.com/jane'])];
  const r = bl.analyze({ profiles, matches: [{ a: 'a', b: 'b', signals: [{ type: 'display_name', label: 'similar display name', strength: 'weak' }], strength: 'weak' }] });
  assert.equal(r.matches[0].strength, 'strong');
  const { box } = sandbox();
  const links = JSON.parse(JSON.stringify(box.LatticeFingerprints.graphLinks({ profiles, ...r })));
  assert.equal(links.find((l) => l.source === 'profile fingerprint').strength, 'weak');
  assert.equal(links.find((l) => l.label === 'Mutual backlink').strength, 'strong');
});

function sandbox() {
  const factories = [];
  const box = { console, URL, setTimeout, clearTimeout, AbortController, JSON, fetch: async () => ({ ok: false }), __LatticeFrontend: { register: (n, fn) => factories.push(fn) } };
  box.window = box;
  vm.createContext(box);
  for (const f of ['frontend/modules/profile-fingerprints.js', 'frontend/graph/entity-graph.js']) vm.runInContext(read(f), box, { filename: f });
  const env = { isLocalPage: true };
  factories.map((fn) => fn(env)).forEach((i) => typeof i === 'function' && i());
  return { box, env };
}
