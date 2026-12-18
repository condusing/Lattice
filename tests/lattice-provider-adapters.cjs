'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const adapters = require('../shared/provider-adapters.js');
const registry = require('../server/catalog/registry.cjs');
const usernameCatalog = require('../server/catalog/username.cjs');

test('shared adapter registry covers every implemented username API and catalog exclusion source', () => {
  assert.ok(adapters.adapters.length >= 19);
  for (const adapter of adapters.adapters) {
    for (const key of ['id', 'module', 'name', 'endpoint', 'method', 'requestBuilder', 'schemaValidator', 'matchContract', 'states', 'responseTransformer', 'redactionRules', 'disclosure', 'testFixtures', 'sourceReference', 'catalogMode']) assert.ok(adapter[key], `${adapter.id} missing ${key}`);
    assert.ok(Array.isArray(adapter.states) && adapter.states.length > 0);
    assert.ok(registry.getEntry(adapter.id), `${adapter.id} missing from catalog registry`);
  }
  assert.equal(usernameCatalog.apiNames.size, adapters.adapters.length);
  assert.equal(usernameCatalog.eligibleTemplates.length, 521);
});

test('Reddit adapter preserves exact match and safe fields', () => {
  const req = adapters.buildReddit('Synthetic_User');
  assert.equal(req.method, 'GET');
  assert.match(req.url, /Synthetic_User\/about\.json$/);
  assert.equal(req.headers['User-Agent'], 'Lattice-RedditAdapter/0.2.0 (local research workbench)');
  const hit = adapters.parseReddit({ status: 200, body: JSON.stringify({ data: { name: 'Synthetic_User', id: 't2_synthetic', link_karma: 12, comment_karma: 34, created_utc: 1700000000, subreddit: { display_name: 'secret' } } }), requestedUsername: 'synthetic_user' });
  assert.equal(hit.status, 'ok');
  assert.deepEqual(hit.data, { accountName: 'Synthetic_User', accountId: 't2_synthetic', profileUrl: 'https://www.reddit.com/user/Synthetic_User/', linkKarma: 12, commentKarma: 34, createdUtc: 1700000000, providerStatus: 'found' });
  for (const [status, state] of [[404, 'empty'], [403, 'blocked'], [429, 'rate_limited'], [500, 'unavailable']]) assert.equal(adapters.parseReddit({ status, body: '', requestedUsername: 'synthetic' }).state, state);
  assert.equal(adapters.parseReddit({ status: 200, body: '{', requestedUsername: 'synthetic' }).state, 'malformed');
  assert.equal(adapters.parseReddit({ status: 200, body: JSON.stringify({ data: { is_suspended: true } }), requestedUsername: 'synthetic' }).state, 'suspended');
});

test('Roblox adapter builds exact documented payload and distinguishes statuses', () => {
  const req = adapters.buildRoblox(['Synthetic_User'], true);
  assert.equal(req.method, 'POST');
  assert.deepEqual(JSON.parse(req.body), { usernames: ['Synthetic_User'], excludeBannedUsers: true });
  const hit = adapters.parseRoblox({ status: 200, body: JSON.stringify({ data: [{ requestedUsername: 'synthetic_user', name: 'Synthetic_User', id: 123456, displayName: 'Synthetic', hasVerifiedBadge: true }] }), requestedUsername: 'synthetic_user' });
  assert.equal(hit.status, 'ok');
  assert.equal(hit.data.exactMatch, true);
  assert.equal(hit.data.profileUrl, 'https://www.roblox.com/users/123456/profile');
  assert.equal(adapters.parseRoblox({ status: 200, body: JSON.stringify({ data: [{ name: 'Other', id: 1 }] }), requestedUsername: 'synthetic_user' }).state, 'empty');
  for (const [status, state] of [[400, 'invalid_request'], [403, 'blocked'], [429, 'rate_limited'], [503, 'unavailable']]) assert.equal(adapters.parseRoblox({ status, body: '', requestedUsername: 'synthetic' }).state, state);
  assert.equal(adapters.parseRoblox({ status: 200, body: JSON.stringify({ data: [{ name: 'Synthetic_User', id: 'not-a-number' }] }), requestedUsername: 'synthetic_user' }).state, 'malformed');
});

test('search result normalizer rejects unsafe and duplicate-lead URLs without asserting identity', () => {
  const rows = adapters.normalizeSearchResults([
    { title: 'Synthetic lead', url: 'https://example.invalid/a', provider: 'fixture' },
    { title: 'Unsafe', url: 'javascript:alert(1)', provider: 'fixture' },
    { title: 'No URL', provider: 'fixture' },
  ]);
  assert.deepEqual(rows, [{ title: 'Synthetic lead', url: 'https://example.invalid/a', provider: 'fixture' }]);
});

test('requested profile registry is explicit and page URLs stay allowlisted', () => {
  const sites = adapters.profileSites();
  assert.equal(sites.length, 52);
  const names = new Set(sites.map((site) => site.name));
  for (const name of ['GitHub', 'Discord', 'Spotify', 'Instagram', 'Reddit', 'Pinterest', 'TikTok', 'Patreon', 'Stack Overflow', 'CodePen', 'Medium', 'Quora', 'WordPress.com', 'Docker Hub', 'GitLab', 'Bitbucket', 'Steam', 'Xbox', 'Epic Games', 'Adobe', 'Atlassian', 'Dropbox', 'Canva', 'Notion', 'Figma', 'X / Twitter', 'Facebook', 'LinkedIn', 'YouTube', 'Snapchat', 'Twitch', 'Telegram', 'Vimeo', 'Etsy', 'Airbnb', 'Booking.com', 'Uber', 'Lyft', 'Skype', 'Kik', 'LINE', 'WeChat', 'QQ', 'Signal', 'Gravatar', 'Tumblr', 'Flickr', 'DeviantArt', 'SoundCloud', 'Bandcamp', 'Strava', 'Goodreads']) assert.ok(names.has(name), `${name} missing`);
  assert.equal(adapters.profileSiteForUrl('https://open.spotify.com/user/synthetic_user').name, 'Spotify');
  assert.equal(adapters.profileSiteForUrl('https://synthetic-user.tumblr.com').name, 'Tumblr');
  assert.equal(adapters.profileSiteForUrl('http://open.spotify.com/user/synthetic_user'), null);
  assert.equal(adapters.profileSiteForUrl('https://example.invalid/synthetic_user'), null);
  assert.equal(sites.find((site) => site.name === 'Discord').usernameMode, 'unsupported');
  assert.equal(sites.find((site) => site.name === 'Gravatar').emailMode, 'provider-only');
});
