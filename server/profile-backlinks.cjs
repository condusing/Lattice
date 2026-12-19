'use strict';

// Profile backlinks: links the account owner placed on their own profiles.
//
// Profile fingerprints (server/profile-fingerprint.cjs) already keep the
// outbound links each profile declares (rel="me", JSON-LD sameAs, API link
// fields). This file reads those declarations against the profile URLs the
// lookup found:
//
//   - claims link: profile A declares a link to profile B's URL (one way);
//   - mutual backlink: A links to B and B links to A. Both declarations were
//     made by whoever controls each account, so the pair is self-asserted:
//     the strongest signal short of identity, still not proof of who runs
//     the accounts;
//   - candidate lead: a declared link to a site the lookup did not find.
//     A lead is something to check, never a found account.
//
// Semantics kept distinct from the fingerprint "shared link" signal: a shared
// link is a third-party URL both profiles declare; a backlink is one profile
// declaring the other. A pair's declared links count once: when a pair has a
// backlink, its shared-link signal stays visible but is marked as counted in
// the backlink ("subsumed") and no longer adds to the pair's strength.
//
// Nothing is fetched here. A one-way claim is checked only against B's
// profile as already read (within profile fingerprints' caps): when B was
// read and declares no link back, that is reported; when B was not read, the
// way back is unknown, never negative.

const { siteOf } = require('./profile-fingerprint.cjs');
const { usernameSubdomainSuffixes } = require('./catalog/username.cjs');

const LIMITS = Object.freeze({ maxLeads: 20, maxClaims: 200 });

// Hosts that are the same site under another name.
const HOST_ALIASES = {
  'x.com': 'twitter.com', 'twitter.com': 'twitter.com', 'mobile.twitter.com': 'twitter.com', 'mobile.x.com': 'twitter.com',
  'old.reddit.com': 'reddit.com', 'new.reddit.com': 'reddit.com', 'np.reddit.com': 'reddit.com', 'sh.reddit.com': 'reddit.com',
  'instagr.am': 'instagram.com', 'fb.com': 'facebook.com', 'web.facebook.com': 'facebook.com', 'fb.me': 'facebook.com',
  'music.youtube.com': 'youtube.com', 'bsky.social': 'bsky.app',
};
// Fediverse servers where /users/name and /@name are one profile.
const FEDIVERSE = new Set(['mastodon.social', 'mastodon.online', 'mstdn.social', 'fosstodon.org', 'hachyderm.io', 'infosec.exchange', 'mas.to', 'mastodon.world', 'techhub.social', 'universeodon.com', 'ioc.exchange', 'social.vivaldi.net']);
// Path words that are site pages, never a person's handle.
const RESERVED = new Set(['home', 'about', 'share', 'sharer', 'intent', 'search', 'explore', 'login', 'signin', 'signup', 'join', 'register', 'watch', 'hashtag', 'status', 'settings', 'help', 'privacy', 'terms', 'tos', 'legal', 'contact', 'jobs', 'careers', 'blog', 'news', 'features', 'pricing', 'download', 'downloads', 'docs', 'support', 'policies', 'policy', 'i', 'p', 'r', 'tag', 'tags', 'topics', 'trending', 'notifications', 'messages', 'feed', 'index', 'index.html', 'en', 'en-us', 'wiki', 'shop', 'store', 'events', 'groups', 'pages', 'marketplace', 'explore', 'discover']);
const HANDLE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{1,39}$/;

function stripHost(h) {
  let host = String(h || '').toLowerCase().replace(/\.$/, '');
  const parts = host.split('.');
  if (parts.length > 2 && /^(?:www\d*|m|mobile)$/.test(parts[0])) host = parts.slice(1).join('.');
  if (/^[a-z]{2}(?:-[a-z]{2})?\.linkedin\.com$/.test(host)) host = 'linkedin.com';
  return HOST_ALIASES[host] || host;
}
function sharedSuffix(host) {
  for (const s of usernameSubdomainSuffixes) if (host.endsWith('.' + s)) return s;
  return null;
}
// The site a canonical host belongs to: a username subdomain (user.github.io)
// is its own site; anything else is the registrable domain.
function siteKey(host) { return sharedSuffix(host) ? host : siteOf(host); }

/*
 * canonical(url) -> { key, host, path, site, handle } or null.
 * key ignores scheme, port, "www."/"m.", trailing slashes, query and fragment
 * (Facebook's profile.php?id= is kept), and host case; paths are compared
 * case-insensitively (profile handles are case-insensitive on the sites that
 * declare them) except YouTube channel ids. Known aliases are folded:
 * x.com = twitter.com, reddit /u/ = /user/, fediverse /users/name = /@name,
 * Twitter "#!/" paths.
 */
function canonical(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname) return null;
  const host = stripHost(u.hostname);
  let path = u.pathname;
  if (host === 'twitter.com' && /^#!\//.test(u.hash)) path = u.hash.slice(2);
  try { path = decodeURIComponent(path); } catch { /* keep as sent */ }
  path = path.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  if (!(host === 'youtube.com' && /^\/channel\//i.test(path))) path = path.toLowerCase();
  if (host === 'reddit.com') path = path.replace(/^\/u\//, '/user/');
  if (FEDIVERSE.has(host)) path = path.replace(/^\/users\//, '/@');
  if (host === 'twitter.com' || host === 'instagram.com') path = path.replace(/^\/@/, '/');
  let query = '';
  if (host === 'facebook.com' && path === '/profile.php') { const id = u.searchParams.get('id'); if (id && /^\d{1,20}$/.test(id)) query = '?id=' + id; }
  const key = host + path + query;
  return { key, host, path, site: siteKey(host), handle: handleOf(host, path) };
}

// The handle a profile URL names, when its shape is a profile URL.
function handleOf(host, path) {
  const suffix = sharedSuffix(host);
  if (suffix && !path) { const label = host.slice(0, -(suffix.length + 1)); return label.includes('.') || !HANDLE.test(label) ? null : label; }
  let m = /^\/@?([^/]+)$/.exec(path) || /^\/(?:u|user|users|in|profile|id|people|c)\/@?([^/]+)$/.exec(path);
  if (!m) return null;
  let h = m[1];
  if (host === 'bsky.app') h = h.replace(/\.bsky\.social$/, '');
  if (RESERVED.has(h) || !HANDLE.test(h) || /\.(?:php|html?|aspx?|jsp|cgi)$/i.test(h) || /^\d+$/.test(h) && host !== 'steamcommunity.com') return null;
  return h;
}

// Other keys a declared link may stand for. A GitHub Pages root
// (user.github.io) is published by the GitHub account of the same name, so
// it answers for github.com/user and back. Carefully: only the Pages root
// and only a single-segment GitHub path; the account may be an organization.
function aliasKeys(c) {
  if (!c) return [];
  const m = /^([a-z0-9-]{1,39})\.github\.io$/.exec(c.host);
  if (m && !c.path) return [{ key: 'github.com/' + m[1], via: 'GitHub Pages site of the same GitHub account' }];
  const g = c.host === 'github.com' && /^\/([a-z0-9-]{1,39})$/.exec(c.path);
  if (g) return [{ key: g[1] + '.github.io', via: 'GitHub account that publishes this GitHub Pages site' }];
  return [];
}

const ORDER = { strong: 3, medium: 2, weak: 1 };
// A match's strength from the signals that count (subsumed ones do not).
function strengthOf(signals) {
  const live = signals.filter((s) => !s.subsumed);
  if (!live.length) return 'weak';
  const top = live.reduce((m, s) => (ORDER[s.strength] > ORDER[m] ? s.strength : m), 'weak');
  return top === 'medium' && live.filter((s) => s.strength !== 'weak').length >= 2 ? 'strong' : top;
}

const MUTUAL_NOTE = 'Both profiles link to each other: self-asserted by the account owner(s), still not proof of a real-world identity.';
const CLAIM_NOTE = 'One profile links to the other. Anyone can link to any account, so a one-way link is a claim, not proof.';

/*
 * analyze({ profiles, hits, matches }) -> { matches, leads, counts }
 * profiles: fingerprint profiles ({id, site, url, kind, status, links, candidate}).
 * hits: every hit the lookup sent (also the ones not read), for "already found".
 * matches: fingerprint matches; backlink signals join the pair's match (or a
 * new match), and a pair's shared-link signal is subsumed by its backlink.
 */
function analyze({ profiles = [], hits = [], matches = [] } = {}) {
  const list = Array.isArray(profiles) ? profiles : [];
  const out = Array.isArray(matches) ? matches.slice() : [];
  // Profile URL keys -> profile.
  const byKey = new Map();
  for (const p of list) {
    const c = p && p.url ? canonical(p.url) : null;
    if (c && !byKey.has(c.key)) byKey.set(c.key, p);
  }
  // Sites the lookup found (hits and profiles), by site key.
  const foundSites = new Set(), foundKeys = new Set(byKey.keys());
  for (const h of (Array.isArray(hits) ? hits : []).slice(0, 400)) {
    const c = h && typeof h.url === 'string' ? canonical(h.url) : null;
    if (c) { foundSites.add(c.site); foundKeys.add(c.key); }
  }
  for (const k of byKey.keys()) { const c = canonical('https://' + k); if (c) foundSites.add(c.site); }

  // A shared link that is itself a found profile is not a third-party link:
  // each side's link to it is already a backlink (claims) to that profile, so
  // counting it again between the two declarers would count it twice.
  for (let i = out.length - 1; i >= 0; i--) {
    const m = out[i];
    if (!Array.isArray(m.signals)) continue;
    for (const s of m.signals) {
      if (s.type !== 'shared_link' || !Array.isArray(s.links)) continue;
      s.links = s.links.filter((u) => { const c = canonical(u); return !(c && (byKey.has(c.key) || aliasKeys(c).some((al) => byKey.has(al.key)))); });
      if (s.links.length) s.detail = s.links.slice(0, 2).map((u) => (canonical(u) || {}).key || u).join(', ');
    }
    m.signals = m.signals.filter((s) => s.type !== 'shared_link' || (s.links && s.links.length));
    if (!m.signals.length) out.splice(i, 1);
    else m.strength = strengthOf(m.signals);
  }

  // Declared links: claims between found profiles, leads elsewhere.
  const claims = new Map(); // "fromId>toId" -> { via, link }
  const leads = new Map();
  for (const a of list) {
    if (!a || a.status !== 'read' || !Array.isArray(a.links)) continue;
    for (const link of a.links.slice(0, 12)) {
      const c = canonical(link);
      if (!c) continue;
      let b = byKey.get(c.key), via = null;
      if (!b) for (const al of aliasKeys(c)) { if (byKey.has(al.key)) { b = byKey.get(al.key); via = al.via; break; } }
      if (b) {
        if (b === a || b.id === a.id) continue;
        const k = a.id + '>' + b.id;
        if (!claims.has(k) && claims.size < LIMITS.maxClaims) claims.set(k, { from: a, to: b, link, via });
        continue;
      }
      if (foundKeys.has(c.key) || foundSites.has(c.site) || aliasKeys(c).some((al) => foundKeys.has(al.key))) continue;
      const lead = leads.get(c.key);
      if (lead) { if (!lead.from.includes(a.id) && lead.from.length < 6) lead.from.push(a.id); continue; }
      if (leads.size >= LIMITS.maxLeads) continue;
      leads.set(c.key, { url: link, key: c.key, host: c.host, handle: c.handle, kind: c.handle ? 'account' : 'website', from: [a.id], candidate: true, ...(a.candidate ? { fromCandidate: true } : {}) });
    }
  }

  // Pairs: mutual when both directions were declared, otherwise a claim.
  const pairKey = (x, y) => [x, y].sort().join('|');
  const seenPairs = new Set();
  let mutual = 0, oneWay = 0;
  for (const cl of claims.values()) {
    const a = cl.from, b = cl.to, pk = pairKey(a.id, b.id);
    if (seenPairs.has(pk)) continue;
    seenPairs.add(pk);
    const back = claims.get(b.id + '>' + a.id);
    let m = out.find((x) => pairKey(x.a, x.b) === pk);
    if (!m) { m = { a: a.id, b: b.id, siteA: a.site, siteB: b.site, urlA: a.url || null, urlB: b.url || null, signals: [], strength: 'weak' }; out.push(m); }
    const aliasVia = cl.via || (back && back.via) || null;
    let sig;
    if (back) {
      mutual++;
      sig = { type: 'mutual_backlink', label: 'mutual backlink', relation: 'self-asserted', strength: 'strong', links: [cl.link, back.link], detail: MUTUAL_NOTE };
    } else {
      oneWay++;
      const backCheck = b.status === 'read' ? 'no_backlink' : 'not_read';
      sig = { type: 'claimed_link', label: 'claims link', relation: 'claims', strength: 'medium', from: a.id, to: b.id, links: [cl.link], backCheck,
        detail: CLAIM_NOTE + (backCheck === 'no_backlink' ? ' The other profile was read and declares no link back.' : ' The other profile was not read, so a link back is unknown.') };
    }
    if (aliasVia) sig.alias = aliasVia;
    m.signals = m.signals.filter((s) => s.type !== 'mutual_backlink' && s.type !== 'claimed_link');
    m.signals.unshift(sig);
    // Declared links count once: the pair's shared third-party links are the
    // same owner declarations, so they no longer add on their own.
    for (const s of m.signals) if (s.type === 'shared_link') { s.subsumed = true; s.countedIn = sig.type; }
    m.backlink = back ? 'mutual' : 'claims';
    m.strength = strengthOf(m.signals);
  }
  out.sort((x, y) => ORDER[y.strength] - ORDER[x.strength] || (y.backlink === 'mutual') - (x.backlink === 'mutual') || y.signals.length - x.signals.length);
  return { matches: out, leads: [...leads.values()], counts: { mutual, claims: oneWay, leads: leads.size } };
}

module.exports = { LIMITS, canonical, aliasKeys, handleOf, siteKey, strengthOf, analyze, MUTUAL_NOTE, CLAIM_NOTE };
