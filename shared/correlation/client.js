'use strict';
/*
 * Lattice correlation client. runInWorker(op, payload) runs an operation in a
 * dedicated worker so large graphs do not block the interface; when Workers
 * are unavailable (file:// pages, old browsers) or the worker fails to start,
 * the same operation runs on the main thread. Results are identical.
 */
(function (root) {
  var ns = root.LatticeCorrelation = root.LatticeCorrelation || {};
  var worker = null, broken = false, seq = 0, pending = Object.create(null);
  var TIMEOUT_MS = 60000;
  function workerUrl() {
    var s = root.document && root.document.querySelector('script[src$="shared/correlation/client.js"]');
    return s ? s.getAttribute('src').replace(/client\.js$/, 'worker.js') : 'shared/correlation/worker.js';
  }
  function start() {
    if (worker || broken) return worker;
    try {
      if (typeof root.Worker !== 'function' || (root.location && root.location.protocol === 'file:')) { broken = true; return null; }
      worker = new root.Worker(workerUrl());
      worker.onmessage = function (ev) { var m = ev.data || {}, p = pending[m.id]; if (!p) return; delete pending[m.id]; clearTimeout(p.timer); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error || 'Correlation failed')); };
      worker.onerror = function () { broken = true; var ids = Object.keys(pending); worker = null; ids.forEach(function (id) { var p = pending[id]; delete pending[id]; clearTimeout(p.timer); p.fallback(); }); };
    } catch (_) { broken = true; worker = null; }
    return worker;
  }
  function local(op, payload) { return new Promise(function (resolve, reject) { setTimeout(function () { try { resolve(ns.ops.run(op, payload)); } catch (e) { reject(e); } }, 0); }); }
  ns.runInWorker = function (op, payload) {
    var w = start();
    if (!w) return local(op, payload);
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      pending[id] = { resolve: resolve, reject: reject, fallback: function () { local(op, payload).then(resolve, reject); },
        timer: setTimeout(function () { if (pending[id]) { delete pending[id]; reject(new Error('Correlation timed out')); } }, TIMEOUT_MS) };
      try { w.postMessage({ id: id, op: op, payload: payload }); } catch (e) { delete pending[id]; local(op, payload).then(resolve, reject); }
    });
  };
  ns.workerState = function () { return worker ? 'worker' : broken ? 'main-thread' : 'idle'; };
})(typeof globalThis === 'object' ? globalThis : this);
