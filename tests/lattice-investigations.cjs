'use strict';
// Persistent investigations: migration from Cases, persistence and reopening,
// evidence ingestion from real lookup and Deep Dive result shapes, timeline
// reconstruction, cross-investigation comparison and dossier export integrity.
// Offline, synthetic identifiers only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const M = require('../frontend/investigations/model.js');
const I = require('../frontend/investigations/ingest.js');
const C = require('../frontend/investigations/compare.js');
const D = require('../frontend/investigations/dossier.js');
const S = require('../frontend/investigations/store.js');
const R = require('../shared/correlation/relationships.js');
const root = path.join(__dirname, '..');

function loadGraph() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'frontend/graph/entity-graph.js'), 'utf8'), { window, URL, Math, Object, JSON, String, Array, Number, Date, isNaN });
  return window.LatticeGraph;
}
const LG = loadGraph();

function memoryStorage(initial) {
  const m = new Map(Object.entries(initial || {}));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}

const emailResult = (id = 'run-email-1', at = '2026-03-01T10:00:00Z') => ({
  id, source: 'email', query: 'jane.doe@example.org', status: 'complete', completedAt: at, appVersion: '0.0.1',
  data: {
    local: { graphLinks: [
      { from: { type: 'email', value: 'jane.doe@example.org' }, to: { type: 'alias', value: 'janedoe' }, label: 'commit author', kind: 'observed', source: 'GitHub' },
      { from: { type: 'email', value: 'Jane.Doe@example.org' }, to: { type: 'url', value: 'https://gravatar.com/janedoe' }, label: 'profile', kind: 'provider', source: 'Gravatar' },
      { from: { type: 'email', value: 'jane.doe@example.org' }, to: { type: 'platform', value: 'Spotify' }, label: 'registered on', kind: 'candidate', source: 'Holehe' }
    ] },
    sources: [
      { name: 'XposedOrNot', status: 'ok', data: { records: [{ provider: 'XposedOrNot', queriedIdentifier: 'jane.doe@example.org', breachName: 'ExampleForum', breachDate: '2019-05-01', exposedDataCategories: ['Email addresses'], password: 'hunter2', hash: 'deadbeef' }], apiKey: 'sk-live-ABCDEFGHIJKLMNOPQRST' } },
      { name: 'Have I Been Pwned', status: 'rate_limited', error: 'HTTP 429' },
      { name: 'IntelBase', status: 'not_checked' },
      { name: 'Gravatar', status: 'ok', data: { profileUrl: 'https://gravatar.com/janedoe', note: 'token=abcdef123456' } }
    ]
  }
});

const deepResult = () => ({
  id: 'run-deep-1', source: 'deep', query: 'janedoe', status: 'complete', completedAt: '2026-03-02T09:00:00Z',
  data: { sources: [], local: { investigation: {
    seeds: ['n1'],
    findings: [
      { id: 'n1', kind: 'handle', value: 'janedoe', round: 1, confidence: 'seed' },
      { id: 'n2', kind: 'email', value: 'jane.doe@example.org', round: 2, confidence: 'reported' },
      { id: 'n3', kind: 'domain', value: 'janedoe.dev', round: 2, confidence: 'candidate' },
      { id: 'n4', kind: 'ip', value: '192.0.2.44', round: 2, confidence: 'reported' }
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', relation: 'commit email', via: 'GitHub', exactMatch: true, round: 2 },
      { id: 'e2', from: 'n1', to: 'n3', relation: 'linked site', via: 'profile', confidence: 'candidate', round: 2 },
      { id: 'e3', from: 'n3', to: 'n4', relation: 'resolves to', via: 'DNS', exactMatch: true, round: 2 }
    ],
    attributes: []
  } } }
});

const caseRecord = { id: 'case-1', title: 'Synthetic case', runIds: ['run-email-1', 'missing-run'],
  graph: { nodes: [{ id: 'a', label: 'Jane Doe', type: 'person' }, { id: 'b', label: 'jane.doe@example.org', type: 'email' }],
    edges: [{ id: 'e', from: 'a', to: 'b', kind: 'asserted', label: 'uses', note: 'From the brief', runId: '' }] },
  hypotheses: [{ id: 'h', statement: 'Jane runs janedoe.dev', evidence: [{ id: 'x', side: 'for', text: 'Same handle', runId: '' }] }] };

test('an existing case migrates into a workspace without losing anything or promoting assertions', () => {
  const inv = M.migrateCase(caseRecord, [{ id: 'run-email-1', module: 'email', query: 'jane.doe@example.org', at: 1772359200000, status: 'COMPLETE' }], '2026-03-01T00:00:00Z');
  assert.deepEqual(Object.keys(inv.entities).sort(), ['email:jane.doe@example.org', 'person:jane doe']);
  const rel = Object.values(inv.relationships)[0];
  assert.equal(rel.classification, 'candidate', 'case assertions stay candidate until confirmed');
  assert.equal(rel.provenance[0].method, 'case connection');
  assert.match(rel.evidence[0].summary, /From the brief/);
  assert.deepEqual(inv.lookups.map(l => l.status), ['COMPLETE', 'unavailable in History']);
  assert.match(inv.notes[0].text, /^Hypothesis: Jane runs janedoe.dev\n- For: Same handle/);
  assert.equal(inv.timeline[0].type, 'migration');
  assert.deepEqual(M.validate(inv), []);
});

test('ingesting a lookup runs all eight steps and keeps provenance, evidence and unknowns', () => {
  const inv = M.migrateCase(caseRecord, [], '2026-03-01T00:00:00Z');
  const rep = I.ingest(inv, emailResult(), { graphLib: LG, now: '2026-03-01T10:05:00Z', knownSecrets: ['sk-live-ABCDEFGHIJKLMNOPQRST'] });
  assert.ok(rep.identified >= 5);
  assert.equal(rep.existing, 1, 'the case already had the email');
  assert.ok(rep.duplicates >= 0);
  assert.equal(rep.unavailableSources, 1);
  const email = inv.entities['email:jane.doe@example.org'];
  assert.ok(email.sources.includes('case graph'));
  assert.ok(inv.entities['alias:janedoe'] && inv.entities['breach:exampleforum'] && inv.entities['url:https://gravatar.com/janedoe']);
  assert.ok(inv.entities['domain:example.org'], 'rule adds the mail domain');
  const rels = Object.values(inv.relationships);
  const commit = rels.find(r => r.type === 'commit author');
  assert.equal(commit.classification, 'observed');
  assert.equal(commit.provenance[0].provider, 'GitHub');
  assert.equal(commit.provenance[0].runId, 'run-email-1');
  assert.equal(commit.evidence[0].ref, rep.evidenceId);
  assert.equal(rels.find(r => r.type === 'profile').classification, 'provider-reported');
  assert.equal(rels.find(r => r.type === 'registered on').classification, 'candidate', 'candidates are not promoted');
  assert.equal(rels.find(r => r.type === 'exposed in').classification, 'provider-reported');
  assert.ok(rels.find(r => r.type === 'mail domain').provenance[0].method === 'rule:email-domain');
  // Evidence snapshot: sanitized, bounded, unknowns explained.
  const ev = inv.evidence.find(e => e.id === rep.evidenceId);
  const snapJson = JSON.stringify(ev.snapshot);
  assert.doesNotMatch(snapJson, /hunter2|deadbeef|sk-live|abcdef123456/);
  const hibp = ev.snapshot.providers.find(p => p.name === 'Have I Been Pwned');
  assert.equal(hibp.group, 'unavailable'); assert.match(hibp.note, /not a negative result/);
  assert.equal(ev.snapshot.providers.find(p => p.name === 'IntelBase').group, 'not_checked');
  assert.match(ev.summary, /1 unknown \(unavailable\)/);
  assert.match(ev.digest, /^fnv-[0-9a-f]{16}$/);
  // Timeline records lookup, evidence, discoveries.
  const types = new Set(inv.timeline.map(e => e.type));
  for (const t of ['migration', 'lookup', 'evidence', 'entity', 'relationship']) assert.ok(types.has(t), t);
  assert.deepEqual(M.validate(inv), []);
  // Re-import of the same run is idempotent.
  const n = [Object.keys(inv.entities).length, Object.keys(inv.relationships).length, inv.evidence.length];
  const rep2 = I.ingest(inv, emailResult(), { graphLib: LG, now: '2026-03-01T11:00:00Z' });
  assert.equal(rep2.alreadyImported, true);
  assert.deepEqual([Object.keys(inv.entities).length, Object.keys(inv.relationships).length, inv.evidence.length], n);
  assert.equal(inv.lookups.filter(l => l.runId === 'run-email-1').length, 1);
});

test('Deep Dive results merge into the same entities and add corroboration', () => {
  const inv = M.create({ id: 'case-2', title: 'Deep' }, '2026-03-01T00:00:00Z');
  I.ingest(inv, emailResult(), { graphLib: LG, now: '2026-03-01T10:05:00Z' });
  const before = Object.keys(inv.entities).length;
  const rep = I.ingest(inv, deepResult(), { graphLib: LG, now: '2026-03-02T09:05:00Z' });
  assert.ok(rep.existing >= 2, 'alias and email already known');
  assert.ok(Object.keys(inv.entities).length > before);
  assert.ok(inv.entities['email:jane.doe@example.org'].sources.length >= 1);
  const alias = inv.entities['alias:janedoe'];
  assert.equal(alias.firstSeen, '2026-03-01T10:05:00.000Z'); assert.equal(alias.lastSeen, '2026-03-02T09:05:00.000Z');
  const linked = Object.values(inv.relationships).find(r => r.type === 'linked site');
  assert.equal(linked.classification, 'candidate');
  assert.equal(Object.values(inv.relationships).find(r => r.type === 'resolves to').classification, 'observed');
  assert.equal(inv.lookups.length, 2); assert.equal(inv.evidence.length, 2);
});

test('timeline reconstructs chronologically and filters by type and entity', () => {
  const inv = M.create({ id: 'c', title: 't' }, '2026-01-01T00:00:00Z');
  I.ingest(inv, deepResult(), { graphLib: LG, now: '2026-03-02T09:05:00Z' });
  M.addNote(inv, 'Later note', '2026-03-05T00:00:00Z');
  const key = 'alias:janedoe';
  M.annotate(inv, { kind: 'entity', ref: key }, 'Handle used since 2015', '2026-03-03T00:00:00Z');
  M.event(inv, 'export', 'Earlier export', {}, { actor: 'analyst', method: 'json' }, '2026-02-01T00:00:00Z');
  const tl = M.timeline(inv);
  for (let i = 1; i < tl.length; i++) assert.ok(tl[i - 1].at <= tl[i].at, 'sorted');
  assert.equal(tl[0].summary, 'Earlier export');
  assert.deepEqual(M.timeline(inv, { types: ['annotation'] }).map(e => e.refs.entityKey), [key]);
  assert.ok(M.timeline(inv, { entityKey: key }).length >= 2);
  assert.ok(tl.every(e => e.provenance && e.provenance.actor && e.provenance.method));
  assert.throws(() => M.annotate(inv, { kind: 'entity', ref: 'email:nobody@example.org' }, 'x'), /not found/);
});

test('analyst decisions, manual links and safe merges are recorded and reversible', () => {
  const inv = M.create({ id: 'c', title: 't' });
  I.ingest(inv, emailResult(), { graphLib: LG });
  const cand = Object.values(inv.relationships).find(r => r.classification === 'candidate');
  const confirmed = M.setClassification(inv, cand.id, 'confirm', { by: 'analyst', note: 'Checked the account page' });
  assert.equal(confirmed.classification, 'analyst-confirmed');
  assert.throws(() => M.setClassification(inv, cand.id, 'promote'), /confirm or dispute/);
  M.addManualEntity(inv, 'alias', 'jane_doe');
  const manual = M.addManualRelationship(inv, 'alias:jane_doe', 'alias:janedoe', 'possible same person', 'observed', 'Similar handles');
  assert.equal(manual.classification, 'inferred', 'identity links stay below confirmation');
  const a = M.annotate(inv, { kind: 'entity', ref: 'alias:jane_doe' }, 'variant');
  M.mergeEntities(inv, 'alias:janedoe', 'alias:jane_doe', 'Same account');
  assert.equal(inv.entities['alias:jane_doe'], undefined);
  assert.equal(inv.annotations.find(x => x.id === a.id).target.ref, 'alias:janedoe');
  assert.equal(inv.entities['alias:janedoe'].mergedFrom[0].reason, 'Same account');
  assert.deepEqual(M.validate(inv), []);
  assert.ok(M.timeline(inv, { types: ['merge'] }).length === 1);
});

test('investigations persist, reopen after reload, autosave every change and never overwrite unreadable data', () => {
  const storage = memoryStorage();
  const store = S.create({ storage });
  const opened = store.open(caseRecord, []);
  assert.equal(opened.created, true); assert.equal(opened.saved, true);
  const u = store.update('case-1', inv => I.ingest(inv, emailResult(), { graphLib: LG }));
  assert.equal(u.ok, true); assert.ok(u.result.created > 0);
  store.update('case-1', inv => M.addNote(inv, 'Remember to check the archive'));
  // A fresh store over the same storage = reopening the app.
  const reopened = S.create({ storage }).open(caseRecord, []);
  assert.equal(reopened.created, false);
  assert.equal(reopened.investigation.notes.at(-1).text, 'Remember to check the archive');
  assert.equal(reopened.investigation.evidence.length, 1);
  assert.deepEqual(M.validate(reopened.investigation), []);
  // A failing mutation leaves stored data unchanged.
  const snapshot = storage.getItem(S.KEY);
  assert.equal(store.update('case-1', () => { throw new Error('nope'); }).ok, false);
  assert.equal(store.update('case-1', inv => { inv.relationships.bad = { id: 'bad', source: 'x', target: 'y' }; }).ok, false);
  assert.equal(storage.getItem(S.KEY), snapshot);
  // Read-only (another window holds the lock).
  const ro = S.create({ storage, canWrite: () => false });
  assert.equal(ro.update('case-1', inv => M.addNote(inv, 'x')).ok, false);
  assert.equal(storage.getItem(S.KEY), snapshot);
  // Unreadable data is reported, not replaced.
  const bad = memoryStorage({ [S.KEY]: '{not json' });
  const r = S.create({ storage: bad }).open(caseRecord, []);
  assert.equal(r.ok, false); assert.match(r.error, /could not be read/);
  assert.equal(bad.getItem(S.KEY), '{not json');
  // Failed writes roll back.
  const full = memoryStorage(); let n = 0;
  const flaky = { getItem: full.getItem, removeItem: full.removeItem, setItem: (k, v) => { if (n++ > 0) throw new Error('QuotaExceededError'); full.setItem(k, v); } };
  const fs1 = S.create({ storage: flaky }); fs1.open(caseRecord, []);
  const before = full.getItem(S.KEY);
  const res = fs1.update('case-1', inv => M.addNote(inv, 'x'));
  assert.equal(res.ok, false); assert.match(res.error, /full/);
  assert.equal(full.getItem(S.KEY), before);
  // Deleted cases prune their investigations.
  assert.equal(store.prune([]), 1);
  assert.equal(store.get('case-1').investigation, null);
});

test('cross-investigation comparison separates shared evidence from inferred associations', () => {
  const a = M.create({ id: 'A', title: 'Alpha' }); I.ingest(a, emailResult(), { graphLib: LG });
  const b = M.create({ id: 'B', title: 'Beta' }); I.ingest(b, deepResult(), { graphLib: LG });
  M.addManualEntity(b, 'email', 'j.anedoe@gmail.com'); M.addManualEntity(a, 'email', 'janedoe@gmail.com');
  const c = C.compare(a, b);
  const shared = c.shared.entities.map(e => e.key);
  assert.ok(shared.includes('email:jane.doe@example.org') && shared.includes('alias:janedoe'));
  assert.ok(c.shared.entities.every(e => e.basis === 'shared'));
  assert.ok(c.commonInfrastructure.some(x => x.domain === 'example.org'));
  assert.ok(!c.commonInfrastructure.some(x => x.domain === 'gmail.com'));
  assert.ok(c.inferred.some(x => x.type === 'possible same mailbox' && x.basis === 'inferred'));
  assert.ok(!shared.some(k => /gmail/.test(k)));
  assert.equal(c.verdict, 'Shared evidence found');
  assert.ok(c.shared.relationships.length >= 1, 'the same observed link in both');
  const other = M.create({ id: 'Z', title: 'Unrelated' }); M.addManualEntity(other, 'domain', 'unrelated.example');
  assert.equal(C.compare(a, other).verdict, 'No overlap found in recorded data');
  const rel = C.related(a, { A: a, B: b, Z: other });
  assert.deepEqual(rel.map(x => x.id), ['B']);
  const xr = M.crossReferences(a, { A: a, B: b });
  assert.deepEqual(xr['alias:janedoe'].map(x => x.id), ['B']);
});

test('dossiers carry traceable evidence, confidence and limitations in JSON and HTML, with nothing unsafe', () => {
  const inv = M.migrateCase(caseRecord, [], '2026-03-01T00:00:00Z');
  I.ingest(inv, emailResult(), { graphLib: LG, now: '2026-03-01T10:05:00Z' });
  M.annotate(inv, { kind: 'entity', ref: 'alias:janedoe' }, '<img src=x onerror=alert(1)> note');
  M.addNote(inv, 'Analyst <b>note</b> with token=SECRETSECRET99');
  const d = D.build(inv, { now: '2026-03-10T00:00:00Z', appVersion: '0.0.1' });
  assert.equal(d.format, 'lattice.dossier.v1');
  assert.equal(d.metadata.counts.entities, Object.keys(inv.entities).length);
  assert.equal(d.relationships.length, Object.keys(inv.relationships).length);
  for (const r of d.relationships) {
    assert.ok(r.provenance.length >= 1 && r.confidence && Array.isArray(r.confidence.factors));
    assert.ok(R.CLASSIFICATIONS.includes(r.classification));
    for (const e of r.evidence) if (e.ref) assert.ok(d.evidence.some(x => x.id === e.ref), 'evidence reference resolves');
  }
  assert.ok(d.timeline.length === inv.timeline.length);
  assert.ok(d.sources.find(s => s.name === 'Have I Been Pwned').unavailable === 1);
  assert.ok(d.limitations.some(l => /unknown/.test(l)) && d.limitations.some(l => /candidate/.test(l)));
  assert.ok(d.executiveSummary.some(s => /candidate/.test(s)));
  assert.ok(!d.executiveSummary.join(' ').match(/\bis the owner\b|\bconfirmed identity\b/i));
  const json = D.toJSON(d);
  assert.doesNotMatch(json, /SECRETSECRET99|hunter2/);
  assert.deepEqual(JSON.parse(json).metadata.id, 'case-1');
  const html = D.toHTML(d);
  assert.doesNotMatch(html, /<img src=x|<b>note<\/b>|<script/i);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; note/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.match(html, /Known limitations/);
  for (const sec of ['Executive summary', 'Relationship graph', 'Entities', 'Relationships and confidence', 'Evidence', 'Source attribution', 'Timeline', 'Analyst notes and annotations']) assert.ok(html.includes('>' + sec), sec);
});

test('many investigations and large evidence sets stay responsive', () => {
  const t0 = Date.now(); const all = {};
  for (let c = 0; c < 20; c++) {
    const inv = M.create({ id: 'c' + c, title: 'case ' + c });
    for (let r = 0; r < 10; r++) {
      const raw = { id: `run-${c}-${r}`, source: 'text', query: 'pasted', status: 'complete', data: { sources: [], local: { entities: { emails: Array.from({ length: 30 }, (_, i) => `user${(c * 7 + r * 3 + i) % 400}@example${i % 5}.org`), handles: Array.from({ length: 10 }, (_, i) => `handle${(c + i) % 50}`) } } } };
      I.ingest(inv, raw, { graphLib: LG });
    }
    all[inv.id] = inv;
  }
  const ingestMs = Date.now() - t0;
  const t1 = Date.now(); const rel = C.related(all.c0, all); const compareMs = Date.now() - t1;
  const t2 = Date.now(); const d = D.build(all.c0); D.toHTML(d); const dossierMs = Date.now() - t2;
  assert.ok(rel.length > 0);
  assert.ok(ingestMs < 15000, 'ingest ' + ingestMs); assert.ok(compareMs < 10000, 'compare ' + compareMs); assert.ok(dossierMs < 5000, 'dossier ' + dossierMs);
});
