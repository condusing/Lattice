'use strict';
/*
 * Lattice provider adapter source of truth.
 *
 * This file is intentionally usable from both Node and the browser.  It is
 * metadata plus small, deterministic parsers/builders only: all network I/O
 * remains in the protected local proxy or the browser transport.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeProviderAdapters = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  const UNKNOWN_STATES = ['empty', 'unknown', 'blocked', 'rate_limited', 'unavailable', 'malformed'];
  const REDDIT_STATES = ['found', 'empty', 'deleted', 'suspended', 'blocked', 'rate_limited', 'unavailable', 'malformed'];
  const ROBLOX_STATES = ['found', 'empty', 'filtered', 'invalid_request', 'blocked', 'rate_limited', 'unavailable', 'malformed'];
  const common = (id, name, endpoint, extra = {}) => ({
    id, module: 'username', name, category: extra.category || 'username-api',
    kind: extra.kind || 'api-backed', endpoint, method: extra.method || 'GET',
    requestBuilder: extra.requestBuilder || 'username-path-or-query',
    allowedHeaders: extra.allowedHeaders || ['accept', 'accept-encoding', 'content-type', 'content-length', 'user-agent'],
    bodyFields: extra.bodyFields || [], authentication: extra.authentication || 'none',
    schemaValidator: extra.schemaValidator || 'provider-specific-normalized-fields',
    matchContract: extra.matchContract || 'case-insensitive exact username where the provider supports it; otherwise candidate search',
    states: extra.states || UNKNOWN_STATES.slice(),
    responseTransformer: extra.responseTransformer || 'safe normalized fields only',
    redactionRules: extra.redactionRules || ['authorization', 'api keys', 'tokens', 'free-form provider secrets'],
    disclosure: extra.disclosure || 'Public provider response; a returned record is an unverified lead, not identity confirmation.',
    testFixtures: extra.testFixtures || ['found', 'empty', 'blocked', 'rate_limited', 'unavailable', 'malformed'],
    sourceReference: extra.sourceReference || endpoint,
    catalogMode: extra.catalogMode || 'api-backed',
    providerFamily: extra.providerFamily || id.split('.')[1],
    evidenceGroup: extra.evidenceGroup || id.split('.')[1],
  });
  const adapters = [
    common('username.github', 'GitHub', 'https://api.github.com/users/{username}', { authentication: 'optional GitHub token', evidenceGroup: 'github' }),
    common('username.gitlab', 'GitLab', 'https://gitlab.com/api/v4/users?username={username}', { evidenceGroup: 'gitlab' }),
    common('username.reddit', 'Reddit', 'https://www.reddit.com/user/{username}/about.json', {
      requestBuilder: 'reddit-user-about-json', schemaValidator: 'reddit-about-v1', states: REDDIT_STATES,
      matchContract: 'exact account name equals the requested username, case-insensitively',
      responseTransformer: 'safe Reddit account fields only',
      disclosure: 'Reddit public user-about endpoint; blocked, deleted, suspended, rate-limited and unavailable responses remain unknown.',
      sourceReference: 'https://www.reddit.com/dev/api/#GET_user_{username}_about',
      testFixtures: REDDIT_STATES.slice(), providerFamily: 'reddit', evidenceGroup: 'reddit-user-about',
    }),
    common('username.chess', 'Chess.com', 'https://api.chess.com/pub/player/{username}'),
    common('username.hn', 'Hacker News', 'https://hacker-news.firebaseio.com/v0/user/{username}.json'),
    common('username.npm', 'npm maintainer search', 'https://registry.npmjs.org/-/v1/search?text=maintainer:{username}', { matchContract: 'search candidate; total zero is empty, never negative identity evidence' }),
    common('username.bluesky', 'Bluesky handle candidate', 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor={username}.bsky.social', { matchContract: 'constructed handle candidate; returned profile is not cross-service identity proof' }),
    common('username.devto', 'DEV Community', 'https://dev.to/api/users/by_username?url={username}'),
    common('username.lichess', 'Lichess', 'https://lichess.org/api/user/{username}'),
    common('username.codeberg', 'Codeberg', 'https://codeberg.org/api/v1/users/{username}'),
    common('username.mastodon', 'Mastodon.social candidate', 'https://mastodon.social/api/v1/accounts/lookup?acct={username}'),
    common('username.keybase', 'Keybase', 'https://keybase.io/_/api/1.0/user/lookup.json?username={username}'),
    common('username.codewars', 'Codewars', 'https://www.codewars.com/api/v1/users/{username}'),
    common('username.wikipedia', 'Wikipedia user', 'https://en.wikipedia.org/w/api.php', { matchContract: 'exact Wikipedia username; not identity verification' }),
    common('username.stackexchange', 'Stack Exchange display-name candidates', 'https://api.stackexchange.com/2.3/users', { matchContract: 'exact display-name candidates; display names are not unique' }),
    common('username.openalex', 'OpenAlex author candidates', 'https://api.openalex.org/authors', { matchContract: 'name search candidate; not an exact identity match' }),
    common('username.docker', 'Docker Hub public profile', 'https://hub.docker.com/v2/users/{username}', { matchContract: 'exact public profile username; not person identity' }),
    common('username.roblox', 'Roblox username lookup', 'https://users.roblox.com/v1/usernames/users', {
      method: 'POST', requestBuilder: 'roblox-usernames-v1', bodyFields: ['usernames', 'excludeBannedUsers'],
      schemaValidator: 'roblox-usernames-v1', states: ROBLOX_STATES,
      matchContract: 'case-insensitive exact canonical username returned by the official username lookup',
      responseTransformer: 'requested username, canonical name, id, display name, verified badge, canonical profile URL',
      disclosure: 'Roblox official username lookup; excludeBannedUsers is explicit and set to true. Empty or filtered results are not proof of absence.',
      sourceReference: 'https://users.roblox.com/docs/index.html',
      testFixtures: ROBLOX_STATES.slice(), providerFamily: 'roblox', evidenceGroup: 'roblox-usernames',
    }),
    common('username.speedrun', 'Speedrun.com runner lookup', 'https://www.speedrun.com/api/v1/users?lookup={username}', { matchContract: 'exact international/name field match; lookup candidates are not identity proof' }),
  ];
  // Requested public-profile coverage. Page-content entries use the same
  // bounded local /probe-page path as the username catalog; no raw HTML is
  // returned to the browser. Entries without a stable public profile URL stay
  // explicitly unsupported instead of guessing from an email local-part.
  const PROFILE_PAGE_SITES = [
    ['github', 'GitHub', 'dev', 'https://github.com/{u}', 200, 404],
    ['discord', 'Discord', 'social', null, null, null, 'No stable public profile page can be resolved from a Discord username alone.'],
    ['spotify', 'Spotify', 'music', 'https://open.spotify.com/user/{u}', 200, 404],
    ['instagram', 'Instagram', 'social', 'https://www.instagram.com/{u}/', 200, 404],
    ['reddit', 'Reddit', 'social', 'https://www.reddit.com/user/{u}', 200, 0],
    ['pinterest', 'Pinterest', 'social', 'https://www.pinterest.com/{u}/', 200, 404],
    ['tiktok', 'TikTok', 'social', 'https://www.tiktok.com/@{u}', 200, 0],
    ['patreon', 'Patreon', 'funding', 'https://www.patreon.com/{u}', 200, 404],
    ['stackoverflow', 'Stack Overflow', 'dev', null, null, null, 'Display-name search is supported; Stack Overflow does not provide a stable username-to-profile URL contract.'],
    ['codepen', 'CodePen', 'dev', 'https://codepen.io/{u}', 200, 0],
    ['medium', 'Medium', 'publishing', 'https://medium.com/@{u}', 200, 404],
    ['quora', 'Quora', 'publishing', 'https://www.quora.com/profile/{u}', 200, 404],
    ['wordpress', 'WordPress.com', 'publishing', 'https://{u}.wordpress.com/', 200, -1],
    ['docker', 'Docker Hub', 'dev', 'https://hub.docker.com/u/{u}', 200, 404],
    ['gitlab', 'GitLab', 'dev', 'https://gitlab.com/{u}', 200, 404],
    ['bitbucket', 'Bitbucket', 'dev', 'https://bitbucket.org/{u}/', 200, 404],
    ['steam', 'Steam', 'gaming', 'https://steamcommunity.com/id/{u}', 200, 404],
    ['xbox', 'Xbox', 'gaming', 'https://account.xbox.com/en-us/profile?gamertag={u}', 200, 0],
    ['epic-games', 'Epic Games', 'gaming', null, null, null, 'Epic account profiles are not publicly resolvable from a display name.'],
    ['adobe', 'Adobe', 'work', null, null, null, 'Adobe profiles require an authenticated product context.'],
    ['atlassian', 'Atlassian', 'work', null, null, null, 'Atlassian profiles are workspace-scoped, not public username pages.'],
    ['dropbox', 'Dropbox', 'work', null, null, null, 'Dropbox profiles are not publicly resolvable from a username.'],
    ['canva', 'Canva', 'work', null, null, null, 'Canva profiles are not exposed through a stable public username URL.'],
    ['notion', 'Notion', 'work', null, null, null, 'Notion profiles are workspace-scoped and are not public username pages.'],
    ['figma', 'Figma', 'design', 'https://www.figma.com/@{u}', 200, 404],
    ['twitter', 'X / Twitter', 'social', 'https://x.com/{u}', 200, 404],
    ['facebook', 'Facebook', 'social', 'https://www.facebook.com/{u}', 200, 404],
    ['linkedin', 'LinkedIn', 'work', null, null, null, 'LinkedIn public profiles use opaque slugs; an email or display name is not a safe slug.'],
    ['youtube', 'YouTube', 'video', 'https://www.youtube.com/@{u}', 200, 404],
    ['snapchat', 'Snapchat', 'social', 'https://www.snapchat.com/add/{u}', 200, 404],
    ['twitch', 'Twitch', 'video', 'https://www.twitch.tv/{u}', 200, 404],
    ['telegram', 'Telegram', 'messaging', 'https://t.me/{u}', 200, 404],
    ['vimeo', 'Vimeo', 'video', 'https://vimeo.com/{u}', 200, 404],
    ['etsy', 'Etsy', 'shopping', 'https://www.etsy.com/shop/{u}', 200, 404],
    ['airbnb', 'Airbnb', 'travel', null, null, null, 'Airbnb public pages are listing/host scoped and not a stable username lookup.'],
    ['booking', 'Booking.com', 'travel', null, null, null, 'Booking.com does not expose a stable public username profile route.'],
    ['uber', 'Uber', 'transport', null, null, null, 'Uber accounts are private and not public username profiles.'],
    ['lyft', 'Lyft', 'transport', null, null, null, 'Lyft accounts are private and not public username profiles.'],
    ['skype', 'Skype', 'messaging', null, null, null, 'Skype profiles are not safely resolvable from a username alone.'],
    ['kik', 'Kik', 'messaging', null, null, null, 'Kik does not expose a stable public profile page for username lookup.'],
    ['line', 'LINE', 'messaging', null, null, null, 'LINE profiles are private and not public username pages.'],
    ['wechat', 'WeChat', 'messaging', null, null, null, 'WeChat profiles are private and not public username pages.'],
    ['qq', 'QQ', 'messaging', null, null, null, 'QQ profiles are not safely resolvable from a username alone.'],
    ['signal', 'Signal', 'messaging', null, null, null, 'Signal profiles are private and not public username pages.'],
    ['gravatar', 'Gravatar', 'identity', null, null, null, 'Gravatar is email-hash based; it is supported in the Email module, not by username.'],
    ['tumblr', 'Tumblr', 'publishing', 'https://{u}.tumblr.com', 200, 404],
    ['flickr', 'Flickr', 'photo', 'https://www.flickr.com/people/{u}/', 200, 404],
    ['deviantart', 'DeviantArt', 'art', 'https://www.deviantart.com/{u}', 200, 404],
    ['soundcloud', 'SoundCloud', 'music', 'https://soundcloud.com/{u}', 200, 404],
    ['bandcamp', 'Bandcamp', 'music', 'https://www.bandcamp.com/{u}', 200, 404],
    ['strava', 'Strava', 'fitness', null, null, null, 'Strava athlete pages use numeric IDs; a username is not a stable route.'],
    ['goodreads', 'Goodreads', 'reading', 'https://www.goodreads.com/{u}', 200, 404],
  ].map(([id, name, category, template, foundStatus, missingStatus, reason]) => Object.freeze({
    id: 'profile.' + id,
    name,
    category,
    usernameMode: template ? 'page-content' : 'unsupported',
    usernameTemplate: template,
    foundStatus,
    missingStatus,
    emailMode: 'provider-only',
    unsupportedReason: reason || null,
    pageContentContract: template ? 'bounded sanitized text excerpt plus title, canonical URL, hash and fetch metadata' : null,
  }));
  const profileSiteByName = new Map(PROFILE_PAGE_SITES.map((x) => [x.name.toLowerCase(), x]));
  const profileSiteHost = (template) => {
    if (!template) return null;
    try { return new URL(template.replace('{u}', 'lattice-profile')).hostname.toLowerCase(); } catch (_) { return null; }
  };
  function profileSiteForUrl(raw) {
    try {
      const u = new URL(String(raw));
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
      for (const site of PROFILE_PAGE_SITES) {
        const host = profileSiteHost(site.usernameTemplate);
        if (host === u.hostname.toLowerCase()) return clone(site);
        if (host && host.startsWith('lattice-profile.') && u.hostname.toLowerCase().endsWith(host.slice('lattice-profile'.length))) return clone(site);
      }
    } catch (_) {}
    return null;
  }
  const byId = new Map(adapters.map((a) => [a.id, a]));
  const byName = new Map(adapters.map((a) => [a.name.toLowerCase(), a]));
  const clone = (v) => JSON.parse(JSON.stringify(v));
  function usernameApiNames() { return new Set(adapters.map((a) => a.name)); }
  function adapter(id) { return byId.get(id) || null; }
  function adapterForName(name) { return byName.get(String(name || '').toLowerCase()) || null; }
  function buildReddit(username) {
    const value = String(username || '');
    return { id: 'username.reddit', url: 'https://www.reddit.com/user/' + encodeURIComponent(value) + '/about.json', method: 'GET', headers: { Accept: 'application/json', 'User-Agent': 'Lattice-RedditAdapter/1.0.0 (local research workbench)' }, body: null };
  }
  function buildRoblox(usernames, excludeBannedUsers = true) {
    const values = Array.isArray(usernames) ? usernames : [usernames];
    const clean = values.filter((x) => typeof x === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(x)).slice(0, 50);
    return { id: 'username.roblox', url: 'https://users.roblox.com/v1/usernames/users', method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: clean, excludeBannedUsers: excludeBannedUsers === true }) };
  }
  function jsonBody(body) { try { return JSON.parse(typeof Buffer !== 'undefined' && Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '')); } catch (_) { return null; } }
  function header(headers, name) { if (!headers) return ''; const key = Object.keys(headers).find((x) => x.toLowerCase() === name.toLowerCase()); return key ? String(headers[key] || '') : ''; }
  function redditResponse({ status, body, headers, requestedUsername }) {
    const requested = String(requestedUsername || '');
    if (status === 429) return { state: 'rate_limited', status: 'rate_limited', message: 'Reddit rate limit; this is not a negative result.', retryAfter: header(headers, 'retry-after') || null };
    if (status === 403) return { state: 'blocked', status: 'blocked', message: 'Reddit blocked or private response; account status is unknown.' };
    if (status === 404) return { state: 'empty', status: 'empty', message: 'Reddit returned no public account record; this does not establish absence.' };
    if (status < 200 || status >= 300) return { state: status === 401 ? 'unavailable' : 'unavailable', status: 'unavailable', message: `Reddit provider HTTP ${status}; this is not a negative result.` };
    const parsed = jsonBody(body);
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) return { state: 'malformed', status: 'malformed', message: 'Reddit returned a malformed user-about response.' };
    const d = parsed.data;
    if (d.is_suspended === true || d.suspended === true) return { state: 'suspended', status: 'unavailable', message: 'Reddit reports the account is suspended; identity status is not inferred.' };
    if (d.is_deleted === true || d.deleted === true || d.name == null) return { state: 'deleted', status: 'empty', message: 'Reddit reports a deleted or unavailable account; this is not proof the username is absent.' };
    if (typeof d.name !== 'string' || !d.name || d.name.toLowerCase() !== requested.toLowerCase()) return { state: 'malformed', status: 'malformed', message: 'Reddit response did not contain the requested exact account name.' };
    const data = { accountName: d.name.slice(0, 80), accountId: typeof d.id === 'string' ? d.id.slice(0, 120) : null, profileUrl: 'https://www.reddit.com/user/' + encodeURIComponent(d.name) + '/', linkKarma: Number.isFinite(Number(d.link_karma)) ? Number(d.link_karma) : null, commentKarma: Number.isFinite(Number(d.comment_karma)) ? Number(d.comment_karma) : null, createdUtc: Number.isFinite(Number(d.created_utc)) ? Number(d.created_utc) : null, providerStatus: 'found' };
    return { state: 'found', status: 'ok', data };
  }
  function robloxResponse({ status, body, requestedUsername }) {
    if (status === 429) return { state: 'rate_limited', status: 'rate_limited', message: 'Roblox rate limit; this is not a negative result.' };
    if (status === 400) return { state: 'invalid_request', status: 'unavailable', message: 'Roblox rejected the username lookup request.' };
    if (status === 403) return { state: 'blocked', status: 'blocked', message: 'Roblox blocked the username lookup; account status is unknown.' };
    if (status < 200 || status >= 300) return { state: 'unavailable', status: 'unavailable', message: `Roblox provider HTTP ${status}; this is not a negative result.` };
    const parsed = jsonBody(body);
    if (!parsed || !Array.isArray(parsed.data)) return { state: 'malformed', status: 'malformed', message: 'Roblox returned a malformed username lookup response.' };
    const requested = String(requestedUsername || '');
    const hit = parsed.data.find((x) => x && typeof x.name === 'string' && x.name.toLowerCase() === requested.toLowerCase());
    if (!hit) return { state: 'empty', status: 'empty', message: 'Roblox returned no exact username; filtered or banned accounts may be excluded and this is not proof of absence.' };
    if (!Number.isSafeInteger(Number(hit.id)) || Number(hit.id) <= 0 || typeof hit.name !== 'string') return { state: 'malformed', status: 'malformed', message: 'Roblox returned an incomplete exact account record.' };
    const data = { requestedUsername: requested, canonicalName: hit.name.slice(0, 80), userId: Number(hit.id), displayName: typeof hit.displayName === 'string' ? hit.displayName.slice(0, 120) : null, verifiedBadge: hit.hasVerifiedBadge === true, profileUrl: 'https://www.roblox.com/users/' + Number(hit.id) + '/profile', providerStatus: 'found', exactMatch: true };
    return { state: 'found', status: 'ok', data };
  }
  function safeSearchResult(url) { try { const u = new URL(String(url)); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch (_) { return null; } }
  function normalizeSearchResults(rows) {
    const seen = new Set();
    return (Array.isArray(rows) ? rows : []).map((x) => ({
      title: typeof x?.title === 'string' ? x.title.slice(0, 160) : '',
      url: safeSearchResult(x?.url),
      provider: typeof x?.provider === 'string' ? x.provider.slice(0, 80) : null,
    })).filter((x) => {
      if (!x.title || !x.url || seen.has(x.url)) return false;
      seen.add(x.url);
      return true;
    });
  }
  // Attach parsers to the live browser objects; the metadata export remains a
  // JSON-safe clone for registry/catalog disclosure.
  byId.get('username.reddit').parseResponse = redditResponse;
  byId.get('username.roblox').parseResponse = robloxResponse;
  return { adapters: adapters.map(clone), get: adapter, forName: adapterForName, usernameApiNames, profileSites: () => PROFILE_PAGE_SITES.map(clone), profileSiteForUrl, buildReddit, buildRoblox, parseReddit: redditResponse, parseRoblox: robloxResponse, normalizeSearchResults, statusSets: { reddit: REDDIT_STATES.slice(), roblox: ROBLOX_STATES.slice() } };
});
