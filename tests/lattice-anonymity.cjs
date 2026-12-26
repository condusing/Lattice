'use strict';
// Operator anonymity (server/anonymity.cjs): Tor / SOCKS5 / HTTP proxy routing,
// DNS through the proxy, fixed headers, the kill switch and the exit check.
// Offline: mock proxies on 127.0.0.1, no real network.
const test = require('node:test'), assert = require('node:assert/strict');
const net = require('node:net'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const A = require('../server/anonymity.cjs');
const root = path.join(__dirname, '..');

// A mock SOCKS5 server: records each CONNECT and echoes bytes after it.
function socksServer({ requireAuth = null, reply = 0 } = {}) {
  const seen = [];
  const srv = net.createServer((s) => {
    let buf = Buffer.alloc(0), stage = 'greet', rec = {};
    s.on('error', () => {});
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (stage === 'greet') {
          if (buf.length < 2 || buf.length < 2 + buf[1]) return;
          const methods = [...buf.subarray(2, 2 + buf[1])]; buf = buf.subarray(2 + buf[1]);
          // Like Tor: any username/password is accepted when offered (it only picks the circuit).
          if (requireAuth || methods.includes(2)) { if (!methods.includes(2)) { s.end(Buffer.from([5, 0xff])); return; } s.write(Buffer.from([5, 2])); stage = 'auth'; }
          else { s.write(Buffer.from([5, 0])); stage = 'req'; }
          rec.methods = methods;
        } else if (stage === 'auth') {
          if (buf.length < 2) return; const ul = buf[1]; if (buf.length < 3 + ul) return; const pl = buf[2 + ul]; if (buf.length < 3 + ul + pl) return;
          rec.username = buf.subarray(2, 2 + ul).toString(); rec.password = buf.subarray(3 + ul, 3 + ul + pl).toString(); buf = buf.subarray(3 + ul + pl);
          const ok = !requireAuth || (rec.username === requireAuth.username && rec.password === requireAuth.password);
          s.write(Buffer.from([1, ok ? 0 : 1])); if (!ok) { s.end(); return; } stage = 'req';
        } else if (stage === 'req') {
          if (buf.length < 5) return; const at = buf[3];
          const len = at === 1 ? 4 : at === 4 ? 16 : 1 + buf[4]; if (buf.length < 4 + len + 2) return;
          rec.atyp = at; rec.host = at === 3 ? buf.subarray(5, 5 + buf[4]).toString() : [...buf.subarray(4, 4 + len)].join('.');
          rec.port = buf.readUInt16BE(4 + len); buf = buf.subarray(4 + len + 2); seen.push({ ...rec });
          s.write(Buffer.from([5, reply, 0, 1, 0, 0, 0, 0, 0, 0])); if (reply) { s.end(); return; }
          stage = 'echo';
        } else { if (buf.length) { s.write(buf); buf = Buffer.alloc(0); } return; }
      }
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, port: srv.address().port })));
}
function httpProxy({ requireAuth = null } = {}) {
  const seen = [];
  const srv = net.createServer((s) => {
    let buf = '';
    s.on('error', () => {});
    s.on('data', function onData(d) {
      buf += d.toString('latin1'); const i = buf.indexOf('\r\n\r\n'); if (i < 0) return;
      s.off('data', onData);
      const head = buf.slice(0, i); seen.push(head);
      const want = requireAuth ? 'Proxy-Authorization: Basic ' + Buffer.from(requireAuth).toString('base64') : null;
      if (want && !head.includes(want)) { s.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n'); return; }
      s.write('HTTP/1.1 200 Connection established\r\n\r\n'); s.on('data', (x) => s.write(x));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, port: srv.address().port })));
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-anon-'));
const echo = (socket, text) => new Promise((resolve, reject) => { socket.once('data', (d) => { resolve(d.toString()); socket.destroy(); }); socket.once('error', reject); socket.write(text); });
async function closedPort() { const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise((r) => s.close(r)); return p; }

test('defaults: off, Tor on 127.0.0.1:9050, kill switch and separate circuits on; settings validated; password never written to disk', () => {
  const dir = tmp(), a = A.create({ dataDir: dir });
  assert.deepEqual(A.DEFAULTS, { enabled: false, mode: 'tor', host: '127.0.0.1', port: 9050, killSwitch: true, isolate: true });
  assert.equal(a.enabled(), false);
  assert.throws(() => a.update({ mode: 'vpn' }), /proxy type/);
  assert.throws(() => a.update({ port: 70000 }), /port/);
  assert.throws(() => a.update({ host: 'bad host' }), /host/);
  assert.throws(() => a.update({ host: '' }), /host/);
  const st = a.update({ enabled: true, mode: 'socks5', host: 'proxy.example', port: 1080, username: 'u', password: 's3cret-pass' });
  assert.equal(st.enabled, true); assert.equal(st.auth, true); assert.equal(st.userAgent, A.GENERIC_USER_AGENT);
  const file = path.join(dir, 'anonymity.json'), saved = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(saved, /s3cret-pass|"username"|"password"/, 'proxy credentials stay in memory');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0, 'config readable by the owner only');
  const again = A.create({ dataDir: dir });
  assert.equal(again.status().mode, 'socks5'); assert.equal(again.status().auth, false, 'a restart forgets the proxy password');
});

test('Tor: SOCKS5 connect by host name (DNS at the proxy), per-provider circuits via SOCKS usernames, bytes flow', async () => {
  const m = await socksServer();
  try {
    const a = A.create({}); a.update({ enabled: true, mode: 'tor', host: '127.0.0.1', port: m.port });
    assert.equal(await echo((await a.open('api.provider-one.example', 443)).socket, 'ping'), 'ping');
    await echo((await a.open('www.provider-one.example', 443)).socket, 'x');
    await echo((await a.open('api.provider-two.example', 443)).socket, 'x');
    assert.deepEqual(m.seen.map((x) => [x.atyp, x.host, x.port]), [[3, 'api.provider-one.example', 443], [3, 'www.provider-one.example', 443], [3, 'api.provider-two.example', 443]], 'ATYP 3: the name goes to Tor, nothing is resolved here');
    assert.equal(m.seen[0].username, m.seen[1].username, 'same site, same circuit');
    assert.notEqual(m.seen[0].username, m.seen[2].username, 'different providers, different circuits');
    assert.match(m.seen[0].username, /^lattice-[0-9a-f]{16}$/); assert.doesNotMatch(m.seen[0].username, /provider/, 'the site name is not sent as the username');
    a.update({ isolate: false });
    await echo((await a.open('api.provider-three.example', 443)).socket, 'x');
    assert.equal(m.seen[3].methods.includes(2), false, 'isolation off: no SOCKS username');
    assert.equal(a.status().stats.proxied, 4);
  } finally { m.srv.close(); }
});

test('SOCKS5 and HTTP proxies with sign-in; wrong credentials and refused tunnels are errors', async () => {
  const s = await socksServer({ requireAuth: { username: 'me', password: 'pw' } });
  const h = await httpProxy({ requireAuth: 'me:pw' });
  try {
    const a = A.create({});
    a.update({ enabled: true, mode: 'socks5', host: '127.0.0.1', port: s.port, username: 'me', password: 'pw' });
    assert.equal(await echo((await a.open('site.example', 443)).socket, 'ok'), 'ok');
    assert.deepEqual([s.seen[0].username, s.seen[0].password, s.seen[0].host], ['me', 'pw', 'site.example']);
    a.update({ username: 'me', password: 'wrong' });
    await assert.rejects(a.open('site.example', 443), (e) => e.code === 'ANONYMITY_BLOCKED' && /refused the username or password/.test(e.message));
    a.update({ mode: 'http', port: h.port, username: 'me', password: 'pw' });
    assert.equal(await echo((await a.open('site.example', 443)).socket, 'hello'), 'hello');
    assert.match(h.seen[0], /^CONNECT site\.example:443 HTTP\/1\.1\r\nHost: site\.example:443\r\n/);
    a.update({ username: '', password: '' });
    await assert.rejects(a.open('site.example', 443), /username and password/);
  } finally { s.srv.close(); h.srv.close(); }
});

test('kill switch: proxy down blocks the request with no DNS lookup and no direct connection; off falls back direct; a Tor-side failure never falls back', async () => {
  const dns = require('node:dns').promises, origLookup = dns.lookup, lookups = [];
  dns.lookup = async (h) => { lookups.push(h); throw Object.assign(new Error('stub dns'), { code: 'ENOTFOUND' }); };
  const req = require('../server/request.cjs');
  const a = A.create({}); A.setShared(a);
  try {
    a.update({ enabled: true, mode: 'tor', host: '127.0.0.1', port: await closedPort(), killSwitch: true });
    await assert.rejects(req.request('https://api.github.com/users/zz-synth-a', { timeoutMs: 3000 }), (e) => e.code === 'ANONYMITY_BLOCKED' && /kill switch/.test(e.message));
    assert.deepEqual(lookups, [], 'blocked before any DNS lookup');
    assert.equal(a.status().stats.blocked, 1);
    assert.match(a.status().lastError, /ECONNREFUSED|connect/i);
    a.update({ killSwitch: false });
    await assert.rejects(req.request('https://api.github.com/users/zz-synth-a', { timeoutMs: 3000 }), /stub dns|unresolved|denied/i);
    assert.deepEqual(lookups, ['api.github.com'], 'kill switch off: falls back to a direct (labelled) request');
    assert.equal(a.status().stats.direct, 1);
    const bad = await socksServer({ reply: 4 });
    try {
      a.update({ port: bad.port, killSwitch: false });
      await assert.rejects(a.open('unreachable.example', 443), (e) => e.code === 'ANONYMITY_BLOCKED' && /could not reach this site/.test(e.message));
    } finally { bad.srv.close(); }
    a.update({ enabled: false });
    assert.deepEqual(await a.open('x.example', 443), { direct: true }, 'off: direct, as before');
  } finally { dns.lookup = origLookup; A.setShared(null); }
});

test('live-route regression: the HTTPS request itself rides the proxy tunnel (not just a probe), with Host and no port, and the exit check too', async () => {
  // 1.0.0 opened the tunnel but https.request ignored createConnection (agent:false), so lookups went out directly.
  // Here the proxy side answers as the upstream; TLS is stubbed to plaintext so no certificate is needed.
  const heads = [];
  const srv = net.createServer((s) => {
    let buf = Buffer.alloc(0), stage = 'greet';
    s.on('error', () => {});
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (stage === 'greet') { if (buf.length < 2 + buf[1]) return; buf = buf.subarray(2 + buf[1]); s.write(Buffer.from([5, 0])); stage = 'req'; }
      if (stage === 'req') { if (buf.length < 5) return; const len = 1 + buf[4]; if (buf.length < 4 + len + 2) return; buf = buf.subarray(4 + len + 2); s.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])); stage = 'http'; }
      if (stage === 'http') {
        const t = buf.toString('latin1'), i = t.indexOf('\r\n\r\n'); if (i < 0) return;
        heads.push(t.slice(0, i)); stage = 'done';
        const body = JSON.stringify({ IsTor: true, IP: '203.0.113.9', login: 'zz' });
        s.end('HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: ' + Buffer.byteLength(body) + '\r\nconnection: close\r\n\r\n' + body);
      }
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const tls = require('node:tls'), origTls = tls.connect;
  tls.connect = (o) => o.socket;
  const dns = require('node:dns').promises, origLookup = dns.lookup, lookups = [];
  dns.lookup = async (h) => { lookups.push(h); throw Object.assign(new Error('stub dns'), { code: 'ENOTFOUND' }); };
  const req = require('../server/request.cjs');
  const a = A.create({}); A.setShared(a);
  try {
    a.update({ enabled: true, mode: 'tor', host: '127.0.0.1', port: srv.address().port, killSwitch: true });
    const r = await req.json('https://api.github.com/users/zz-synth-b', { timeoutMs: 5000 });
    assert.equal(r.status, 200, 'answered by the far end of the tunnel');
    assert.equal(r.data.login, 'zz');
    assert.match(heads[0], /^GET \/users\/zz-synth-b HTTP\/1\.1/);
    assert.match(heads[0], /\r\nHost: api\.github\.com\r\n|\r\nHost: api\.github\.com$/i, 'Host carries no :80 port');
    assert.doesNotMatch(heads[0], /Host: [^\r\n]*:\d+/i);
    const exit = await a.checkExit({ timeoutMs: 5000 });
    assert.equal(exit.isTor, true); assert.equal(exit.ip, '203.0.113.9'); assert.equal(exit.via, 'Tor');
    assert.match(heads[1], /^GET \/api\/ip HTTP\/1\.1/); assert.doesNotMatch(heads[1], /Host: [^\r\n]*:\d+/i);
    assert.deepEqual(lookups, [], 'no local DNS while on');
    for (const f of ['request.cjs', 'anonymity.cjs']) assert.doesNotMatch(fs.readFileSync(path.join(root, 'server', f), 'utf8'), /agent:\s*false,\s*createConnection/, f + ': agent:false makes Node ignore createConnection');
  } finally { tls.connect = origTls; dns.lookup = origLookup; A.setShared(null); srv.close(); }
});

test('headers: one fixed User-Agent while on (caller values ignored); cookies, Referer and other headers never forwarded', () => {
  const req = require('../server/request.cjs');
  const a = A.create({}); A.setShared(a);
  try {
    const input = { 'User-Agent': 'MyTool/1.0 (contact me@example.org)', Cookie: 'sid=1', Referer: 'https://case.example/', 'Accept-Language': 'en-US', 'X-Forwarded-For': '1.2.3.4', accept: 'application/json' };
    const off = req.headersFor(input, 'api.github.com');
    assert.equal(off['user-agent'], 'MyTool/1.0 (contact me@example.org)', 'off: unchanged behaviour');
    a.update({ enabled: true });
    const on = req.headersFor(input, 'api.github.com');
    assert.equal(on['user-agent'], A.GENERIC_USER_AGENT);
    for (const h of ['cookie', 'referer', 'accept-language', 'x-forwarded-for']) assert.equal(on[h], undefined, h);
  } finally { A.setShared(null); }
});

test('Tor detection (SOCKS greeting only) and the exit check along the lookup route', async () => {
  const m = await socksServer();
  try {
    const a = A.create({});
    const d = await a.detectTor({ ports: [m.port, await closedPort()] });
    assert.equal(d.port, m.port); assert.deepEqual(d.ports.map((x) => x.open), [true, false]);
    assert.equal(m.seen.length, 0, 'detection sends a greeting, never a CONNECT');
    const calls = [];
    const stub = (opts, cb) => { calls.push(opts); const { EventEmitter } = require('node:events'); const reqE = new EventEmitter(); reqE.end = () => { const res = new EventEmitter(); res.statusCode = 200; cb(res); res.emit('data', Buffer.from(JSON.stringify({ IsTor: true, IP: '198.51.100.7' }))); res.emit('end'); }; reqE.destroy = () => {}; return reqE; };
    const off = await a.checkExit({ httpsRequest: stub });
    assert.deepEqual([off.via, off.ip, off.isTor], ['direct', '198.51.100.7', true]);
    assert.equal(calls[0].createConnection, undefined);
    a.update({ enabled: true, mode: 'tor', port: m.port });
    const on = await a.checkExit({ httpsRequest: stub });
    assert.equal(on.via, 'Tor'); assert.equal(typeof calls[1].createConnection, 'function', 'the check goes through the tunnel');
    assert.equal(m.seen[0].host, 'check.torproject.org'); assert.equal(m.seen[0].atyp, 3);
    assert.equal(calls[1].headers['user-agent'], A.GENERIC_USER_AGENT);
  } finally { m.srv.close(); }
});

test('Holehe never runs while anonymity is on (its own connections cannot be routed): unknown, not negative', async () => {
  const a = A.create({}); A.setShared(a);
  try {
    a.update({ enabled: true });
    const { holeheCheck, holeheStatus } = require('../server/holehe.cjs');
    await assert.rejects(holeheCheck('someone@example.org'), (e) => e.code === 'ANONYMITY_BLOCKED' && /Unknown, not negative/.test(e.message));
    assert.equal(holeheStatus().blockedByAnonymity, true);
  } finally { A.setShared(null); }
});

test('server: anonymity routes need the local token; remote images are off in the page CSP while anonymity is on', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'anonymity.json'), JSON.stringify({ enabled: true, mode: 'tor', host: '127.0.0.1', port: await closedPort(), killSwitch: true, isolate: true }));
  const port = await closedPort();
  const child = spawn(process.execPath, ['local-proxy.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), LATTICE_DATA_DIR: dir, LATTICE_CREDENTIAL_BACKEND: 'file' }, stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port;
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
    const page = await fetch(base + '/lattice.html'), csp = page.headers.get('content-security-policy'), html = await page.text();
    assert.match(csp, /img-src 'self' data: blob:;/); assert.doesNotMatch(csp, /https:/);
    assert.equal((await fetch(base + '/anonymity')).status, 401);
    const token = /name="lattice-api-token" content="([^"]+)"/.exec(html)[1];
    const st = await (await fetch(base + '/anonymity', { headers: { 'x-lattice-token': token } })).json();
    assert.equal(st.enabled, true); assert.equal(st.killSwitch, true);
    const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'x-lattice-token': token, 'content-type': 'application/json', origin: base }, body: JSON.stringify(body || {}) });
    assert.equal((await post('/anonymity', { port: 0 })).status, 400);
    const ex = await post('/anonymity/exit-check');
    assert.equal(ex.status, 503); assert.equal((await ex.json()).code, 'ANONYMITY_BLOCKED', 'kill switch blocks the exit check too');
    const off = await (await post('/anonymity', { enabled: false })).json();
    assert.equal(off.enabled, false);
    assert.match((await fetch(base + '/lattice.html')).headers.get('content-security-policy'), /img-src 'self' data: blob: https:;/);
  } finally { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});
