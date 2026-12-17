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
module.exports = { sanitizeIntelbase };
