'use strict';
// IntelBase may return credentials in breach records even when stealer logs
// are disabled. Reduce the response before it reaches browser memory.
function sanitizeIntelbase(body) {
  let d; try { d = JSON.parse(body.toString('utf8')); } catch { return Buffer.from('null'); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return Buffer.from('null');
  const pickText = v => typeof v === 'string' ? v.slice(0, 200) : null;
  const onlyNum = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const onlyBool = v => typeof v === 'boolean' ? v : null;
  const b = d.data_breaches;
  const out = {
    identifier: { accounts: Array.isArray(d.identifier?.accounts) ? d.identifier.accounts.map(() => ({})) : null },
    validator: { registered: Array.isArray(d.validator?.registered) ? d.validator.registered.slice(0,80).map(x => ({name: pickText(x?.name), name_formatted: pickText(x?.name_formatted)})) : null, unregistered: Array.isArray(d.validator?.unregistered) ? d.validator.unregistered.map(() => ({})) : null },
    meta: { first_seen: pickText(d.meta?.first_seen), last_seen: pickText(d.meta?.last_seen), cloaked: onlyBool(d.meta?.cloaked) },
    data_breaches: b && typeof b === 'object' && !Array.isArray(b) ? {
      amount: onlyNum(b.amount), sources: onlyNum(b.sources), redacted: onlyBool(b.redacted), partially_redacted: onlyBool(b.partially_redacted),
      results_truncated: Array.isArray(b.results) ? b.results.length > 50 : null,
      results: Array.isArray(b.results) ? b.results.slice(0,50).map(x => ({source: {name: pickText(x?.source?.name), date: pickText(x?.source?.date)}})) : (b.results == null ? null : 'invalid')
    } : null
  };
  return Buffer.from(JSON.stringify(out));
}

// Generic credential redaction for any third-party result (plugins): fields
// named like credentials or credential contents are dropped everywhere (not
// only in breach records), and credential-shaped strings are redacted.
// Breach metadata (names, dates, data categories) is kept.
const S = require('../shared/sanitize.js');
const CREDENTIAL_FIELD = /^(hash(es|ed)?|password[-_]?hash(es)?|salt(s)?|hash[-_]?type|plain[-_]?text|cleartext|clear[-_]?text|cookie[-_]?jar|stealer[-_]?logs?|infostealer|logs?[-_]?credentials?|combo(list)?|seed[-_]?phrase|mnemonic|private[-_]?keys?|cvv|cvc|card[-_]?number|pan|ssn|pin)$/i;
const HASH_SHAPES = [
  [/\$2[abxy]?\$\d{2}\$[./A-Za-z0-9]{53}/g, '[redacted hash]'],           // bcrypt
  [/\$(?:1|5|6|apr1|argon2(?:id|i|d)?)\$[^\s"',;]{8,}/g, '[redacted hash]'], // crypt / argon2
  [/\b[a-f0-9]{32}\b|\b[a-f0-9]{40}\b|\b[a-f0-9]{128}\b/gi, '[redacted hash]'], // md5/sha1/sha512 hex (64-hex is left: chain transaction ids)
  [/\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}:[^\s"',;]{3,}/g, '[redacted credential pair]'], // email:password combos
];
function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function redactKnown(text, secrets) {
  let out = String(text == null ? '' : text);
  for (const k of secrets || []) if (typeof k === 'string' && k.length >= 4) out = out.replace(new RegExp(escapeRe(k), 'g'), '[redacted key]');
  return out;
}
function redactText(text, knownSecrets) {
  let out = S.redactString(redactKnown(text, knownSecrets), knownSecrets);
  for (const [re, rep] of HASH_SHAPES) out = out.replace(re, rep);
  return out;
}
function redactCredentials(value, { knownSecrets = [] } = {}) {
  const walk = (v, depth) => {
    if (depth > 12) return null;
    if (typeof v === 'string') return redactText(v, knownSecrets);
    if (v == null || typeof v === 'boolean' || typeof v === 'number') return typeof v === 'number' && !Number.isFinite(v) ? null : v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    if (typeof v !== 'object') return null;
    const out = {};
    for (const k of Object.keys(v)) {
      if (/^(__proto__|constructor|prototype)$/.test(k)) continue;
      if (S.isSecretField(k) || CREDENTIAL_FIELD.test(k)) continue;
      out[k] = walk(v[k], depth + 1);
    }
    return out;
  };
  return walk(value, 0);
}
// Any breach-like record reduced to metadata: name, date, data categories.
// Used before breach findings reach a local AI model (server/local-ai.cjs).
function breachMetadata(x) {
  if (!x || typeof x !== 'object') return null;
  const pickText = v => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 160) : null;
  const name = pickText(x.name) || pickText(x.breachName) || pickText(x.source?.name);
  if (!name) return null;
  const cats = Array.isArray(x.categories) ? x.categories : Array.isArray(x.exposedDataCategories) ? x.exposedDataCategories : [];
  return { name, date: pickText(x.date) || pickText(x.breachDate) || pickText(x.source?.date), categories: cats.filter(c => typeof c === 'string').slice(0, 12).map(c => c.slice(0, 60)) };
}
module.exports = { sanitizeIntelbase, redactCredentials, redactKnown, redactText, breachMetadata };
