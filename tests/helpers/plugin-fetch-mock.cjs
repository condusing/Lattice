'use strict';
// Test preload for tests/lattice-plugins-ui.cjs: answers plugin requests to
// internetdb.shodan.io with a fixture instead of the network, and records each
// one in $LATTICE_DATA_DIR/plugin-fetch-mock.jsonl. Plugins call request.cjs
// through its module export at request time, so replacing that export here
// covers them; nothing else in the server is changed. Never loaded by the app.
const fs = require('node:fs'), path = require('node:path');
const R = require('../../server/request.cjs');
const real = R.request;
const log = path.join(process.env.LATTICE_DATA_DIR || '.', 'plugin-fetch-mock.jsonl');
R.request = async function mockedRequest(url, opts = {}) {
  const u = new URL(String(url));
  if (u.hostname === 'internetdb.shodan.io') {
    fs.appendFileSync(log, JSON.stringify({ url: u.href, method: opts.method || 'GET', allowHost: typeof opts.allowHost === 'function' ? opts.allowHost(u.hostname) : null, maxResponseBytes: opts.maxResponseBytes }) + '\n');
    const ip = decodeURIComponent(u.pathname.slice(1));
    return { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ ip, ports: [53, 443], hostnames: ['fixture-resolver.example.net'], tags: ['fixture'], cpes: [], vulns: [] })), finalUrl: u.href };
  }
  return real(url, opts);
};
