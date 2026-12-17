'use strict';
/*
 * Lattice investigations: persistence.
 *
 * One JSON value under lattice.investigations.v1 ({schema, investigations:
 * {caseId: Investigation}}) in LatticeStore (state.json through the loopback
 * server, or browser storage). Every change is a read-modify-write that is
 * verified by reading it back, so changes are saved as they happen and a
 * failed write never replaces good data. An unreadable store is reported and
 * left untouched.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./model.js'));
  else { var ns = root.LatticeInvestigations = root.LatticeInvestigations || {}; ns.store = factory(ns.model); }
})(typeof globalThis === 'object' ? globalThis : this, function (M) {
  var KEY = 'lattice.investigations.v1';

  /* opts: {storage (getItem/setItem), canWrite: () => bool, onSaved(status)} */
  function Store(opts) {
    this.storage = opts.storage;
    this.canWrite = opts.canWrite || function () { return true; };
    this.onStatus = opts.onStatus || function () {};
    this.status = { state: 'idle', at: null, error: null };
  }

  Store.prototype.readAll = function () {
    var raw;
    try { raw = this.storage.getItem(KEY); } catch (_) { return { ok: false, error: 'Storage is unavailable' }; }
    if (raw === null || raw === undefined) return { ok: true, data: { schema: M.SCHEMA, investigations: {} } };
    var data;
    try { data = JSON.parse(raw); } catch (_) { return { ok: false, error: 'The saved investigations could not be read; nothing was changed' }; }
    if (!data || typeof data !== 'object' || typeof data.investigations !== 'object' || Array.isArray(data.investigations)) return { ok: false, error: 'The saved investigations have an unexpected format; nothing was changed' };
    if (data.schema > M.SCHEMA) return { ok: false, error: 'The saved investigations come from a newer Lattice; they were not changed' };
    return { ok: true, data: data };
  };

  Store.prototype.get = function (id) {
    var r = this.readAll();
    if (!r.ok) return { ok: false, error: r.error };
    var inv = r.data.investigations[id] || null;
    if (inv) { var problems = M.validate(inv); if (problems.length) return { ok: false, error: 'This investigation failed validation (' + problems.slice(0, 3).join(', ') + '); it was not changed' }; }
    return { ok: true, investigation: inv };
  };

  Store.prototype.all = function () { var r = this.readAll(); return r.ok ? r.data.investigations : null; };

  Store.prototype._write = function (data) {
    if (!this.canWrite()) { this._status('read-only', 'Another Lattice window holds the editing lock; changes were not saved'); return false; }
    var value = JSON.stringify(data), original;
    try {
      original = this.storage.getItem(KEY);
      this.storage.setItem(KEY, value);
      if (this.storage.getItem(KEY) !== value) throw new Error('Write was not verified');
      this._status('saved', null);
      return true;
    } catch (e) {
      try { if (original !== undefined) { if (original === null) this.storage.removeItem && this.storage.removeItem(KEY); else this.storage.setItem(KEY, original); } } catch (_) {}
      this._status('error', /quota|exceed|413/i.test(String(e && e.message)) ? 'Storage is full; the change was not saved' : 'The change could not be saved');
      return false;
    }
  };

  Store.prototype._status = function (state, error) { this.status = { state: state, at: M.now(), error: error }; try { this.onStatus(this.status); } catch (_) {} };

  /* Open (or create by migrating the case) and return the investigation. */
  Store.prototype.open = function (caseRecord, savedRuns) {
    var r = this.readAll();
    if (!r.ok) return { ok: false, error: r.error };
    var inv = r.data.investigations[caseRecord.id];
    if (inv) {
      var problems = M.validate(inv);
      if (problems.length) return { ok: false, error: 'This investigation failed validation (' + problems.slice(0, 3).join(', ') + '); it was not changed' };
      if (caseRecord.title && inv.title !== caseRecord.title) { inv.title = M.text(caseRecord.title, 120); r.data.investigations[inv.id] = inv; this._write(r.data); }
      return { ok: true, investigation: inv, created: false };
    }
    inv = M.migrateCase(caseRecord, savedRuns || []);
    r.data.investigations[inv.id] = inv;
    var saved = this._write(r.data);
    return { ok: true, investigation: inv, created: true, saved: saved };
  };

  /* Apply fn(inv) and save. fn may throw to abort; the stored data is then unchanged. */
  Store.prototype.update = function (id, fn) {
    var r = this.readAll();
    if (!r.ok) return { ok: false, error: r.error };
    var inv = r.data.investigations[id];
    if (!inv) return { ok: false, error: 'Investigation not found' };
    var working = JSON.parse(JSON.stringify(inv)), result;
    try { result = fn(working); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
    var problems = M.validate(working);
    if (problems.length) return { ok: false, error: 'The change would leave the investigation invalid (' + problems.slice(0, 3).join(', ') + ')' };
    r.data.investigations[id] = working;
    if (!this._write(r.data)) return { ok: false, error: this.status.error };
    return { ok: true, investigation: working, result: result };
  };

  Store.prototype.remove = function (id) {
    var r = this.readAll(); if (!r.ok) return false;
    if (!r.data.investigations[id]) return true;
    delete r.data.investigations[id];
    return this._write(r.data);
  };

  /* Drop investigations whose case no longer exists. */
  Store.prototype.prune = function (caseIds) {
    var r = this.readAll(); if (!r.ok) return 0;
    var keep = {}; (caseIds || []).forEach(function (id) { keep[id] = true; });
    var gone = Object.keys(r.data.investigations).filter(function (id) { return !keep[id]; });
    if (!gone.length) return 0;
    gone.forEach(function (id) { delete r.data.investigations[id]; });
    return this._write(r.data) ? gone.length : 0;
  };

  return { KEY: KEY, Store: Store, create: function (opts) { return new Store(opts); } };
});
