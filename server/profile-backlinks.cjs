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
// read and no link back was found, that is reported (not as evidence
// against); when B was not read, keeps more links than are read, or
// publishes shortened links, the way back is unknown, never negative. A
// link to a found hit that was not read as a profile is a claim to that hit
// (hitClaims, drawn in the graph), never a lead.

const { siteOf } = require('./profile-fingerprint.cjs');
const { usernameSubdomainSuffixes } = require('./catalog/username.cjs');

const LIMITS = Object.freeze({ maxLeads: 20, maxClaims: 200, maxHitClaims: 40, linksPerProfile: 12 });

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

// Link wrappers a site adds around a link its user placed (Facebook l.php,
// YouTube redirect, Google url, Steam linkfilter, ...). The target sits in a
// query parameter, so it is read from the URL itself: nothing is fetched.
// Unwrapping is safe: the wrapper only stands in for the link the declarer
// placed. Only these fixed hosts and paths are unwrapped (an arbitrary
// ?url= on any other site is kept as that site's own URL), at most 3 deep.
const WRAPPERS = [
  [/^(?:l|lm)\.facebook\.com$/, '/l.php', ['u']], [/^l\.messenger\.com$/, '/l.php', ['u']],
  [/^l\.instagram\.com$/, '', ['u']], [/^l\.threads\.net$/, '', ['u']],
  [/^(?:www\.|m\.)?youtube\.com$/, '/redirect', ['q']], [/^(?:www\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/, '/url', ['q', 'url']],
  [/^steamcommunity\.com$/, '/linkfilter', ['url', 'u']], [/^(?:www\.)?linkedin\.com$/, '/redir/redirect', ['url']],
  [/^(?:m\.)?vk\.com$/, '/away.php', ['to']], [/^t\.umblr\.com$/, '/redirect', ['z']],
  [/^out\.reddit\.com$/, null, ['url']], [/^(?:www\.)?deviantart\.com$/, '/users/outgoing', ['']],
];
// Shorteners hide their target behind a code only the shortener can resolve.
// They are never followed here: a shortened link is neither a backlink nor a
// lead, and a profile that declares one leaves "no link back" unknown.
const SHORTENERS = new Set(['t.co', 'bit.ly', 'bitly.com', 'tinyurl.com', 'goo.gl', 'ow.ly', 'buff.ly', 'is.gd', 'v.gd', 'lnkd.in', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'tiny.cc', 'rb.gy', 's.id', 'dlvr.it', 'trib.al', 'shorte.st', 'adf.ly', 'bl.ink', 'soo.gd', 'clck.ru', 'amzn.to', 'g.co', 't.ly', 'surl.li']);
// Query parameters that only track where a click came from.
const TRACKING = /^(?:utm_\w+|fbclid|gclid|dclid|msclkid|igshid|igsh|si|ref|ref_src|ref_url|source|feature|mc_cid|mc_eid|_hs\w+|s|t)$/i;

function parse(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname) return null;
  return u;
}
// unwrap(url) -> the URL a known link wrapper points at (or the URL itself).
function unwrap(raw) {
  let u = parse(raw);
  for (let depth = 0; u && depth < 3; depth++) {
    const host = u.hostname.toLowerCase(), path = u.pathname.replace(/\/+$/, '');
    let target = null;
    if (host === 'href.li' && u.search.length > 1) target = decodeURIComponent(u.search.slice(1));
    else for (const [re, p, params] of WRAPPERS) {
      if (!re.test(host) || (p !== null && path !== p)) continue;
      if (params[0] === '') { target = u.search.length > 1 ? decodeURIComponent(u.search.slice(1)) : null; break; }
      for (const q of params) { const v = u.searchParams.get(q); if (v) { target = v; break; } }
      break;
    }
    const next = target ? parse(target) : null;
    // A wrapper around a non-web target (javascript:, data:) is no link at all.
    if (target && !next) return null;
    if (!next) break;
    u = next;
  }
  return u;
}

/*
 * canonical(url) -> { key, url, host, path, site, handle, opaque? } or null.
 * Known link wrappers are unwrapped first (url is the unwrapped target).
 * key ignores scheme, port, "www."/"m.", trailing slashes, fragment and host
 * case; IDN hosts compare as punycode (the URL parser converts them); paths
 * are percent-decoded except reserved characters (%2F, %3F, %23 stay
 * encoded) and compared case-insensitively (profile handles are
 * case-insensitive on the sites that declare them) except YouTube channel
 * ids. A profile-shaped URL drops its query unless a parameter carries a
 * URL (Facebook's profile.php?id= is kept); any other URL keeps its non-tracking query, sorted, so two
 * different pages behind one path (youtube.com/watch?v=...) stay different.
 * Known aliases are folded: x.com = twitter.com, reddit /u/ = /user/,
 * fediverse /users/name = /@name, Twitter "#!/" paths. Shortener links are
 * marked opaque. Non-web schemes (javascript:, data:, ...) and URLs with
 * credentials are null.
 */
function canonical(raw) {
  const u = unwrap(raw);
  if (!u) return null;
  const host = stripHost(u.hostname);
  let path = u.pathname;
  if (host === 'twitter.com' && /^#!\//.test(u.hash)) path = u.hash.slice(2);
  try { path = decodeURI(path); } catch { /* keep as sent */ }
  path = path.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  const opaque = SHORTENERS.has(host);
  // Shortener codes and YouTube channel ids are case-sensitive.
  if (!opaque && !(host === 'youtube.com' && /^\/channel\//i.test(path))) path = path.toLowerCase();
  if (host === 'reddit.com') path = path.replace(/^\/u\//, '/user/');
  if (FEDIVERSE.has(host)) path = path.replace(/^\/users\//, '/@');
  if (host === 'twitter.com' || host === 'instagram.com') path = path.replace(/^\/@/, '/');
  const handle = opaque ? null : handleOf(host, path);
  let query = '';
  if (host === 'facebook.com' && path === '/profile.php') { const id = u.searchParams.get('id'); if (id && /^\d{1,20}$/.test(id)) query = '?id=' + id; }
  else {
    const kept = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
    // A profile-shaped URL drops view options (?tab=repositories), unless a
    // parameter carries a URL (a single-segment redirect such as /go?url=).
    const carriesUrl = kept.some(([, v]) => /^(?:https?:)?\/\/|^[\w-]+(?:\.[\w-]+)+\//i.test(v));
    if (kept.length && (!handle || carriesUrl)) query = '?' + new URLSearchParams(kept).toString().slice(0, 200);
  }
  const key = host + path + query;
  return { key, url: u.href, host, path, site: siteKey(host), handle, ...(opaque ? { opaque: true } : {}) };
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
// Corroboration: one strong signal, or two independent medium ones, is strong;
// one medium signal is medium; weak signals (a shared name, a shared
// third-party link) reach medium only when two independent kinds agree, and
// never strong on their own. Independent = different signal types.
function strengthOf(signals) {
  const live = (Array.isArray(signals) ? signals : []).filter((s) => s && !s.subsumed && !s.context);
  if (!live.length) return 'weak';
  const kinds = (list) => new Set(list.map((s, i) => s.type || '#' + i)).size;
  if (live.some((s) => s.strength === 'strong')) return 'strong';
  const med = kinds(live.filter((s) => s.strength === 'medium'));
  if (med >= 2) return 'strong';
  if (med === 1) return 'medium';
  return kinds(live) >= 2 ? 'medium' : 'weak';
}

const MUTUAL_NOTE = 'Both profiles link to each other: self-asserted by the account owner(s), still not proof of a real-world identity.';
const CLAIM_NOTE = 'One profile links to the other. Anyone can link to any account, so a one-way link is a claim, not proof.';
// backCheck -> the sentence after CLAIM_NOTE. Never negative: a read profile
// without a link back only means none was found in the links it publishes.
const BACK_TEXT = {
  no_backlink: ' The other profile was read and no link back was found among the links it publishes (sites publish few links, so this is not evidence against).',
  not_read: ' The other profile was not read, so a link back is unknown.',
  links_capped: ' The other profile publishes more links than were kept, so a link back is unknown.',
  shortened_links: ' The other profile publishes shortened links that were not followed, so a link back is unknown.',
};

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
    const toFound = [];
    for (const s of m.signals) {
      if (s.type !== 'shared_link' || !Array.isArray(s.links)) continue;
      s.links = s.links.filter((u) => { const c = canonical(u); const found = !!(c && (byKey.has(c.key) || aliasKeys(c).some((al) => byKey.has(al.key)))); if (found) toFound.push(u); return !found; });
      if (s.links.length) s.detail = s.links.slice(0, 2).map((u) => (canonical(u) || {}).key || u).join(', ');
    }
    m.signals = m.signals.filter((s) => s.type !== 'shared_link' || (s.links && s.links.length));
    // Both declaring the same found profile never links the pair alone (each
    // side's link is its own claim), but it corroborates another signal.
    if (toFound.length && m.signals.length) m.signals.push({ type: 'common_claim', label: 'both link to the same found profile', strength: 'weak', links: toFound.slice(0, 2), detail: toFound.slice(0, 2).map((u) => (canonical(u) || {}).key || u).join(', ') });
    if (!m.signals.length) out.splice(i, 1);
    else m.strength = strengthOf(m.signals);
  }

  // Declared links: claims between found profiles, leads elsewhere.
  const claims = new Map(); // "fromId>toId" -> { via, link }
  const leads = new Map();
  // Found hits (not fingerprint profiles) a profile links to: drawn as a
  // claims edge in the graph; the way back is unknown (the hit was not read).
  const hitUrlByKey = new Map();
  for (const h of (Array.isArray(hits) ? hits : []).slice(0, 400)) { const c = h && typeof h.url === 'string' ? canonical(h.url) : null; if (c && !byKey.has(c.key) && !hitUrlByKey.has(c.key)) hitUrlByKey.set(c.key, { url: h.url, site: h.site ? String(h.site).slice(0, 80) : c.host }); }
  const hitClaims = [];
  for (const a of list) {
    if (!a || a.status !== 'read' || !Array.isArray(a.links)) continue;
    for (const link of a.links.slice(0, LIMITS.linksPerProfile)) {
      const c = canonical(link);
      if (!c || c.opaque) continue;
      let b = byKey.get(c.key), via = null;
      if (!b) for (const al of aliasKeys(c)) { if (byKey.has(al.key)) { b = byKey.get(al.key); via = al.via; break; } }
      if (b) {
        if (b === a || b.id === a.id) continue;
        const k = a.id + '>' + b.id;
        if (!claims.has(k) && claims.size < LIMITS.maxClaims) claims.set(k, { from: a, to: b, link, via });
        continue;
      }
      const hk = hitUrlByKey.has(c.key) ? c.key : aliasKeys(c).map((al) => al.key).find((k) => hitUrlByKey.has(k));
      if (hk) {
        const hit = hitUrlByKey.get(hk);
        if (hitClaims.length < LIMITS.maxHitClaims && !hitClaims.some((x) => x.from === a.id && x.key === hk)) hitClaims.push({ from: a.id, key: hk, url: hit.url, site: hit.site, link: c.url, relation: 'claims', backCheck: 'not_read', ...(a.candidate ? { fromCandidate: true } : {}) });
        continue;
      }
      if (foundKeys.has(c.key) || foundSites.has(c.site) || aliasKeys(c).some((al) => foundKeys.has(al.key))) continue;
      const lead = leads.get(c.key);
      if (lead) { if (!lead.from.includes(a.id) && lead.from.length < 6) lead.from.push(a.id); continue; }
      if (leads.size >= LIMITS.maxLeads) continue;
      leads.set(c.key, { url: c.url, key: c.key, host: c.host, handle: c.handle, kind: c.handle ? 'account' : 'website', from: [a.id], candidate: true, ...(a.candidate ? { fromCandidate: true } : {}) });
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
      const bLinks = Array.isArray(b.links) ? b.links : [];
      const backCheck = b.status !== 'read' ? 'not_read' : bLinks.length >= LIMITS.linksPerProfile ? 'links_capped' : bLinks.some((u) => (canonical(u) || {}).opaque) ? 'shortened_links' : 'no_backlink';
      sig = { type: 'claimed_link', label: 'claims link', relation: 'claims', strength: 'medium', from: a.id, to: b.id, links: [cl.link], backCheck, detail: CLAIM_NOTE + BACK_TEXT[backCheck] };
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
  return { matches: out, leads: [...leads.values()], hitClaims, counts: { mutual, claims: oneWay, leads: leads.size, hitClaims: hitClaims.length } };
}

module.exports = { LIMITS, WRAPPERS, SHORTENERS, BACK_TEXT, unwrap, canonical, aliasKeys, handleOf, siteKey, strengthOf, analyze, MUTUAL_NOTE, CLAIM_NOTE };
