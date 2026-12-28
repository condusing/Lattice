// Synthetic lookups for Watchlist tests and screenshots. Replaces
// LatticeEngine.run in the page with canned results (RFC 2606 example
// domains, documentation-only values). window.__watchMock.version picks the
// state the next lookup returns: 1 = baseline, 2 = a new breach, a new
// identifier and a new profile candidate, with one source unavailable and one
// source answering again after being unavailable.
(function () {
  'use strict';
  function rec(provider, q, name, date, classes) {
    return { provider: provider, queriedIdentifier: q, breachName: name, breachDate: date, addedDate: date, exposedDataCategories: classes, sourceLink: null, retrievedAt: new Date().toISOString(), limitations: 'Provider-reported.' };
  }
  function email(q, v) {
    var breaches = [rec('XposedOrNot', q, 'ExampleForum', '2021-03-01', ['Email addresses', 'Usernames'])];
    if (v >= 2) breaches.push(rec('XposedOrNot', q, 'DemoShop', '2024-02-10', ['Email addresses', 'Names', 'Phone numbers']));
    var now = new Date().toISOString();
    var sources = [
      { name: 'XposedOrNot email exposure check', status: 'ok', requestedAt: now, completedAt: now, data: { breaches: breaches.map(function (b) { return b.breachName; }), records: breaches } },
      { name: 'GitHub', status: 'ok', requestedAt: now, completedAt: now, data: v >= 2 ? { login: 'alexr_demo', blog: 'https://alexr.example.net', email: 'arivera+shop@example.org', company: 'alt mail alex.r@example.net' } : { login: 'alexr_demo', blog: 'https://alexr.example.net', email: 'arivera+shop@example.org' } },
      v >= 2 ? { name: 'Gravatar', status: 'unavailable', requestedAt: now, completedAt: now, data: null, message: 'Request timed out; no negative conclusion can be drawn.' }
        : { name: 'Gravatar', status: 'ok', requestedAt: now, completedAt: now, data: { profileUrl: 'https://gravatar.example.com/alexr', urls: ['https://blog.example.com/alexr'] } },
      v >= 2 ? { name: 'EmailRep', status: 'ok', requestedAt: now, completedAt: now, data: { reputation: 'medium', details: { profiles: ['forum.example.com'] }, contact: 'backup@example.com' } }
        : { name: 'EmailRep', status: 'unavailable', requestedAt: now, completedAt: now, data: null, message: 'Rate limited; unknown.' }
    ];
    return { sources: sources, breaches: breaches, local: { domain: q.split('@')[1] || 'example.com', mxStatus: 'returned', mxHosts: ['mx.example.com'] } };
  }
  function username(q, v) {
    var now = new Date().toISOString();
    var matches = [{ site: 'ExampleCode', url: 'https://code.example.com/' + q }, { site: 'ExampleForum', url: 'https://forum.example.com/u/' + q }];
    if (v >= 2) matches.push({ site: 'ExampleVideo', url: 'https://video.example.net/@' + q });
    return { sources: [{ name: 'GitHub user API', status: 'ok', requestedAt: now, completedAt: now, data: { login: q, blog: 'https://alexr.example.net' } }], breaches: [], local: { catalogScan: { sitesAttempted: 40, sitesChecked: 40, candidateMatches: matches, notAttempted: 0, blockedOrBotProtected: [], rateLimited: [], errorOrUnreachable: [], likelyAbsent: ['ExampleNews'], softNegatives: [], unsupportedCatalogSites: [] } } };
  }
  window.__watchMock = { version: 1, calls: [] };
  var original = window.LatticeEngine.run;
  window.LatticeEngine.__originalRun = original;
  window.LatticeEngine.run = async function (module, query, options) {
    // Only watchable network modules are mocked; Text, Image and Deep Dive run as usual.
    if (module !== 'email' && module !== 'username') return original.apply(this, arguments);
    var v = window.__watchMock.version;
    window.__watchMock.calls.push({ module: module, query: query, version: v, background: !!(options && options.onDeepDone) && !(options && options.onLive) });
    await new Promise(function (r) { setTimeout(r, 150); });
    if (options && options.signal && options.signal.aborted) return { id: 'mock-cancel-' + Date.now(), source: module, query: query, status: 'cancelled', data: { sources: [], local: {}, notes: [], links: [], breachRecords: [] } };
    var made = module === 'username' ? username(String(query), v) : email(String(query).toLowerCase(), v);
    var groups = {};
    made.breaches.forEach(function (b) { var k = b.breachName.toLowerCase(); (groups[k] = groups[k] || { queriedIdentifier: b.queriedIdentifier, breachName: b.breachName, grouping: 'Possible overlap by exact case-insensitive name; not verified as the same incident.', reports: [] }).reports.push(b); });
    var id = 'mock-' + module + '-' + v + '-' + Math.random().toString(36).slice(2, 8);
    var now = new Date().toISOString();
    return { schemaVersion: 1, appVersion: window.LatticeEngine.version, id: id, source: module, query: module === 'username' ? String(query) : String(query).toLowerCase(), startedAt: now, completedAt: now, status: 'partial', localOnly: false, success: true, error: null,
      data: { summary: { query: String(query), status: 'partial' }, local: made.local, breachRecords: Object.keys(groups).map(function (k) { return groups[k]; }), sources: made.sources, notes: [], links: [] } };
  };
})();
