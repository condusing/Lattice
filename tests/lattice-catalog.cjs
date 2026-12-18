'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const frontendSource = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'catalog', 'username-catalog.js'), 'utf8');
const providerAdapters = require('../shared/provider-adapters.js');
const backend = require('../server/catalog/username.cjs');
const registry = require('../server/catalog/registry.cjs');

function loadFrontendTemplates() {
  const context = { window: { LatticeProviderAdapters: providerAdapters } };
  vm.runInNewContext(frontendSource, context);
  return JSON.parse(JSON.stringify(context.window.OSINT_SITES.username));
}

test('shipped frontend and backend username catalogs have identical entries and counts', () => {
  const frontendTemplates = loadFrontendTemplates();
  assert.deepEqual(backend.templates, frontendTemplates);
  assert.equal(backend.templates.length, 529);
  assert.equal(backend.eligibleTemplates.length, 521);
  const shippedNames = new Set(frontendTemplates.map((entry) => entry[0]));
  assert.equal(backend.templates.length - backend.eligibleTemplates.length, [...backend.apiNames].filter((name) => shippedNames.has(name)).length);
});

test('catalog registry derives public counts from the shipped catalog', () => {
  const entry = registry.getEntry('username.url-status');
  assert.equal(entry.templateCount, backend.templates.length);
  assert.equal(entry.eligibleTemplateCount, backend.eligibleTemplates.length);
  assert.match(entry.coverage, new RegExp(`${backend.templates.length} shipped username templates, ${backend.eligibleTemplates.length} eligible`));
  assert.equal(backend.usernameSubdomainSuffixes.size, 39);
});

test('every shipped template is accepted by the exact-host or approved subdomain probe policy', () => {
  for (const [, , template] of backend.templates) {
    const url = new URL(template.replaceAll('{u}', 'octocat'));
    assert.equal(registry.isAllowedProbeHost(url.hostname), true, `${template} was rejected`);
  }
  assert.equal(registry.isAllowedProbeHost('octocat.github.io'), true);
  assert.equal(registry.isAllowedProbeHost('octocat.example.invalid'), false);
  assert.equal(registry.isAllowedProbeHost('octocat.github.io.evil.example'), false);
  // The broader proxy remains exact-host only; this is not an unrestricted subdomain proxy.
  assert.equal(registry.isAllowedHost('octocat.github.io'), false);
});
test('integrated adapters are disclosed without expanding the general proxy allowlist',()=>{
  assert.equal(registry.getEntry('username.wmn').optIn,false,'WMN is automatic in the standalone Username module');
  assert.equal(registry.getEntry('email.holehe').optIn,false);
  assert.deepEqual(registry.getEntry('username.wmn').hosts,[]);assert.deepEqual(registry.getEntry('email.holehe').hosts,[]);
  for(const [id,defs,absence] of [['username.maigret','28,490 bundled definitions; 26,486 runnable',261],['username.sherlock','481 bundled definitions; 474 runnable',125]]){
    const e=registry.getEntry(id);
    assert.equal(e.optIn,false,`${id} is automatic in the standalone Username module`);
    assert.deepEqual(e.hosts,[],`${id} does not expand the proxy allowlist`);
    assert.match(e.coverage,new RegExp(defs.replace(/[,\\.]/g,(c)=>'\\'+c)),`${id} coverage distinguishes definitions from supported rules`);
    assert.match(e.coverage,new RegExp(`${absence} (?:marker-only rules|of those absence-only)`));
    assert.match(e.method,/not the (?:Maigret|Sherlock) engine/);
    assert.doesNotMatch(e.coverage+e.method+e.limitations,/secret|api[_-]?key|nvapi-|dfp_/i);
  }
});
