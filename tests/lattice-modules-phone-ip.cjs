'use strict';
// Phone and IP / Domain module tests. Offline only: the engine runs in a
// node:vm realm with a mocked fetch; no request leaves the process.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const FILES = [
  'frontend/vendor/libphonenumber.js', 'frontend/loader.js', 'frontend/engine/phone-numbering.js',
  'frontend/engine/core-transport.js', 'frontend/engine/identifiers.js', 'frontend/providers/breach-context.js',
  'frontend/modules/ip-domain.js', 'frontend/modules/phone.js', 'frontend/engine/run.js', 'frontend/engine/bootstrap.js',
];

// Build an isolated engine. `routes(url, init)` answers proxied provider URLs
// (return {status, body} or null for 404); local routes are answered by `local`.
function engine({ backend = true, routes = () => null, local = {} } = {}) {
  const calls = [];
  const sandbox = {
    console, URL, URLSearchParams, Headers, Response, AbortController, DOMException, TextEncoder, TextDecoder,
    setTimeout, clearTimeout, crypto: globalThis.crypto, performance,
    document: { querySelector: () => null },
    location: { protocol: 'http:', hostname: '127.0.0.1', href: 'http://127.0.0.1:3000/' },
    localStorage: { getItem: () => null, setItem() {} },
    navigator: { language: 'en-US' },
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.LatticeRuntime = { hasLocalBackend: () => backend };
  sandbox.OSINTv6 = { corsConfig: { enabled: true }, getKey: () => '' };
  sandbox.fetch = async (input, init = {}) => {
    const u = new URL(String(input), 'http://127.0.0.1:3000/');
    if (u.pathname === '/proxy') {
      const body = JSON.parse(init.body || '{}');
      calls.push(body.url);
      const r = routes(body.url, body);
      if (!r) return new Response('{"error":"fixture 404"}', { status: 404, headers: { 'Content-Type': 'application/json' } });
      return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status || 200, headers: { 'Content-Type': 'application/json' } });
    }
    calls.push(u.pathname);
    if (local[u.pathname]) { const r = local[u.pathname](JSON.parse(init.body || '{}')); return new Response(JSON.stringify(r.body), { status: r.status || 200 }); }
    return new Response(JSON.stringify({ error: 'fixture unavailable' }), { status: 503 });
  };
  vm.createContext(sandbox);
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f });
  return { E: sandbox.LatticeEngine, W: sandbox, calls };
}
const plain = (x) => JSON.parse(JSON.stringify(x));
const dohAnswer = (name, type, data) => ({ Status: 0, Answer: data.map((d) => ({ name, type, TTL: 300, data: d })) });

test('phone: NANP number gets state, principal city, time zone and local time offline', async () => {
  const { E, calls } = engine();
  const r = plain(await E.run('phone', '+17025550100', { localOnly: true }));
  const g = r.data.local.numberingPlanLocation;
  assert.equal(calls.length, 0, 'local-only makes no request');
  assert.match(g.label, /allocation\/registration area, not the subscriber's live location/);
  assert.equal(g.country, 'US'); assert.equal(g.regionCode, 'NV'); assert.equal(g.region, 'Nevada');
  assert.match(g.area, /Las Vegas/); assert.deepEqual(g.timeZones, ['America/Los_Angeles']);
  assert.equal(g.localTimes[0].timeZone, 'America/Los_Angeles'); assert.match(g.localTimes[0].utcOffset, /^GMT-0[78]:00$/);
  assert.match(r.data.local.areaCodeRegion, /Las Vegas, Henderson/i);
  assert.equal(r.data.local.areaCodeRegionType, 'geographic');
  assert.equal(r.data.local.numberProfile.carrier, 'unknown');
  assert.match(r.data.local.numberProfile.unknownMeans, /Local-only/);
  assert.equal(r.status, 'local_only');
});

test('phone: area-code reference covers overlays, Canada, territories, NANP countries and service codes', () => {
  assert.ok(engine().W.LatticePhoneInput, 'input bridge exposed');
  return (async () => {
    const { E } = engine();
    const geo = async (n) => plain(await E.run('phone', n, { localOnly: true })).data.local.numberingPlanLocation;
    const a = await geo('+14155550123'); assert.equal(a.regionCode, 'CA'); assert.match(a.area, /San Francisco/);
    const b = await geo('+16285550123'); assert.equal(b.overlayOf, '415'); assert.match(b.area, /San Francisco/);
    const c = await geo('+14165550123'); assert.equal(c.country, 'CA'); assert.equal(c.region, 'Ontario'); assert.match(c.area, /Toronto/);
    const d = await geo('+17875550123'); assert.equal(d.country, 'PR');
    const e = await geo('+18763991234'); assert.equal(e.country, 'JM'); assert.deepEqual(e.timeZones, ['America/Jamaica']);
    const f = await geo('+18005550199'); assert.match(f.service, /Toll-free/); assert.equal(f.timeZones.length, 0); assert.match(f.precision, /non-geographic/);
    const h = await geo('+18505550123'); assert.ok(h.timeZones.length === 2 && h.timeZoneNote, 'multi-zone area flagged');
  })();
});

test('phone: international prefixes and country time zones', async () => {
  const { E } = engine();
  const geo = async (n) => plain(await E.run('phone', n, { localOnly: true })).data.local.numberingPlanLocation;
  const uk = await geo('+442079460000'); assert.equal(uk.country, 'GB'); assert.equal(uk.area, 'London'); assert.deepEqual(uk.timeZones, ['Europe/London']);
  const ukm = await geo('+447911123456'); assert.equal(ukm.area, null); assert.match(ukm.precision, /country only/);
  const au = await geo('+61892345678'); assert.equal(au.area, 'Western Australia'); assert.deepEqual(au.timeZones, ['Australia/Perth']);
});

test('phone: input logic handles national formats, extensions, vanity letters and several numbers', () => {
  const { W } = engine();
  const P = W.LatticePhoneInput;
  assert.equal(P.forLookup('(702) 555-0100'), '+17025550100');
  assert.equal(P.forLookup('702.555.0100 x22'), '+17025550100 ext. 22');
  assert.equal(P.forLookup('+1 702 555 0100 ext. 45'), '+17025550100 ext. 45');
  assert.equal(P.forLookup('1-800-FLOWERS'), '+18003569377');
  assert.equal(P.forLookup('020 7946 0000', 'GB'), '+442079460000');
  assert.equal(P.forLookup('0044 20 7946 0000'), '+442079460000');
  assert.equal(P.forLookup('011 44 20 7946 0000'), '+442079460000');
  assert.equal(P.forLookup('+17025550100, +442079460000; 206-555-0199'), '+17025550100, +442079460000, +12065550199');
  assert.equal(P.forLookup('+17025550100 +442079460000'), '+17025550100, +442079460000');
  assert.equal(P.forLookup('Call me at 702-555-0100 tomorrow', 'US'), '+17025550100');
  assert.equal(P.forLookup('020 7946 0000'), '', 'a national non-NANP number needs a country');
  assert.equal(P.forLookup('hello world'), '');
  assert.equal(P.inferCountry('(416) 555-0123'), 'CA');
  assert.equal(P.inferCountry('+442079460000'), 'GB');
  assert.equal(P.vanityToDigits('FLOWERS'), '3569377');
});

test('phone: several numbers in one query give offline details for the rest and graph links', async () => {
  const { E } = engine();
  const r = plain(await E.run('phone', '+17025550100 ext. 7, +442079460000', { localOnly: true }));
  assert.equal(r.query, '+17025550100');
  assert.equal(r.data.local.extension, '7');
  assert.equal(r.data.local.additionalNumbers.length, 1);
  assert.equal(r.data.local.additionalNumbers[0].number, '+442079460000');
  assert.match(r.data.local.additionalNumbers[0].numberingPlanLocation, /London/);
  const links = r.data.local.entityLinks;
  assert.ok(links.some((l) => l.to.type === 'location' && l.label === 'numbering-plan area' && l.kind === 'observed'));
  assert.ok(links.some((l) => l.to.type === 'phone' && l.to.value === '+442079460000'));
  assert.ok(r.data.notes.some((n) => /Provider checks ran for the first/.test(n)));
});

test('phone: vanity input converts and is recorded', async () => {
  const { E } = engine();
  const r = plain(await E.run('phone', '1-800-FLOWERS', { localOnly: true }));
  assert.equal(r.query, '+18003569377');
  assert.equal(r.data.local.vanityInput, '1-800-FLOWERS');
  assert.equal(r.data.local.numberingPlanType, 'TOLL_FREE');
});

test('phone: keyed providers normalize into one number profile without breaking source shapes', async () => {
  const routes = (url) => {
    if (url.includes('apilayer.net/api/validate')) return { body: { valid: true, international_format: '+17025550100', country_name: 'United States of America', country_code: 'US', location: 'Lasvegas', carrier: 'AT&T Mobility LLC', line_type: 'mobile' } };
    if (url.includes('api.veriphone.io')) return { body: { status: 'success', phone_valid: true, phone_type: 'mobile', phone_region: 'Nevada', country: 'United States', country_code: 'US', carrier: 'Verizon Wireless', mode: 'static' } };
    if (url.includes('phonevalidation.abstractapi.com')) return { body: { phone: '17025550100', valid: true, format: { international: '+17025550100' }, country: { code: 'US', name: 'United States' }, location: 'Nevada', type: 'Mobile', carrier: 'AT&T Mobility LLC' } };
    return null;
  };
  const { E, calls } = engine({ routes, local: { '/ftc-check': () => ({ status: 503, body: { error: 'x' } }) } });
  const r = plain(await E.run('phone', '(702) 555-0100', { localOnly: false, useKeyed: true, getKey: async (id) => ['numverify', 'veriphone', 'abstract'].includes(id) ? 'k'.repeat(32) : '', useFootprint: false }));
  const nv = r.data.sources.find((s) => s.name === 'NumVerify / APILayer number verification');
  assert.equal(nv.status, 'ok'); assert.equal(nv.data.lineType, 'mobile'); assert.equal(nv.data.carrier, 'AT&T Mobility LLC'); assert.equal(nv.data.location, 'Las Vegas');
  const vp = r.data.sources.find((s) => s.name === 'Veriphone validation (static)'); assert.equal(vp.data.lineType, 'mobile');
  const ab = r.data.sources.find((s) => s.name === 'Abstract phone validation'); assert.equal(ab.data.type, 'Mobile');
  const prof = r.data.local.numberProfile;
  assert.equal(prof.lineType, 'mobile'); assert.equal(prof.evidence.filter((x) => x.field === 'lineType').length, 3);
  assert.deepEqual(prof.conflictingFields, ['carrier', 'providerLocation']); assert.match(prof.carrier, /AT&T Mobility LLC.*Verizon Wireless|Verizon Wireless.*AT&T Mobility LLC/);
  assert.match(prof.carrierReportedBy, /NumVerify/);
  assert.equal(prof.ported, 'unknown'); assert.match(prof.portedNote, /Not reported/);
  assert.ok(prof.evidence.some((x) => x.field === 'lineType' && x.source === 'Abstract phone validation' && x.asReported === 'Mobile'));
  assert.equal(prof.providersWithData, 3);
  assert.ok(r.data.local.entityLinks.some((l) => l.to.type === 'organization' && l.to.value === 'Verizon Wireless' && l.kind === 'provider'));
  assert.ok(calls.every((u) => !/\b(hlr|ss7)\b/i.test(u)));
});

test('phone: unconfigured keyed providers stay unknown, never negative', async () => {
  const { E } = engine({ local: { '/ftc-check': () => ({ status: 503, body: { error: 'x' } }) } });
  const r = plain(await E.run('phone', '+17025550100', { localOnly: false, useKeyed: true, getKey: async () => '', useFootprint: false }));
  for (const n of ['Abstract phone validation', 'NumVerify / APILayer number verification', 'Veriphone validation (static)'])
    assert.equal(r.data.sources.find((s) => s.name === n).status, 'not_configured');
  assert.equal(r.data.local.numberProfile.lineType, 'unknown');
  assert.match(r.data.local.numberProfile.unknownMeans, /no keyed phone provider ran/);
});

test('ip/domain: input auto-detection covers IPv4, IPv6, CIDR, URL, email, host:port and defanged forms', () => {
  return (async () => {
    const { E, calls } = engine();
    const kind = async (q) => { const r = plain(await E.run('ip', q, { localOnly: true })); return [r.query, r.data.local.inputKind, r.data.local.type, r]; };
    assert.deepEqual((await kind('8.8.8.8')).slice(0, 3), ['8.8.8.8', 'ipv4', 'ip']);
    assert.deepEqual((await kind('[2606:4700:4700::1111]:443')).slice(0, 3), ['2606:4700:4700::1111', 'ipv6', 'ip']);
    const c = await kind('192.0.2.77/24'); assert.deepEqual(c.slice(0, 3), ['192.0.2.0', 'cidr', 'ip']); assert.equal(c[3].data.local.cidr, '192.0.2.0/24'); assert.equal(c[3].data.local.addressScopeType, 'documentation');
    const u = await kind('https://Sub.Example.co.uk/path?q=1'); assert.deepEqual(u.slice(0, 3), ['sub.example.co.uk', 'url', 'domain']); assert.equal(u[3].data.local.registrableDomain, 'example.co.uk');
    assert.deepEqual((await kind('example.org/login')).slice(0, 3), ['example.org', 'url', 'domain']);
    const m = await kind('alice@Example.com'); assert.deepEqual(m.slice(0, 3), ['example.com', 'email', 'domain']); assert.ok(m[3].data.notes.some((n) => /mailbox itself is not/.test(n)));
    assert.deepEqual((await kind('example.com:8443')).slice(0, 3), ['example.com', 'domain', 'domain']);
    assert.deepEqual((await kind('hxxps://evil[.]example[.]net/x')).slice(0, 3), ['evil.example.net', 'url', 'domain']);
    assert.equal((await kind('10.1.2.3'))[3].data.local.addressScopeType, 'private');
    assert.equal((await kind('user.github.io'))[3].data.local.sharedPlatform, 'github.io');
    await assert.rejects(async () => { const r = await E.run('ip', 'not a host!', { localOnly: true }); if (r.error) throw Error(r.error); });
    assert.equal(calls.length, 0, 'local-only made no request');
  })();
});

const DOMAIN_ROUTES = (url) => {
  const u = new URL(url);
  if (u.hostname === 'dns.google') {
    const name = u.searchParams.get('name'), type = u.searchParams.get('type');
    const t = { A: 1, AAAA: 28, MX: 15, NS: 2, TXT: 16, CAA: 257, SOA: 6, CNAME: 5, PTR: 12 }[type];
    const data = {
      'example.com|A': ['93.184.215.14'], 'example.com|AAAA': ['2606:2800:21f:cb07:6820:80da:af6b:8b2c'],
      'example.com|MX': ['10 mail.example.com.', '0 .'.replace('0 .', '20 backup-mx.example.net.')],
      'example.com|NS': ['a.iana-servers.net.', 'b.iana-servers.net.'],
      'example.com|TXT': ['"v=spf1 include:_spf.example.net -all"', '"google-site-verification=abc"'],
      'example.com|CAA': ['0 issue "letsencrypt.org"'], 'example.com|SOA': ['ns.icann.org. noc.dns.icann.org. 1 7200 3600 1209600 3600'],
      '_dmarc.example.com|TXT': ['"v=DMARC1; p=reject; rua=mailto:d@example.com"'],
    }[name + '|' + type] || [];
    return { body: dohAnswer(name, t, data) };
  }
  if (u.hostname === 'cloudflare-dns.com') return { body: dohAnswer('example.com', 1, ['93.184.215.14']) };
  if (u.hostname === 'crt.sh') return { body: [
    { name_value: 'www.example.com\nexample.com', not_before: '2026-01-02T00:00:00', not_after: '2099-01-01T00:00:00' },
    { name_value: '*.dev.example.com', not_before: '2025-06-01T00:00:00', not_after: '2025-09-01T00:00:00' },
    { name_value: 'www.example.com', not_before: '2025-01-02T00:00:00', not_after: '2025-04-01T00:00:00' },
    { name_value: 'evil-example.com.attacker.test', not_before: '2025-01-02T00:00:00', not_after: '2025-04-01T00:00:00' },
  ] };
  if (u.hostname === 'stat.ripe.net' && u.pathname.includes('network-info')) return { body: { data: { prefix: '93.184.215.0/24', asns: ['15133'] } } };
  if (u.hostname === 'stat.ripe.net' && u.pathname.includes('as-overview')) return { body: { data: { holder: 'EDGECAST - Edgecast Inc.', announced: true } } };
  return null;
};

test('ip/domain: domain gets a ranked DNS set, SPF/DMARC, CT subdomains, registration and graph links', async () => {
  const local = { '/rdap-domain': (b) => ({ body: { rdapService: 'https://rdap.verisign.com/com/v1/', status: 200, data: { ldhName: 'EXAMPLE.COM', status: ['client transfer prohibited'], events: [{ eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' }, { eventAction: 'expiration', eventDate: '2099-08-13T04:00:00Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'RESERVED-Internet Assigned Numbers Authority']]] }], nameservers: [{ ldhName: 'A.IANA-SERVERS.NET' }], queried: b.domain } } }) };
  const { E, calls } = engine({ routes: DOMAIN_ROUTES, local });
  const r = plain(await E.run('ip', 'https://www.example.com/', { localOnly: false, useKeyed: false }));
  const L = r.data.local;
  assert.equal(r.query, 'www.example.com'); assert.equal(L.registrableDomain, 'example.com'); assert.equal(L.inputKind, 'url');
  const { E: E2 } = engine({ routes: DOMAIN_ROUTES, local });
  const r2 = plain(await E2.run('ip', 'example.com', { localOnly: false, useKeyed: false }));
  const d = r2.data.local.dns;
  assert.deepEqual(d.a, ['93.184.215.14']);
  assert.deepEqual(d.mx.map((x) => x.exchange), ['mail.example.com', 'backup-mx.example.net']);
  assert.deepEqual(d.ns, ['a.iana-servers.net', 'b.iana-servers.net']);
  assert.equal(d.spf.all, '-all'); assert.deepEqual(d.spf.includes, ['_spf.example.net']);
  assert.equal(d.dmarc.policy, 'reject');
  const subs = r2.data.local.subdomains.items.map((x) => x.name);
  assert.deepEqual(subs, ['www.example.com', 'dev.example.com'], 'ranked by certificate count; foreign names dropped');
  assert.equal(r2.data.local.registration.registrar, 'RESERVED-Internet Assigned Numbers Authority');
  assert.ok(r2.data.local.registration.daysUntilExpiry > 0);
  assert.equal(r2.data.local.resolvedNetworks[0].asn, 'AS15133'); assert.match(r2.data.local.resolvedNetworks[0].holder, /Edgecast/);
  const links = r2.data.local.entityLinks;
  for (const [type, value, label] of [['ip', '93.184.215.14', 'resolves to (A)'], ['domain', 'a.iana-servers.net', 'name server'], ['domain', 'mail.example.com', 'mail exchanger'], ['domain', 'www.example.com', 'subdomain'], ['organization', 'RESERVED-Internet Assigned Numbers Authority', 'registered via']])
    assert.ok(links.some((l) => l.to.type === type && l.to.value === value && l.label === label), label + ' ' + value);
  assert.ok(links.some((l) => l.from && l.from.value === '93.184.215.14' && l.to.type === 'asn' && l.to.value === 'AS15133'));
  // Existing source names and shapes that other code reads are kept.
  for (const n of ['DNS A', 'DNS AAAA', 'DNS MX', 'DNS NS', 'DNS TXT', 'DNS CAA', 'DNS SOA', 'DNS CNAME', 'Cloudflare DNS A', 'Certificate Transparency records', 'Domain registry RDAP'])
    assert.ok(r2.data.sources.some((s) => s.name === n), n);
  assert.ok(Array.isArray(r2.data.sources.find((s) => s.name === 'DNS A').data.records));
  assert.ok(calls.some((u) => /crt\.sh\/\?q=%25\.example\.com/.test(u)));
});

test('ip/domain: IP gets PTR, ASN with holder, approximate location and graph links; unconfigured keys stay unknown', async () => {
  const routes = (url) => {
    const u = new URL(url);
    if (u.hostname === 'ipwho.is') return { body: { success: true, ip: '1.1.1.1', country: 'Australia', region: 'Queensland', city: 'Brisbane', connection: { asn: 13335, org: 'Cloudflare, Inc.', isp: 'Cloudflare, Inc.' } } };
    if (u.hostname === 'dns.google' && u.searchParams.get('type') === 'PTR') { assert.equal(u.searchParams.get('name'), '1.1.1.1.in-addr.arpa'); return { body: dohAnswer('1.1.1.1.in-addr.arpa.', 12, ['one.one.one.one.']) }; }
    if (u.hostname === 'stat.ripe.net' && u.pathname.includes('network-info')) return { body: { data: { prefix: '1.1.1.0/24', asns: ['13335'] } } };
    if (u.hostname === 'stat.ripe.net' && u.pathname.includes('as-overview')) return { body: { data: { holder: 'CLOUDFLARENET - Cloudflare, Inc.', announced: true } } };
    return null;
  };
  const { E } = engine({ routes });
  const r = plain(await E.run('ip', '1.1.1.1', { localOnly: false, useKeyed: true, getKey: async () => '' }));
  const n = r.data.local.network;
  assert.deepEqual(n.reverseDns, ['one.one.one.one']);
  assert.equal(n.asn, 'AS13335'); assert.equal(n.conflictingFields, undefined);
  assert.equal(n.asnHolder, 'CLOUDFLARENET - Cloudflare, Inc.');
  assert.equal(n.prefix, '1.1.1.0/24');
  assert.equal(n.approximateLocation, 'Brisbane, Queensland, Australia');
  assert.equal(r.data.sources.find((s) => s.name === 'Shodan').status, 'not_configured');
  assert.equal(r.data.local.addressScopeType, 'public');
  const links = r.data.local.entityLinks;
  assert.ok(links.some((l) => l.to.type === 'domain' && l.to.value === 'one.one.one.one' && l.label === 'reverse DNS (PTR)'));
  assert.ok(links.some((l) => l.to.type === 'asn' && l.to.value === 'AS13335'));
  assert.ok(links.some((l) => l.to.type === 'location' && /Brisbane/.test(l.to.value)));
  assert.equal(r.data.sources.find((s) => s.name === 'IP geolocation (approximate)').data.city, 'Brisbane');
});

test('ip/domain: CIDR skips single-address providers and queries RDAP with the prefix', async () => {
  const seen = [];
  const { E } = engine({ routes: (url) => { seen.push(url); return null; } });
  const r = plain(await E.run('ip', '8.8.8.0/24', { localOnly: false, useKeyed: true, getKey: async () => 'k'.repeat(64) }));
  assert.equal(r.data.sources.find((s) => s.name === 'IP geolocation (approximate)').status, 'not_applicable');
  assert.equal(r.data.sources.find((s) => s.name === 'Shodan').status, 'not_applicable');
  assert.ok(seen.some((u) => u === 'https://rdap.arin.net/registry/ip/8.8.8.0/24'));
  assert.ok(seen.some((u) => u.includes('stat.ripe.net/data/network-info/data.json?resource=8.8.8.0%2F24')));
  assert.ok(!seen.some((u) => u.includes('api.shodan.io')));
});

test('ip/domain and phone: shipped sources keep the hooks other code depends on', () => {
  const src = ['frontend/modules/ip-domain.js', 'frontend/modules/phone.js', 'frontend/engine/phone-numbering.js'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n').replaceAll('__lattice_env.', '');
  assert.match(src, /type === "domain" \? waybackHistory\(ctx, host\) : Promise\.resolve\(\)/);
  assert.match(src, /ctx\.options\.subdomainScan === true \? subdomainProbe\(ctx, host\)/);
  assert.match(src, /Unknown \u2014 no entry in the bundled area-code reference/);
  assert.doesNotMatch(src, /\b(?:hlr|ss7)[-_ ]?(?:lookup|query|ping)\b/i);
  const a = src.indexOf('async function ftcPhoneCheck'), b = src.indexOf('async function phone(', a);
  assert.ok(a >= 0 && b > a && src.slice(a, b).includes('ctx.options.localOnly'));
});
