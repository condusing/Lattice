'use strict';
/*
 * Local server security helpers: the per-launch local API token, secret
 * redaction for logs and error messages, export sanitization, and the
 * provider-name mapping used for health data (host only, never a path,
 * query, body or key).
 */
const crypto = require('node:crypto');
const S = require('../shared/sanitize.js');

const TOKEN_HEADER = 'x-lattice-token';

function createToken() { return crypto.randomBytes(32).toString('base64url'); }

/* Inject the token into the served document so only pages the server sent can use token-protected routes. */
function injectToken(html, token) {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error('Invalid token');
  return html.replace('<head>', '<head><meta name="lattice-api-token" content="' + token + '">');
}

function tokenMatches(req, token) {
  const got = String(req.headers[TOKEN_HEADER] || '');
  const a = Buffer.from(got), b = Buffer.from(String(token));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function assertToken(req, token) {
  if (!tokenMatches(req, token)) throw Object.assign(new Error('Local API token required.'), { status: 401, code: 'TOKEN_REQUIRED' });
}

/* Error text that is safe to return or log: no control characters, no secrets, bounded. */
function safeMessage(message, knownSecrets) {
  return S.redactString(String(message == null ? '' : message).replace(/[\u0000-\u001f\u007f]/g, ' '), knownSecrets).replace(/\s+/g, ' ').trim().slice(0, 240);
}

function sanitizeExport(value, opts) { return S.sanitize(value, Object.assign({ maxDepth: 12, maxArray: 5000, maxString: 4000 }, opts || {})); }

/* Provider label for a host from the source catalog; falls back to the host itself. */
function providerIndex(catalog) {
  const byHost = new Map();
  for (const entry of catalog || []) {
    const hosts = [];
    for (const field of ['endpoint', 'url', 'baseUrl']) { try { if (entry[field]) hosts.push(new URL(String(entry[field]).replace(/\{[^}]+\}/g, 'x')).hostname.toLowerCase()); } catch {} }
    for (const h of hosts) if (!byHost.has(h)) byHost.set(h, String(entry.name || entry.id || h).replace(/\s*\(keyed\)\s*$/i, '').slice(0, 80));
  }
  return (host) => byHost.get(String(host || '').toLowerCase()) || String(host || 'unknown').toLowerCase().slice(0, 120);
}

module.exports = { TOKEN_HEADER, createToken, injectToken, tokenMatches, assertToken, safeMessage, sanitizeExport, providerIndex, redactString: S.redactString };
