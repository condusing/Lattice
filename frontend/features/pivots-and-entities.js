// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";


  /* ---------- Pivot: load a value into another module ---------- */
  // opts.run submits the lookup once the value is loaded (Leads > Look up).
  __lattice_env.pivotTo = function pivotTo(moduleId, value, opts) {
    var layout = __lattice_env.$('workbench-layout');
    if (!layout || layout.hidden) return;
    if (moduleId === 'image' || moduleId === 'history') return;
    var nav = document.querySelector('#module-nav [data-module-id="' + moduleId + '"]');
    if (nav) nav.click();
    setTimeout(function () {
      var input = __lattice_env.$('target-input');
      if (moduleId === 'deep' || moduleId === 'text') {
        // Deep Dive and Text read the multi-line area; fire input so seed
        // extraction refreshes.
        var area = __lattice_env.$('target-area');
        if (area) { area.value = String(value); area.dispatchEvent(new Event('input', { bubbles: true })); area.focus(); }
      } else if (input) {
        input.value = String(value);
        input.focus();
        try { input.select(); } catch (e) {}
      }
      var panel = __lattice_env.$('search-panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      var form = __lattice_env.$('scan-form');
      var running = window.LatticeWorkbench && typeof window.LatticeWorkbench.isRunning === 'function' && window.LatticeWorkbench.isRunning();
      if (opts && opts.run && moduleId !== 'deep' && moduleId !== 'text' && input && input.value === String(value) && form && !running) {
        __lattice_env.toast('Looking up in ' + __lattice_env.modLabel(moduleId) + '.');
        if (typeof form.requestSubmit === 'function') form.requestSubmit(); else __lattice_env.$('scan-button').click();
        return;
      }
      __lattice_env.toast('Loaded into ' + __lattice_env.modLabel(moduleId) + ' — review the source plan, then run.');
    }, 40);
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
    litecoin: 'crypto', dogecoin: 'crypto', monero: 'crypto', solana: 'crypto', tron: 'crypto', ripple: 'crypto'
  };


  /* ---------- Entity section (Text module results) ---------- */
  __lattice_env.ENTITY_GROUPS = [
    ['emails', 'Email addresses'], ['phones', 'Phone numbers'], ['handles', 'Social handles'],
    ['domains', 'Domains'], ['urls', 'URLs'], ['ipv4', 'IPv4'], ['ipv6', 'IPv6'],
    ['bitcoin', 'Bitcoin'], ['ethereum', 'Ethereum'], ['litecoin', 'Litecoin'], ['dogecoin', 'Dogecoin'],
    ['coordinates', 'Coordinates'], ['ibans', 'IBANs'], ['uuids', 'UUIDs'], ['macs', 'MAC addresses'],
    ['monero', 'Monero (format only)'], ['solana', 'Solana'], ['tron', 'Tron'], ['ripple', 'XRP'],
    ['md5', 'MD5'], ['sha1', 'SHA-1'], ['sha256', 'SHA-256'], ['dates', 'Dates'], ['platforms', 'Platforms mentioned'], ['base64', 'Base64 blobs']
  ];
    };
  });
})(window.__LatticeFrontend);
