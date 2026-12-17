// Private per-subsystem state survives only in feature closures, never on window.
(function () {
  'use strict';
  const groups = new Map();
  window.__LatticeFrontend = Object.freeze({
    register(name, factory) { if (!groups.has(name)) groups.set(name, []); groups.get(name).push(factory); },
    start(name) { const list=groups.get(name); if (!list) throw new Error('Missing frontend section: '+name); groups.delete(name); const state=Object.create(null); const initializers=list.map(factory=>factory(state)); for (const initialize of initializers) if (initialize() === false) break; },
    finish() { if (groups.size) throw new Error('Uninitialized frontend sections'); delete window.__LatticeFrontend; }
  });
})();
