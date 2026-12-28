'use strict';
// Settings > Search and the API keys list in a real browser against the real
// local server (temporary data folder). Every request that would leave the
// machine is blocked or answered by a fixture; identifiers are synthetic.
const test = require('node:test'), assert = require('node:assert/strict'), { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
let browser, child, base, dataDir;
const UPSTREAM = /^\/(proxy|probe|probe-page|integrated-probe|wmn-probe|lookup\/email|rdap-domain|ftc-check|platform-footprint|key-test|holehe-check|nvidia-summary|exiftool|username-scan|profile-fingerprints)$/;
const VP_KEY = '0123456789abcdef0123456789abcdef';

test.before(async () => {
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-settings-ui-'));
  child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dataDir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
  const launch = { headless: true, args: ['--no-sandbox'] }; if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(launch);
});
test.after(async () => { await browser?.close(); child?.kill(); await new Promise((r) => (child ? child.once('exit', r) : r())); fs.rmSync(dataDir, { recursive: true, force: true }); });

async function open(width = 1280, routes = {}) {
  const c = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 860 } }), p = await c.newPage(), errors = [], hits = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', async (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== base) return r.abort();
    if (UPSTREAM.test(u.pathname)) {
      hits.push({ path: u.pathname, body: r.request().postData() });
      if (routes[u.pathname]) return routes[u.pathname](r, JSON.parse(r.request().postData() || '{}'));
      return r.abort();
    }
    return r.continue();
  });
  await p.goto(base + '/#workbench');
  await p.locator('#module-nav').waitFor({ state: 'visible' });
  await p.waitForFunction(() => window.LatticeInsights?.getHistoryAccess() === 'held');
  return { c, p, errors, hits };
}
async function openSettings(p, tab, width = 1280) {
  await p.locator(width < 500 ? '#settings-mobile' : '#settings-btn').click();
  await p.locator('#settings-dialog[open]').waitFor();
  if (tab) await p.locator('#settings-tab-' + tab).click();
}

test('Search settings are saved with the settings storage, survive a reload and reach the username scan', async () => {
  const a = await open();
  await openSettings(a.p, 'search');
  assert.equal(await a.p.locator('#settings-pane-search').isVisible(), true);
  await a.p.locator('#settings-pane-search label:has(input[name="search-usernameTier"][value="quick"])').click();
  await a.p.locator('#search-usernameConcurrency').selectOption('64');
  await a.p.locator('#search-usernameTimeoutMs').selectOption('3000');
  assert.equal(await a.p.locator('#search-calibrateHits').isChecked(), true, 'hit calibration is on by default');
  await a.p.locator('label[for="search-calibrateHits"]').click();
  assert.equal(await a.p.locator('#search-readProfiles').isChecked(), true, 'reading public profile details is on by default');
  await a.p.locator('label[for="search-readProfiles"]').click();
  await a.p.locator('#search-requestTimeoutMs').selectOption('30000');
  await a.p.locator('#search-resultView').selectOption('hide-not-found');
  await a.p.locator('#settings-pane-search label:has(input[name="search-minConfidence"][value="medium"])').click();
  await a.p.locator('#search-exportFormat').selectOption('csv');
  await a.p.locator('label[for="search-provider-phone-veriphone"]').click();
  await a.p.locator('label[for="search-candidateLeads"]').click();
  await a.p.locator('label:has(input[data-history-module="text"])').click();
  assert.match(await a.p.locator('#settings-saved').textContent(), /Saved/);
  const saved = await a.p.evaluate(() => JSON.parse(window.LatticeStore.getItem('lattice.searchPrefs.v1')));
  assert.deepEqual(saved, { usernameTier: 'quick', usernameConcurrency: 64, usernameTimeoutMs: 3000, calibrateHits: false, readProfiles: false, requestTimeoutMs: 30000, resultView: 'hide-not-found', minConfidence: 'medium', sourceFilter: 'all', exportFormat: 'csv', pivotHopCap: 6, candidateLeads: false, pivotHop: false, disabledProviders: ['phone:veriphone'], historySkip: ['text'] });
  assert.equal(await a.p.evaluate(() => window.LatticeStore.backend), true, 'saved through the local server');
  await a.c.close();
  // A fresh browser profile reads the same values back from state.json.
  const b = await open(1280, { '/username-scan': (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }) });
  await openSettings(b.p, 'search');
  assert.equal(await b.p.locator('input[name="search-usernameTier"][value="quick"]').isChecked(), true);
  assert.equal(await b.p.locator('#search-usernameConcurrency').inputValue(), '64');
  assert.equal(await b.p.locator('#search-requestTimeoutMs').inputValue(), '30000');
  assert.equal(await b.p.locator('#search-provider-phone-veriphone').isChecked(), false);
  assert.equal(await b.p.locator('#search-provider-phone-numverify').isChecked(), true);
  assert.equal(await b.p.locator('#search-candidateLeads').isChecked(), false);
  assert.equal(await b.p.locator('#search-calibrateHits').isChecked(), false);
  assert.equal(await b.p.locator('#search-readProfiles').isChecked(), false);
  assert.equal(await b.p.locator('input[data-history-module="text"]').isChecked(), false);
  assert.match(await b.p.locator('#settings-overview').textContent(), /Username scan\s*Quick/);
  await b.p.locator('#settings-close').click();
  // The username lookup sends the scan settings to the local server.
  await b.p.locator('#module-nav [data-module-id="username"]').click();
  await b.p.locator('#target-input').fill('synthetic_user');
  await b.p.locator('#scan-button').click();
  await b.p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden, null, { timeout: 90000 });
  const scanReq = b.hits.find((h) => h.path === '/username-scan');
  assert.ok(scanReq, 'username scan was requested');
  const body = JSON.parse(scanReq.body);
  assert.equal(body.quickOnly, true);
  assert.equal(body.concurrency, 64);
  assert.equal(body.timeoutMs, 3000);
  assert.equal(body.calibrate, false, 'calibration off reaches the server');
  assert.equal(b.hits.filter((h) => h.path === '/profile-fingerprints').length, 0, 'profile reading off: no profile requests');
  assert.equal(await b.p.locator('.result-head-action[data-export-format="csv"]').count(), 1, 'Export button uses the chosen format');
  assert.deepEqual(b.errors, []);
  // Restore defaults clears every Search setting.
  await openSettings(b.p, 'search');
  await b.p.locator('#search-reset').click();
  assert.deepEqual(await b.p.evaluate(() => JSON.parse(window.LatticeStore.getItem('lattice.searchPrefs.v1'))), await b.p.evaluate(() => window.LatticeSearchPrefs.normalize(null)));
  assert.equal(await b.p.locator('#search-provider-phone-veriphone').isChecked(), true);
  assert.equal(await b.p.locator('#search-calibrateHits').isChecked(), true, 'restore defaults turns calibration back on');
  assert.equal(await b.p.locator('#search-readProfiles').isChecked(), true, 'restore defaults turns profile reading back on');
  await b.c.close();
});

// A tiny solid PNG as a data URI, standing in for a thumbnail the server re-encoded.
const THUMB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAf0lEQVR42u3YUQ2AQAyD4SpBCSKQiBzkIAEHdwN2S5f8SQV8b2un+zqsIkCAAAFqC9r2c5w60JTyh6V1lG8sFWhemVSjiZtUpgmaVKmJmLqB0jVTUyvQIs3YBAgQIECAOoM4rhS0HJBdp3ZcHY67zHG5Om570+8HDytAgABl5gFisQSEI8BFawAAAABJRU5ErkJggg==';
function scanLines(user) {
  const hit = (id, name, url) => ({ type: 'r', s: 'wmn', id, name, status: 'candidate', url, profileUrl: url, evidence: 'content_marker', tier: 'quick' });
  return [
    { type: 'plan', username: user, sources: ['wmn'], variants: [], stats: { wmn: { totalDefinitions: 3, runnable: 3, planned: 3, duplicates: 0, duplicateOf: {} }, maigret: { totalDefinitions: 0, runnable: 0, planned: 0, duplicates: 0, duplicateOf: {}, notRunnable: [], limited: 0 }, sherlock: { totalDefinitions: 0, runnable: 0, planned: 0, duplicates: 0, duplicateOf: {}, notRunnable: [], limited: 0 } }, uniqueSites: 3, total: 3, tiers: { quick: 3, deep: 0 }, skippedDeep: 0, calibrate: true },
    hit(1, 'Alpha', 'https://alpha.example/' + user), hit(2, 'Beta', 'https://beta.example/' + user), hit(3, 'Gamma', 'https://gamma.example/' + user),
    { type: 'tier', tier: 'quick', done: 3, total: 3, counts: { candidate: 3, not_found: 0, unknown: 0, not_checked: 0 } },
    { type: 'done', cancelled: false, completed: 3, total: 3, counts: { candidate: 3, not_found: 0, unknown: 0, not_checked: 0 } },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n';
}

test('profile fingerprints: read for hits when on, shown on Accounts and as Matches, observed graph edge', async () => {
  const user = 'synthetic_user';
  let fpBody = null;
  const { c, p, errors } = await open(1280, {
    '/username-scan': (r) => r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: scanLines(user) }),
    '/profile-fingerprints': (r, body) => { fpBody = body; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      requested: body.hits.length, capped: 0, counts: { read: 2, unknown: 1, avatars: 2, defaultAvatars: 0, matches: 1 },
      profiles: [
        { id: 'p0', kind: 'account', site: 'Alpha', url: body.hits[0].url, status: 'read', via: ['Open Graph'], displayName: 'Synthetic Person', bio: 'Builds things.', links: ['https://synthetic.example/'], avatar: { status: 'hashed', dhash: '3070e8cccce87030', thumb: THUMB } },
        { id: 'p1', kind: 'account', site: 'Beta', url: body.hits[1].url, status: 'read', via: ['JSON-LD'], displayName: 'Synthetic Person', bio: null, links: ['https://synthetic.example'], avatar: { status: 'hashed', dhash: '3070e8cccce87031', thumb: THUMB } },
        { id: 'p2', kind: 'account', site: 'Gamma', url: body.hits[2].url, status: 'unknown', reason: 'timeout' },
      ],
      matches: [{ a: 'p0', b: 'p1', siteA: 'Alpha', siteB: 'Beta', urlA: body.hits[0].url, urlB: body.hits[1].url, strength: 'strong', signals: [{ type: 'avatar', label: 'same avatar', strength: 'strong', distance: 1 }, { type: 'shared_link', label: 'shared link', strength: 'medium', links: ['https://synthetic.example/'] }] }],
      limits: { maxProfiles: 40, avatarHamming: 6 },
    }) }); },
  });
  await p.evaluate(() => window.LatticeStore.setItem('lattice.searchPrefs.v1', JSON.stringify({ usernameTier: 'quick' })));
  await p.locator('#module-nav [data-module-id="username"]').click();
  await p.locator('#target-input').fill(user);
  await p.locator('#scan-button').click();
  await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden, null, { timeout: 90000 });
  assert.ok(fpBody, 'profile details were requested for the hits');
  assert.deepEqual(fpBody.hits.map((h) => h.site).sort(), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(fpBody.usernames, [user]);
  const row = p.locator('.ua-row[data-site="Alpha"] .ua-fp');
  assert.equal(await row.count(), 1, 'Fingerprint detail on the Accounts row');
  assert.match(await row.innerText(), /Synthetic Person/);
  assert.match(await row.innerText(), /Builds things\./);
  assert.match(await row.locator('img.fp-thumb').getAttribute('src'), /^data:image\/png;base64,/, 'thumbnail is the locally re-encoded data URI, never the site URL');
  assert.match(await p.locator('.ua-row[data-site="Gamma"] .ua-fp').innerText(), /not read \(timed out\)\. Unknown, not negative/);
  const countsText = (await p.locator('.fp-section .fp-counts').innerText()).replace(/\s+/g, ' ');
  assert.match(countsText, /\b2 profiles read\b/);
  assert.match(countsText, /\b1 match\b(?!es)/, 'singular count reads "1 match"');
  assert.match(countsText, /\b0 default avatars ignored\b/);
  const match = p.locator('.fp-section .fp-match');
  assert.equal(await match.count(), 1);
  assert.match(await match.innerText(), /Alpha[\s\S]*Beta/);
  assert.deepEqual(await match.locator('.fp-reason').evaluateAll((els) => els.map((e) => e.dataset.signal)), ['avatar', 'shared_link']);
  assert.match(await match.innerText(), /same avatar \(1\/64 bits\)/);
  const edge = await p.evaluate(() => (window.__latticeLatestResult.data.local.graphLinks || []).find((l) => l.source === 'profile fingerprint'));
  assert.equal(edge.kind, 'observed');
  assert.deepEqual(errors, []);
  await c.close();
});

test('profile backlinks: Mutual backlink and Claims link chips, shared link counted once, candidate leads, graph edges', async () => {
  const user = 'synthetic_user';
  const hostile = 'https://leads.example/"><img src=x onerror="window.__pwned=1">';
  const { c, p, errors } = await open(1280, {
    '/username-scan': (r) => r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: scanLines(user) }),
    '/profile-fingerprints': (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      requested: 3, capped: 0, counts: { read: 2, unknown: 1, avatars: 0, defaultAvatars: 0, matches: 2, mutualBacklinks: 1, claimedLinks: 1, leads: 4 },
      profiles: [
        { id: 'p0', kind: 'account', site: 'Alpha', url: body.hits[0].url, status: 'read', via: ['Open Graph'], displayName: null, links: [body.hits[1].url, body.hits[2].url, 'https://synthetic.example/'] },
        { id: 'p1', kind: 'account', site: 'Beta', url: body.hits[1].url, status: 'read', via: ['JSON-LD'], displayName: null, links: [body.hits[0].url, 'https://synthetic.example'] },
        { id: 'p2', kind: 'account', site: 'Gamma', url: body.hits[2].url, status: 'unknown', reason: 'timeout' },
      ],
      matches: [
        { a: 'p0', b: 'p1', siteA: 'Alpha', siteB: 'Beta', strength: 'strong', backlink: 'mutual', signals: [{ type: 'mutual_backlink', label: 'mutual backlink', relation: 'self-asserted', strength: 'strong', links: [body.hits[1].url, body.hits[0].url], detail: 'Both profiles link to each other: self-asserted by the account owner(s), still not proof of a real-world identity.' }, { type: 'shared_link', label: 'shared link', strength: 'medium', links: ['https://synthetic.example/'], subsumed: true, countedIn: 'mutual_backlink' }] },
        { a: 'p0', b: 'p2', siteA: 'Alpha', siteB: 'Gamma', strength: 'medium', backlink: 'claims', signals: [{ type: 'claimed_link', label: 'claims link', relation: 'claims', strength: 'medium', from: 'p0', to: 'p2', backCheck: 'not_read', links: [body.hits[2].url], detail: 'One profile links to the other. Anyone can link to any account, so a one-way link is a claim, not proof. The other profile was not read, so a link back is unknown.' }] },
      ],
      leads: [
        { url: 'https://elsewhere.example/@synthetic_alt', key: 'elsewhere.example/@synthetic_alt', host: 'elsewhere.example', handle: 'synthetic_alt', kind: 'account', from: ['p0', 'p1'], candidate: true },
        { url: hostile, key: 'leads.example/x', host: 'leads.example', handle: null, kind: 'website', from: ['p1'], candidate: true },
        { url: 'http://plain.example/synthetic', key: 'plain.example/synthetic', host: 'plain.example', handle: 'synthetic', kind: 'account', from: ['p0'], candidate: true },
        { url: 'https://g\u0456thub.com/synthetic', key: 'xn--gthub-n2e.com/synthetic', host: 'xn--gthub-n2e.com', handle: 'synthetic', kind: 'account', from: ['p0'], candidate: true },
      ],
      limits: { maxProfiles: 40, avatarHamming: 6 },
    }) }),
  });
  await p.evaluate(() => window.LatticeStore.setItem('lattice.searchPrefs.v1', JSON.stringify({ usernameTier: 'quick' })));
  await p.locator('#module-nav [data-module-id="username"]').click();
  await p.locator('#target-input').fill(user);
  await p.locator('#scan-button').click();
  await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden, null, { timeout: 90000 });
  const matches = p.locator('.fp-section .fp-match');
  assert.equal(await matches.count(), 2);
  const mutual = matches.nth(0);
  assert.equal(await mutual.locator('.fp-backlink-mutual').innerText(), 'Mutual backlink');
  assert.equal(await mutual.locator('.fp-reason-subsumed[data-signal="shared_link"]').count(), 1, 'shared link shown as counted once');
  assert.match(await mutual.locator('.fp-backlink-note').innerText(), /self-asserted by the account owner\(s\), still not proof of a real-world identity/);
  assert.match(await matches.nth(1).locator('.fp-backlink-claims').innerText(), /^Claims link · Alpha → Gamma$/);
  const counts = (await p.locator('.fp-section .fp-counts').innerText()).replace(/\s+/g, ' ');
  assert.match(counts, /\b1 mutual backlink\b/); assert.match(counts, /\b4 candidate leads\b/);
  const leads = p.locator('.fp-section .fp-lead');
  assert.equal(await leads.count(), 4);
  // Review: a plain-http lead is shown as text, never as a link; a look-alike
  // Unicode host is shown as punycode, never as "github.com".
  const plain = p.locator('.fp-section .fp-lead[data-lead-plain="http"]');
  assert.equal(await plain.count(), 1);
  assert.equal(await plain.locator('a').count(), 0, 'plain http lead is not a link');
  assert.equal(await plain.locator('.fp-lead-text').innerText(), 'plain.example/synthetic');
  assert.match(await plain.innerText(), /Plain http link, shown as text\./);
  assert.equal(await p.locator('.fp-section a.fp-lead-url[href^="http:"]').count(), 0);
  assert.equal(await leads.nth(3).locator('a.fp-lead-url').innerText(), 'xn--gthub-n2e.com/synthetic');
  assert.match(await leads.nth(0).innerText(), /candidate[\s\S]*Account link \(@synthetic_alt\) declared on Alpha, Beta\. Not checked: a lead to look at, not a found account\./);
  assert.equal(await p.locator('.fp-section img[onerror], .fp-section img[src="x"]').count(), 0, 'hostile lead URL is not markup');
  assert.equal(await p.evaluate(() => window.__pwned), undefined);
  assert.equal(await p.locator('.ua-row[data-site="Gamma"]').count(), 1);
  assert.equal(await p.locator('.ua-row:has-text("elsewhere.example")').count(), 0, 'a lead is never listed as a found account');
  const gl = await p.evaluate(() => window.__latticeLatestResult.data.local.graphLinks || []);
  const mu = gl.find((l) => l.label === 'Mutual backlink'), cl = gl.find((l) => l.label === 'Claims link'), ld = gl.filter((l) => l.label === 'declares link (lead)');
  assert.deepEqual([mu.kind, mu.source, mu.relation], ['observed', 'profile backlink', 'self-asserted']);
  assert.deepEqual([cl.kind, cl.relation, cl.from.value], ['observed', 'claims', await p.evaluate(() => window.__latticeLatestResult.data.local.profileFingerprints.profiles[0].url)]);
  assert.equal(ld.length, 3, 'https leads only; the plain-http lead draws no graph node'); assert.ok(ld.every((l) => l.kind === 'candidate'));
  assert.equal(gl.filter((l) => l.source === 'profile fingerprint').length, 0, 'the subsumed shared link adds no fingerprint edge');
  assert.deepEqual(errors, []);
  await c.close();
});

test('username rarity: label and reason on Accounts, common handles describe matches as weak', async () => {
  for (const [user, id, weak] of [['mike123', 'common', true], ['xq7vortal', 'very-distinctive', false]]) {
    const { c, p, errors } = await open(1280, {
      '/username-scan': (r) => r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: scanLines(user) }),
      '/profile-fingerprints': (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ requested: 0, capped: 0, counts: {}, profiles: [], matches: [] }) }),
    });
    await p.evaluate(() => window.LatticeStore.setItem('lattice.searchPrefs.v1', JSON.stringify({ usernameTier: 'quick' })));
    await p.locator('#module-nav [data-module-id="username"]').click();
    await p.locator('#target-input').fill(user);
    await p.locator('#scan-button').click();
    await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden, null, { timeout: 90000 });
    const box = p.locator('.username-sites .ua-rarity');
    assert.equal(await box.getAttribute('data-username-rarity'), id);
    assert.equal(await box.locator('.lt-rarity-chip').count(), 1);
    const text = await box.innerText();
    if (weak) { assert.match(text, /Common handle/); assert.match(text, /First name \+ a short number/); assert.match(text, /a match here is weak on its own/); }
    else { assert.match(text, /Very distinctive handle/); assert.match(text, /still not identity/); }
    const why = await p.locator('.ua-row[data-site="Alpha"] .ua-why').innerText();
    assert.equal(/common handle, weak on its own/.test(why), weak);
    // Saved with the summary, and graph links stay candidate edges.
    const res = await p.evaluate(() => ({ rarity: window.__latticeLatestResult.data.local.siteSummary.rarity, kinds: window.__latticeLatestResult.data.local.graphLinks.filter((l) => l.to.type === 'url').map((l) => l.kind) }));
    assert.equal(res.rarity.id, id);
    assert.ok(res.kinds.length && res.kinds.every((k) => k === 'candidate'), 'rarity never promotes a username link');
    assert.deepEqual(errors, []);
    await c.close();
  }
});

test('Why? breakdowns: keyboard and screen-reader disclosure, fits at 390px, risk and exports carry them', async () => {
  const { c, p, errors } = await open(390, {
    '/username-scan': (r) => r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: scanLines('mike123') }),
    '/profile-fingerprints': (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ requested: 0, capped: 0, counts: {}, profiles: [], matches: [] }) }),
  });
  await p.evaluate(() => window.LatticeStore.setItem('lattice.searchPrefs.v1', JSON.stringify({ usernameTier: 'quick' })));
  await p.evaluate(() => { const b = document.querySelector('#module-nav [data-module-id="username"]'); b.scrollIntoView(); b.click(); });
  await p.locator('#target-input').fill('mike123');
  await p.locator('#scan-button').click();
  await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden, null, { timeout: 90000 });
  const why = p.locator('.ua-row[data-site="Alpha"] > .lt-why');
  assert.equal(await why.count(), 1);
  const sum = why.locator('summary');
  assert.match(await sum.getAttribute('aria-label'), /^Why Alpha account: (low|medium|high) confidence$/);
  assert.equal(await sum.innerText(), 'Why?');
  assert.equal(await why.evaluate((d) => d.open), false, 'collapsed by default');
  assert.equal(await why.locator('.lt-why-pop').count(), 0, 'breakdown built lazily on first open');
  await sum.focus();
  await p.keyboard.press('Enter');
  assert.equal(await why.evaluate((d) => d.open), true, 'Enter opens it');
  const text = await why.locator('.lt-why-pop').innerText();
  assert.match(text, /RAISED IT|Raised it/i); assert.match(text, /Best evidence/); assert.match(text, /Common handle: a match on this handle alone is weak/);
  const box = await why.locator('.lt-why-pop').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, 'breakdown fits the 390px viewport: ' + JSON.stringify(box));
  const sb = await sum.boundingBox(); assert.ok(sb.height >= 24, 'touch target ' + sb.height);
  await p.keyboard.press('Space');
  assert.equal(await why.evaluate((d) => d.open), false, 'Space closes it');
  // Rarity chip has its own breakdown; catch-all and unknown rows say unknown, never lowered.
  const rw = p.locator('.username-sites .ua-rarity .lt-why');
  assert.equal(await rw.count(), 1);
  await rw.locator('summary').click();
  assert.match(await rw.locator('.lt-why-pop').innerText(), /Lowered it[\s\S]*\u00d70\.35/i);
  // Open every Why? on the page (breakdowns are built on first open), then check them all.
  const nWhy = await p.evaluate(() => { const all = [...document.querySelectorAll('details.lt-why')]; all.forEach((d) => { d.open = true; }); return all.length; });
  await p.waitForFunction((n) => document.querySelectorAll('details.lt-why > .lt-why-pop').length === n, nWhy);
  assert.ok(nWhy >= 5, 'several breakdowns: ' + nWhy);
  assert.equal(await p.locator('.lt-why-lowered li', { hasText: /unknown|unavailable|blocked/i }).count(), 0, 'unknown never listed as lowering');
  assert.ok(await p.locator('.lt-why-unknown li').count() >= 1, 'unknown rows list their unknown checks');
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll');
  // JSON export carries the explanations, including the risk score.
  const ex = await p.evaluate(() => { const o = window.LatticeScoreExplain.withExplanations(window.__latticeLatestResult); return { kinds: [...new Set(o.scoreExplanations.items.map((x) => x.kind))], same: JSON.stringify(o.data) === JSON.stringify(window.__latticeLatestResult.data) }; });
  assert.ok(ex.kinds.includes('risk') && ex.kinds.includes('rarity') && ex.kinds.includes('account'), ex.kinds.join());
  assert.equal(ex.same, true);
  // Risk view: the tier has a Why? breakdown.
  await p.evaluate(() => window.LatticeInsights.setView('risk'));
  const riskWhy = p.locator('.ri-brief-verdict .lt-why');
  await riskWhy.waitFor();
  assert.equal(await riskWhy.getAttribute('data-why-kind'), 'risk');
  assert.deepEqual(errors, []);
  await c.close();
});

test('conflict flags: Conflict badge with values side by side on the match and rows, Conflicts section, caution in Why?, export, 390px', async () => {
  const user = 'synthetic_user';
  const { c, p, errors } = await open(1280, {
    '/username-scan': (r) => r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: scanLines(user) }),
    '/profile-fingerprints': (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      requested: body.hits.length, capped: 0, counts: { read: 3, unknown: 0, avatars: 2, defaultAvatars: 0, matches: 1 },
      profiles: [
        { id: 'p0', kind: 'account', site: 'Alpha', url: body.hits[0].url, status: 'read', via: ['JSON-LD'], displayName: 'Alice Wu', links: [], declared: { location: 'Berlin, Germany' }, avatar: { status: 'hashed', dhash: '3070e8cccce87030', thumb: THUMB } },
        { id: 'p1', kind: 'account', site: 'Beta', url: body.hits[1].url, status: 'read', via: ['JSON-LD'], displayName: '<b>Bob</b> Martin', links: [], declared: { location: 'Tokyo' }, avatar: { status: 'hashed', dhash: '3070e8cccce87031', thumb: THUMB } },
        { id: 'p2', kind: 'account', site: 'Gamma', url: body.hits[2].url, status: 'read', via: ['Open Graph'], displayName: 'A. Wu', links: [], declared: { location: 'DE' } },
      ],
      matches: [{ a: 'p0', b: 'p1', siteA: 'Alpha', siteB: 'Beta', urlA: body.hits[0].url, urlB: body.hits[1].url, strength: 'strong', signals: [{ type: 'avatar', label: 'same avatar', strength: 'strong', distance: 1 }] }],
      limits: { maxProfiles: 40, avatarHamming: 6 },
    }) }),
  });
  await p.evaluate(() => window.LatticeStore.setItem('lattice.searchPrefs.v1', JSON.stringify({ usernameTier: 'quick' })));
  await p.locator('#module-nav [data-module-id="username"]').click();
  await p.locator('#target-input').fill(user);
  await p.locator('#scan-button').click();
  await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden, null, { timeout: 90000 });
  // The match: badge, values side by side (escaped, never merged), strength unchanged.
  const match = p.locator('.fp-section .fp-match');
  assert.equal(await match.getAttribute('data-conflict'), 'true');
  assert.match(await match.locator('.fp-strength').innerText(), /strong/);
  const badge = match.locator('details.lt-conflict');
  assert.equal(await badge.getAttribute('data-severity'), 'major');
  const sum = badge.locator('summary');
  assert.equal(await sum.innerText(), 'Conflict');
  assert.match(await sum.getAttribute('aria-label'), /^Conflict: display name, location/);
  await sum.focus(); await p.keyboard.press('Enter');
  const nameCard = badge.locator('.lt-conflict-card[data-conflict-attr="display name"]');
  assert.equal(await nameCard.locator('.lt-conflict-col').count(), 2, 'one column per side');
  assert.deepEqual(await nameCard.locator('.lt-conflict-val > b').allInnerTexts(), ['Alice Wu', '<b>Bob</b> Martin']);
  assert.equal(await p.locator('.lt-conflict-val b b').count(), 0, 'values are text, never markup');
  // Why? on the match lists the conflicts as cautions without points.
  const why = match.locator('> details.lt-why');
  await why.locator('summary').click();
  await why.locator('.lt-why-pop').waitFor();
  const lowered = why.locator('.lt-why-lowered li', { hasText: 'Conflict (caution, not scored)' });
  assert.equal(await lowered.count(), 2);
  assert.equal(await lowered.locator('.lt-why-d').count(), 0, 'no delta on a caution');
  assert.equal(await why.getAttribute('data-why-score'), '3', 'strong match strength unchanged');
  // Rows: Beta conflicts with both others; Alpha and Gamma agree with each other.
  assert.equal(await p.locator('.ua-row[data-site="Beta"] .ua-fp .lt-conflict').count(), 1);
  assert.equal(await p.locator('.ua-row[data-site="Gamma"] .ua-fp .lt-conflict').count(), 1);
  // Conflicts summary section.
  const sec = p.locator('section.lt-conflicts');
  assert.equal(await sec.getAttribute('data-conflicts'), '2');
  assert.deepEqual(await sec.locator('.lt-conflict-card').evaluateAll((els) => els.map((e) => e.dataset.conflictAttr + ':' + e.dataset.severity)), ['display name:major', 'location:minor']);
  assert.deepEqual(await sec.locator('.lt-conflict-card[data-conflict-attr="location"] .lt-conflict-col').evaluateAll((cols) => cols.map((c) => [...c.querySelectorAll('.lt-conflict-val > b')].map((b) => b.textContent))), [['Berlin, Germany', 'DE'], ['Tokyo']]);
  // JSON export carries the conflicts; the result itself is not changed.
  const ex = await p.evaluate(() => { const o = window.LatticeScoreExplain.withExplanations(window.__latticeLatestResult); return { n: o.conflicts.items.length, links: o.conflicts.links.length, own: 'conflicts' in window.__latticeLatestResult }; });
  assert.deepEqual(ex, { n: 2, links: 1, own: false });
  // 390px: open cards fit, no sideways scroll.
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => document.querySelectorAll('details.lt-conflict').forEach((d) => { d.open = true; }));
  for (const el of await p.locator('.lt-conflict-card').all()) { const b = await el.boundingBox(); if (b) assert.ok(b.x >= 0 && b.x + b.width <= 391, 'card fits 390px: ' + JSON.stringify(b)); }
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll');
  assert.deepEqual(errors, []);
  await c.close();
});

test('provider switch and History module switch change what a lookup does', async () => {
  const { c, p, errors, hits } = await open(1280, { '/ftc-check': (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }) });
  await p.evaluate((k) => { window.LatticeStore.setItem('lattice.searchPrefs.v1', JSON.stringify({ disabledProviders: ['phone:veriphone'], historySkip: ['phone'] })); }, VP_KEY);
  await openSettings(p, 'keys');
  await p.locator('#key-veriphone').fill(VP_KEY);
  await p.locator('#settings-form button[type="submit"]').click();
  const before = await p.evaluate(() => window.LatticeInsights.getRuns().length);
  await p.locator('#module-nav [data-module-id="phone"]').click();
  await p.locator('#target-input').fill('+1 702 555 0100');
  await p.locator('#scan-button').click();
  await p.waitForFunction(() => !window.LatticeWorkbench.isRunning() && !document.getElementById('results').hidden, null, { timeout: 90000 });
  const src = await p.evaluate(() => window.__latticeLatestResult.data.sources.find((s) => s.name === 'Veriphone validation (static)'));
  assert.equal(src.status, 'not_checked');
  assert.match(src.message, /Settings > Search/);
  assert.equal(hits.some((h) => h.path === '/proxy' && /veriphone/.test(h.body || '')), false, 'nothing was sent to Veriphone');
  assert.equal(await p.evaluate(() => window.LatticeInsights.getRuns().length), before, 'Phone lookups are not saved to History');
  assert.deepEqual(errors, []);
  await c.close();
});

test('Veriphone row: a normal Phone-group row with format hint, generic Test states, key never shown', async () => {
  let answer = { status: 200, body: { provider: 'veriphone', state: 'valid', label: 'Valid', httpStatus: 200, message: 'Veriphone accepted the key.', cost: 'Credit balance; no lookup credit is used.' } };
  const tested = [];
  const { c, p, errors } = await open(1280, { '/key-test': (r, body) => { tested.push({ body, token: r.request().headers()['x-lattice-token'] }); return answer ? r.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body) }) : r.abort(); } });
  await openSettings(p, 'keys');
  assert.equal(await p.locator('#veriphone-card, .st-feature').count(), 0, 'no featured Veriphone card');
  const row = p.locator('.byok-row[data-provider="veriphone"]'), out = row.locator('.byok-test'), status = row.locator('.byok-status');
  assert.equal(await p.locator('#key-list details.byok-group', { has: row }).locator('.byok-group-name').textContent(), 'Phone (carrier and line type)');
  assert.equal(await row.locator('a.byok-link[href="https://veriphone.io"]').count(), 1);
  assert.equal(await p.locator('#veriphone-test').count(), 0, 'no provider-specific Test key button');
  assert.equal(await p.locator('#settings-dialog').getByText(/Test with/).count(), 0, 'no "Test with X" buttons anywhere in Settings');
  assert.equal(await status.textContent(), 'Not set');
  await p.locator('#key-veriphone').fill('not-a-key');
  assert.equal(await row.locator('.byok-hint').isVisible(), true, 'format hint for an odd key');
  await p.locator('#key-veriphone').fill(VP_KEY.toUpperCase());
  assert.equal(await row.locator('.byok-hint').isHidden(), true, 'upper-case hex is a valid format');
  assert.equal(await status.textContent(), 'Unsaved change');
  await row.getByRole('button', { name: 'Test Veriphone key' }).click();
  await p.waitForFunction(() => /^Valid/.test(document.querySelector('.byok-row[data-provider="veriphone"] .byok-test').textContent));
  assert.deepEqual(tested.at(-1).body, { provider: 'veriphone', key: VP_KEY.toUpperCase() });
  assert.ok(tested.at(-1).token, 'the local API token is sent');
  assert.equal(await out.getAttribute('data-state'), 'valid');
  answer = { status: 200, body: { provider: 'veriphone', state: 'invalid', label: 'Invalid key', httpStatus: 401, message: 'Veriphone rejected this key (HTTP 401).' } };
  await row.getByRole('button', { name: 'Test Veriphone key' }).click();
  await p.waitForFunction(() => /^Invalid key/.test(document.querySelector('.byok-row[data-provider="veriphone"] .byok-test').textContent));
  answer = { status: 200, body: { provider: 'veriphone', state: 'rate_limited', label: 'Rate-limited', httpStatus: 429, message: 'Veriphone is rate-limiting this key right now (HTTP 429).' } };
  await row.getByRole('button', { name: 'Test Veriphone key' }).click();
  await p.waitForFunction(() => /^Rate-limited/.test(document.querySelector('.byok-row[data-provider="veriphone"] .byok-test').textContent));
  answer = null; // network failure
  await row.getByRole('button', { name: 'Test Veriphone key' }).click();
  await p.waitForFunction(() => /^Couldn't reach/.test(document.querySelector('.byok-row[data-provider="veriphone"] .byok-test').textContent));
  assert.match(await out.textContent(), /not a verdict on the key/);
  assert.equal(await out.getAttribute('data-state'), 'unreachable');
  assert.doesNotMatch(await p.locator('#settings-dialog').innerText(), new RegExp(VP_KEY, 'i'), 'the key is never printed');
  await p.locator('#settings-form button[type="submit"]').click();
  await openSettings(p, 'keys');
  assert.match(await status.textContent(), /^Set /);
  assert.equal(await out.isHidden(), true, 'stale results are cleared when Settings opens again');
  assert.deepEqual(errors, []);
  await c.close();
});

test('API keys list: grouped, never empty, no featured card, in server mode and when opened as a file', async () => {
  // Server mode.
  const { c, p, errors } = await open(1280);
  await openSettings(p, 'keys');
  assert.equal(await p.locator('#veriphone-card, .st-feature').count(), 0, 'no featured card (server)');
  assert.ok(await p.locator('#key-list .byok-row').count() >= 39, 'provider list rendered (server)');
  assert.equal(await p.locator('#key-list').isVisible(), true);
  assert.ok(await p.locator('#key-list details.byok-group').count() >= 8, 'providers grouped by category');
  assert.equal(await p.locator('#byok-file-note').isHidden(), true);
  assert.equal(await p.locator('#key-shodan').isEnabled(), true);
  // The filter opens a closed group that holds a match.
  const hosts = p.locator('#key-list details.byok-group', { has: p.locator('.byok-row[data-provider="censys"]') });
  await hosts.locator('summary').click();
  assert.equal(await hosts.evaluate((d) => d.open), false);
  await p.locator('#byok-filter').fill('censys');
  assert.equal(await hosts.evaluate((d) => d.open), true, 'filter opens the matching group');
  assert.equal(await p.locator('#key-list .byok-row:not([hidden])').count(), 1);
  assert.deepEqual(errors, []);
  await c.close();
  // File mode: the same list, inputs and Test disabled, one line about the local server.
  for (const width of [1280, 390]) {
    const fc = await browser.newContext({ viewport: { width, height: 860 } }), fp = await fc.newPage(), ferr = [];
    fp.on('pageerror', (e) => ferr.push(e.message));
    await fp.route(/^https?:/, (r) => r.abort());
    await fp.goto('file://' + path.join(root, 'lattice.html') + '#workbench');
    await fp.locator('#module-nav').waitFor({ state: 'visible' });
    await openSettings(fp, 'keys', width);
    assert.equal(await fp.locator('#veriphone-card, .st-feature').count(), 0, 'no featured card (file)');
    assert.ok(await fp.locator('#key-list .byok-row').count() >= 39, 'provider list rendered (file, ' + width + ')');
    assert.equal(await fp.locator('#key-list').isVisible(), true);
    assert.equal(await fp.locator('#byok-file-note').isVisible(), true);
    assert.match(await fp.locator('#byok-file-note').textContent(), /local server/);
    assert.equal(await fp.locator('#key-veriphone').isDisabled(), true);
    assert.equal(await fp.locator('.byok-row[data-provider="veriphone"] .byok-test-btn').isDisabled(), true);
    assert.deepEqual(ferr, []);
    await fc.close();
  }
});

test('generic key test: every provider row has a small Test, Providers pane tests any keyed provider, 390px fits', async () => {
  const tested = [];
  const { c, p, errors } = await open(390, { '/key-test': (r, body) => { tested.push(body); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ provider: body.provider, state: 'valid', label: 'Valid', httpStatus: 200, message: 'Accepted.' }) }); } });
  await openSettings(p, 'keys', 390);
  const rows = await p.locator('.byok-row').count();
  assert.ok(rows >= 39, 'at least 39 providers: ' + rows);
  assert.equal(await p.locator('.byok-row .byok-test-btn').count(), rows, 'one Test button per provider');
  // At phone width the groups start closed; opening one shows its rows.
  assert.equal(await p.locator('#key-list details.byok-group[open]').count(), 0, 'groups start closed at 390px');
  for (const id of ['shodan', 'otx']) await p.locator('#key-list details.byok-group', { has: p.locator('.byok-row[data-provider="' + id + '"]') }).locator('summary').click();
  const head = await p.locator('#key-list summary.byok-group-title').first().boundingBox();
  assert.ok(head.x + head.width <= 390, 'group header fits at 390px');
  for (const id of ['ipinfo', 'greynoise', 'urlscan', 'otx', 'emailrep', 'censys', 'pulsedive', 'twilio', 'blockchair', 'numlookup']) assert.equal(await p.locator('#key-' + id).count(), 1, id + ' key field');
  // Empty key: a plain hint, no request.
  await p.locator('.byok-row[data-provider="shodan"] .byok-test-btn').click();
  assert.match(await p.locator('.byok-row[data-provider="shodan"] .byok-test').textContent(), /Paste a Shodan key first/);
  assert.equal(tested.length, 0);
  await p.locator('#key-otx').fill('a'.repeat(64));
  await p.locator('.byok-row[data-provider="otx"] .byok-test-btn').scrollIntoViewIfNeeded();
  await p.locator('.byok-row[data-provider="otx"] .byok-test-btn').click();
  await p.waitForFunction(() => /^Valid/.test(document.querySelector('.byok-row[data-provider="otx"] .byok-test').textContent));
  assert.deepEqual(tested.at(-1), { provider: 'otx', key: 'a'.repeat(64) });
  const line = await p.locator('.byok-row[data-provider="otx"] .byok-line').boundingBox();
  assert.ok(line.x + line.width <= 390, 'key line fits at 390px');
  await p.locator('#settings-tab-network').scrollIntoViewIfNeeded();
  await p.locator('#settings-tab-network').click();
  assert.equal(await p.locator('#provider-test-btn').textContent(), 'Test');
  const options = await p.locator('#provider-test-select option').evaluateAll((o) => o.map((x) => x.value));
  assert.deepEqual(options, ['otx'], 'the list offers providers that have a key');
  await p.locator('#provider-test-btn').click();
  await p.waitForFunction(() => /^Valid/.test(document.getElementById('provider-test-status').textContent));
  assert.equal(tested.length, 2);
  const btn = await p.locator('#provider-test-btn').boundingBox();
  assert.ok(btn.x + btn.width <= 390 && btn.height <= 40, 'compact Test button fits at 390px');
  assert.deepEqual(errors, []);
  await c.close();
});

test('Settings at 390px: sections scroll sideways, panes fit, sidebar search narrows sections', async () => {
  const { c, p, errors } = await open(390);
  await openSettings(p, null, 390);
  const box = await p.locator('#settings-dialog').boundingBox();
  assert.ok(box.width <= 390 && box.x >= 0, 'dialog fits the screen');
  for (const tab of ['search', 'keys', 'general']) {
    await p.locator('#settings-tab-' + tab).scrollIntoViewIfNeeded();
    await p.locator('#settings-tab-' + tab).click();
    const fit = await p.evaluate(() => { const e = document.querySelector('#settings-dialog .settings-panes'); return e.scrollWidth <= e.clientWidth + 1; });
    assert.equal(fit, true, tab + ' pane has no sideways overflow');
  }
  await p.locator('#settings-find').fill('veriphone');
  const visible = await p.locator('#settings-dialog [data-settings-tab]:visible').evaluateAll((els) => els.map((e) => e.dataset.settingsTab));
  assert.deepEqual(visible.sort(), ['keys', 'search']);
  await p.locator('#settings-find').fill('zzzz');
  assert.equal(await p.locator('#settings-find-empty').isVisible(), true);
  await p.locator('#settings-find').fill('');
  assert.equal(await p.locator('#settings-dialog [data-settings-tab]:visible').count(), 10);
  assert.deepEqual(errors, []);
  await c.close();
});

test('Privacy > Anonymity: off by default, turns on, kill switch blocks the exit check, network row and keys note follow, 390px fits', async () => {
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const closed = s.address().port; await new Promise((r) => s.close(r));
  for (const width of [1280, 390]) {
    const { c, p, errors } = await open(width);
    await openSettings(p, null, width);
    await p.locator('#settings-tab-privacy').scrollIntoViewIfNeeded();
    await p.locator('#settings-tab-privacy').click();
    await p.locator('#settings-anon-enabled').waitFor({ state: 'attached' });
    if (width === 1280) {
      assert.equal(await p.locator('#settings-anon-enabled').isChecked(), false, 'default off');
      assert.equal(await p.locator('#settings-anon-kill').isChecked(), true, 'kill switch on by default');
      await p.locator('#settings-anon-port').fill(String(closed));
      await p.getByRole('button', { name: 'Apply' }).click();
      await p.locator('#settings-anon-status').filter({ hasText: 'Saved' }).waitFor();
      await p.locator('label[for="settings-anon-enabled"]').click();
      await p.locator('#settings-anon-status').filter({ hasText: /On · Tor at 127\.0\.0\.1:\d+ · kill switch on/ }).waitFor();
      await p.locator('#settings-anon-check').click();
      await p.locator('#settings-anon-exit').filter({ hasText: /Blocked or failed · Blocked by the kill switch/ }).waitFor();
      assert.equal(await p.locator('#settings-anon-exit').getAttribute('data-state'), 'invalid');
      await p.locator('#settings-tab-general').click();
      assert.equal(await p.locator('#settings-network-value').innerText(), 'Online · via Tor');
      await p.locator('#settings-tab-privacy').click();
      await p.getByRole('radio', { name: 'SOCKS5' }).check({ force: true });
      await p.locator('#settings-anon-user').waitFor();
      assert.match(await p.locator('#settings-pane-privacy').innerText(), /Kept in memory only/);
    } else {
      const fit = await p.evaluate(() => { const e = document.querySelector('#settings-dialog .settings-panes'); return e.scrollWidth <= e.clientWidth + 1; });
      assert.equal(fit, true, 'privacy pane fits at 390px');
      const r = await p.locator('#settings-anon-host').boundingBox(), pane = await p.locator('#settings-dialog .settings-panes').boundingBox();
      assert.ok(r.x >= pane.x && r.x + r.width <= pane.x + pane.width, 'address field inside the pane');
      // Turn it back off for the rest of the suite.
      await p.locator('label[for="settings-anon-enabled"]').click();
      await p.locator('#settings-anon-status').filter({ hasText: /^Off/ }).waitFor();
    }
    assert.match(await p.locator('#settings-pane-privacy').innerText(), /Still identifies you[\s\S]*API keys you added[\s\S]*Holehe[\s\S]*Links you open/);
    assert.deepEqual(errors, []);
    await c.close();
  }
});

test('Settings spacing: key rows align their controls, group counts line up with row status, the filter bar covers rows when scrolled', async () => {
  for (const width of [1280, 390]) {
    const { c, p, errors } = await open(width);
    await openSettings(p, null, width);
    await p.locator('#settings-tab-keys').scrollIntoViewIfNeeded();
    await p.locator('#settings-tab-keys').click();
    await p.evaluate(() => document.querySelectorAll('#settings-pane-keys details.byok-group').forEach((d) => { d.open = true; }));
    const m = await p.evaluate(() => {
      const row = document.querySelector('#settings-pane-keys .byok-row'), input = row.querySelector('.byok-line input'), btns = [...row.querySelectorAll('.byok-line .byok-btn')];
      const status = row.querySelector('.byok-status').getBoundingClientRect(), count = row.closest('details').querySelector('.byok-group-count').getBoundingClientRect();
      const ib = input.getBoundingClientRect();
      return { inputH: Math.round(ib.height), btnH: btns.map((b) => Math.round(b.getBoundingClientRect().height)), countRight: Math.round(count.right), statusRight: Math.round(status.right), inputW: ib.width, lineW: row.querySelector('.byok-line').getBoundingClientRect().width };
    });
    assert.ok(m.btnH.every((h) => h === m.inputH), 'buttons and key field share one height ' + JSON.stringify(m));
    assert.ok(Math.abs(m.countRight - m.statusRight) <= 2, 'group count aligns with row status ' + JSON.stringify(m));
    if (width === 390) assert.ok(m.inputW >= m.lineW - 1, 'phone: the key field has its own line');
    const cover = await p.evaluate(async () => {
      const panes = document.querySelector('#settings-dialog .settings-panes'); panes.scrollTop = panes.scrollHeight;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const bar = document.querySelector('#settings-pane-keys .byok-toolbar').getBoundingClientRect(), top = panes.getBoundingClientRect().top;
      return { barTop: bar.top, paneTop: top };
    });
    assert.ok(cover.barTop <= cover.paneTop + 0.5, 'sticky filter bar starts at the top edge, no rows above it ' + JSON.stringify(cover));
    assert.deepEqual(errors, []);
    await c.close();
  }
});
