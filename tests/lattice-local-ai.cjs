'use strict';
// Local AI summaries (server/local-ai.cjs, frontend/features/local-ai-grounding.js):
// local-only base URLs, Ollama and OpenAI-compatible request shapes, redaction,
// grounding checks, timeouts, the API token, off by default and never through
// the anonymity proxy. Offline: mock model servers on 127.0.0.1, synthetic data.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http'), net = require('node:net'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const L = require('../server/local-ai.cjs');
const G = require('../frontend/features/local-ai-grounding.js');
const root = path.join(__dirname, '..');

// A mock local model server. reply(req, body) -> { status, json } | 'hang'.
function mockModel(reply) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8'); let body = null; try { body = JSON.parse(text); } catch {}
      seen.push({ method: req.method, url: req.url, headers: req.headers, body, text });
      const out = reply(req, body);
      if (out === 'hang') return;
      res.writeHead(out.status || 200, Object.assign({ 'content-type': 'application/json' }, out.headers || {}));
      res.end(typeof out.raw === 'string' ? out.raw : JSON.stringify(out.json));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, port: srv.address().port, base: 'http://127.0.0.1:' + srv.address().port, close: () => { srv.closeAllConnections?.(); return new Promise((x) => srv.close(x)); } })));
}
const ollamaReply = (content) => (req) => req.url === '/api/tags' ? { json: { models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] } } : { json: { model: 'llama3.2:latest', message: { role: 'assistant', content }, done: true } };
const openaiReply = (content) => (req) => req.url === '/v1/models' ? { json: { object: 'list', data: [{ id: 'local-model' }, { id: 'phi-3' }] } } : { json: { choices: [{ index: 0, message: { role: 'assistant', content } }] } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-local-ai-'));

// Synthetic secrets, built at run time so no literal looks like a real credential.
const FAKE_KEY = ['sk', 'live', 'Q'.repeat(10) + '7'.repeat(14)].join('_');
const FAKE_BCRYPT = '$2b$' + '12$' + 'a'.repeat(53);
const FAKE_PASSWORD = 'hunter' + '2' + 'Zebra!';

function sampleFindings() {
  return [
    { kind: 'observation', source: 'GitHub', subject: 'username: alexr_demo', status: 'ok', detail: 'Profile https://example.com/alexr_demo · created 2019 · password: ' + FAKE_PASSWORD + ' · key ' + FAKE_KEY },
    { kind: 'candidate', source: 'WhatsMyName catalog', subject: 'username: alexr_demo', status: 'candidate', detail: 'forum.example.net · possible account, not confirmed · hash ' + FAKE_BCRYPT },
    { kind: 'unknown', source: 'Have I Been Pwned', subject: 'username: alexr_demo', status: 'not_configured', detail: 'Status not configured. Result unknown, not negative.' },
    { kind: 'breach', source: 'IntelBase', subject: 'email: alex.rivera@example.com', record: { name: 'ExampleBreach', date: '2021-03-01', categories: ['Email addresses', 'Passwords'], password: FAKE_PASSWORD, hash: FAKE_BCRYPT } },
  ];
}

test('base URL: public hosts are refused; loopback and private LAN are accepted', () => {
  for (const bad of ['http://8.8.8.8:11434', 'http://example.com:11434', 'https://api.openai.com/v1', 'http://1.1.1.1', 'http://100.64.0.1:11434', 'http://169.254.169.254', 'http://0.0.0.0:11434', 'http://[2001:db8::1]:11434', 'http://ollama.local:11434', 'http://host.docker.internal:11434', 'http://localhost.example.com', 'http://172.32.0.1', 'http://192.169.0.1', 'http://[::ffff:8.8.8.8]', 'http://user:pw@127.0.0.1:11434', 'ftp://127.0.0.1', 'http://127.0.0.1:11434/?x=1', 'not a url']) {
    for (const provider of ['ollama', 'openai']) assert.throws(() => L.validateBaseUrl(bad, provider), (e) => e.status === 400, bad);
  }
  assert.throws(() => L.validateBaseUrl('http://203.0.113.9:11434'), (e) => e.code === 'LOCAL_AI_PUBLIC_HOST');
  const ok = {
    'http://127.0.0.1:11434': 'http://127.0.0.1:11434',
    'http://localhost:11434/': 'http://localhost:11434',
    'http://[::1]:11434': 'http://[::1]:11434',
    'http://192.168.1.20:11434/api/chat': 'http://192.168.1.20:11434',
    'http://10.0.0.5:11434/api': 'http://10.0.0.5:11434',
    'http://172.16.0.2:11434': 'http://172.16.0.2:11434',
    'http://127.0.0.2:8080': 'http://127.0.0.2:8080',
    'http://[fd12:3456::1]:11434': 'http://[fd12:3456::1]:11434',
    'http://[::ffff:127.0.0.1]:11434': 'http://[::ffff:7f00:1]:11434',
  };
  for (const [input, want] of Object.entries(ok)) assert.equal(L.validateBaseUrl(input, 'ollama'), want, input);
  assert.equal(L.validateBaseUrl('http://127.0.0.1:1234/v1/chat/completions', 'openai'), 'http://127.0.0.1:1234/v1');
  assert.equal(L.validateBaseUrl('http://192.168.0.7:1234/v1/', 'openai'), 'http://192.168.0.7:1234/v1');
  assert.equal(L.validateBaseUrl('', 'openai'), 'http://127.0.0.1:1234/v1', 'LM Studio default');
  assert.equal(L.validateBaseUrl(null, 'ollama'), 'http://127.0.0.1:11434', 'Ollama default');
  for (const h of ['127.0.0.1', 'localhost', '::1', '[::1]', '192.168.4.4']) assert.ok(L.isLocalHost(h), h);
  assert.equal(L.classifyHost('127.0.0.1'), 'loopback'); assert.equal(L.classifyHost('192.168.4.4'), 'private');
});

test('off by default: settings start off, summaries are refused until it is turned on', async () => {
  const dir = tmp();
  try {
    const ai = L.create({ dataDir: dir });
    assert.equal(ai.status().enabled, false);
    assert.equal(ai.status().provider, 'ollama');
    assert.equal(ai.status().baseUrl, 'http://127.0.0.1:11434');
    assert.equal(ai.status().label, G.LABEL);
    assert.deepEqual(L.DEFAULTS, { enabled: false, provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: '' });
    await assert.rejects(ai.summary({ kind: 'result', subject: 'x', findings: sampleFindings() }), (e) => e.status === 409 && e.code === 'LOCAL_AI_OFF');
    ai.update({ enabled: true });
    await assert.rejects(ai.summary({ kind: 'result', subject: 'x', findings: sampleFindings() }), (e) => e.code === 'LOCAL_AI_NO_MODEL');
    assert.throws(() => ai.update({ baseUrl: 'http://93.184.216.34:11434' }), /private network|Public hosts/);
    assert.equal(ai.status().baseUrl, 'http://127.0.0.1:11434', 'a refused URL changes nothing');
    ai.update({ provider: 'openai' });
    assert.equal(ai.status().baseUrl, 'http://127.0.0.1:1234/v1', 'switching provider picks its default URL');
    // Persisted in the data folder.
    assert.equal(L.create({ dataDir: dir }).status().provider, 'openai');
    assert.equal(L.create({ dataDir: dir }).status().enabled, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Ollama: /api/tags lists models and /api/chat gets a non-streaming chat with the grounding prompt', async () => {
  const m = await mockModel(ollamaReply('Summary\nThe GitHub source returned a public profile [F1]. A forum account may match the handle but is not confirmed [F2].'));
  try {
    const ai = L.create({});
    ai.update({ enabled: true, provider: 'ollama', baseUrl: m.base, model: 'llama3.2:latest' });
    const list = await ai.models({});
    assert.deepEqual(list.models, ['llama3.2:latest', 'qwen2.5:7b']);
    assert.equal(list.modelFound, true);
    assert.equal((await ai.models({ model: 'missing:1b' })).modelFound, false);
    const out = await ai.summary({ kind: 'result', subject: 'username: alexr_demo', findings: sampleFindings() });
    const chat = m.seen.find((x) => x.url === '/api/chat');
    assert.equal(chat.method, 'POST');
    assert.equal(chat.body.model, 'llama3.2:latest');
    assert.equal(chat.body.stream, false);
    assert.equal(chat.body.messages[0].role, 'system');
    assert.match(chat.body.messages[0].content, /cite|IDs in square brackets/i);
    assert.match(chat.body.messages[0].content, /Never state as fact that a person owns/);
    assert.match(chat.body.messages[0].content, /unknown[\s\S]*Never describe them as negative/);
    assert.equal(chat.body.messages[1].role, 'user');
    assert.match(chat.body.messages[1].content, /"id":"F1"/);
    assert.equal(chat.headers.host, '127.0.0.1:' + m.port);
    assert.equal(out.label, 'AI-generated from the findings below, may be wrong');
    assert.equal(out.provider, 'ollama');
    assert.deepEqual(out.citedIds.sort(), ['F1', 'F2']);
    assert.equal(out.findings.length, 4);
    assert.equal(out.blocks[0].type, 'heading');
  } finally { await m.close(); }
});

test('OpenAI-compatible (LM Studio): /v1/models and /v1/chat/completions request shape', async () => {
  const m = await mockModel(openaiReply('The profile was returned by GitHub [F1].'));
  try {
    const ai = L.create({});
    ai.update({ enabled: true, provider: 'openai', baseUrl: m.base + '/v1', model: 'local-model' });
    assert.deepEqual((await ai.models({})).models, ['local-model', 'phi-3']);
    const out = await ai.summary({ kind: 'case', subject: 'Case: demo', findings: sampleFindings() });
    const chat = m.seen.find((x) => x.url === '/v1/chat/completions');
    assert.ok(chat, 'posted to /v1/chat/completions');
    assert.equal(chat.body.model, 'local-model');
    assert.equal(chat.body.stream, false);
    assert.equal(typeof chat.body.temperature, 'number');
    assert.ok(Array.isArray(chat.body.messages) && chat.body.messages.length === 2);
    assert.match(chat.body.messages[1].content, /Summarize this case/);
    assert.equal(out.provider, 'openai');
    assert.deepEqual(out.citedIds, ['F1']);
    // Models via unsaved form values: a different provider and URL.
    const o = await mockModel(ollamaReply('x'));
    try { assert.deepEqual((await ai.models({ provider: 'ollama', baseUrl: o.base })).models, ['llama3.2:latest', 'qwen2.5:7b']); } finally { await o.close(); }
  } finally { await m.close(); }
});

test('redaction: credentials, hashes and keys never reach the prompt; breaches are metadata only', async () => {
  const m = await mockModel(ollamaReply('GitHub returned a profile [F1].'));
  try {
    const ai = L.create({});
    ai.update({ enabled: true, baseUrl: m.base, model: 'llama3.2:latest' });
    const out = await ai.summary({ kind: 'result', subject: 'username: alexr_demo', findings: sampleFindings() });
    const prompt = m.seen.find((x) => x.url === '/api/chat').text;
    for (const secret of [FAKE_PASSWORD, FAKE_KEY, FAKE_BCRYPT, 'hunter2']) assert.ok(!prompt.includes(secret), 'prompt leaks ' + secret.slice(0, 6));
    assert.match(prompt, /ExampleBreach/);
    assert.match(prompt, /breach date 2021-03-01/);
    assert.match(prompt, /\[removed\]|\[redacted/);
    const breach = out.findings.find((f) => f.kind === 'breach');
    assert.deepEqual(Object.keys(breach.record).sort(), ['categories', 'date', 'name']);
    assert.ok(!JSON.stringify(out).includes(FAKE_PASSWORD));
    // The browser-side builder applies the same rules before anything is sent.
    const built = G.fromRun({ source: 'email', query: 'alex.rivera@example.com', data: { sources: [
      { name: 'IntelBase', status: 'ok', data: { records: [{ breachName: 'ExampleBreach', breachDate: '2021-03-01', exposedDataCategories: ['Passwords'], password: FAKE_PASSWORD, hash: FAKE_BCRYPT }] } },
      { name: 'Provider X', status: 'ok', data: { api_key: FAKE_KEY, session: 'abc', note: 'token=' + FAKE_KEY, country: 'US', lat: 38.1, lon: -90.4 } },
      { name: 'Have I Been Pwned', status: 'not_configured', message: 'Add a key in Settings.' },
      { name: 'Hunter', status: 'rate_limited' },
      { name: 'EmailRep', status: 'not_found' },
    ] } });
    const text = JSON.stringify(built);
    for (const secret of [FAKE_PASSWORD, FAKE_KEY, FAKE_BCRYPT, '38.1', '-90.4']) assert.ok(!text.includes(secret), 'builder leaks ' + secret.slice(0, 6));
    assert.deepEqual(built.findings.map((f) => f.kind), ['breach', 'observation', 'unknown', 'unknown', 'no_result']);
    assert.match(built.findings[2].detail, /unknown, not negative/);
  } finally { await m.close(); }
});

test('identity assertions are stripped and listed; hedged or negated sentences stay', () => {
  for (const s of ['The account alexr_demo belongs to Alex Rivera.', 'Both profiles are the same person.', 'Alex Rivera owns the GitHub account.', 'The email is owned by Alex Rivera.', 'Her real name is Alex Rivera.', 'The subject is Alex Rivera.', 'The owner has been confirmed as Alex Rivera.', 'This identifies the person behind the handle.'])
    assert.equal(G.assertsIdentity(s), true, s);
  for (const s of ['The forum account may belong to the same person.', 'This does not confirm who owns the account.', 'The match is a candidate, not confirmed ownership.', 'GitHub returned a public profile.', 'It is unclear whether both accounts are the same person.', 'No evidence shows the handle belongs to anyone in particular.'])
    assert.equal(G.assertsIdentity(s), false, s);
  const findings = G.redactFindings(sampleFindings());
  const r = G.postProcess('Summary\nThe GitHub account belongs to Alex Rivera [F1]. The forum account may match [F2].', findings);
  assert.equal(r.removed.length, 1);
  assert.match(r.removed[0].reason, /identity or ownership/);
  assert.ok(!r.text.includes('belongs to'));
  assert.match(r.text, /may match\. \[F2\]/);
});

test('citations: valid IDs kept, unknown IDs removed and reported, uncited sentences flagged', () => {
  const findings = G.redactFindings(sampleFindings());
  const r = G.postProcess('## Summary\n- GitHub returned a profile [F1]. A forum hit may match [F2, F99].\nThe breach list names ExampleBreach. [F4]\nThis needs more checking.\n**Unknowns**\nHave I Been Pwned was not configured, so breaches there are unknown [F3].', findings);
  assert.deepEqual(r.invalidCites, ['F99']);
  assert.deepEqual(r.citedIds.sort(), ['F1', 'F2', 'F3', 'F4']);
  const sentences = r.blocks.filter((b) => b.type === 'para').flatMap((b) => b.sentences);
  assert.deepEqual(sentences.find((s) => /forum/.test(s.text)).cites, ['F2']);
  assert.deepEqual(sentences.find((s) => /ExampleBreach/.test(s.text)).cites, ['F4'], 'a trailing citation token attaches to its sentence');
  assert.equal(sentences.find((s) => /more checking/.test(s.text)).uncited, true);
  assert.deepEqual(r.blocks.filter((b) => b.type === 'heading').map((b) => b.text), ['Summary', 'Unknowns']);
  assert.ok(!r.text.includes('F99'));
});

test('unknown is never negative: a sentence calling an unavailable source negative is removed', () => {
  const findings = G.redactFindings(sampleFindings());
  const r = G.postProcess('Have I Been Pwned found no breaches for this handle [F3]. Have I Been Pwned was not configured, so that check is unknown [F3].', findings);
  assert.equal(r.removed.length, 1);
  assert.match(r.removed[0].reason, /unknown is never negative/);
  assert.match(r.text, /unknown\. \[F3\]/);
  // Watch and case builders keep unknown counts as unknown.
  const w = G.fromWatchChange({ module: 'email', query: 'alex.rivera@example.com' }, { added: [{ key: 'a', kind: 'account', value: 'forum.example.net', cls: 'candidate', sources: ['WMN'] }], removed: [], unknownNow: 2, cameBack: 0 });
  assert.deepEqual(w.findings.map((f) => f.kind), ['added', 'unknown']);
  assert.match(w.findings[0].detail, /Candidate, not confirmed/);
  const c = G.fromCase({ title: 'Demo' }, [{ id: 'r1', module: 'email', query: 'alex.rivera@example.com', findingDetailsSaved: true, findings: { candidates: [{ title: 'Possible profile', source: 'WMN', observation: 'forum.example.net' }] }, sourceStatus: [{ name: 'Hunter', group: 'unavailable' }, { name: 'EmailRep', group: 'data' }], breaches: [{ name: 'ExampleBreach', date: '2021', categories: ['Emails'], password: FAKE_PASSWORD }] }]);
  assert.deepEqual(c.findings.map((f) => f.kind), ['candidate', 'breach', 'unknown']);
  assert.ok(!JSON.stringify(c).includes(FAKE_PASSWORD));
});

test('timeout, abort, size cap and redirects are bounded', async () => {
  const hang = await mockModel(() => 'hang');
  try {
    const ai = L.create({}); ai.update({ enabled: true, baseUrl: hang.base, model: 'llama3.2:latest' });
    const t0 = Date.now();
    await assert.rejects(ai.summary({ kind: 'result', subject: 'x', findings: sampleFindings() }, { timeoutMs: 300 }), (e) => e.status === 504 && e.code === 'LOCAL_AI_TIMEOUT');
    assert.ok(Date.now() - t0 < 3000, 'gave up near the timeout');
    const ac = new AbortController(); setTimeout(() => ac.abort(), 100);
    await assert.rejects(ai.summary({ kind: 'result', subject: 'x', findings: sampleFindings() }, { signal: ac.signal, timeoutMs: 10000 }), (e) => e.code === 'ABORT_ERR');
  } finally { await hang.close(); }
  const big = await mockModel(() => ({ raw: JSON.stringify({ message: { content: 'x'.repeat(4096) } }) }));
  try { await assert.rejects(L.localRequest(big.base, '/api/chat', { method: 'POST', body: {}, maxBytes: 1024 }), (e) => e.code === 'LOCAL_AI_TOO_LARGE'); } finally { await big.close(); }
  const redir = await mockModel(() => ({ status: 302, headers: { location: 'http://203.0.113.5/' }, json: {} }));
  try { await assert.rejects(L.localRequest(redir.base, '/api/tags', {}), /redirect/); assert.equal(redir.seen.length, 1); } finally { await redir.close(); }
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const closed = s.address().port; await new Promise((r) => s.close(r));
  await assert.rejects(L.localRequest('http://127.0.0.1:' + closed, '/api/tags', {}), (e) => e.code === 'LOCAL_AI_UNREACHABLE');
});

// The real local server: token and same-origin, off by default, anonymity never used.
async function startServer(dataDir) {
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  const child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dataDir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
  const page = await (await fetch(base + '/')).text();
  const token = page.match(/name="lattice-api-token" content="([^"]+)"/)[1];
  return { child, base, token, origin: base, stop: () => { child.kill(); return new Promise((r) => child.once('exit', r)); } };
}

test('server routes need the API token and same origin; off by default; never routed through the anonymity proxy', async () => {
  const dir = tmp();
  // Anonymity on with the kill switch, pointed at a closed port: anything routed
  // through it would be blocked.
  const s0 = net.createServer(); await new Promise((r) => s0.listen(0, '127.0.0.1', r)); const dead = s0.address().port; await new Promise((r) => s0.close(r));
  fs.writeFileSync(path.join(dir, 'anonymity.json'), JSON.stringify({ enabled: true, mode: 'socks5', host: '127.0.0.1', port: dead, killSwitch: true, isolate: true }));
  const m = await mockModel(ollamaReply('GitHub returned a profile [F1]. The GitHub account belongs to Alex Rivera [F1].'));
  const srv = await startServer(dir);
  try {
    const j = { 'Content-Type': 'application/json' }, good = { ...j, Origin: srv.origin, 'X-Lattice-Token': srv.token };
    assert.equal((await fetch(srv.base + '/local-ai')).status, 401, 'GET needs the token');
    const st = await (await fetch(srv.base + '/local-ai', { headers: { 'X-Lattice-Token': srv.token } })).json();
    assert.equal(st.enabled, false, 'off by default');
    for (const route of ['/local-ai', '/local-ai/models', '/local-ai/summary']) {
      assert.equal((await fetch(srv.base + route, { method: 'POST', headers: { ...j, Origin: srv.origin }, body: '{}' })).status, 401, route + ' without token');
      assert.equal((await fetch(srv.base + route, { method: 'POST', headers: { ...j, 'X-Lattice-Token': srv.token }, body: '{}' })).status, 403, route + ' without origin');
      assert.equal((await fetch(srv.base + route, { method: 'POST', headers: { ...j, Origin: 'http://evil.test', 'X-Lattice-Token': srv.token }, body: '{}' })).status, 403, route + ' cross origin');
    }
    const off = await fetch(srv.base + '/local-ai/summary', { method: 'POST', headers: good, body: JSON.stringify({ kind: 'result', subject: 'x', findings: sampleFindings() }) });
    assert.equal(off.status, 409); assert.equal((await off.json()).code, 'LOCAL_AI_OFF');
    assert.equal(m.seen.length, 0, 'nothing reached the model while off');
    const pub = await fetch(srv.base + '/local-ai', { method: 'POST', headers: good, body: JSON.stringify({ baseUrl: 'http://198.51.100.7:11434' }) });
    assert.equal(pub.status, 400); assert.equal((await pub.json()).code, 'LOCAL_AI_PUBLIC_HOST');
    const pubModels = await fetch(srv.base + '/local-ai/models', { method: 'POST', headers: good, body: JSON.stringify({ provider: 'ollama', baseUrl: 'http://example.com:11434' }) });
    assert.equal(pubModels.status, 400, 'public host refused for model listing too, anonymity on');
    for (const local of ['http://localhost:11434', 'http://[::1]:11434', 'http://192.168.1.20:11434', 'http://127.0.0.1:11434']) {
      const r = await fetch(srv.base + '/local-ai', { method: 'POST', headers: good, body: JSON.stringify({ baseUrl: local }) });
      assert.equal(r.status, 200, local);
    }
    const set = await (await fetch(srv.base + '/local-ai', { method: 'POST', headers: good, body: JSON.stringify({ enabled: true, provider: 'ollama', baseUrl: m.base, model: 'llama3.2:latest' }) })).json();
    assert.equal(set.enabled, true);
    const models = await (await fetch(srv.base + '/local-ai/models', { method: 'POST', headers: good, body: JSON.stringify({}) })).json();
    assert.deepEqual(models.models, ['llama3.2:latest', 'qwen2.5:7b']);
    const res = await fetch(srv.base + '/local-ai/summary', { method: 'POST', headers: good, body: JSON.stringify({ kind: 'result', subject: 'username: alexr_demo', findings: sampleFindings() }) });
    assert.equal(res.status, 200, 'local AI works while anonymity blocks everything else');
    const out = await res.json();
    assert.equal(out.label, G.LABEL);
    assert.equal(out.removed.length, 1, 'identity assertion stripped on the server');
    assert.ok(m.seen.some((x) => x.url === '/api/chat'), 'reached the local model directly');
    const anon = await (await fetch(srv.base + '/anonymity', { headers: { 'X-Lattice-Token': srv.token } })).json();
    assert.equal(anon.enabled, true);
    assert.deepEqual([anon.stats.proxied, anon.stats.blocked, anon.stats.direct], [0, 0, 0], 'the anonymity route was never used');
    // Body cap on the summary route.
    const huge = await fetch(srv.base + '/local-ai/summary', { method: 'POST', headers: good, body: JSON.stringify({ kind: 'result', findings: [{ kind: 'note', detail: 'x'.repeat(600 * 1024) }] }) });
    assert.equal(huge.status, 413);
  } finally { await srv.stop(); await m.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('source: local AI uses node:http directly, never request.cjs or the anonymity module', () => {
  const src = fs.readFileSync(path.join(root, 'server/local-ai.cjs'), 'utf8');
  assert.doesNotMatch(src, /require\(['"]\.\/request\.cjs['"]\)/);
  assert.doesNotMatch(src, /require\(['"]\.\/anonymity\.cjs['"]\)/);
  assert.match(src, /agent: false/);
  assert.match(src, /require\('\.\/breach-redaction\.cjs'\)/);
  const proxy = fs.readFileSync(path.join(root, 'local-proxy.cjs'), 'utf8');
  for (const route of ['/local-ai', '/local-ai/models', '/local-ai/summary']) assert.match(proxy, new RegExp("pathname==='" + route.replace(/\//g, '\\/') + "'\\) \\{ (?:assertSameOrigin\\(req\\); )?security\\.assertToken"), route);
  const assets = require('../server/frontend-assets.cjs'), html = fs.readFileSync(path.join(root, 'lattice.html'), 'utf8');
  for (const f of ['frontend/features/local-ai-grounding.js', 'frontend/features/local-ai.js', 'frontend/styles/local-ai.css']) { assert.equal(assets['/' + f], f); assert.ok(html.includes('"' + f + '"'), f); }
  assert.match(html, /id="settings-tab-local-ai"/);
  const ui = fs.readFileSync(path.join(root, 'frontend/features/local-ai.js'), 'utf8') + fs.readFileSync(path.join(root, 'frontend/styles/local-ai.css'), 'utf8');
  assert.doesNotMatch(ui, /@keyframes\s+spin|animation:[^;]*spin|["' ]spinner["' ]|rotate\(/i, 'pulsing dots, not a spinner');
  assert.match(ui, /pulse-indicator/);
});
