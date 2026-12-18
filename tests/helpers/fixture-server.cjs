'use strict';
// Test/diagnostic server only: serve explicit public assets, never project files.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const assets = require('../../server/frontend-assets.cjs');
const files = { '/': 'lattice.html', '/lattice.html': 'lattice.html', ...assets };
const storage = new Map();
module.exports = function fixtureServer(req, res) {
  const requestUrl = new URL(req.url, 'http://localhost');
  const pathname = requestUrl.pathname;
  // Old bookmarks: /index.html redirects to the renamed app page, like the real proxy.
  if (pathname === '/index.html') {
    res.writeHead(301, { Location: '/lattice.html' + requestUrl.search, 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (pathname === '/lattice.html' && requestUrl.searchParams.get('reset') === '1') {
    storage.clear();
  }
  if (pathname === '/local/storage') {
    if (req.method === 'GET') {
      const key = requestUrl.searchParams.get('key');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ value: storage.has(key) ? storage.get(key) : null }));
    }
    if (req.method === 'POST') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body || '{}');
          storage.set(String(payload.key || ''), payload.value ?? null);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true }));
        } catch (_) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
      return;
    }
  }
  if (pathname === '/local/storage') {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ error: 'Local storage endpoint is unavailable in browser fixture mode.' }));
  }
  const rel = files[pathname];
  if (!rel || !fs.existsSync(path.join(root, rel))) return res.writeHead(404).end();
  // Provider-behavior tests can opt into the same capability marker that the
  // real loopback proxy injects. The fixture still never makes outbound
  // requests; individual tests stub /proxy and provider routes in-page.
  if (requestUrl.searchParams.get('local') === '1' && rel === 'lattice.html') {
    const html = fs.readFileSync(path.join(root, rel), 'utf8')
      .replace('<head>', '<head><meta name="lattice-local-backend" content="state-json">');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(html);
  }
  const type = rel.endsWith('.js') ? 'text/javascript; charset=utf-8' : rel.endsWith('.css') ? 'text/css; charset=utf-8' : rel.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8';
  res.writeHead(200, {'Content-Type': type});
  fs.createReadStream(path.join(root, rel)).pipe(res);
};
