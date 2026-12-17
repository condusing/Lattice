// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";

  __lattice_env.updateCompareChoices = function updateCompareChoices(pins) {
    if (!__lattice_env.compareA || !__lattice_env.compareB) return;
    [__lattice_env.compareA,__lattice_env.compareB].forEach(function(sel,index) {
      var prior=sel.value; sel.replaceChildren();
      pins.forEach(function(pin) { var opt=document.createElement('option'); opt.value=String(pin.id); opt.textContent=__lattice_env.modLabel(pin.module)+' · '+String(pin.query||'Result')+' · '+new Date(Number(pin.at)).toLocaleString(); sel.appendChild(opt); });
      if (pins.some(function(pin){return String(pin.id)===prior;})) sel.value=prior;
      else if (pins[index]) sel.value=String(pins[index].id);
      sel.disabled=pins.length<2;
    });
    __lattice_env.$('compare-pins').disabled=pins.length<2;
    if (pins.length >= 2 && __lattice_env.compareA.value === __lattice_env.compareB.value) {
      var other = pins.find(function(pin){return String(pin.id)!==__lattice_env.compareA.value;});
      if (other) __lattice_env.compareB.value=String(other.id);
    }
    __lattice_env.compareOutput.replaceChildren();
  };

  __lattice_env.comparePinnedRuns = function comparePinnedRuns() {
    var pins=__lattice_env.getPins(), a=pins.find(function(p){return String(p.id)===__lattice_env.compareA.value}), b=pins.find(function(p){return String(p.id)===__lattice_env.compareB.value});
    __lattice_env.compareOutput.replaceChildren();
    if (!a || !b || a.id===b.id) { __lattice_env.compareOutput.textContent='Choose two different pinned runs.'; return; }
    var table=document.createElement('table'); table.className='pin-compare-table';
    var header=document.createElement('tr'); ['Source','Run A status','Run B status'].forEach(function(t){var h=document.createElement('th');h.scope='col';h.textContent=t;header.appendChild(h)}); var head=document.createElement('thead');head.appendChild(header);table.appendChild(head);
    function grouped(pin) { var map=new Map(); ((pin.result.data && pin.result.data.sources)||[]).forEach(function(src){var name=String(src.name||'Unnamed source');if(!map.has(name))map.set(name,[]);map.get(name).push(String(src.status||'unknown').replace(/_/g,' '));});return map; }
    var left=grouped(a),right=grouped(b),names=Array.from(new Set(Array.from(left.keys()).concat(Array.from(right.keys())))).sort(function(x,y){return x.localeCompare(y)}),body=document.createElement('tbody');
    if(!names.length){var msg=document.createElement('p');msg.textContent='Neither run contains source records; compare their local analysis by opening each pin.';__lattice_env.compareOutput.appendChild(msg);return;}
    names.forEach(function(name){var tr=document.createElement('tr'); [name,left.has(name)?left.get(name).join(', '):'Not in this run',right.has(name)?right.get(name).join(', '):'Not in this run'].forEach(function(text){var td=document.createElement('td');td.textContent=text;tr.appendChild(td)});body.appendChild(tr)});table.appendChild(body);__lattice_env.compareOutput.appendChild(table);
  };

  __lattice_env.getPins = function getPins() {
    try {
      var rows = JSON.parse((window.LatticeStore || window.localStorage).getItem(__lattice_env.PIN_STORE) || '[]');
      return Array.isArray(rows) ? rows.filter(function (p) { return p && p.result && p.result.data; }) : [];
    } catch (e) { return []; }
  };

  __lattice_env.setPins = function setPins(list) {
    try { (window.LatticeStore || window.localStorage).setItem(__lattice_env.PIN_STORE, JSON.stringify(list.slice(0, __lattice_env.PIN_CAP))); } catch (e) { __lattice_env.toast('Could not save pin (storage full?)', true); }
  };

  __lattice_env.isPinned = function isPinned(id) {
    var pins = __lattice_env.getPins();
    for (var i = 0; i < pins.length; i++) if (String(pins[i].id) === String(id)) return true;
    return false;
  };

  __lattice_env.togglePin = function togglePin(r, btn) {
    var pins = __lattice_env.getPins(), id = String(r.id || r.startedAt);
    var without = pins.filter(function (p) { return String(p.id) !== id; });
    if (without.length !== pins.length) {
      __lattice_env.setPins(without);
      if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.textContent = 'Pin'; }
      __lattice_env.toast('Result unpinned');
    } else {
      without.unshift({ id: id, module: r.source, query: r.query, status: r.status, at: Date.now(), result: r });
      __lattice_env.setPins(without);
      if (btn) { btn.setAttribute('aria-pressed', 'true'); btn.textContent = 'Pinned'; }
      __lattice_env.toast('Result pinned — access it from the pinned strip');
    }
    __lattice_env.refreshPins();
  };

  __lattice_env.syncPinState = function syncPinState(r, btn) {
    if (!btn || !r) return;
    var pinned = __lattice_env.isPinned(r.id || r.startedAt);
    btn.setAttribute('aria-pressed', String(pinned));
    btn.textContent = pinned ? 'Pinned' : 'Pin';
  };

  __lattice_env.refreshPins = function refreshPins() {
    var row = __lattice_env.$('pins-row'), list = __lattice_env.$('pins-list');
    if (!row || !list) return;
    var pins = __lattice_env.getPins();
    row.hidden = pins.length === 0;
    __lattice_env.updateCompareChoices(pins);
    list.replaceChildren();
    for (var i = 0; i < pins.length; i++) {
      (function (pin) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'pin-card';
        var b = document.createElement('b');
        b.textContent = pin.query || __lattice_env.modLabel(pin.module) || 'Result';
        var small = document.createElement('small');
        small.textContent = __lattice_env.modLabel(pin.module) + ' · ' + String(pin.status || '').replace(/_/g, ' ') + ' · ' + new Date(Number(pin.at)).toLocaleDateString();
        var un = document.createElement('span');
        un.className = 'pin-unpin';
        un.textContent = '✕';
        un.title = 'Unpin';
        un.addEventListener('click', function (e) {
          e.stopPropagation();
          __lattice_env.setPins(__lattice_env.getPins().filter(function (p) { return String(p.id) !== String(pin.id); }));
          __lattice_env.refreshPins();
          __lattice_env.toast('Result unpinned');
        });
        card.appendChild(b); card.appendChild(small); card.appendChild(un);
        card.addEventListener('click', function () {
          var wb = window.LatticeWorkbench;
          if (!wb || typeof wb.renderResult !== 'function') { __lattice_env.toast('Workbench not ready', true); return; }
          if (wb.isRunning?.()) { __lattice_env.toast('Wait for the current lookup to finish before restoring a pin.', true); return; }
          var layout = __lattice_env.$('workbench-layout');
          if (layout && !layout.hidden) {
            var navBack = document.querySelector('#module-nav [data-module-id="' + pin.module + '"]');
            if (navBack) navBack.click();
            wb.renderResult(pin.result);
            window.LatticeInsights?.setViewedResult?.(pin.result);
            var results = __lattice_env.$('results');
            if (results) results.hidden = false;
            var empty = __lattice_env.$('empty-state');
            if (empty) empty.hidden = true;
            results && results.scrollIntoView({ behavior: 'smooth', block: 'start' });
            __lattice_env.toast('Pinned result restored');
          }
        });
        list.appendChild(card);
      })(pins[i]);
    }
    var latest = window.__latticeLatestResult;
    var currentBtn = document.querySelector('.result-head-pin');
    if (latest && currentBtn) __lattice_env.syncPinState(latest, currentBtn);
  };
    return function initializeSection() {


  /* ---------- Compare pinned runs without new lookups ---------- */
  __lattice_env.compareA = __lattice_env.$('compare-pin-a');
  __lattice_env.compareB = __lattice_env.$('compare-pin-b');
  __lattice_env.compareOutput = __lattice_env.$('pin-compare-output');

  if (__lattice_env.$('compare-pins')) __lattice_env.$('compare-pins').addEventListener('click', __lattice_env.comparePinnedRuns);


  /* ---------- Pinned results ---------- */
  __lattice_env.PIN_STORE = 'lattice.pins.v1';
  __lattice_env.PIN_CAP = 6;

  if (__lattice_env.$('pins-clear')) {
    __lattice_env.$('pins-clear').addEventListener('click', function () {
      __lattice_env.setPins([]);
      __lattice_env.refreshPins();
      __lattice_env.toast('All pins cleared');
    });
  }

  __lattice_env.refreshPins();
    };
  });
})(window.__LatticeFrontend);
