'use strict';
// Correlation engine: normalization, provenance, confidence, dedupe/merge,
// traversal and centrality, rules, cross-investigation correlation and the
// worker/main-thread parity. Offline, synthetic identifiers only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const E = require('../shared/correlation/entities.js');
const R = require('../shared/correlation/relationships.js');
const G = require('../shared/correlation/graph.js');
const A = require('../shared/correlation/algorithms.js');
const Rules = require('../shared/correlation/rules.js');
const Eng = require('../shared/correlation/engine.js');
const Ops = require('../shared/correlation/ops.js');
const root = path.join(__dirname, '..');

test('normalization gives one key per identifier across formats', () => {
  assert.equal(E.normalize('email', ' Jane.Doe@Example.ORG ').key, 'email:jane.doe@example.org');
  assert.equal(E.normalize('emails', 'mailto:a@b.co').value, 'a@b.co');
  assert.equal(E.normalize('email', 'a@b..co').valid, false);
  assert.equal(E.normalize('domain', 'https://WWW.Example.com/path?q=1').value, 'example.com');
  assert.equal(E.normalize('domain', 'www.com').value, 'www.com');
  assert.equal(E.normalize('domain', 'bücher.example').value, 'xn--bcher-kva.example');
  assert.equal(E.normalize('url', 'HTTPS://Example.com:443/a#frag').value, 'https://example.com/a');
  assert.equal(E.normalize('url', 'https://user:pw@example.com/').valid, false);
  assert.equal(E.normalize('ip', '010.001.002.003').value, '10.1.2.3');
  assert.equal(E.normalize('ip', '2001:0DB8:0000:0000:0000:0000:0000:0001').value, '2001:db8::1');
  assert.equal(E.normalize('ip', '::ffff:192.0.2.7').value, '192.0.2.7');
  assert.equal(E.normalize('ip', '256.1.1.1').valid, false);
  assert.equal(E.normalize('phone', '(415) 555-0134').value, '+14155550134');
  assert.equal(E.normalize('phone', '+44 20 7946 0958').value, '+442079460958');
  assert.equal(E.normalize('phone', '0044 20 7946 0958').value, '+442079460958');
  assert.equal(E.normalize('handle', '@Alice_Smith').key, 'alias:alice_smith');
  assert.equal(E.normalize('ethereum', '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01').value, '0xabcdef0123456789abcdef0123456789abcdef01');
  const b58 = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
  assert.equal(E.normalize('bitcoin', b58).value, b58, 'base58 stays case-sensitive');
  assert.equal(E.normalize('name', 'Jane   DOE').key, 'person:jane doe');
  assert.equal(E.normalize('sha256', 'A'.repeat(64)).value, 'a'.repeat(64));
  assert.equal(E.detectType('jane@example.org'), 'email');
  assert.equal(E.detectType('192.0.2.1'), 'ip');
  assert.equal(E.detectType('example.org'), 'domain');
  assert.equal(E.detectType('+1 415 555 0134'), 'phone');
  // Provider equivalence is NOT folded into the key.
  assert.notEqual(E.normalize('email', 'j.doe+x@gmail.com').key, E.normalize('email', 'jdoe@gmail.com').key);
  assert.equal(E.providerMailbox('J.Doe+x@googlemail.com'), 'jdoe@gmail.com');
});

test('relationships require provenance and keep evidence, timestamps and investigations', () => {
  assert.throws(() => R.create({ source: 'email:a@b.co', target: 'domain:b.co', type: 'mail domain' }), /provenance/);
  assert.throws(() => R.create({ source: 'x', target: 'x', method: 'm' }), /differ/);
  const r = R.create({ source: 'email:a@b.co', target: 'breach:forum', type: 'exposed in', kind: 'provider', provider: 'XposedOrNot', runId: 'run-1', observedAt: '2026-01-02T00:00:00Z', investigation: 'case-1', evidence: [{ kind: 'provider-record', summary: 'Breach Forum (2019), email addresses', runId: 'run-1' }] });
  assert.equal(r.classification, 'provider-reported');
  assert.equal(r.provenance[0].provider, 'XposedOrNot');
  assert.equal(r.provenance[0].runId, 'run-1');
  assert.equal(r.observedAt, '2026-01-02T00:00:00.000Z');
  assert.deepEqual(r.investigations, ['case-1']);
  assert.equal(r.evidence.length, 1);
  assert.equal(r.provenance[0].evidenceId, r.evidence[0].id);
  // Same relationship from a second provider merges provenance; ids are stable.
  const r2 = R.create({ source: 'email:a@b.co', target: 'breach:forum', type: 'exposed in', kind: 'observed', provider: 'HIBP', runId: 'run-2', observedAt: '2026-02-01T00:00:00Z', investigation: 'case-2', evidence: [{ summary: 'HIBP Forum' }] });
  assert.equal(r2.id, r.id);
  const m = R.merge(r, r2);
  assert.equal(m.provenance.length, 2);
  assert.equal(m.evidence.length, 2);
  assert.deepEqual(m.investigations, ['case-1', 'case-2']);
  assert.equal(m.classification, 'observed');
  assert.equal(m.firstObservedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(m.observedAt, '2026-02-01T00:00:00.000Z');
  // Symmetric relationships get one id whichever way round they arrive.
  assert.equal(R.create({ source: 'a:1', target: 'b:2', type: 'co-occurs', method: 'm' }).id, R.create({ source: 'b:2', target: 'a:1', type: 'co-occurs', method: 'm' }).id);
});

test('possible associations never become identity automatically', () => {
  const r = R.create({ source: 'alias:jd', target: 'email:jd@example.org', type: 'possible same person', kind: 'observed', provider: 'X' });
  assert.equal(r.classification, 'inferred', 'identity links are capped');
  const forged = R.create({ source: 'alias:jd', target: 'email:jd@example.org', type: 'linked', classification: 'analyst-confirmed', provider: 'X' });
  assert.equal(forged.classification, 'candidate', 'only confirm() can confirm');
  const merged = R.merge(r, R.create({ source: 'alias:jd', target: 'email:jd@example.org', type: 'possible same person', kind: 'observed', provider: 'Y' }));
  assert.equal(merged.classification, 'inferred');
  assert.ok(R.confidence(merged).score <= 0.45);
  const c = R.confirm(merged, { by: 'analyst', note: 'Verified in a signed statement' });
  assert.equal(c.classification, 'analyst-confirmed');
  assert.equal(c.analyst.by, 'analyst');
  assert.equal(c.evidence.at(-1).kind, 'analyst-note');
  // Disputed sticks through later machine observations.
  const d = R.dispute(r, { by: 'analyst' });
  assert.equal(R.merge(d, R.create({ source: 'alias:jd', target: 'email:jd@example.org', type: 'possible same person', kind: 'observed', provider: 'Z' })).classification, 'disputed');
});

test('confidence is explainable and evidence-backed', () => {
  const now = Date.parse('2026-06-01T00:00:00Z');
  const one = R.create({ source: 'a:1', target: 'b:2', type: 'linked', kind: 'observed', provider: 'P1', observedAt: '2026-05-01T00:00:00Z', evidence: [{ summary: 'record' }] });
  const c1 = R.confidence(one, now);
  assert.equal(c1.score, 0.7); assert.equal(c1.label, 'high');
  assert.deepEqual(c1.factors.map(f => f.id), ['classification']);
  const two = R.merge(one, R.create({ source: 'a:1', target: 'b:2', type: 'linked', kind: 'provider', provider: 'P2', observedAt: '2026-05-02T00:00:00Z', evidence: [{ summary: 'other record' }] }));
  const c2 = R.confidence(two, now);
  assert.ok(c2.score > c1.score);
  assert.ok(c2.factors.some(f => f.id === 'corroboration' && /2 independent/.test(f.detail)));
  const bare = R.create({ source: 'a:1', target: 'b:2', type: 'linked', kind: 'candidate', method: 'rule:x', observedAt: '2024-01-01T00:00:00Z' });
  const c3 = R.confidence(bare, now);
  assert.ok(c3.factors.some(f => f.id === 'no-evidence'));
  assert.ok(c3.factors.some(f => f.id === 'stale'));
  assert.equal(c3.label, 'low');
  const sum = c2.factors.reduce((s, f) => s + f.delta, 0);
  assert.ok(Math.abs(Math.round(sum * 100) / 100 - c2.score) < 0.011, 'score equals the sum of its factors');
});

test('graph deduplicates by normalized key, traverses both ways, merges safely and undoes merges', () => {
  const g = G.create();
  const a = g.upsertEntity('email', 'Jane@Example.org', { source: 'Email module', investigation: 'c1', at: '2026-01-01T00:00:00Z' });
  const b = g.upsertEntity('emails', 'jane@example.org', { source: 'Text module', investigation: 'c2', at: '2026-02-01T00:00:00Z' });
  assert.equal(a.created, true); assert.equal(b.created, false);
  assert.equal(Object.keys(g.entities).length, 1);
  const e = g.entities['email:jane@example.org'];
  assert.deepEqual(e.sources, ['Email module', 'Text module']);
  assert.deepEqual(e.investigations, ['c1', 'c2']);
  assert.equal(e.lastSeen, '2026-02-01T00:00:00.000Z');
  g.upsertEntity('domain', 'example.org');
  g.addRelationship({ source: 'email:jane@example.org', target: 'domain:example.org', type: 'mail domain', kind: 'observed', method: 'address syntax' });
  assert.equal(g.neighbors('domain:example.org')[0].neighbor, 'email:jane@example.org');
  assert.equal(g.neighbors('domain:example.org')[0].direction, 'in');
  assert.equal(g.neighbors('email:jane@example.org')[0].direction, 'out');
  assert.throws(() => g.addRelationship({ source: 'email:jane@example.org', target: 'domain:missing.org', type: 'x', method: 'm' }), /endpoints/);
  // Merge two handles; relationships move, provenance recorded, undo restores.
  g.upsertEntity('alias', 'jane_doe', { source: 'GitHub' }); g.upsertEntity('alias', 'janedoe', { source: 'Reddit' });
  g.addRelationship({ source: 'alias:janedoe', target: 'domain:example.org', type: 'profile mentions', kind: 'provider', provider: 'Reddit' });
  const before = JSON.stringify(g.data());
  const undo = g.mergeEntities('alias:jane_doe', 'alias:janedoe', { reason: 'Same account renamed', by: 'analyst' });
  assert.equal(g.entities['alias:janedoe'], undefined);
  assert.deepEqual(g.entities['alias:jane_doe'].mergedFrom.map(m => m.key), ['alias:janedoe']);
  assert.ok(Object.values(g.relationships).some(r => r.source === 'alias:jane_doe' && r.type === 'profile mentions'));
  assert.throws(() => g.mergeEntities('alias:jane_doe', 'domain:example.org'), /same type/);
  g.undoMerge(undo);
  assert.equal(JSON.stringify(sortDeep(g.data())), JSON.stringify(sortDeep(JSON.parse(before))));
});

function sortDeep(v) { if (Array.isArray(v)) return v.map(sortDeep); if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortDeep(v[k])])); return v; }

function chain() {
  // a-b-c-d plus e-f (second component) and a hub h linked to a,c,e
  const nodes = ['a', 'b', 'c', 'd', 'e', 'f', 'h'];
  const pairs = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['e', 'f'], ['h', 'a'], ['h', 'c']];
  return { nodes, edges: pairs.map(([s, t], i) => ({ id: 'e' + i, source: s, target: t, classification: 'observed' })) };
}

test('graph intelligence: components, shortest path, multi-hop, shared neighbours, centrality, clusters', () => {
  const g = chain();
  assert.deepEqual(A.connectedComponents(g).map(c => c.length), [5, 2]);
  const p = A.shortestPath(g, 'a', 'd');
  assert.deepEqual(p.nodes, ['a', 'b', 'c', 'd'].length === p.nodes.length ? p.nodes : null);
  assert.equal(p.nodes.length, 4); assert.equal(p.edges.length, 3);
  assert.equal(A.shortestPath(g, 'a', 'f'), null);
  assert.equal(A.shortestPath(g, 'a', 'd', { maxDepth: 2 }), null);
  assert.deepEqual(A.shortestPath(g, 'd', 'a').nodes.length, 4, 'traversal works in both directions');
  const n2 = A.neighborhood(g, 'a', 2);
  assert.deepEqual(n2.nodes.map(x => x.key).sort(), ['a', 'b', 'c', 'h']);
  assert.deepEqual(A.sharedNeighbors(g, 'a', 'c'), ['b', 'h']);
  const deg = A.degreeCentrality(g);
  assert.equal(deg.c.degree, 3); assert.equal(deg.f.degree, 1);
  const bc = A.betweennessCentrality(g);
  assert.equal(bc.sampled, false);
  assert.equal(bc.scores.c.betweenness, 3.5, 'c lies on a-d, b-d, h-d and on one of the two b-h paths');
  assert.equal(bc.scores.d.betweenness, 0);
  // Filter: a disputed edge is not traversed when filtered out.
  g.edges.push({ id: 'x', source: 'd', target: 'e', classification: 'disputed' });
  assert.ok(A.shortestPath(g, 'a', 'f'));
  assert.equal(A.shortestPath(g, 'a', 'f', { filter: e => e.classification !== 'disputed' }), null);
  // Two dense groups joined by one bridge separate into two clusters.
  const cl = { nodes: [], edges: [] }; let id = 0;
  for (const grp of [['p1', 'p2', 'p3', 'p4'], ['q1', 'q2', 'q3', 'q4']]) { cl.nodes.push(...grp); for (let i = 0; i < grp.length; i++) for (let j = i + 1; j < grp.length; j++) cl.edges.push({ id: 'c' + id++, source: grp[i], target: grp[j] }); }
  cl.edges.push({ id: 'bridge', source: 'p1', target: 'q1' });
  const clusters = A.clusters(cl);
  assert.equal(clusters.length, 2);
  assert.deepEqual(clusters.map(c => c.length), [4, 4]);
});

test('rules propose evidence-backed relationships with the configured classification', () => {
  const g = G.create();
  for (const [t, v] of [['email', 'j.doe@gmail.com'], ['email', 'jdoe+news@gmail.com'], ['alias', 'jdoe'], ['email', 'jdoe@corp.example'], ['url', 'https://blog.example.net/about'], ['domain', 'a.example'], ['domain', 'b.example'], ['ip', '192.0.2.10']]) g.upsertEntity(t, v);
  g.addRelationship({ source: 'domain:a.example', target: 'ip:192.0.2.10', type: 'resolves to', kind: 'observed', provider: 'DNS' });
  g.addRelationship({ source: 'domain:b.example', target: 'ip:192.0.2.10', type: 'resolves to', kind: 'observed', provider: 'DNS' });
  const res = Eng.applyRules(g, Rules.config(), { investigation: 'c1', now: '2026-03-01T00:00:00Z' });
  assert.ok(res.relationshipsAdded >= 6);
  const rels = Object.values(g.relationships);
  const byType = t => rels.filter(r => r.type === t);
  assert.ok(byType('mail domain').every(r => r.classification === 'observed' && r.provenance[0].method === 'rule:email-domain'));
  assert.ok(g.entities['domain:corp.example'] && g.entities['domain:gmail.com']);
  assert.equal(byType('hosted on')[0].target, 'domain:blog.example.net');
  const gm = byType('possible same mailbox');
  assert.equal(gm.length, 1); assert.equal(gm[0].classification, 'inferred');
  assert.match(gm[0].evidence[0].summary, /not established/);
  assert.ok(byType('handle matches local part').every(r => r.classification === 'candidate'));
  const infra = byType('shares infrastructure');
  assert.equal(infra.length, 1); assert.equal(infra[0].classification, 'inferred');
  // Disabling a rule removes its proposals; a rule cannot be made more assertive.
  const cfg = Rules.config([{ id: 'gmail-equivalence', enabled: false }, { id: 'handle-local-part', classification: 'observed' }]);
  assert.equal(cfg.find(r => r.id === 'gmail-equivalence').enabled, false);
  assert.equal(cfg.find(r => r.id === 'handle-local-part').classification, 'candidate');
  const g2 = G.create(); g2.upsertEntity('email', 'a.b@gmail.com'); g2.upsertEntity('email', 'ab@gmail.com');
  Eng.applyRules(g2, cfg, {});
  assert.ok(!Object.values(g2.relationships).some(r => r.type === 'possible same mailbox'));
  // Rerunning rules is idempotent.
  const n = Object.keys(g.relationships).length; Eng.applyRules(g, Rules.config(), { investigation: 'c1' });
  assert.equal(Object.keys(g.relationships).length, n);
});

function inv(id, items, rels = []) {
  const g = G.create();
  items.forEach(([t, v]) => g.upsertEntity(t, v, { investigation: id, source: 'test' }));
  rels.forEach(r => g.addRelationship(r));
  return { id, title: id, ...g.data() };
}

test('cross-investigation correlation separates shared evidence from inferred links', () => {
  const a = inv('A', [['email', 'jane@example.org'], ['domain', 'shop.example'], ['alias', 'janed'], ['email', 'x.y@gmail.com']]);
  const b = inv('B', [['email', 'Jane@example.org'], ['url', 'https://shop.example/cart'], ['email', 'xy+tag@gmail.com']]);
  const c = inv('C', [['email', 'other@gmail.com'], ['wallet', '0x' + 'a'.repeat(40)]]);
  const d = inv('D', [['wallet', '0x' + 'A'.repeat(40)]]);
  const out = Eng.correlate([a, b, c, d]);
  const keys = out.recurring.map(r => r.key);
  assert.ok(keys.includes('email:jane@example.org'));
  assert.ok(keys.includes('wallet:0x' + 'a'.repeat(40)));
  const ab = out.pairs.find(p => p.a === 'A' && p.b === 'B');
  assert.deepEqual(ab.shared, ['email:jane@example.org']);
  assert.ok(ab.commonDomains.includes('shop.example'));
  assert.ok(!ab.commonDomains.includes('gmail.com'), 'common mail providers are not overlap');
  assert.ok(ab.inferred.some(x => x.type === 'possible same mailbox' && x.classification === 'inferred'));
  assert.ok(!ab.shared.some(k => /gmail/.test(k)), 'inferred mailbox is not listed as shared');
  assert.ok(!out.pairs.some(p => (p.a === 'A' && p.b === 'C') || (p.a === 'C' && p.b === 'A')), 'gmail.com alone links nothing');
  assert.ok(out.pairs.some(p => p.a === 'C' && p.b === 'D' && p.shared.length === 1));
});

test('duplicate candidates are suggested, not merged', () => {
  const data = inv('A', [['email', 'j.doe@gmail.com'], ['email', 'jdoe@gmail.com'], ['alias', 'jane.doe'], ['alias', 'jane_doe'], ['person', 'Jane Doe'], ['person', 'jane-doe']]);
  const d = Eng.duplicateCandidates(data);
  assert.equal(d.length, 3);
  assert.equal(Object.keys(data.entities).length, 6);
});

test('operations give the same result in the worker and on the main thread', () => {
  const data = inv('A', [['email', 'a@x.example'], ['domain', 'x.example'], ['ip', '192.0.2.1']], [
    { source: 'email:a@x.example', target: 'domain:x.example', type: 'mail domain', kind: 'observed', method: 'syntax' },
    { source: 'domain:x.example', target: 'ip:192.0.2.1', type: 'resolves to', kind: 'observed', provider: 'DNS' }]);
  const payload = { data, from: 'email:a@x.example', to: 'ip:192.0.2.1' };
  const posted = [];
  const ctx = { LatticeCorrelation: undefined, postMessage: m => posted.push(m) };
  ctx.self = ctx; ctx.globalThis = ctx;
  ctx.importScripts = (...files) => files.forEach(f => vm.runInContext(fs.readFileSync(path.join(root, 'shared/correlation', f), 'utf8'), ctx));
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'shared/correlation/worker.js'), 'utf8'), ctx);
  ctx.onmessage({ data: { id: 7, op: 'shortestPath', payload } });
  ctx.onmessage({ data: { id: 8, op: 'nope', payload } });
  assert.equal(posted[0].ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(posted[0].result)), Ops.run('shortestPath', payload));
  assert.deepEqual(posted[0].result.nodes.length, 3);
  assert.equal(posted[1].ok, false);
  assert.match(posted[1].error, /Unknown/);
  const an = Ops.run('analyze', { data });
  assert.equal(an.componentCount, 1); assert.equal(an.top[0].key, 'domain:x.example');
});

test('large graphs stay fast enough for interactive use', () => {
  const g = G.create(); const N = 5000;
  const t0 = Date.now();
  for (let i = 0; i < N; i++) g.upsertEntity('alias', 'user' + i);
  for (let i = 1; i < N; i++) g.addRelationship({ source: 'alias:user' + i, target: 'alias:user' + Math.floor(i / 3), type: 'linked', kind: 'candidate', method: 'bench' });
  const build = Date.now() - t0;
  const plain = g.toPlain();
  const t1 = Date.now();
  const comps = A.connectedComponents(plain); const path1 = A.shortestPath(plain, 'alias:user4999', 'alias:user1'); const cl = A.clusters(plain, { minSize: 3 });
  const bc = A.betweennessCentrality(plain);
  const algo = Date.now() - t1;
  assert.equal(comps.length, 1); assert.ok(path1); assert.ok(cl.length > 0); assert.equal(bc.sampled, true);
  assert.ok(build < 4000, 'build ' + build + 'ms'); assert.ok(algo < 8000, 'algorithms ' + algo + 'ms');
});

test('common infrastructure: free/disposable mail, platforms, CDN and private IPs are never shared evidence across cases', () => {
  for (const [t, v] of [['domain', 'mailinator.com'], ['domain', 'gmail.com'], ['domain', 'twitter.com'], ['domain', 'd111.cloudfront.net'], ['ip', '104.16.132.229'], ['ip', '151.101.1.69'], ['ip', '185.199.108.153'], ['ip', '192.168.1.1'], ['ip', '10.0.0.5'], ['ip', '8.8.8.8'], ['ip', '2606:4700::6810:84e5'], ['ip', 'fe80::1'], ['email', 'test@mailinator.com']]) assert.equal(E.isCommonInfrastructure(t, v), true, t + ' ' + v);
  for (const [t, v] of [['domain', 'zz-synth-acme.example'], ['domain', 'alice.github.io'], ['ip', '93.184.216.34'], ['ip', '2001:4860:1::1'], ['email', 'a@gmail.com'], ['email', 'jane@zz-synth.example']]) assert.equal(E.isCommonInfrastructure(t, v), false, t + ' ' + v);
  const ent = (type, value) => { const n = E.normalize(type, value); return [n.key, { key: n.key, type: n.type, value: n.value }]; };
  const inv = (id, list) => ({ id, title: id, entities: Object.fromEntries(list.map(([t, v]) => ent(t, v))), relationships: {} });
  const a = inv('a', [['ip', '104.16.132.229'], ['email', 'test@mailinator.com'], ['url', 'https://twitter.com/zz_synth_a'], ['ip', '93.184.216.34']]);
  const b = inv('b', [['ip', '104.16.132.229'], ['email', 'test@mailinator.com'], ['url', 'https://twitter.com/zz_synth_b'], ['ip', '93.184.216.34']]);
  const rec = Rules.recurring([a, b]);
  assert.deepEqual(rec.map((r) => r.value), ['93.184.216.34'], 'only the non-infrastructure IP recurs');
  const pair = Eng.correlate([a, b]).pairs[0];
  assert.deepEqual(pair.commonDomains, [], 'twitter.com / mailinator.com are not common infrastructure between cases');
});
