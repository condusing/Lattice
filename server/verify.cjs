'use strict';
/*
 * Provider response verification.
 *
 * validate(schema, value): a small, dependency-free subset of JSON Schema
 * (type, required, properties, additionalProperties, items, enum, pattern,
 * minLength/maxLength, minimum/maximum, maxItems) used to reject malformed
 * or unexpectedly shaped provider responses at runtime.
 *
 * verifyRecords(records, opts): checks normalized observations and flags
 * invalid identifiers, conflicting observations, duplicates, stale data and
 * missing provenance, so the interface can say "unverified", "stale" or
 * "contradictory" instead of presenting a record as fact.
 */
const E = require('../shared/correlation/entities.js');

function typeOf(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v; }

function validate(schema, value, path = '$', errors = [], depth = 0) {
  if (errors.length >= 25 || depth > 20) return errors;
  if (!schema || typeof schema !== 'object') return errors;
  const t = typeOf(value);
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = types.some((x) => x === t || (x === 'number' && t === 'integer'));
    if (!ok) { errors.push(`${path}: expected ${types.join('|')}, got ${t}`); return errors; }
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: value not in the allowed set`);
  if (t === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength}`);
    if (schema.maxLength != null && value.length > schema.maxLength) errors.push(`${path}: longer than ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path}: does not match the expected format`);
  }
  if ((t === 'number' || t === 'integer')) {
    if (schema.minimum != null && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
  }
  if (t === 'array') {
    if (schema.maxItems != null && value.length > schema.maxItems) errors.push(`${path}: more than ${schema.maxItems} items`);
    if (schema.items) value.slice(0, 500).forEach((v, i) => validate(schema.items, v, `${path}[${i}]`, errors, depth + 1));
  }
  if (t === 'object') {
    for (const k of schema.required || []) if (!Object.prototype.hasOwnProperty.call(value, k)) errors.push(`${path}: missing ${k}`);
    const props = schema.properties || {};
    for (const [k, sub] of Object.entries(props)) if (Object.prototype.hasOwnProperty.call(value, k)) validate(sub, value[k], `${path}.${k}`, errors, depth + 1);
    if (schema.additionalProperties === false) for (const k of Object.keys(value)) if (!Object.prototype.hasOwnProperty.call(props, k)) errors.push(`${path}: unexpected field ${k.slice(0, 40)}`);
  }
  return errors;
}

/* Parse a provider body: {ok, data, problems} — never throws. */
function parseJson(text, schema) {
  let data;
  try { data = JSON.parse(String(text)); } catch { return { ok: false, data: null, problems: ['malformed: response is not valid JSON'] }; }
  const problems = schema ? validate(schema, data).map((p) => 'unexpected-structure: ' + p) : [];
  return { ok: !problems.length, data, problems };
}

/*
 * records: [{provider, observedAt, field, subject:{type,value}, value, raw?}]
 * opts: {now, maxAgeDays=365}
 * -> {records:[{...record, flags:[...], status}], conflicts:[{subject, field, values:[{value, providers}]}], summary}
 */
function verifyRecords(records, opts = {}) {
  const now = opts.now == null ? Date.now() : Number(opts.now);
  const maxAgeMs = (opts.maxAgeDays ?? 365) * 86400000;
  const seen = new Map(), byField = new Map(), out = [];
  for (const r of records || []) {
    const flags = [];
    if (!r || typeof r !== 'object') { out.push({ record: r, flags: ['malformed'], status: 'unverified' }); continue; }
    if (!r.provider) flags.push('missing-provenance');
    const t = Date.parse(r.observedAt);
    if (!r.observedAt || !Number.isFinite(t)) flags.push('missing-provenance');
    else if (now - t > maxAgeMs) flags.push('stale');
    else if (t - now > 86400000) flags.push('malformed');
    let subjectKey = null;
    if (r.subject) {
      const n = E.normalize(r.subject.type, r.subject.value);
      subjectKey = n.key;
      if (!n.valid) flags.push('invalid-identifier');
    } else flags.push('malformed');
    const dupKey = [r.provider, subjectKey, r.field, JSON.stringify(r.value)].join('|');
    if (seen.has(dupKey)) flags.push('duplicate'); else seen.set(dupKey, true);
    if (subjectKey && r.field) {
      const fk = subjectKey + '|' + r.field;
      if (!byField.has(fk)) byField.set(fk, new Map());
      const vals = byField.get(fk), vk = JSON.stringify(normalizeValue(r.value));
      if (!vals.has(vk)) vals.set(vk, { value: r.value, providers: new Set() });
      if (r.provider) vals.get(vk).providers.add(String(r.provider));
    }
    out.push({ ...r, subjectKey, flags: [...new Set(flags)] });
  }
  const conflicts = [];
  for (const [fk, vals] of byField) if (vals.size > 1) {
    const [subject, field] = fk.split('|');
    conflicts.push({ subject, field, values: [...vals.values()].map((v) => ({ value: v.value, providers: [...v.providers] })) });
  }
  const conflictSet = new Set(conflicts.map((c) => c.subject + '|' + c.field));
  for (const r of out) {
    if (r.subjectKey && conflictSet.has(r.subjectKey + '|' + r.field)) r.flags.push('conflict');
    r.status = r.flags.includes('malformed') || r.flags.includes('invalid-identifier') ? 'unverified'
      : r.flags.includes('conflict') ? 'contradictory' : r.flags.includes('stale') ? 'stale'
      : r.flags.includes('missing-provenance') ? 'unverified' : 'reported';
  }
  const summary = out.reduce((s, r) => { s[r.status] = (s[r.status] || 0) + 1; return s; }, {});
  return { records: out, conflicts, summary };
}

function normalizeValue(v) { return typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g, ' ') : v; }

module.exports = { validate, parseJson, verifyRecords };
