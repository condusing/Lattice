'use strict';
// Example Lattice plugin: Shodan InternetDB (keyless). Bundled disabled;
// turn it on in Settings > Plugins. See docs/PLUGINS.md.
exports.manifest = {
  id: 'shodan-internetdb',
  name: 'Shodan InternetDB',
  version: '1.0.0',
  modules: ['network'],
  hosts: ['internetdb.shodan.io'],
  description: 'Open ports, host names, tags and published CVE identifiers that Shodan last saw for an IP address. Free, no key, updated about weekly.',
  limitations: 'A weekly snapshot of what Shodan scanners saw, not a live scan. No record does not mean the address has no services. Listed CVEs are matched by software version and are not proof the host is vulnerable.',
};

exports.lookup = async function lookup(ip, ctx) {
  const res = await ctx.fetch('https://internetdb.shodan.io/' + encodeURIComponent(ip));
  if (res.status === 404) return { status: 'not_found', message: 'InternetDB has no record for this address.' };
  if (res.status === 429) return { status: 'rate_limited' };
  if (!res.ok) return { status: 'unavailable', message: 'InternetDB answered HTTP ' + res.status + '.' };
  const d = await res.json();
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' || typeof x === 'number').slice(0, 100) : []);
  const findings = [];
  for (const h of list(d.hostnames)) findings.push({ class: 'provider-reported', type: 'domain', value: String(h), label: 'Host name seen by Shodan' });
  for (const v of list(d.vulns)) findings.push({ class: 'provider-reported', type: 'note', value: String(v), label: 'Published CVE matched by version', url: 'https://nvd.nist.gov/vuln/detail/' + encodeURIComponent(String(v)) });
  return {
    status: 'ok',
    data: { ip: String(d.ip || ip), ports: list(d.ports), tags: list(d.tags), cpes: list(d.cpes), hostnames: list(d.hostnames), vulns: list(d.vulns), source: 'https://internetdb.shodan.io/' },
    findings,
  };
};
