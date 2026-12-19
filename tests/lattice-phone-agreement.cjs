'use strict';
// Cross-provider phone agreement (shared/phone-agreement.js). Offline only:
// the Phone module runs in a node:vm realm with a mocked fetch; no request
// leaves the process. Synthetic 555 numbers only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const PA = require('../shared/phone-agreement.js');
const SX = require('../shared/score-explain.js');

const FILES = [
  'frontend/vendor/libphonenumber.js', 'frontend/loader.js', 'frontend/engine/phone-numbering.js',
  'frontend/engine/core-transport.js', 'frontend/engine/identifiers.js', 'frontend/providers/breach-context.js',
  'frontend/modules/ip-domain.js', 'frontend/modules/phone.js', 'frontend/engine/run.js', 'frontend/engine/bootstrap.js',
];
function engine(routes) {
  const calls = [];
  const sandbox = {
    console, URL, URLSearchParams, Headers, Response, AbortController, DOMException, TextEncoder, TextDecoder,
    setTimeout, clearTimeout, crypto: globalThis.crypto, performance,
    document: { querySelector: () => null },
    location: { protocol: 'http:', hostname: '127.0.0.1', href: 'http://127.0.0.1:3000/' },
    localStorage: { getItem: () => null, setItem() {} }, navigator: { language: 'en-US' },
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.LatticeRuntime = { hasLocalBackend: () => true };
  sandbox.OSINTv6 = { corsConfig: { enabled: true }, getKey: () => '' };
  sandbox.fetch = async (input, init = {}) => {
    const u = new URL(String(input), 'http://127.0.0.1:3000/');
    if (u.pathname === '/proxy') {
      const body = JSON.parse(init.body || '{}');
      calls.push(body.url);
      const r = routes(body.url);
      if (!r) return new Response('{"error":"fixture 404"}', { status: 404, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify(r.body), { status: r.status || 200, headers: { 'Content-Type': 'application/json' } });
    }
    calls.push(u.pathname);
    return new Response(JSON.stringify({ error: 'fixture unavailable' }), { status: 503 });
  };
  vm.createContext(sandbox);
  for (const f of FILES) vm.runInContext(read(f), sandbox, { filename: f });
  return { E: sandbox.LatticeEngine, calls, regions: sandbox.LatticeNanpRegions };
}
const plain = (x) => JSON.parse(JSON.stringify(x));
const KEYS = (ids) => async (id) => ids.includes(id) ? 'k'.repeat(32) : '';
const run = async (number, routes, ids) => { const { E, calls } = engine(routes); return { r: plain(await E.run('phone', number, { localOnly: false, useKeyed: true, getKey: KEYS(ids), useFootprint: false })), calls }; };
const field = (a, k) => a.fields.find((f) => f.field === k);

test('normalization: carrier names, line types and region parts', () => {
  for (const [a, b] of [['T-Mobile USA, Inc.', 'T-Mobile'], ['AT&T Mobility LLC', 'AT&T'], ['Cellco Partnership dba Verizon Wireless', 'Verizon'], ['Vodafone UK', 'Vodafone Limited'], ['EE Limited', 'EE'], ['Bandwidth.com CLEC, LLC', 'Bandwidth']])
    assert.ok(PA.carrierCompatible(a, b), a + ' / ' + b);
  for (const [a, b] of [['T-Mobile USA, Inc.', 'Verizon Wireless'], ['Vodafone UK', 'EE Limited'], ['AT&T Mobility LLC', 'Sprint Spectrum']])
    assert.ok(!PA.carrierCompatible(a, b), a + ' / ' + b);
  assert.deepEqual(['Mobile', 'cell_phone', 'FIXED_LINE', 'NonFixedVoIP', 'FIXED_LINE_OR_MOBILE', 'unknown', null].map(PA.lineType), ['mobile', 'mobile', 'landline', 'voip', 'landline_or_mobile', null, null]);
  assert.deepEqual(PA.regionParts('Manhattan, NY (United States)', ['United States']), ['manhattan', 'ny']);
});

test('mocked providers: country and validity agree, carrier conflicts are minor and may be ported', async () => {
  const routes = (url) => {
    if (url.includes('apilayer.net/api/validate')) return { body: { valid: true, country_name: 'United States of America', country_code: 'US', location: 'San Francisco', carrier: 'T-Mobile USA, Inc.', line_type: 'mobile' } };
    if (url.includes('api.veriphone.io')) return { body: { status: 'success', phone_valid: true, phone_type: 'mobile', phone_region: 'California', country: 'United States', country_code: 'US', carrier: 'T-Mobile', mode: 'static' } };
    if (url.includes('phonevalidation.abstractapi.com')) return { body: { phone: '14155550123', valid: true, country: { code: 'US', name: 'United States' }, location: 'California', type: 'VoIP', carrier: 'Verizon Wireless' } };
    return null;
  };
  const { r, calls } = await run('+14155550123', routes, ['numverify', 'veriphone', 'abstract']);
  const a = PA.forRun(r);
  assert.equal(a.schema, 'lattice-phone-agreement/1');
  assert.equal(a.answered, 4);
  assert.equal(field(a, 'validity').state, 'agree');
  assert.equal(field(a, 'country').state, 'agree');
  assert.equal(field(a, 'region').state, 'agree', 'San Francisco / California / offline 415 area agree');
  const c = field(a, 'carrier');
  assert.equal(c.state, 'conflict'); assert.equal(c.severity, 'minor'); assert.equal(c.mayBePorted, true); assert.match(c.note, /May be ported/);
  // T-Mobile spellings are grouped together, Verizon stands alone.
  const g = (src) => c.values.find((v) => v.source === src).group;
  assert.equal(g('NumVerify'), g('Veriphone')); assert.notEqual(g('Abstract'), g('NumVerify'));
  const lt = field(a, 'lineType');
  assert.equal(lt.state, 'conflict'); assert.equal(lt.severity, 'minor');
  assert.equal(a.summary, 'conflict'); assert.equal(a.severity, 'minor');
  assert.ok(calls.every((u) => !/\b(hlr|ss7)\b/i.test(u)));
});

test('unconfigured, erroring and missing providers are unknown, never negative or a conflict', async () => {
  const routes = (url) => {
    if (url.includes('apilayer.net/api/validate')) return { status: 500, body: { error: 'down' } };
    if (url.includes('api.veriphone.io')) return { body: { status: 'success', phone_valid: true, phone_type: 'fixed_line', phone_region: 'New York', country: 'United States', country_code: 'US', carrier: '', mode: 'static' } };
    return null;
  };
  const { r } = await run('+12125550123', routes, ['numverify', 'veriphone']);
  const a = PA.forRun(r);
  const st = Object.fromEntries(a.providers.map((p) => [p.source, p]));
  assert.equal(st.Abstract.answered, false); assert.match(st.Abstract.status, /not configured/);
  assert.equal(st.NumVerify.answered, false); assert.equal(st.Veriphone.answered, true);
  assert.equal(a.counts.conflict, 0);
  assert.equal(field(a, 'carrier').state, 'unknown', 'an empty carrier is unknown');
  assert.equal(field(a, 'validity').state, 'agree');
  assert.equal(field(a, 'region').state, 'agree');
  // Nothing keyed at all: offline-only fields are single source, never conflicts.
  const { r: r2 } = await run('+12125550123', () => null, []);
  const b = PA.forRun(r2);
  assert.equal(b.counts.conflict, 0); assert.equal(b.counts.agree, 0);
  assert.equal(field(b, 'country').state, 'single'); assert.equal(field(b, 'carrier').state, 'unknown');
  assert.equal(b.summary, 'single');
  assert.equal(PA.forRun({ source: 'email', data: {} }), null);
});

test('country and validity disagreements are major; +44 numbers compare against the offline area', async () => {
  const routes = (url) => {
    if (url.includes('apilayer.net/api/validate')) return { body: { valid: false, country_name: 'Isle of Man', country_code: 'IM', location: '', carrier: '', line_type: null } };
    if (url.includes('api.veriphone.io')) return { body: { status: 'success', phone_valid: true, phone_type: 'fixed_line', phone_region: 'London', country: 'United Kingdom', country_code: 'GB', carrier: 'BT', mode: 'static' } };
    return null;
  };
  const { r } = await run('+442079460123', routes, ['numverify', 'veriphone']);
  const a = PA.forRun(r);
  assert.equal(field(a, 'country').state, 'conflict'); assert.equal(field(a, 'country').severity, 'major');
  assert.equal(field(a, 'validity').state, 'conflict'); assert.equal(field(a, 'validity').severity, 'major');
  assert.equal(field(a, 'region').state, 'agree', 'London (Veriphone) agrees with the offline London prefix');
  assert.equal(field(a, 'carrier').state, 'single');
  assert.equal(a.severity, 'major');
});

test('Why?: support and caution lines with no points; scores and other explanations unchanged', async () => {
  const routes = (url) => url.includes('apilayer.net') ? { body: { valid: true, country_code: 'US', country_name: 'United States', location: 'New York', carrier: 'AT&T Mobility LLC', line_type: 'mobile' } }
    : url.includes('veriphone') ? { body: { status: 'success', phone_valid: true, phone_type: 'mobile', phone_region: 'New York', country: 'United States', country_code: 'US', carrier: 'Sprint Spectrum L.P.', mode: 'static' } } : null;
  const { r } = await run('+12125550123', routes, ['numverify', 'veriphone']);
  const before = SX.forRun(r, {});
  const after = SX.forRun(r, { phoneAgreement: PA });
  assert.deepEqual(after.slice(0, before.length), before);
  const ex = after.find((x) => x.kind === 'phone-agreement');
  assert.ok(ex && SX.valid(ex));
  assert.equal(ex.score, null); assert.equal(ex.basis, 'label');
  for (const e of ex.raised.concat(ex.lowered)) assert.equal(e.delta, null);
  assert.ok(ex.raised.some((e) => /^Support \(not scored\): Country agrees/.test(e.text)));
  assert.ok(ex.lowered.some((e) => /^Caution \(not scored\): Carrier .*AT&T.* vs .*Sprint.*minor, may be ported/.test(e.text)));
  assert.ok(ex.unknown.some((u) => /Abstract: API key not configured \(unknown, not negative\)/.test(u.text)));
  assert.ok(!ex.lowered.some((e) => /Abstract/.test(e.text)), 'an unconfigured provider never lowers');
  // Risk explanation (when present) is untouched by the agreement.
  const risk = { scored: true, score: 20, level: 'Moderate', hits: [{ title: 'Rule', points: 20 }], drivers: [] };
  assert.deepEqual(SX.forRun(r, { risk, phoneAgreement: PA })[0], SX.forRun(r, { risk })[0]);
});

test('exports: JSON (incl. redacted path), Markdown and HTML carry agreement; rendering is escaped', async () => {
  const routes = (url) => url.includes('apilayer.net') ? { body: { valid: true, country_code: 'US', country_name: 'United States', location: 'New York', carrier: '<img src=x onerror=alert(1)>', line_type: 'mobile' } } : null;
  const { r } = await run('+12125550123', routes, ['numverify']);
  globalThis.LatticePhoneAgreement = PA;
  try {
    const out = SX.withExplanations(r, []);
    assert.equal(out.phoneAgreement.schema, 'lattice-phone-agreement/1');
    assert.ok(out.phoneAgreement.fields.length === 5);
  } finally { delete globalThis.LatticePhoneAgreement; }
  const a = PA.forRun(r);
  const md = PA.markdownSection(a), html = PA.htmlSection(a), sec = PA.sectionHtml(a);
  assert.match(md, /^## Provider agreement/); assert.match(md, /not the subscriber\u2019s live location/);
  assert.match(md, /\\<img/);
  for (const h of [html, sec]) { assert.ok(!/<img/.test(h)); assert.match(h, /&lt;img/); }
  assert.match(sec, /class="lt-agree-badge" data-state="single"|class="lt-agree-badge" data-state="agree"/);
  // Wiring: redacted export goes through withWhy (score-explain withExplanations), Markdown and HTML include the section.
  assert.match(read('frontend/features/evidence-exports.js'), /redactExport\(__lattice_env\.withWhy\(r\)/);
  assert.match(read('frontend/workbench/exports-and-ai.js'), /LatticePhoneAgreement[^\n]*markdownSection\(PA\.forRun\(r\)\)/);
  assert.match(read('frontend/features/html-report.js'), /PA\.htmlSection\(PA\.forRun\(r\)\)/);
  assert.match(read('frontend/features/html-report.js'), /LatticePhoneAgreement\.EXPORT_CSS/);
});

test('wiring: registered asset, page script, renderer, styles; copy rules', () => {
  assert.equal(require('../server/frontend-assets.cjs')['/shared/phone-agreement.js'], 'shared/phone-agreement.js');
  const page = read('lattice.html');
  assert.ok(page.indexOf('src="shared/phone-agreement.js"') > 0 && page.indexOf('src="shared/phone-agreement.js"') < page.indexOf('src="shared/score-explain.js"'));
  const rr = read('frontend/workbench/result-renderer.js');
  assert.match(rr, /r\.source === "phone"[\s\S]{0,200}LatticePhoneAgreement[\s\S]{0,200}sectionElement/);
  assert.match(rr, /fromPhoneAgreement/);
  assert.match(read('frontend/styles/results.css'), /\.lt-agree-badge\[data-state="conflict"\]/);
  const src = read('shared/phone-agreement.js');
  assert.match(src, /not the subscriber\\u2019s live location/);
  assert.ok(!/\b(hlr|ss7)\b/i.test(src.replace(/No HLR\/SS7/g, '')), 'no network location lookups');
  // Never name the owner's area in new code, tests or copy.
  const banned = [Buffer.from('TWlzc291cmk=', 'base64').toString(), Buffer.from('S2Fuc2FzIENpdHk=', 'base64').toString(), String(800 + 16)];
  for (const f of ['shared/phone-agreement.js', 'tests/lattice-phone-agreement.cjs'])
    for (const b of banned) assert.ok(!read(f).includes(b), f + ' must not contain a banned term');
});

// ---------------------------------------------------------------- review
const LOC = (g, extra) => PA.localReports(Object.assign({ validNumberingPlanRange: true, numberingPlanType: 'FIXED_LINE_OR_MOBILE', numberingPlanLocation: g }, extra || {}));
const SF = { country: 'US', countryName: 'United States', area: 'San Francisco', region: 'California', regionCode: 'CA' };
const prov = (label, d) => PA.providerReports(d, label);
const cmp = (reports, opts) => Object.fromEntries(PA.compare(reports, opts).map((f) => [f.field, f]));

test('review: regions conflict only at state/province level; city vs state or two cities are not comparable', () => {
  const { regions } = engine(() => null);
  assert.equal(regions.CA, 'California', 'phone-numbering exposes the NANP region names');
  // Rate-centre city vs the area's principal city and state: not a conflict.
  let f = cmp([LOC(SF), prov('NumVerify', { countryCode: 'US', location: 'Sausalito' })]);
  assert.equal(f.region.state, 'unclear'); assert.match(f.region.note, /Not a conflict/); assert.equal(f.region.severity, undefined);
  // With a state-level match elsewhere, the city stays in the agreeing group.
  f = cmp([LOC(SF), prov('NumVerify', { countryCode: 'US', location: 'Sausalito' }), prov('Veriphone', { country_code: 'US', region: 'California' })]);
  assert.equal(f.region.state, 'agree');
  // A different state is a (minor) conflict: by code without names, by name with the page's table.
  f = cmp([LOC(SF), prov('Veriphone', { country_code: 'US', region: 'Austin, TX' })]);
  assert.equal(f.region.state, 'conflict'); assert.equal(f.region.severity, 'minor');
  assert.equal(cmp([LOC(SF), prov('Abstract', { country: { code: 'US' }, location: 'Texas' })], { regionNames: regions }).region.state, 'conflict');
  // Same city name, different states.
  f = cmp([prov('NumVerify', { countryCode: 'US', location: 'Portland, OR' }), prov('Veriphone', { country_code: 'US', region: 'Portland, ME' })]);
  assert.equal(f.region.state, 'conflict');
  // "Washington" for a DC number is ambiguous, never a conflict.
  f = cmp([LOC({ country: 'US', area: 'Washington', region: 'District of Columbia', regionCode: 'DC' }), prov('NumVerify', { countryCode: 'US', location: 'Washington' })], { regionNames: regions });
  assert.equal(f.region.state, 'agree');
  // Outside NANP two different place names are not comparable (no region level known).
  f = cmp([LOC({ country: 'GB', countryName: 'United Kingdom', area: 'London' }), prov('Abstract', { country: { code: 'GB', name: 'United Kingdom' }, location: 'England' })]);
  assert.equal(f.region.state, 'unclear');
});

test('review: dependencies, VoIP in a fixed-or-mobile range and carrier brands are not false conflicts', () => {
  // Offline plan says Puerto Rico; a provider reporting the parent country is less precise, not contradictory.
  let f = cmp([LOC({ country: 'PR', countryName: 'Puerto Rico', region: 'Puerto Rico', regionCode: 'PR' }), prov('NumVerify', { countryCode: 'US', country: 'United States' })]);
  assert.equal(f.country.state, 'agree');
  // Offline plan says GB and a provider says Isle of Man: still a major conflict.
  f = cmp([LOC({ country: 'GB', area: 'London' }), prov('NumVerify', { countryCode: 'IM' })]);
  assert.equal(f.country.state, 'conflict'); assert.equal(f.country.severity, 'major');
  // US/CA geographic ranges are FIXED_LINE_OR_MOBILE in the plan, VoIP numbers included.
  f = cmp([LOC(SF), prov('Abstract', { type: 'VoIP' })]);
  assert.equal(f.lineType.state, 'agree');
  for (const [a, b] of [['Metro by T-Mobile', 'T-Mobile USA, Inc.'], ['MetroPCS', 'T-Mobile'], ['Bell Mobility', 'Bell Canada'], ['Cricket Wireless', 'AT&T Mobility LLC'], ['New Cingular Wireless PCS, LLC', 'AT&T'], ['U.S. Cellular', 'United States Cellular Corp.']])
    assert.ok(PA.carrierCompatible(a, b), a + ' / ' + b);
  assert.ok(!PA.carrierCompatible('Metro by T-Mobile', 'Verizon Wireless'));
});

test('review: not-comparable state renders and explains as unknown, escaped, never a caution', () => {
  const reports = [LOC(SF), prov('NumVerify', { countryCode: 'US', location: '<b onmouseover=x>Sausalito</b>', carrier: '"><script>x</script>', lineType: 'x"onerror=1' })];
  const fields = PA.compare(reports);
  const a = { schema: PA.SCHEMA, note: PA.NOTE, number: '+14155550123', summary: 'single', severity: null, counts: { agree: 0, conflict: 0, single: 0, unclear: 0, unknown: 0 }, providers: [{ source: 'NumVerify', status: 'answered', answered: true }, { source: 'Abstract', status: 'error', answered: false }], answered: 1, fields };
  fields.forEach((x) => a.counts[x.state]++);
  assert.equal(a.counts.unclear, 1);
  assert.match(PA.summaryText(a), /1 not comparable/);
  const h = PA.sectionHtml(a);
  assert.match(h, /data-agree-field="region" data-state="unclear"/); assert.match(h, />Not comparable</);
  assert.ok(!/<script|<b onmouseover/.test(h)); assert.match(h, /&lt;script&gt;/);
  const md = PA.markdownSection(a);
  assert.ok(!/(^|[^\\])<(b|script)/.test(md)); assert.match(md, /\\<b onmouseover/);
  const ex = SX.fromPhoneAgreement(a, { phoneAgreement: PA });
  assert.ok(SX.valid(ex)); assert.equal(ex.score, null);
  assert.ok(ex.unknown.some((u) => /Numbering-plan region: .* not compared \(not a conflict\)/.test(u.text)));
  assert.ok(ex.unknown.some((u) => /Abstract: error \(unknown, not negative\)/.test(u.text)));
  assert.ok(!ex.lowered.some((e) => /region/i.test(e.text)));
  assert.match(ex.scoreText, /not comparable/);
});
