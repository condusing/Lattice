'use strict';

// Full-definition adapters for the bundled Maigret and Sherlock snapshots.
// This is not a reimplementation of either CLI: it executes each definition's
// declarative request plan through Lattice's bounded probe transport and keeps
// unsupported transports/rules explicitly not checked.
// The snapshots are loaded and prepared on first use so the server starts
// quickly; the full Maigret list is large.
let maigret = null, sherlock = null;
function load() { if (!maigret) { maigret = require('./catalog/upstream/maigret.json'); sherlock = require('./catalog/upstream/sherlock.json'); } }

const USERNAME = /^[A-Za-z0-9_.-]{1,64}$/;
const PLACEHOLDER = /\{username\}|\{u\}|\{\}/;
const REQUEST_METHODS = new Set(['GET', 'POST']);

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function mergedMaigret(entry) {
  const base = entry && entry.engine && maigret.engines?.[entry.engine]?.site;
  return base ? { ...base, ...entry } : entry;
}
function rawEntries(source) {
  load();
  if (source === 'maigret') return Object.entries(maigret.sites).map(([name, entry]) => [name, mergedMaigret(entry)]);
  if (source === 'sherlock') return Object.entries(sherlock).filter(([name]) => name !== '$schema');
  fail('Unknown catalog', 400);
}
function replaceValue(value, username, entry, source) {
  if (typeof value === 'string') {
    return value
      .replaceAll('{urlMain}', String(entry.urlMain || ''))
      .replaceAll('{urlSubpath}', String(entry.urlSubpath || ''))
      .replaceAll('{username}', encodeURIComponent(username))
      .replaceAll('{u}', encodeURIComponent(username))
      .replaceAll('{}', encodeURIComponent(username));
  }
  if (Array.isArray(value)) return value.map((x) => replaceValue(x, username, entry, source));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaceValue(v, username, entry, source)]));
  return value;
}
function markers(value) {
  if (Array.isArray(value)) return value.filter((x) => typeof x === 'string' && x.length > 0);
  if (typeof value === 'string' && value.length > 0) return [value];
  return [];
}
function headers(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && v.length <= 2048));
}
function compileRule(pattern) {
  if (typeof pattern !== 'string' || !pattern) return null;
  try { return new RegExp(pattern); } catch { return null; }
}
function prepare(source, name, original) {
  const e = source === 'maigret' ? mergedMaigret(original) : original;
  const typ = source === 'maigret' ? e.checkType : e.errorType;
  const rawUrl = e.urlProbe || e.url;
  const requestPayload = e.requestPayload || e.request_payload || null;
  const hasUsernameInput = PLACEHOLDER.test(String(rawUrl || '')) || PLACEHOLDER.test(JSON.stringify(requestPayload || ''));
  let reason = '';
  if (e.disabled) reason = 'disabled upstream';
  else if (e.protocol && !['https', 'http'].includes(String(e.protocol).toLowerCase())) reason = `${e.protocol} transport is not available in the local HTTPS adapter`;
  else if (!REQUEST_METHODS.has(String(e.requestMethod || e.request_method || 'GET').toUpperCase())) reason = 'request method is not supported by the bounded adapter';
  else if (!rawUrl || !hasUsernameInput) reason = 'no username request template';
  else if (!['status_code', 'message', 'response_url'].includes(typ)) reason = 'catalog check type is not supported';
  if (!reason && rawUrl) {
    try {
      const sample = new URL(replaceValue(rawUrl, 'latticeuser', e));
      if (sample.protocol !== 'https:' || sample.username || sample.password || sample.port) reason = 'catalog definition is not a safe HTTPS URL';
    } catch {
      reason = 'catalog definition has an invalid URL template';
    }
  }
  const regex = compileRule(e.regexCheck);
  if (e.regexCheck && !regex) reason = reason || 'invalid username rule';
  const present = markers(e.presenseStrs);
  const absent = source === 'sherlock' ? markers(e.errorMsg) : markers(e.absenceStrs);
  const errs = e.errors && typeof e.errors === 'object' && !Array.isArray(e.errors) ? Object.keys(e.errors).filter(Boolean) : [];
  const method = String(e.requestMethod || e.request_method || 'GET').toUpperCase();
  return {
    id: name, name, source, original: e, reason, regex, regexSource: e.regexCheck || null,
    urlTemplate: rawUrl, placeholder: source === 'sherlock' ? '{}' : '{username}',
    typ, method, requestHeaders: headers(e.headers), requestPayload,
    present, absent, errs,
    errCode: typeof e.errorCode === 'number' && e.errorCode > 0 && e.errorCode < 600 ? e.errorCode : undefined,
    errorUrl: typeof e.errorUrl === 'string' ? e.errorUrl : null,
    absenceOnly: !present.length && absent.length > 0,
  };
}
let prepared = null;
function getCatalogs() {
  if (prepared) return prepared;
  const out = { maigret: [], sherlock: [] };
  for (const source of Object.keys(out)) {
    rawEntries(source).forEach(([name, entry], id) => {
      const p = prepare(source, name, entry);
      p.id = id;
      out[source].push(p);
    });
  }
  prepared = out;
  return out;
}

// how strong a candidate from this rule can be. Content-marker rules
// look for page text; status/redirect rules only look at the HTTP outcome and
// are flagged low confidence in the merged username view.
function evidenceKind(typ, absenceOnly) {
  if (typ === 'message') return absenceOnly ? 'absence_marker' : 'content_marker';
  if (typ === 'response_url') return 'redirect';
  return 'status_only';
}
// Upstream category tags (Maigret only), bounded; used for grouping display.
function siteTags(original) {
  const tags = Array.isArray(original?.tags) ? original.tags : [];
  return tags.filter((t) => typeof t === 'string' && /^[A-Za-z0-9 _-]{1,24}$/.test(t)).slice(0, 4);
}
function summary(source) {
  const all = getCatalogs()[source];
  if (!all) fail('Unknown catalog', 400);
  const runnable = all.filter((x) => !x.reason);
  return {
    source,
    totalDefinitions: all.length,
    unsupported: all.length - runnable.length,
    limited: runnable.filter((x) => x.absenceOnly).length,
    sites: runnable.map(({ id, name, typ, method, absenceOnly, original }) => ({ id, name, checkType: typ, method, evidence: evidenceKind(typ, absenceOnly), tags: siteTags(original) })),
    notRunnable: all.filter((x) => x.reason).map(({ id, name, reason }) => ({ id, name, reason })),
  };
}
function build(source, id, username) {
  const entry = getCatalogs()[source]?.[id];
  if (!entry || entry.reason || typeof username !== 'string' || !USERNAME.test(username)) fail('Unsupported source or invalid username', 400);
  if (entry.regex && !entry.regex.test(username)) return { entry, skipped: true, reason: 'username does not satisfy the source-specific rule' };
  const template = replaceValue(entry.urlTemplate, username, entry.original, source);
  let url;
  try {
    url = new URL(template).href;
    if (new URL(template).protocol !== 'https:') fail('Catalog definition is not HTTPS', 400);
  } catch { fail('Catalog definition has an invalid URL template', 400); }
  const payload = entry.requestPayload == null ? null : JSON.stringify(replaceValue(entry.requestPayload, username, entry.original, source));
  const requestHeaders = { ...entry.requestHeaders };
  if (payload && !Object.keys(requestHeaders).some((k) => k.toLowerCase() === 'content-type')) requestHeaders['Content-Type'] = 'application/json';
  const runtimeEntry = entry.errorUrl ? { ...entry, errorUrl: replaceValue(entry.errorUrl, username, entry.original, source) } : entry;
  return { entry: runtimeEntry, url, method: entry.method, headers: requestHeaders, body: payload, skipped: false };
}
// `opts.plain404` decides what an HTTP 404 means for a status-code rule:
// 'not_found' (as upstream Maigret reads it) or, when not given,
// 'inconclusive'.
// The username scan sets it from one constant (server/username-scan.cjs).
function classify(e, status, body, finalUrl = '', opts = {}) {
  const errors = Array.isArray(e.errs) ? e.errs : [];
  const present = Array.isArray(e.present) ? e.present : [];
  const absent = Array.isArray(e.absent) ? e.absent : [];
  if (!status) return 'unavailable';
  if (status === 401 || status === 403) return 'blocked';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  const text = String(body || '');
  if (errors.some((x) => text.includes(x))) return 'blocked';
  if (e.typ === 'response_url') {
    const errorUrl = String(e.errorUrl || '');
    if (errorUrl && String(finalUrl || '').includes(errorUrl)) return 'not_found';
    return status >= 200 && status < 300 ? 'candidate' : 'inconclusive';
  }
  if (e.typ === 'status_code') {
    if (typeof e.errCode === 'number' && status === e.errCode) return 'not_found';
    if (status === 404 && opts.plain404 === 'not_found') return 'not_found';
    return status >= 200 && status < 300 ? 'candidate' : 'inconclusive';
  }
  const yes = present.some((x) => text.includes(x));
  const no = absent.some((x) => text.includes(x));
  if (no && !yes) return 'not_found';
  if (yes && !no && status >= 200 && status < 300) return 'candidate';
  return 'inconclusive';
}
module.exports = { get catalogs() { return getCatalogs(); }, summary, build, classify, rawEntries, evidenceKind };
