'use strict';
/**
 * Refreshes server/catalog/rdap-services.cjs from the live IANA RDAP
 * bootstrap (https://data.iana.org/rdap/dns.json, public registry data).
 *
 * Usage: node tools/refresh-rdap-snapshot.cjs
 * Requires outbound network access; writes the snapshot only after the
 * upstream file parses and passes sanity checks.
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json';
const OUT = path.join(__dirname, '..', 'server', 'catalog', 'rdap-services.cjs');

function fetchText(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { timeout: 30000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' from ' + url)); }
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 2 * 1024 * 1024) { res.destroy(); reject(new Error('bootstrap file unexpectedly large')); } else chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout fetching bootstrap')); });
  });
}

async function main() {
  const raw = await fetchText(BOOTSTRAP_URL);
  const src = JSON.parse(raw.replace(/^﻿/, ''));
  const byTld = {};
  for (const [tlds, urls] of src.services || []) {
    const rawUrl = String(urls[0] || '').replace(/^http:\/\//i, 'https://');
    let u; try { u = new URL(rawUrl); } catch { continue; }
    // Defensive shape check: https, bare host, path-only, no credentials/query/hash.
    if (u.protocol !== 'https:' || !/[a-z0-9]\.[a-z]{2,}$/i.test(u.hostname) || u.username || u.password || u.search || u.hash) continue;
    for (const tld of tlds) byTld[String(tld).toLowerCase()] = u.href;
  }
  const tldCount = Object.keys(byTld).length;
  if (tldCount < 1000) throw new Error('bootstrap parsed to only ' + tldCount + ' TLDs; refusing to write');
  for (const must of ['com', 'net', 'org']) if (!byTld[must]) throw new Error('bootstrap missing .' + must + '; refusing to write');
  const hosts = new Set(Object.values(byTld).map((u) => new URL(u).hostname));
  const payload = { description: src.description, publication: src.publication, source: BOOTSTRAP_URL, byTld };
  const json = JSON.stringify(payload).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const out = `'use strict';
/**
 * IANA RDAP bootstrap snapshot (TLD -> RDAP service base URL).
 *
 * Generated from ${BOOTSTRAP_URL} (publication ${src.publication}) by
 * tools/refresh-rdap-snapshot.cjs.  http:// service entries are upgraded to
 * https:// because the local backend only makes encrypted outbound requests;
 * a service that cannot serve https will surface as unavailable rather than
 * falling back to plaintext.  This file is registry data, not code
 * configuration: refresh it by re-running the generator against the current
 * bootstrap file.
 */
const DATA = JSON.parse('${json}');
const byTld = Object.create(null);
for (const [tld, url] of Object.entries(DATA.byTld)) byTld[tld] = url;
const rdapHosts = new Set([...new Set(Object.values(byTld))].map((u) => new URL(u).hostname));
function serviceForTld(tld) {
  const key = String(tld || '').toLowerCase().replace(/^\\.+/, '').replace(/\\.+$/, '');
  return key ? (byTld[key] || null) : null;
}
function isRdapServiceHost(host) { return rdapHosts.has(String(host || '').toLowerCase()); }
module.exports = { serviceForTld, isRdapServiceHost, rdapHosts, snapshot: { description: DATA.description, publication: DATA.publication, source: DATA.source, tldCount: Object.keys(byTld).length, serviceCount: rdapHosts.size } };
`;
  fs.writeFileSync(OUT, out, 'utf8');
  console.log('wrote', OUT);
  console.log('publication:', src.publication, '| tlds:', tldCount, '| service hosts:', hosts.size);
}

main().catch((e) => { console.error('refresh failed:', e.message); process.exit(1); });
