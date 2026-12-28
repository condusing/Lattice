'use strict';
// Watchlist rules (frontend/insights/watchlist-model.js): scheduling, the
// "what's new" summary, unavailable sources staying unknown, candidates
// staying labelled, and the storage key allowlist. Offline; no lookups.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const M = require('../frontend/insights/watchlist-model.js');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 0, 10, 12, 0, 0);
const watch = (o) => M.cleanWatch({ id: 'w1', module: 'email', query: 'alex@example.com', interval: 'daily', createdAt: NOW - 30 * DAY, ...o });
const item = (kind, key, value, sources, cls, extra) => ({ kind, key, value, sources, cls: cls || 'observed', ...(extra || {}) });
const snap = (sources, items, at) => ({ at: at || NOW, status: 'partial', sources, items });

test('scheduling: never-checked watches are due; daily and weekly fall due on time; manual never auto-runs', () => {
  assert.equal(M.isDue(watch({}), NOW), true, 'never checked → due');
  assert.equal(M.isDue(watch({ lastCheckedAt: NOW - 23 * 3600 * 1000 }), NOW), false, 'daily, 23 h ago');
  assert.equal(M.isDue(watch({ lastCheckedAt: NOW - DAY }), NOW), true, 'daily, exactly 24 h ago');
  assert.equal(M.isDue(watch({ interval: 'weekly', lastCheckedAt: NOW - 6 * DAY }), NOW), false, 'weekly, 6 days');
  assert.equal(M.isDue(watch({ interval: 'weekly', lastCheckedAt: NOW - 8 * DAY }), NOW), true, 'weekly, 8 days');
  assert.equal(M.isDue(watch({ interval: 'manual' }), NOW), false, 'manual, never checked');
  assert.equal(M.isDue(watch({ interval: 'manual', lastCheckedAt: NOW - 400 * DAY }), NOW), false, 'manual, a year ago');
  assert.equal(M.nextDue(watch({ interval: 'manual' })), null);
  assert.equal(M.nextDue(watch({ interval: 'weekly', lastCheckedAt: NOW })), NOW + 7 * DAY);
});

test('scheduling: overdue detection, due ordering, and a short back-off after an interrupted attempt', () => {
  const overdue = watch({ id: 'a', lastCheckedAt: NOW - 3 * DAY });
  const justDue = watch({ id: 'b', lastCheckedAt: NOW - DAY - 1000 });
  const notDue = watch({ id: 'c', lastCheckedAt: NOW - 3600 * 1000 });
  const manual = watch({ id: 'd', interval: 'manual' });
  assert.equal(M.isOverdue(overdue, NOW), true);
  assert.equal(M.isOverdue(justDue, NOW), false);
  assert.deepEqual(M.dueWatches([notDue, justDue, manual, overdue], NOW).map((w) => w.id), ['a', 'b'], 'most overdue first, one at a time');
  const interrupted = watch({ id: 'e', lastCheckedAt: NOW - 2 * DAY, lastAttemptAt: NOW - 60 * 1000 });
  assert.equal(M.isDue(interrupted, NOW), false, 'retried later, not in a loop');
  assert.equal(M.isDue(interrupted, NOW + 11 * 60 * 1000), true, 'retried after ten minutes');
});

test('diff summary: new breaches (metadata only), accounts and identifiers; first check is a baseline', () => {
  const sources = { 'XposedOrNot email exposure check': 'data', GitHub: 'data', 'Username URL-status catalog': 'data' };
  const before = snap(sources, [
    item('breach', 'breach:exampleforum', 'ExampleForum', ['XposedOrNot email exposure check'], 'provider-reported', { date: '2021-03-01' }),
    item('identifier', 'email:a@example.org', 'a@example.org', ['GitHub']),
  ]);
  const first = M.summarize(null, before);
  assert.equal(first.baseline, true);
  assert.equal(first.added.length, 0, 'nothing is "new" on the first check');
  assert.equal(M.hasNews(first), false);
  const after = snap(sources, before.items.concat([
    item('breach', 'breach:demoshop', 'DemoShop', ['XposedOrNot email exposure check'], 'provider-reported', { date: '2024-02-10', categories: ['Email addresses'], password: 'hunter2' }),
    item('account', 'account:https://code.example.com/alexr', 'https://code.example.com/alexr', ['Username URL-status catalog'], 'candidate', { url: 'https://code.example.com/alexr', label: 'ExampleCode' }),
    item('identifier', 'email:b@example.net', 'b@example.net', ['GitHub']),
  ]));
  const s = M.summarize(M.mergeBaseline(null, before), after);
  assert.equal(s.baseline, false);
  assert.deepEqual(s.added.map((x) => x.kind + ':' + x.value), ['breach:DemoShop', 'account:https://code.example.com/alexr', 'identifier:b@example.net']);
  assert.equal(M.hasNews(s), true);
  assert.match(s.text, /1 new breach, 1 new account or profile, 1 new identifier/);
  assert.equal(s.removed.length, 0);
  assert.doesNotMatch(JSON.stringify(s), /hunter2|password/i, 'breach items keep metadata fields only');
});

test('removed items are "no longer returned by sources", never "deleted", and only when every source answered', () => {
  const sources = { GitHub: 'data', Gravatar: 'data' };
  const before = snap(sources, [item('identifier', 'email:a@example.org', 'a@example.org', ['GitHub']), item('identifier', 'domain:blog.example.com', 'blog.example.com', ['Gravatar'])]);
  const after = snap({ GitHub: 'empty', Gravatar: 'data' }, []);
  const s = M.summarize(before, after);
  assert.deepEqual(s.removed.map((x) => x.value).sort(), ['a@example.org', 'blog.example.com']);
  assert.match(s.text, /no longer returned by sources/);
  assert.doesNotMatch(s.text, /delet/i);
});

test('an unavailable source produces no change: not removed now, not "new" when it comes back', () => {
  const before = snap({ GitHub: 'data', Gravatar: 'data', EmailRep: 'unavailable' }, [
    item('identifier', 'domain:blog.example.com', 'blog.example.com', ['Gravatar']),
    item('identifier', 'email:a@example.org', 'a@example.org', ['GitHub']),
  ]);
  // Gravatar unavailable this time; EmailRep answered for the first time.
  const after = snap({ GitHub: 'data', Gravatar: 'unavailable', EmailRep: 'data' }, [
    item('identifier', 'email:a@example.org', 'a@example.org', ['GitHub']),
    item('identifier', 'email:backup@example.com', 'backup@example.com', ['EmailRep']),
  ]);
  const s = M.summarize(before, after);
  assert.equal(s.added.length, 0, 'a source answering again is not news');
  assert.equal(s.removed.length, 0, 'an unavailable source is unknown, not negative');
  assert.equal(s.unknownNow, 1);
  assert.equal(s.cameBack, 1);
  assert.equal(M.hasNews(s), false);
  // Every source unavailable (for example the anonymity kill switch blocked the check).
  const blocked = M.summarize(before, snap({ GitHub: 'unavailable', Gravatar: 'unavailable', EmailRep: 'unavailable' }, []));
  assert.equal(blocked.added.length + blocked.removed.length, 0);
  assert.equal(blocked.unknownNow, 2);
  assert.match(blocked.text, /^Nothing new; 3 sources unavailable \(unknown\)\.$/);
  // The baseline keeps the last answered state, so the next check compares with what Gravatar said before.
  const base = M.mergeBaseline(before, after);
  assert.equal(base.sources.Gravatar, 'data');
  assert.ok(base.items.some((x) => x.key === 'domain:blog.example.com'), 'carried over, not erased');
  assert.deepEqual(base.carried, ['Gravatar']);
  const later = M.summarize(base, snap({ GitHub: 'data', Gravatar: 'data', EmailRep: 'data' }, after.items.concat([item('identifier', 'domain:blog.example.com', 'blog.example.com', ['Gravatar'])])));
  assert.equal(later.added.length + later.removed.length, 0, 'no phantom change once the source answers again');
  // Items with no answered source on either side never count as change.
  const noSource = M.summarize(snap({ Gravatar: 'not_checked' }, [item('identifier', 'domain:x.example.com', 'x.example.com', ['Gravatar'])]), snap({ Gravatar: 'not_checked' }, []));
  assert.equal(noSource.removed.length, 0);
});

test('candidate and inferred items stay labelled; nothing is promoted to identity', () => {
  const before = snap({ 'Username URL-status catalog': 'data' }, []);
  const after = snap({ 'Username URL-status catalog': 'data', 'Local entity extractor': 'data' }, [
    item('account', 'account:https://forum.example.com/u/alexr', 'https://forum.example.com/u/alexr', ['Username URL-status catalog'], 'candidate'),
    item('identifier', 'username:alexr2', 'alexr2', ['Username URL-status catalog'], 'candidate'),
    item('identifier', 'email:guess@example.com', 'guess@example.com', ['Username URL-status catalog'], 'inferred'),
  ]);
  const s = M.summarize(before, after);
  assert.equal(s.added.length, 3);
  assert.deepEqual(s.added.map((x) => x.cls).sort(), ['candidate', 'candidate', 'inferred']);
  assert.ok(s.added.every((x) => x.cls !== 'observed' && x.cls !== 'analyst-confirmed'));
  assert.equal(M.CLASS_LABEL.candidate, 'Candidate');
  // An unknown class is never upgraded beyond what was recorded.
  assert.equal(M.cleanWatch({ module: 'email', query: 'a@example.com', baseline: { sources: {}, items: [{ key: 'k', kind: 'identifier', value: 'v', cls: 'identity' }] } }).baseline.items[0].cls, 'observed');
  // A stored candidate survives a save/load round trip with its label.
  const round = M.parse(M.serialize({ watches: [{ module: 'username', query: 'alexr', baseline: M.mergeBaseline(null, after) }] }));
  assert.ok(round.ok);
  assert.equal(round.data.watches[0].baseline.items.find((x) => x.key === 'username:alexr2').cls, 'candidate');
});

test('diffRuns identifiers are honoured, with the same unknown-source rules', () => {
  const before = snap({ GitHub: 'data' }, [item('identifier', 'email:a@example.org', 'a@example.org', ['GitHub'])]);
  const after = snap({ GitHub: 'data' }, [item('identifier', 'email:b@example.org', 'b@example.org', ['GitHub']), item('breach', 'breach:x', 'X', ['GitHub'], 'provider-reported')]);
  const s = M.summarize(before, after, { diff: { appeared: [], gone: [] } });
  assert.deepEqual(s.added.map((x) => x.kind), ['breach'], 'identifier changes come from diffRuns when it is given');
  const t = M.summarize(before, after, { diff: { appeared: [{ key: 'email:b@example.org' }], gone: [{ key: 'email:a@example.org' }] } });
  assert.deepEqual(t.added.map((x) => x.value).sort(), ['X', 'b@example.org']);
  assert.deepEqual(t.removed.map((x) => x.value), ['a@example.org']);
});

test('storage: lattice.watchlist.v1 is allowlisted for the local server and the browser bridge; parsing is defensive', () => {
  assert.equal(M.KEY, 'lattice.watchlist.v1');
  const server = fs.readFileSync(path.join(root, 'server/local-storage.cjs'), 'utf8');
  const keysBlock = server.slice(server.indexOf('const KEYS = new Set(['), server.indexOf(']);', server.indexOf('const KEYS = new Set([')));
  assert.match(keysBlock, /'lattice\.watchlist\.v1'/, 'server KEYS allowlist');
  const bridge = fs.readFileSync(path.join(root, 'local-storage.js'), 'utf8');
  const bridgeBlock = bridge.slice(bridge.indexOf('const keys = new Set(['), bridge.indexOf(']);', bridge.indexOf('const keys = new Set([')));
  assert.match(bridgeBlock, /'lattice\.watchlist\.v1'/, 'frontend storage allowlist');
  const assets = require('../server/frontend-assets.cjs'), html = fs.readFileSync(path.join(root, 'lattice.html'), 'utf8');
  for (const f of ['frontend/insights/watchlist-model.js', 'frontend/insights/watchlist.js', 'frontend/features/case-report.js', 'frontend/styles/watchlist.css']) {
    assert.equal(assets['/' + f], f, f + ' registered');
    assert.ok(html.includes('"' + f + '"'), f + ' referenced');
  }
  assert.ok(html.indexOf('frontend/insights/watchlist-model.js') < html.indexOf('frontend/insights/watchlist.js'));
  assert.ok(html.indexOf('frontend/insights/watchlist.js') < html.indexOf('frontend/insights/bootstrap.js'));
  // Defensive parsing: bad data is reported and never replaced.
  assert.equal(M.parse('{nope').ok, false);
  assert.equal(M.parse(JSON.stringify({ schema: 99, watches: [] })).ok, false);
  assert.deepEqual(M.parse(null).data, M.emptyStore());
  const parsed = M.parse(JSON.stringify({ schema: 1, watches: [{ module: 'email', query: 'A@Example.com' }, { module: 'email', query: 'a@example.com' }, { module: 'image', query: 'x.jpg' }, { module: 'username', query: '' }] }));
  assert.equal(parsed.data.watches.length, 1, 'duplicates, unwatchable modules and empty subjects dropped');
  assert.equal(parsed.data.watches[0].interval, 'weekly');
  // Export and import round trip; import adds only new subjects.
  const exported = M.exportFile(JSON.stringify({ schema: 1, watches: [{ module: 'email', query: 'a@example.com' }, { module: 'ip', query: 'example.com' }] }), NOW);
  const merged = M.mergeImport({ schema: 1, watches: [{ module: 'email', query: 'a@example.com', interval: 'daily' }] }, exported);
  assert.equal(merged.ok, true);
  assert.equal(merged.added, 1);
  assert.equal(merged.skipped, 1);
  assert.equal(merged.data.watches.find((w) => w.module === 'email').interval, 'daily', 'existing watch keeps its settings');
});

test('watchlist copy explains that checks run while Lattice is open, with no OS or email notifications', () => {
  const view = fs.readFileSync(path.join(root, 'frontend/insights/watchlist.js'), 'utf8');
  assert.match(view, /Checks run while Lattice is open\./);
  assert.doesNotMatch(view, /new Notification\(|Notification\.requestPermission|serviceWorker|mailto:/);
  assert.match(view, /runBackground/, 'checks go through the workbench pipeline');
  const lookup = fs.readFileSync(path.join(root, 'frontend/workbench/lookup.js'), 'utf8');
  assert.match(lookup, /lookupOptions\(module, controller\.signal/, 'watch checks use the same engine options as the form');
  assert.match(lookup, /if \(__lattice_env\.controller \|\| __lattice_env\.backgroundRun\) return \{ ok: false, reason: "busy" \}/, 'one lookup at a time');
  const banned = [Buffer.from('TWlzc291cmk=', 'base64').toString(), Buffer.from('S2Fuc2FzIENpdHk=', 'base64').toString(), String(800 + 16)];
  for (const f of ['frontend/insights/watchlist.js', 'frontend/insights/watchlist-model.js', 'frontend/features/case-report.js', 'frontend/styles/watchlist.css', 'tests/lattice-watchlist.cjs', 'tests/lattice-watchlist-ui.cjs', 'tests/lattice-case-report.cjs', 'tests/fixtures/watchlist-mock.js']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    for (const b of banned) assert.ok(!s.includes(b), f + ' must not contain a banned term');
    if (!f.startsWith('tests/')) assert.doesNotMatch(s, /IntersectionObserver|spinner|status-dot/i, f + ': no scroll reveal, spinners or status dots');
  }
  for (const f of ['frontend/insights/watchlist.js', 'frontend/insights/watchlist-model.js', 'frontend/features/case-report.js', 'frontend/styles/watchlist.css']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.doesNotMatch(s, /IntersectionObserver|spinner|status-dot/i, f + ': no scroll reveal, spinners or status dots');
  }
});
