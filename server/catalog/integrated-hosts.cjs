'use strict';

// The integrated catalogs are probe-only sources.  Keep their destinations
// separate from the general provider allowlist while deriving the exact host
// and approved username-subdomain suffix sets from the shipped snapshots.
let maigret = null, sherlock = null;
function load() { if (!maigret) { maigret = require('./upstream/maigret.json'); sherlock = require('./upstream/sherlock.json'); } }

function mergedMaigret(entry) {
  const base = entry && entry.engine && maigret.engines?.[entry.engine]?.site;
  return base ? { ...base, ...entry } : entry;
}
function records(source) {
  load();
  if (source === 'maigret') return Object.values(maigret.sites).map(mergedMaigret);
  return Object.entries(sherlock).filter(([name]) => name !== '$schema').map(([, entry]) => entry);
}
function expand(raw, entry) {
  return String(raw || '')
    .replaceAll('{urlMain}', String(entry.urlMain || ''))
    .replaceAll('{urlSubpath}', String(entry.urlSubpath || ''))
    .replaceAll('{username}', 'lattice-user')
    .replaceAll('{u}', 'lattice-user')
    .replaceAll('{}', 'lattice-user');
}
function hostOf(raw, entry) {
  try {
    const url = new URL(expand(raw, entry));
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return url.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}
const exactHosts = new Set();
const usernameSubdomainSuffixes = new Set();
// Built on first use: the full Maigret list is large, and the server should
// start without waiting for a host set that only catalog probes need.
let built = false;
function build() {
  if (built) return;
  built = true;
  for (const source of ['maigret', 'sherlock']) {
    for (const entry of records(source)) {
      for (const raw of [entry.url, entry.urlProbe]) {
        const host = hostOf(raw, entry);
        if (!host) continue;
        const dynamic = host.startsWith('lattice-user.') && host.split('.').length > 2;
        if (dynamic) usernameSubdomainSuffixes.add(host.slice('lattice-user.'.length));
        else exactHosts.add(host);
      }
    }
  }
}
function isAllowed(host) {
  build();
  const value = String(host || '').toLowerCase().replace(/\.$/, '');
  if (exactHosts.has(value)) return true;
  for (const suffix of usernameSubdomainSuffixes) {
    if (!value.endsWith(`.${suffix}`)) continue;
    const label = value.slice(0, -(suffix.length + 1));
    if (/^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9_])?$/i.test(label)) return true;
  }
  return false;
}
module.exports = { get exactHosts() { build(); return exactHosts; }, get usernameSubdomainSuffixes() { build(); return usernameSubdomainSuffixes; }, isAllowed };
