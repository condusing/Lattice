'use strict';
/*
 * Lattice sanitization: one implementation of secret redaction and export
 * sanitization for the browser (evidence snapshots, dossiers) and the local
 * server (logs, error messages, health data).
 *
 * - API keys, tokens, cookies, passwords and authorization values are
 *   removed by field name and redacted by shape inside strings.
 * - Credential contents (passwords, password hashes, cookies, stealer-log
 *   records) are dropped entirely: Lattice keeps breach metadata only.
 * - Output is bounded in depth, array length and string length.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeSanitize = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  var REDACTED = '[redacted]';
  // Field names whose values are secrets or credential contents.
  var SECRET_FIELD = /(^|[-_.\s])(api[-_]?key|apikey|x-api-key|access[-_]?key|access[-_]?token|refresh[-_]?token|auth[-_]?token|id[-_]?token|token|secret|client[-_]?secret|password|passwd|pwd|pass|passphrase|authorization|proxy-authorization|cookies?|set-cookie|session[-_]?id|sessionid|credentials?|private[-_]?key|bearer|hashed[-_]?password|password[-_]?hash|stealer[-_]?logs?|infostealer)s?($|[-_.\s])/i;
  // Value shapes that are almost always credentials, even in free text.
  var VALUE_PATTERNS = [
    [/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+\/=-]{8,}/gi, '$1 ' + REDACTED],
    [/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, REDACTED + ' (JWT)'],
    [/\b(sk|pk|rk)[-_](live|test|proj)?[-_]?[A-Za-z0-9]{16,}/g, REDACTED + ' (key)'],
    [/\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, REDACTED + ' (GitHub token)'],
    [/\bgithub_pat_[A-Za-z0-9_]{40,}\b/g, REDACTED + ' (GitHub token)'],
    [/\bAKIA[0-9A-Z]{16}\b/g, REDACTED + ' (AWS key)'],
    [/\bAIza[0-9A-Za-z_-]{35}\b/g, REDACTED + ' (Google key)'],
    [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, REDACTED + ' (Slack token)'],
    [/\bdfp_[A-Za-z0-9_-]+\b/gi, '[redacted key]'],
    [/\bnvapi-[A-Za-z0-9_-]{20,}/g, REDACTED + ' (key)'],
    // key=value in URLs, headers and query strings
    [/([?&;\s,"']|^)((?:api[-_]?key|apikey|key|access[-_]?key|access[-_]?token|token|auth|secret|password|passwd|pwd|session|sid|sig|signature)=)([^&\s#"',;]{4,})/gi, '$1$2' + REDACTED],
    [/((?:api[-_]?key|apikey|x-api-key|hibp-api-key|authorization|password|secret|token)"?\s*[:=]\s*"?)([^"\s,}&;]{6,})/gi, '$1' + REDACTED]
  ];

  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* Redact secrets in a string. knownSecrets: exact values (e.g. the user's saved keys). */
  function redactString(s, knownSecrets) {
    var out = String(s == null ? '' : s);
    (knownSecrets || []).forEach(function (k) { if (typeof k === 'string' && k.length >= 6) out = out.replace(new RegExp(escapeRe(k), 'g'), '[redacted key]'); });
    VALUE_PATTERNS.forEach(function (p) { out = out.replace(p[0], p[1]); });
    return out;
  }

  function isSecretField(name) { return SECRET_FIELD.test(String(name)); }

  /*
   * Deep-copy value with secrets and credential contents removed.
   * opts: {knownSecrets, maxDepth=8, maxArray=200, maxString=2000, maxKeys=120}
   * Returns {value, removed: [paths]} when opts.report, else the value.
   */
  function sanitize(value, opts) {
    opts = opts || {};
    var maxDepth = opts.maxDepth || 8, maxArray = opts.maxArray || 200, maxString = opts.maxString || 2000, maxKeys = opts.maxKeys || 120;
    var removed = [], seen = typeof WeakSet === 'function' ? new WeakSet() : null;
    function walk(v, depth, p) {
      if (v == null || typeof v === 'boolean') return v;
      if (typeof v === 'number') return isFinite(v) ? v : null;
      if (typeof v === 'string') { var r = redactString(v, opts.knownSecrets); return r.length > maxString ? r.slice(0, maxString) + '…' : r; }
      if (typeof v !== 'object') return null;
      if (seen) { if (seen.has(v)) return '[circular]'; seen.add(v); }
      if (depth >= maxDepth) return '[truncated]';
      if (Array.isArray(v)) {
        var arr = v.slice(0, maxArray).map(function (x, i) { return walk(x, depth + 1, p + '[' + i + ']'); });
        if (v.length > maxArray) arr.push('[' + (v.length - maxArray) + ' more items not kept]');
        return arr;
      }
      var out = {}, n = 0;
      // Breach records keep exposure metadata only: no hashes or salts.
      var breachRecord = Object.prototype.hasOwnProperty.call(v, 'breachName') || Object.prototype.hasOwnProperty.call(v, 'exposedDataCategories');
      for (var k in v) {
        if (breachRecord && /^(hash|hashes|salt|hash[-_]?type|plaintext)$/i.test(k)) { removed.push(p ? p + '.' + k : k); continue; }
        if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
        if (/^(__proto__|constructor|prototype)$/.test(k)) continue;
        if (isSecretField(k)) { removed.push(p ? p + '.' + k : k); continue; }
        if (n++ >= maxKeys) { out['…'] = 'more fields not kept'; break; }
        out[k] = walk(v[k], depth + 1, p ? p + '.' + k : k);
      }
      return out;
    }
    var result = walk(value, 0, '');
    return opts.report ? { value: result, removed: removed } : result;
  }

  // Inert text for HTML exports.
  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"'`]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]; }); }
  // Spreadsheet formula injection guard for CSV cells.
  function csvCell(v) { var s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
  // Only http(s) links survive into exports.
  function safeHref(u) { try { var x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch (_) { return null; } }

  return { REDACTED: REDACTED, redactString: redactString, isSecretField: isSecretField, sanitize: sanitize, escapeHtml: escapeHtml, csvCell: csvCell, safeHref: safeHref };
});
