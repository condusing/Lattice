// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";


  /* ---------- Pivot: load a value into another module ---------- */
  // opts.run submits the lookup once the value is loaded (Leads > Look up).
  // Returns a promise of { ok, ran, reason }. A lookup that is still running
  // is waited for (and the wait announced) instead of the value being written
  // into whatever module that run is using; the newest pivot wins.
  var pendingPivot = null;
  __lattice_env.pivotTo = function pivotTo(moduleId, value, opts) {
    opts = opts || {};
    var token = {};
    pendingPivot = token;
    var wb = window.LatticeWorkbench;
    var busy = function () { return !!(wb && typeof wb.isRunning === 'function' && wb.isRunning()); };
    var label = __lattice_env.modLabel(moduleId);
    var text = String(value == null ? '' : value);
    return new Promise(function (resolve) {
      var started = Date.now(), announced = false;
      function finish(ok, ran, reason) { if (pendingPivot === token) pendingPivot = null; if (!ok && reason) __lattice_env.toast(reason, true); resolve({ ok: ok, ran: ran, reason: reason || '', announced: !ok && !!reason }); }
      function step() {
        if (pendingPivot !== token) return resolve({ ok: false, ran: false, reason: '' });
        if (moduleId === 'image' || moduleId === 'history') return finish(false, false, label + ' does not take a typed value.');
        if (!text.trim()) return finish(false, false, 'There is no value to look up.');
        var layout = __lattice_env.$('workbench-layout');
        if (!layout || layout.hidden) {
          if (Date.now() - started < 4000) return void setTimeout(step, 50);
          return finish(false, false, 'The workbench did not open.');
        }
        if (busy()) {
          if (!announced) { announced = true; __lattice_env.toast('A lookup is still running. ' + text + ' opens in ' + label + ' when it finishes.'); }
          if (Date.now() - started < 20 * 60 * 1000) return void setTimeout(step, 250);
          return finish(false, false, 'The running lookup did not finish, so ' + text + ' was not looked up.');
        }
        var nav = document.querySelector('#module-nav [data-module-id="' + moduleId + '"]');
        if (nav) nav.click(); else if (wb && typeof wb.select === 'function') wb.select(moduleId);
        if (wb && typeof wb.selected === 'function' && wb.selected() !== moduleId) return finish(false, false, 'Could not open ' + label + '.');
        setTimeout(load, 40);
      }
      function load() {
        if (pendingPivot !== token) return resolve({ ok: false, ran: false, reason: '' });
        var input = __lattice_env.$('target-input');
        var multi = moduleId === 'deep' || moduleId === 'text';
        if (multi) {
          // Deep Dive and Text read the multi-line area; fire input so seed
          // extraction refreshes.
          var area = __lattice_env.$('target-area');
          if (area) { area.value = text; area.dispatchEvent(new Event('input', { bubbles: true })); area.focus(); }
        } else if (input) {
          input.value = text;
          // Phone: refresh the validity hint and country picker for the value.
          if (moduleId === 'phone') input.dispatchEvent(new Event('blur'));
          input.focus();
          try { input.select(); } catch (e) {}
        }
        var panel = __lattice_env.$('search-panel');
        if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        var form = __lattice_env.$('scan-form');
        if (opts.run && !multi && input && input.value === text && form && !busy()) {
          __lattice_env.toast('Looking up ' + text + ' in ' + label + '.');
          var err = __lattice_env.$('form-error');
          if (typeof form.requestSubmit === 'function') form.requestSubmit(); else __lattice_env.$('scan-button').click();
          // The form rejects a value it cannot use with a visible error;
          // report that instead of claiming the lookup ran.
          return void setTimeout(function () {
            if (err && !err.hidden && err.textContent.trim() && !busy()) return finish(false, false, err.textContent.trim());
            finish(true, true);
          }, 120);
        }
        __lattice_env.toast('Loaded into ' + label + ' — review the source plan, then run.');
        finish(true, false);
      }
      step();
    });
  };

  __lattice_env.chip = function chip(kind, value) {
    var chipEl = document.createElement('span');
    chipEl.className = 'entity-chip';
    var code = document.createElement('code');
    code.textContent = value;
    code.title = value;
    chipEl.appendChild(code);
    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy';
    copyBtn.setAttribute('data-copy', value);
    chipEl.appendChild(copyBtn);
    var pivot = __lattice_env.PIVOT_BY_TYPE[kind];
    if (pivot) {
      var pb = document.createElement('button');
      pb.type = 'button';
      pb.className = 'chip-pivot';
      pb.textContent = '↗ ' + __lattice_env.modLabel(pivot);
      pb.title = 'Open in ' + __lattice_env.modLabel(pivot);
      pb.addEventListener('click', function () { __lattice_env.pivotTo(pivot, value); });
      chipEl.appendChild(pb);
    }
    return chipEl;
  };

  __lattice_env.mountEntitySection = function mountEntitySection(root, r) {
    if (!root || !r || r.source !== 'text') return;
    var ents = r.data && r.data.local && r.data.local.entities;
    if (!ents || typeof ents !== 'object') return;
    var total = 0;
    var sectionEl = document.createElement('div');
    sectionEl.className = 'result-section';
    var h3 = document.createElement('h3');
    h3.textContent = 'Extracted entities · candidates, not verified';
    var intro = document.createElement('p');
    intro.textContent = 'Everything below was matched locally; nothing was sent anywhere. Use the arrow buttons to investigate an identifier in another module.';
    sectionEl.appendChild(h3);
    sectionEl.appendChild(intro);
    var grid = document.createElement('div');
    grid.className = 'entity-grid';
    for (var g = 0; g < __lattice_env.ENTITY_GROUPS.length; g++) {
      var kind = __lattice_env.ENTITY_GROUPS[g][0], label = __lattice_env.ENTITY_GROUPS[g][1];
      var values = Array.isArray(ents[kind]) ? ents[kind] : [];
      if (!values.length) continue;
      total += values.length;
      var card = document.createElement('div');
      card.className = 'entity-card';
      var head = document.createElement('h4');
      head.textContent = label + ' · ' + values.length;
      var wrap = document.createElement('div');
      wrap.className = 'entity-values';
      for (var i = 0; i < values.length && i < 24; i++) wrap.appendChild(__lattice_env.chip(kind, String(values[i])));
      card.appendChild(head);
      card.appendChild(wrap);
      grid.appendChild(card);
    }
    if (!total) {
      var none = document.createElement('p');
      none.textContent = 'No recognized identifiers were found in this text.';
      sectionEl.appendChild(none);
    } else {
      sectionEl.appendChild(grid);
    }
    root.appendChild(sectionEl);
  };
    return function initializeSection() {


  __lattice_env.PIVOT_BY_TYPE = {
    emails: 'email', phones: 'phone', handles: 'username', domains: 'ip',
    urls: 'ip', ipv4: 'ip', ipv6: 'ip', bitcoin: 'crypto', ethereum: 'crypto',
    litecoin: 'crypto', dogecoin: 'crypto', monero: 'crypto', nano: 'crypto', solana: 'crypto', tron: 'crypto', ripple: 'crypto'
  };


  /* ---------- Entity section (Text module results) ---------- */
  __lattice_env.ENTITY_GROUPS = [
    ['emails', 'Email addresses'], ['phones', 'Phone numbers'], ['handles', 'Social handles'],
    ['domains', 'Domains'], ['urls', 'URLs'], ['ipv4', 'IPv4'], ['ipv6', 'IPv6'],
    ['bitcoin', 'Bitcoin'], ['ethereum', 'Ethereum'], ['litecoin', 'Litecoin'], ['dogecoin', 'Dogecoin'],
    ['coordinates', 'Coordinates'], ['ibans', 'IBANs'], ['uuids', 'UUIDs'], ['macs', 'MAC addresses'],
    ['monero', 'Monero (format only)'], ['nano', 'Nano'], ['solana', 'Solana'], ['tron', 'Tron'], ['ripple', 'XRP'],
    ['md5', 'MD5'], ['sha1', 'SHA-1'], ['sha256', 'SHA-256'], ['dates', 'Dates'], ['platforms', 'Platforms mentioned'], ['base64', 'Base64 blobs']
  ];
    };
  });
})(window.__LatticeFrontend);
