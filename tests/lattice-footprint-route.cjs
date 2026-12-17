'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

let app;
let port;

test.before(async () => {
  const providers = require('../server/providers.cjs');
  providers.platformFootprint = async () => {
    const error = new Error('Digital Footprint forbidden');
    error.status = 403;
    error.providerCode = 'forbidden';
    error.provider = 'Digital Footprint';
    error.upstreamStatus = 403;
    throw error;
  };
  port = await freePort();
  process.env.PORT = String(port);
  ({ server: app } = require('../local-proxy.cjs'));
  await new Promise((resolve) => app.listen(port, '127.0.0.1', resolve));
});

test.after(async () => {
  if (app) await new Promise((resolve) => app.close(resolve));
});

test('platform-footprint route preserves safe provider status and code', async () => {
  const origin = `http://127.0.0.1:${port}`;
  const response = await fetch(`http://127.0.0.1:${port}/platform-footprint`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({
      kind: 'email',
      query: 'person@example.com',
      key: 'dfp_never_returned',
    }),
  });
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.deepEqual(body, {
    error: 'Digital Footprint forbidden',
    code: 'forbidden',
    provider: 'Digital Footprint',
    upstreamStatus: 403,
  });
  assert.doesNotMatch(JSON.stringify(body), /dfp_never_returned/);
  const missingOrigin = await fetch(`${origin}/platform-footprint`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'email', query: 'person@example.com' }),
  });
  assert.equal(missingOrigin.status, 403);
  const crossSite = await fetch(`${origin}/platform-footprint`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({ kind: 'email', query: 'person@example.com' }),
  });
  assert.equal(crossSite.status, 403);
});