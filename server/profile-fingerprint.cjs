'use strict';

// Profile fingerprints for accounts a lookup already found.
//
// For each hit (a profile URL the username scan reported, or an email seed)
// Lattice reads the public profile once, without signing in: the site's
// documented public API where one is wired (GitHub users API, Gravatar
// profiles API), otherwise the one profile page, reduced to its JSON-LD
// Person data and Open Graph / Twitter / description meta tags. From that it
// keeps the display name, a bio snippet, outbound links the profile declares
// (rel="me", JSON-LD sameAs, API link fields) and the avatar. The avatar is
// fetched once, decoded in process (server/image-hash.cjs), hashed (64-bit
// dHash + aHash) and re-encoded as a small PNG thumbnail; the original bytes
// are dropped.
//
// Accounts are then compared pairwise: avatar hash distance, display-name
// similarity (normalized, token based; names that are just the searched
// handle are ignored) and shared outbound links. A match is evidence for a
// reviewer, never identity: it is reported with its signal type and
// strength, and the frontend adds it to the graph as an "observed" edge from
// "profile fingerprint" without touching any candidate's confidence.
//
// Default and placeholder avatars are suppressed: known default-avatar URL
// patterns, blank or single-colour images, and any hash this process has
// seen for three or more unrelated searches (a site's stock avatar is shared
// by every account that never uploaded one). A profile that cannot be read
// is unknown, never a negative.

const crypto = require('node:crypto');
const ih = require('./image-hash.cjs');
const { usernameSubdomainSuffixes } = require('./catalog/username.cjs');

const LIMITS = Object.freeze({
  maxProfiles: 40,        // hits read per request, highest confidence first
  maxEmails: 3,
  concurrency: 6,         // profiles in flight (each site still sees at most two requests)
  pageBytes: 512 * 1024,
  imageBytes: 1536 * 1024,
  overallMs: 30000,
  avatarHamming: 6,       // dHash bits of 64
  avatarHammingLoose: 10, // ... when the aHash also agrees within avatarAhash
  avatarAhash: 4,
  nameThreshold: 0.85,
  defaultSeeds: 3,        // unrelated searches sharing one avatar hash -> default
  registryMax: 5000,
});

const RANK = { high: 3, medium: 2, low: 1 };
const DEFAULT_AVATAR_URL = /(?:^|[\/_.=-])(?:default|defaults|placeholder|no[-_]?(?:avatar|image|photo|picture|pic)|anonymous|anon|blank|missing|empty|unknown|silhouette|egg|ghost)(?:[-_.\/]|avatar|user|profile|image|pic|$)|default[-_]?(?:avatar|profile|user|pfp)|avatar[-_]?default|\/avatars?\/(?:original|medium|small|large|thumb)?\/?missing|[?&]d=(?:mp|mm|identicon|monsterid|wavatar|retro|robohash|blank)\b/i;

// Hosts that serve avatars for profile sites on another domain. Everything
// here is a public image CDN; the request is HTTPS, no cookies, no
// credentials, and still goes through the private-address checks.
const AVATAR_HOSTS = new Set([
  'avatars.githubusercontent.com', 'gravatar.com', 'www.gravatar.com', 'en.gravatar.com', 'secure.gravatar.com', '0.gravatar.com', '1.gravatar.com', '2.gravatar.com', 's.gravatar.com',
  'pbs.twimg.com', 'abs.twimg.com', 'styles.redditmedia.com', 'i.redd.it', 'preview.redd.it', 'a.thumbs.redditmedia.com', 'b.thumbs.redditmedia.com',
  'cdn.discordapp.com', 'avatars.steamstatic.com', 'avatars.akamai.steamstatic.com', 'avatars.cloudflare.steamstatic.com', 'steamcdn-a.akamaihd.net',
  'yt3.ggpht.com', 'yt3.googleusercontent.com', 'lh3.googleusercontent.com', 'i.pinimg.com', 'i.imgur.com', 'cdn.bsky.app', 'files.mastodon.social',
  'media.dev.to', 'res.cloudinary.com', 'images.chesscomfiles.com', 'tr.rbxcdn.com', 'secure.gitlab.com', 'gitlab.com', 'static-cdn.jtvnw.net',
  'i.scdn.co', 'image-cdn-ak.spotifycdn.com', 'cdn.myanimelist.net', 'a.ltrbxd.com', 'miro.medium.com', 'cdn-images-1.medium.com',
  'substackcdn.com', 'storage.ko-fi.com', 'c10.patreonusercontent.com', 'img.itch.zone', 'p16-sign-va.tiktokcdn.com', 'i1.sndcdn.com',
]);
const MULTI_PART_SUFFIX = /^(?:co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/;
function siteOf(host) {
  const parts = String(host || '').toLowerCase().replace(/\.$/, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const last2 = parts.slice(-2).join('.');
  return MULTI_PART_SUFFIX.test(last2) ? parts.slice(-3).join('.') : last2;
}
// A profile on a shared-hosting suffix (user.github.io, user.tumblr.com and
// the other username-subdomain sites in the catalog) belongs to whoever owns
// that one subdomain, not to the parent site, so "same site" there means the
// exact host only; another user's subdomain is never fetched as an avatar.
function sharedSuffixOf(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  for (const suffix of usernameSubdomainSuffixes) if (h === suffix || h.endsWith('.' + suffix)) return suffix;
  return null;
}
function avatarHostAllowed(avatarHost, pageHost) {
  const h = String(avatarHost || '').toLowerCase().replace(/\.$/, '');
  if (AVATAR_HOSTS.has(h)) return true;
  if (!pageHost) return false;
  const page = String(pageHost).toLowerCase().replace(/\.$/, '');
  if (sharedSuffixOf(page) || sharedSuffixOf(h)) return h === page;
  return siteOf(h) === siteOf(page);
}
// A Gravatar URL's d= parameter is only the fallback for an address with no
// Gravatar; ask for d=404 instead so a real Gravatar is hashed and a missing
// one is reported as none (never mistaken for a default image).
function gravatarNoDefault(u) {
  if (!/(?:^|\.)gravatar\.com$/i.test(u.hostname) || !/^\/avatar\//.test(u.pathname)) return u;
  const x = new URL(u.href);
  x.searchParams.delete('default'); x.searchParams.set('d', '404');
  return x;
}

// ---- HTML reading ----
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', middot: '·', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', copy: '©' };
function decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, x) => { try { return String.fromCodePoint(parseInt(x, 16)); } catch { return ''; } })
    .replace(/&#(\d{1,7});/g, (_, d) => { try { return String.fromCodePoint(Number(d)); } catch { return ''; } })
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
const clean = (s, max) => { const t = decodeEntities(String(s ?? '')).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, ' ').replace(/\s+/g, ' ').trim(); return t ? t.slice(0, max) : null; };
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}
function absUrl(raw, base) {
  const t = decodeEntities(String(raw ?? '').trim());
  if (!t || t.startsWith('data:') || t.startsWith('javascript:')) return null;
  try { const u = new URL(t, base); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function jsonLdPeople(html) {
  const out = [];
  const visit = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 5 || out.length > 5) return;
    if (Array.isArray(v)) { v.forEach((x) => visit(x, depth + 1)); return; }
    const types = [].concat(v['@type'] || []).map(String);
    if (types.some((t) => /^(Person|ProfilePage)$/i.test(t))) out.push(v);
    for (const k of ['@graph', 'mainEntity', 'author', 'about']) if (v[k]) visit(v[k], depth + 1);
  };
  for (const m of String(html).matchAll(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]{0,200000}?)<\/script>/gi)) {
    try { visit(JSON.parse(m[1].trim()), 0); } catch { /* malformed block: ignore */ }
  }
  // A ProfilePage's mainEntity is the person; prefer Person entries.
  return out.sort((a, b) => (/Person/i.test([].concat(b['@type']).join()) ? 1 : 0) - (/Person/i.test([].concat(a['@type']).join()) ? 1 : 0));
}
// Self-declared profile fields (JSON-LD Person): free-text location, known
// languages and stated gender, only when the page publishes them. Never
// inferred; compared by shared/contradictions.js.
function placeText(v, depth = 0) {
  if (!v || depth > 2) return null;
  if (typeof v === 'string') return clean(v, 120);
  if (Array.isArray(v)) return placeText(v[0], depth + 1);
  if (typeof v !== 'object') return null;
  if (typeof v.name === 'string' && v.name.trim()) return clean(v.name, 120);
  if (v.address) return placeText(v.address, depth + 1);
  const parts = [v.addressLocality, v.addressRegion, typeof v.addressCountry === 'object' ? v.addressCountry?.name : v.addressCountry].filter((x) => typeof x === 'string' && x.trim());
  return parts.length ? clean(parts.join(', '), 120) : null;
}
function declaredOf(person) {
  if (!person || typeof person !== 'object') return null;
  const d = {};
  const loc = placeText(person.homeLocation) || placeText(person.address);
  if (loc) d.location = loc;
  const langs = [].concat(person.knowsLanguage || []).slice(0, 10).map((x) => clean(typeof x === 'string' ? x : x && typeof x === 'object' ? x.name || x.alternateName : null, 40)).filter(Boolean);
  if (langs.length) d.languages = langs;
  const g = typeof person.gender === 'string' ? clean(person.gender, 40) : person.gender && typeof person.gender === 'object' ? clean(person.gender.name, 40) : null;
  if (g) d.gender = g;
  return Object.keys(d).length ? d : null;
}
// Account created date a profile publishes itself (JSON-LD dateCreated,
// GitHub created_at), as an ISO string; checked by shared/timeline.js.
function createdOf(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v.trim())) return null;
  let s = v.trim();
  // A date-time without a zone is read as UTC, not the server's local zone.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) { s = s.replace(' ', 'T'); if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) s += 'Z'; }
  const t = Date.parse(s);
  return Number.isFinite(t) && t > Date.UTC(1990, 0, 1) && t < Date.UTC(2101, 0, 1) ? new Date(t).toISOString() : null;
}
const imageOf = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? imageOf(v[0]) : v && typeof v === 'object' ? v.url || v.contentUrl || null : null);

// Display name from a page title: "Jane Doe (@jane) / X" -> "Jane Doe".
function titleName(t, site) {
  if (!t) return null;
  let s = String(t).replace(/\s*\((?:@|u\/)?[\w.-]{1,40}\)\s*/g, ' ').trim();
  s = s.split(/\s+(?:[|·•—–\/]|-|::|on|at)\s+/i)[0].trim();
  s = s.replace(/^(?:profile|user|member)\s*(?:of|:)\s*/i, '').replace(/['’]s\s+(?:profile|page|channel)$/i, '').trim();
  if (!s || s.length > 80) return null;
  const n = normName(s).joined;
  if (!n || GENERIC_TITLES.has(n) || (site && n === normName(site).joined)) return null;
  return s;
}
const GENERIC_TITLES = new Set(['profile', 'userprofile', 'user', 'home', 'login', 'signin', 'signup', 'register', 'notfound', 'pagenotfound', '404', 'error', 'accessdenied', 'justamoment', 'attentionrequired', 'redirecting', 'loading', 'welcome', 'search', 'members', 'member', 'account', 'untitled']);

function extractProfile(html, pageUrl, site) {
  const text = String(html || '');
  const metas = {};
  for (const m of text.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]), k = String(a.property || a.name || a.itemprop || '').toLowerCase();
    if (k && a.content != null && !(k in metas)) metas[k] = a.content;
  }
  const people = jsonLdPeople(text);
  const p = people[0] || null, person = p && p.mainEntity && typeof p.mainEntity === 'object' ? p.mainEntity : p;
  const via = [];
  const title = (text.match(/<title[^>]*>([\s\S]{0,600}?)<\/title>/i) || [])[1];
  let displayName = null;
  if (person && typeof person.name === 'string') { displayName = clean(person.name, 120); if (displayName) via.push('JSON-LD'); }
  if (!displayName) { displayName = titleName(clean(metas['og:title'] || metas['twitter:title'], 200), site); if (displayName) via.push('Open Graph'); }
  if (!displayName) displayName = titleName(clean(title, 200), site);
  let bio = person && typeof person.description === 'string' ? clean(person.description, 280) : null;
  if (!bio) bio = clean(metas['og:description'] || metas['twitter:description'] || metas.description, 280);
  let avatar = person ? absUrl(imageOf(person.image), pageUrl) : null;
  if (!avatar) { avatar = absUrl(metas['og:image:secure_url'] || metas['og:image'] || metas['twitter:image'] || metas['twitter:image:src'], pageUrl); if (avatar && !via.includes('Open Graph')) via.push('Open Graph'); }
  const links = [];
  for (const m of text.matchAll(/<(?:a|link)\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (!/(?:^|\s)me(?:\s|$)/i.test(a.rel || '')) continue;
    const u = absUrl(a.href, pageUrl); if (u) links.push(u);
  }
  if (person) for (const s of [].concat(person.sameAs || [], person.url || [])) { const u = typeof s === 'string' ? absUrl(s, pageUrl) : null; if (u) links.push(u); }
  if (!via.length && (bio || avatar)) via.push('page meta');
  const declared = declaredOf(person);
  const page = people.find((x) => /ProfilePage/i.test([].concat(x['@type']).join()));
  const created = createdOf(page && page.dateCreated) || createdOf(person && person.dateCreated);
  return { displayName, bio, avatarUrl: avatar, links: tidyLinks(links, pageUrl), via: via.length ? via : ['page meta'], ...(declared ? { declared } : {}), ...(created ? { created } : {}) };
}

// Outbound links the profile declares: other hosts only, normalized, max 12.
function normLink(u) {
  try { const x = new URL(u); return (x.hostname.toLowerCase().replace(/^www\./, '') + x.pathname.replace(/\/+$/, '').toLowerCase()) || null; } catch { return null; }
}
function tidyLinks(list, pageUrl) {
  let pageSite = null; try { pageSite = siteOf(new URL(pageUrl).hostname); } catch {}
  const seen = new Set(), out = [];
  for (const raw of list) {
    // Site-added link wrappers (l.facebook.com/l.php?u=, youtube.com/redirect?q=)
    // are unwrapped to the link the owner placed (server/profile-backlinks.cjs);
    // links are deduped by its canonical key, which keeps a page's query.
    const w = backlinks().unwrap(raw), u = w ? w.href : raw;
    let host; try { host = new URL(u).hostname; } catch { continue; }
    if (pageSite && siteOf(host) === pageSite) continue;
    const k = backlinks().canonical(u)?.key || normLink(u); if (!k || seen.has(k)) continue;
    seen.add(k); out.push(u.slice(0, 300));
    if (out.length >= 12) break;
  }
  return out;
}

// ---- Names ----
function normName(s) {
  const spaced = String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const tokens = spaced.split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !['the', 'mr', 'mrs', 'ms', 'dr', 'official', 'real'].includes(t));
  return { tokens, joined: tokens.join('') };
}
function bigrams(s) { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; }
function dice(a, b) {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const A = bigrams(a), B = bigrams(b); let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) || 0);
  return (2 * inter) / (a.length - 1 + b.length - 1);
}
// 0..1. Token overlap (Jaccard), exact joined match, or close spelling.
function nameSimilarity(x, y) {
  const a = normName(x), b = normName(y);
  if (!a.joined || !b.joined) return 0;
  if (a.joined === b.joined) return 1;
  const A = new Set(a.tokens), B = new Set(b.tokens);
  const inter = [...A].filter((t) => B.has(t)).length;
  const jac = inter / (A.size + B.size - inter || 1);
  return Math.max(jac, dice(a.joined, b.joined) * 0.95);
}
// A display name that only repeats a searched handle says nothing.
function nameIsHandle(name, handles) {
  const n = normName(name).joined;
  if (!n) return true;
  return handles.some((h) => { const k = normName(h).joined; return k && (n === k || n === String(h).toLowerCase().replace(/[^a-z0-9]/g, '')); });
}

// Handles for the shared-link check: a profile's own handle, and the handle a
// shared link names (a link page path, or a personal domain's first label).
const handleKey = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function profileHandle(u) { try { return handleKey(backlinks().canonical(u)?.handle); } catch { return ''; } }
function linkHandle(u) {
  try {
    const c = backlinks().canonical(u);
    if (!c) return '';
    if (c.handle) return handleKey(c.handle);
    return c.path ? '' : handleKey(String(c.host || '').replace(/^www\./, '').split('.')[0]);
  } catch { return ''; }
}
// Both profile handles contain the link's handle (or it contains both), at
// least 5 characters, so "jo" or "dev" never agree by accident.
function handleAgrees(link, handles) {
  if (!link || link.length < 5) return false;
  return handles.every((h) => h && h.length >= 5 && (h.includes(link) || link.includes(h)));
}

// ---- Default-avatar registry (per process) ----
// hash -> Set of search groups (sorted seeds of one request). A hash seen in
// three unrelated searches is a site's stock avatar, not a person's photo.
function createRegistry(max = LIMITS.registryMax) {
  const map = new Map();
  return {
    note(hash, group) { if (!hash) return; let s = map.get(hash); if (!s) { if (map.size >= max) map.delete(map.keys().next().value); s = new Set(); map.set(hash, s); } if (s.size < 16) s.add(group); },
    groups(hash) { const all = new Set(); for (const [h, s] of map) if (ih.hamming(h, hash) <= 2) for (const g of s) all.add(g); return all.size; },
    clear() { map.clear(); }, size: () => map.size,
  };
}
const sharedRegistry = createRegistry();

// ---- Short-lived read cache (per process, opt-in) ----
// A Deep Dive or a username lookup whose deep tier adds hits asks again for
// profiles it already read; a cached read answers without another request.
// Only complete reads are kept (never an unknown, and never one whose avatar
// failed for a reason that may pass next time), for 10 minutes.
const SETTLED_AVATAR_UNKNOWN = /^(?:host_not_allowed|bad_url|not_https|unsupported_)/;
function createCache({ ttlMs = 10 * 60 * 1000, max = 1000 } = {}) {
  const map = new Map();
  return {
    get(key) { const e = map.get(key); if (!e) return null; if (e.expires <= Date.now()) { map.delete(key); return null; } return structuredClone(e.value); },
    set(key, value) {
      if (!key || !value || value.status !== 'read') return;
      if (value.avatar && value.avatar.status === 'unknown' && !SETTLED_AVATAR_UNKNOWN.test(String(value.avatar.reason || ''))) return;
      if (map.size >= max) map.delete(map.keys().next().value);
      map.set(key, { expires: Date.now() + ttlMs, value: structuredClone(value) });
    },
    clear() { map.clear(); }, size: () => map.size,
  };
}
const sharedCache = createCache();
const cacheKey = (job) => (job.kind === 'email' ? 'e:' + job.email : job.url ? 'u:' + normLink(job.url) : null);

// ---- Fetching ----
function isGithubProfile(u) {
  try { const x = new URL(u); const m = x.pathname.match(/^\/([A-Za-z0-9-]{1,39})\/?$/); return (x.hostname === 'github.com' || x.hostname === 'www.github.com') && m && !/^(about|features|pricing|login|join|orgs|settings|topics|explore|marketplace|sponsors)$/i.test(m[1]) ? m[1] : null; } catch { return null; }
}

async function readGithub(login, ctx) {
  const up = await ctx.send('https://api.github.com/users/' + encodeURIComponent(login), { method: 'GET', headers: { accept: 'application/vnd.github+json' }, timeoutMs: ctx.timeoutMs, maxRedirects: 0, maxResponseBytes: 64 * 1024, signal: ctx.signal });
  if (up.status !== 200) return { status: 'unknown', reason: 'http_' + up.status };
  let d; try { d = JSON.parse(up.body.toString('utf8')); } catch { return { status: 'unknown', reason: 'unreadable' }; }
  const links = [];
  if (typeof d.blog === 'string' && d.blog.trim()) links.push(/^https?:\/\//i.test(d.blog) ? d.blog.trim() : 'https://' + d.blog.trim());
  if (typeof d.twitter_username === 'string' && /^\w{1,15}$/.test(d.twitter_username)) links.push('https://x.com/' + d.twitter_username);
  const loc = clean(d.location, 120);
  return { status: 'read', via: ['GitHub API'], displayName: clean(d.name, 120), bio: clean(d.bio, 280), avatarUrl: absUrl(d.avatar_url, 'https://github.com/'), links: tidyLinks(links.map((u) => absUrl(u)).filter(Boolean), 'https://github.com/'), ...(loc ? { declared: { location: loc } } : {}), ...(createdOf(d.created_at) ? { created: createdOf(d.created_at) } : {}) };
}

async function readGravatar(email, ctx) {
  const norm = String(email).trim().toLowerCase();
  const sha = crypto.createHash('sha256').update(norm).digest('hex');
  const profile = { status: 'read', via: ['Gravatar'], displayName: null, bio: null, links: [], avatarUrl: 'https://gravatar.com/avatar/' + sha + '?s=96&d=404', profileUrl: null };
  try {
    const up = await ctx.send('https://api.gravatar.com/v3/profiles/' + sha, { method: 'GET', timeoutMs: ctx.timeoutMs, maxRedirects: 0, maxResponseBytes: 64 * 1024, signal: ctx.signal });
    if (up.status === 200) {
      const d = JSON.parse(up.body.toString('utf8'));
      profile.displayName = clean(d.display_name, 120); profile.bio = clean(d.description, 280);
      profile.profileUrl = absUrl(d.profile_url);
      const links = [].concat(Array.isArray(d.verified_accounts) ? d.verified_accounts.map((x) => x && x.url) : [], Array.isArray(d.links) ? d.links.map((x) => x && x.url) : []).map((u) => (typeof u === 'string' ? absUrl(u) : null)).filter(Boolean);
      profile.links = tidyLinks(links, 'https://gravatar.com/');
      const declared = {};
      const loc = clean(d.location, 120), pro = clean(d.pronouns, 40);
      const langs = (Array.isArray(d.languages) ? d.languages : []).slice(0, 10).map((x) => clean(x && typeof x === 'object' ? x.name || x.code : x, 40)).filter(Boolean);
      if (loc) declared.location = loc;
      if (pro) declared.pronouns = pro;
      if (langs.length) declared.languages = langs;
      if (Object.keys(declared).length) profile.declared = declared;
      profile.via.push('Gravatar API');
    }
  } catch (e) { if (ctx.signal?.aborted) throw e; /* profile JSON unavailable: the avatar can still answer */ }
  return profile;
}

async function readPage(url, ctx) {
  const up = await ctx.send(url, { method: 'GET', probe: true, lane: 'scan', headers: { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' }, timeoutMs: ctx.timeoutMs, maxRedirects: 3, maxResponseBytes: LIMITS.pageBytes, signal: ctx.signal });
  if (up.status !== 200) return { status: 'unknown', reason: 'http_' + up.status };
  const ct = String(up.headers?.['content-type'] || '');
  if (ct && !/html|xml/i.test(ct)) return { status: 'unknown', reason: 'not_html' };
  return { status: 'read', ...extractProfile(up.body.toString('utf8'), up.finalUrl || url, ctx.site) };
}

async function readAvatar(avatarUrl, pageUrl, ctx) {
  if (!avatarUrl) return null;
  let u; try { u = new URL(avatarUrl); } catch { return { url: avatarUrl, status: 'unknown', reason: 'bad_url' }; }
  if (u.protocol !== 'https:') return { url: avatarUrl, status: 'unknown', reason: 'not_https' };
  let pageHost = null; try { pageHost = new URL(pageUrl).hostname; } catch {}
  if (!avatarHostAllowed(u.hostname, pageHost)) return { url: avatarUrl, status: 'unknown', reason: 'host_not_allowed' };
  u = gravatarNoDefault(u);
  if (DEFAULT_AVATAR_URL.test(u.pathname + u.search.replace(/[?&]d=404\b/, ''))) return { url: avatarUrl, status: 'default', reason: 'default_url' };
  // Egress: the provider catalog plus exactly the avatar hosts allowed for
  // this page (no probe-catalog widening); redirects stay same-origin.
  const up = await ctx.send(u.href, { method: 'GET', lane: 'scan', allowHost: (h) => avatarHostAllowed(h, pageHost), headers: { accept: 'image/png,image/jpeg,image/gif;q=0.9,image/*;q=0.5' }, timeoutMs: ctx.timeoutMs, maxRedirects: 2, maxResponseBytes: LIMITS.imageBytes, signal: ctx.signal });
  if (up.status === 404 && /gravatar\.com$/.test(u.hostname)) return { url: avatarUrl, status: 'none', reason: 'no_gravatar' };
  if (up.status !== 200) return { url: avatarUrl, status: 'unknown', reason: 'http_' + up.status };
  if (DEFAULT_AVATAR_URL.test(String(up.finalUrl || ''))) return { url: avatarUrl, status: 'default', reason: 'default_url' };
  const fp = ih.fingerprintImage(up.body);
  if (!fp || !fp.decoded) return { url: avatarUrl, status: 'unknown', reason: 'unsupported_' + (fp?.format || 'format') };
  if (fp.flat) return { url: avatarUrl, status: 'default', reason: 'blank_image', format: fp.format };
  return { url: avatarUrl, status: 'hashed', format: fp.format, dhash: fp.dhash, ahash: fp.ahash, ...(fp.lowDetail ? { lowDetail: true } : {}), thumb: fp.thumb };
}

async function readOne(job, ctx) {
  const base = { id: job.id, site: job.site, url: job.url, kind: job.kind, confidence: job.confidence || null, ...(job.candidate ? { candidate: true } : {}) };
  const key = ctx.cache ? cacheKey(job) : null;
  const hit = key ? ctx.cache.get(key) : null;
  if (hit) return { ...hit, ...base, url: job.kind === 'email' ? hit.url : base.url, cached: true };
  const out = await readFresh(job, base, ctx);
  if (key) ctx.cache.set(key, out);
  return out;
}
async function readFresh(job, base, ctx) {
  try {
    let p;
    if (job.kind === 'email') p = await readGravatar(job.email, ctx);
    else {
      const gh = isGithubProfile(job.url);
      p = gh ? await readGithub(gh, ctx) : await readPage(job.url, { ...ctx, site: job.site });
    }
    if (p.status !== 'read') return { ...base, status: 'unknown', reason: p.reason || 'unreadable' };
    const out = { ...base, status: 'read', via: p.via, displayName: p.displayName || null, bio: p.bio || null, links: p.links || [], ...(p.declared ? { declared: p.declared } : {}), ...(p.created ? { created: p.created } : {}) };
    if (job.kind === 'email') { out.url = p.profileUrl || null; out.email = job.email; }
    try { out.avatar = await readAvatar(p.avatarUrl, job.url || 'https://gravatar.com/', ctx); }
    catch (e) { if (ctx.signal?.aborted) throw e; out.avatar = { url: p.avatarUrl, status: 'unknown', reason: 'fetch_failed' }; }
    if (!out.avatar) delete out.avatar;
    return out;
  } catch (e) {
    if (ctx.signal?.aborted) return { ...base, status: 'unknown', reason: ctx.deadline?.aborted ? 'time_budget' : 'cancelled' };
    const msg = String(e?.message || '');
    return { ...base, status: 'unknown', reason: /timeout/i.test(msg) ? 'timeout' : /not in the source catalog/i.test(msg) ? 'host_not_allowed' : 'error' };
  }
}

// ---- Matching ----
// Loaded on first use: server/profile-backlinks.cjs reads siteOf from here.
let backlinksModule = null;
const backlinks = () => (backlinksModule ||= require('./profile-backlinks.cjs'));
function compare(profiles, handles) {
  const matches = [];
  const usable = profiles.filter((p) => p.status === 'read');
  for (let i = 0; i < usable.length; i++) for (let j = i + 1; j < usable.length; j++) {
    const a = usable[i], b = usable[j];
    if (a.site && b.site && a.site === b.site && a.kind === b.kind) continue;
    const signals = [];
    const ah = a.avatar?.status === 'hashed' && b.avatar?.status === 'hashed' && !a.avatar.lowDetail && !b.avatar.lowDetail;
    if (ah) {
      const d = ih.hamming(a.avatar.dhash, b.avatar.dhash), da = ih.hamming(a.avatar.ahash, b.avatar.ahash);
      if (d <= LIMITS.avatarHamming || (d <= LIMITS.avatarHammingLoose && da <= LIMITS.avatarAhash))
        signals.push({ type: 'avatar', label: 'same avatar', strength: d <= 3 ? 'strong' : 'medium', distance: d, ahashDistance: da, detail: d + ' of 64 bits differ' });
    }
    if (a.displayName && b.displayName && !a.nameIsHandle && !b.nameIsHandle) {
      const s = nameSimilarity(a.displayName, b.displayName);
      if (s >= LIMITS.nameThreshold) {
        const multi = normName(a.displayName).tokens.length >= 2 && normName(b.displayName).tokens.length >= 2;
        // A name alone is weak, however full: different people share names
        // ("Alex Kim"). It corroborates other signals; it never links alone.
        signals.push({ type: 'display_name', label: s === 1 ? 'same display name' : 'similar display name', strength: 'weak', score: Math.round(s * 100) / 100, ...(s === 1 && multi ? { fullName: true } : {}), detail: a.displayName === b.displayName ? a.displayName : a.displayName + ' / ' + b.displayName });
      }
    }
    // Shared link: a third-party URL both profiles declare (keys from
    // server/profile-backlinks.cjs, so x.com = twitter.com and the like). A
    // link to either profile itself is a backlink, never a shared link.
    const { canonical } = backlinks(), own = new Set([a.url, b.url].map((u) => (u ? canonical(u)?.key : null)).filter(Boolean));
    const keyOf = (u) => { const k = canonical(u)?.key; return k && !own.has(k) ? k : null; };
    const la = new Map((a.links || []).map((u) => [keyOf(u), u]).filter(([k]) => k)), shared = [...new Set((b.links || []).map(keyOf).filter((k) => k && la.has(k)))];
    // A shared link alone is weak: friends, teammates and employees link the
    // same pages (a friend's link page, the company site, a project). It is
    // medium only when the shared link names the same handle both profiles
    // use (the link page is theirs, not a third party's).
    if (shared.length) {
      const hs = [profileHandle(a.url), profileHandle(b.url)];
      const own = shared.some((k) => handleAgrees(linkHandle(la.get(k)), hs));
      // A bare site root (https://acme.example/) is often an employer, school
      // or project many people link: context only, not counted, unless its
      // name carries the profiles' handle or a display-name token.
      const tokens = [a.displayName, b.displayName].flatMap((n) => (n ? normName(n).tokens : [])).filter((t) => t.length >= 3);
      const specific = own || shared.some((k) => { const u = la.get(k), c = backlinks().canonical(u); if (!c) return false; if (c.path) return true; const label = linkHandle(u); return !!label && tokens.some((t) => label.includes(t)); });
      signals.push({ type: 'shared_link', label: 'shared link', strength: own ? 'medium' : 'weak', ...(own ? { handleMatch: true } : {}), ...(specific ? {} : { context: true }), links: shared.slice(0, 4).map((k) => la.get(k)), detail: shared.slice(0, 2).join(', ') + (specific ? '' : ' (a shared site such as an employer or project: context only, not counted)') });
    }
    if (!signals.length) continue;
    // Corroboration rules live in one place (server/profile-backlinks.cjs).
    const strength = backlinks().strengthOf(signals);
    matches.push({ a: a.id, b: b.id, siteA: a.site, siteB: b.site, urlA: a.url || null, urlB: b.url || null, signals, strength });
    if (matches.length >= 200) return matches;
  }
  const order = { strong: 3, medium: 2, weak: 1 };
  return matches.sort((x, y) => order[y.strength] - order[x.strength] || y.signals.length - x.signals.length);
}

// ---- Request ----
function clampTimeout(ms) { return Math.max(2000, Math.min(10000, Number(ms) || 5000)); }
function selectJobs({ hits, emails }) {
  const valid = (Array.isArray(hits) ? hits : []).filter((h) => h && typeof h.url === 'string' && /^https:\/\//i.test(h.url) && typeof h.site === 'string' && h.site.length <= 120 && h.status !== 'unknown' && h.status !== 'not_found' && !h.catchAll);
  const seen = new Set(), uniq = [];
  for (const h of valid) { const k = normLink(h.url); if (k && !seen.has(k)) { seen.add(k); uniq.push(h); } }
  uniq.sort((x, y) => (RANK[y.confidence] || 0) - (RANK[x.confidence] || 0) || (Number(y.agreeingSources) || 0) - (Number(x.agreeingSources) || 0));
  const em = [...new Set((Array.isArray(emails) ? emails : []).filter((e) => typeof e === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e)).map((e) => e.trim().toLowerCase()))].slice(0, LIMITS.maxEmails);
  const room = Math.max(0, LIMITS.maxProfiles - em.length);
  const jobs = em.map((e, i) => ({ id: 'e' + i, kind: 'email', site: 'Gravatar', email: e, url: null, confidence: 'high' }))
    .concat(uniq.slice(0, room).map((h, i) => ({ id: 'p' + i, kind: 'account', site: h.site.slice(0, 120), url: h.url.slice(0, 600), confidence: RANK[h.confidence] ? h.confidence : null, ...(h.status === 'candidate' ? { candidate: true } : {}) })));
  return { jobs, capped: Math.max(0, uniq.length - room), eligible: uniq.length + em.length, ignored: (Array.isArray(hits) ? hits.length : 0) - valid.length };
}

async function fingerprints({ hits = [], emails = [], usernames = [], send, signal, timeoutMs, concurrency, registry = sharedRegistry, cache = null, overallMs = LIMITS.overallMs } = {}) {
  if (typeof send !== 'function') throw new Error('send is required');
  const handles = [...new Set((Array.isArray(usernames) ? usernames : []).filter((u) => typeof u === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(u)))].slice(0, 8);
  const { jobs, capped, eligible, ignored } = selectJobs({ hits, emails });
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), Math.max(1000, overallMs));
  const both = AbortSignal.any ? AbortSignal.any([signal, deadline.signal].filter(Boolean)) : deadline.signal;
  const ctx = { send, signal: both, deadline: deadline.signal, timeoutMs: clampTimeout(timeoutMs), cache: cache && typeof cache.get === 'function' ? cache : null };
  const started = Date.now(), profiles = new Array(jobs.length);
  let next = 0;
  const lanes = Math.max(1, Math.min(LIMITS.concurrency, Number(concurrency) || LIMITS.concurrency, jobs.length));
  try {
    await Promise.all(Array.from({ length: lanes }, async () => { while (next < jobs.length) { const i = next++; profiles[i] = await readOne(jobs[i], ctx); } }));
  } finally { clearTimeout(timer); }
  const group = handles.concat(jobs.filter((j) => j.kind === 'email').map((j) => j.email)).map((s) => s.toLowerCase()).sort().join('|') || 'anonymous';
  // Default-avatar suppression across searches: note every hash first, then
  // test it (this search counts as one group).
  for (const p of profiles) if (p.avatar?.status === 'hashed') registry.note(p.avatar.dhash, group);
  for (const p of profiles) {
    if (p.avatar?.status === 'hashed' && registry.groups(p.avatar.dhash) >= LIMITS.defaultSeeds) { p.avatar = { ...p.avatar, status: 'default', reason: 'shared_by_unrelated_searches' }; delete p.avatar.thumb; }
    if (p.status === 'read' && p.displayName) p.nameIsHandle = nameIsHandle(p.displayName, handles);
  }
  // Backlinks: declared links between the profiles found (mutual =
  // self-asserted, one way = claims) and candidate leads to sites not found.
  const bl = backlinks().analyze({ profiles, hits, matches: compare(profiles, handles) });
  const matches = bl.matches;
  const count = (f) => profiles.filter(f).length;
  return {
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - started,
    cancelled: !!signal?.aborted,
    timedOut: deadline.signal.aborted && !signal?.aborted,
    requested: jobs.length, eligible, capped, ignored,
    counts: { read: count((p) => p.status === 'read'), unknown: count((p) => p.status !== 'read'), avatars: count((p) => p.avatar?.status === 'hashed'), defaultAvatars: count((p) => p.avatar?.status === 'default'), matches: matches.length, mutualBacklinks: bl.counts.mutual, claimedLinks: bl.counts.claims, leads: bl.counts.leads, hitClaims: bl.counts.hitClaims },
    profiles, matches, leads: bl.leads, hitClaims: bl.hitClaims,
    limits: { maxProfiles: LIMITS.maxProfiles, avatarHamming: LIMITS.avatarHamming, nameThreshold: LIMITS.nameThreshold, timeoutMs: ctx.timeoutMs },
    note: 'Public profile fields read without signing in: one profile page or documented public API per hit, plus its avatar. A fingerprint match or a backlink is evidence to review, never proof that two accounts belong to one person; declared links to sites not found are candidate leads, not found accounts. Profiles that could not be read are unknown, not negative.',
  };
}

module.exports = { createCache, sharedCache, gravatarNoDefault, LIMITS, AVATAR_HOSTS, DEFAULT_AVATAR_URL, siteOf, avatarHostAllowed, extractProfile, titleName, normName, nameSimilarity, nameIsHandle, normLink, tidyLinks, createRegistry, sharedRegistry, selectJobs, compare, readAvatar, fingerprints, isGithubProfile };
