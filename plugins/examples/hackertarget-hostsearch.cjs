'use strict';
// Example Lattice plugin: HackerTarget host search (keyless, small daily
// quota). Bundled disabled; turn it on in Settings > Plugins.
exports.manifest = {
  id: 'hackertarget-hostsearch',
  name: 'HackerTarget host search',
  version: '1.0.0',
  modules: ['domain'],
  hosts: ['api.hackertarget.com'],
  description: 'Host names under a domain, with the address each resolved to, from HackerTarget passive DNS. Free tier: a small number of queries a day.',
  limitations: 'Passive DNS is historical and incomplete: names can be stale, and a missing name is not proof it does not exist. The free tier stops answering when its daily quota is used.',
};

exports.lookup = async function lookup(domain, ctx) {
  const res = await ctx.fetch('https://api.hackertarget.com/hostsearch/?' + ctx.query({ q: domain }), { headers: { accept: 'text/plain' } });
  if (res.status === 429) return { status: 'rate_limited' };
  if (!res.ok) return { status: 'unavailable', message: 'HackerTarget answered HTTP ' + res.status + '.' };
  const text = (await res.text()).trim();
  if (/API count exceeded|quota/i.test(text)) return { status: 'rate_limited', message: 'The free daily quota is used up.' };
  if (/^error|no records found/i.test(text) || !text) return { status: 'not_found', message: 'HackerTarget returned no host names.' };
  const rows = text.split('\n').slice(0, 200).map((line) => line.split(',')).filter((p) => p.length >= 2 && p[0]);
  const findings = rows.map(([host, address]) => ({ class: 'provider-reported', type: 'domain', value: host.trim(), note: address ? 'Resolved to ' + address.trim() : undefined }))
    .map((f) => (f.note ? f : { class: f.class, type: f.type, value: f.value }));
  return { status: findings.length ? 'ok' : 'not_found', data: { domain, hostCount: findings.length, source: 'https://api.hackertarget.com/hostsearch/' }, findings };
};
