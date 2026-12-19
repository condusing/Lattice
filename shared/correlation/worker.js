'use strict';
/*
 * Lattice correlation worker. Runs graph analysis and cross-investigation
 * correlation off the main thread. Loaded only by client.js; every script it
 * imports is a same-origin asset listed in server/frontend-assets.cjs.
 */
/* global importScripts, self */
importScripts('../source-families.js', '../username-words.js', '../username-rarity.js', 'entities.js', 'relationships.js', 'graph.js', 'algorithms.js', 'rules.js', 'engine.js', 'ops.js');
self.onmessage = function (ev) {
  var msg = ev.data || {};
  try {
    var result = self.LatticeCorrelation.ops.run(msg.op, msg.payload);
    self.postMessage({ id: msg.id, ok: true, result: result });
  } catch (e) {
    self.postMessage({ id: msg.id, ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
};
