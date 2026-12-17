// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";

  __lattice_env.buildCommands = function buildCommands() {
    var cmds = [];
    var navItems = document.querySelectorAll('#module-nav [data-module-id]');
    for (var i = 0; i < navItems.length; i++) {
      (function (item) {
        var id = item.getAttribute('data-module-id');
        cmds.push({
          label: 'Go to ' + (item.textContent || '').replace(/\d+$/, '').trim(),
          hint: 'module',
          keywords: 'module open ' + id,
          run: function () { item.click(); }
        });
      })(navItems[i]);
    }
    if (__lattice_env.$('theme-toggle')) cmds.push({ label: 'Toggle light / dark theme', hint: 'appearance', keywords: 'theme dark light color', run: function () { __lattice_env.$('theme-toggle').click(); } });
    if (__lattice_env.$('settings-btn')) cmds.push({ label: 'Open settings', hint: 'settings', keywords: 'settings keys api', run: function () { __lattice_env.$('settings-btn').click(); } });
    if (__lattice_env.$('history-clear')) cmds.push({ label: 'Clear all search history', hint: 'history', keywords: 'history clear delete', run: function () { __lattice_env.$('history-clear').click(); } });
    cmds.push({ label: 'Export last result as JSON', hint: 'export', keywords: 'export json download result', run: function () { __lattice_env.exportLatest('json'); } });
    cmds.push({ label: 'Export last result as HTML report', hint: 'export', keywords: 'export html report download', run: function () { var r = window.__latticeLatestResult; if (r) __lattice_env.exportHtmlReport(r); else __lattice_env.toast('No result yet — run a lookup first', true); } });
    var homeLink = document.querySelector('.workbench-home');
    if (homeLink) cmds.push({ label: 'Back to home page', hint: 'navigation', keywords: 'home landing back', run: function () { homeLink.click(); } });
    return cmds;
  };

  __lattice_env.exportLatest = function exportLatest(kind) {
    var r = window.__latticeLatestResult;
    if (!r || !r.data) { __lattice_env.toast('No result yet — run a lookup first', true); return; }
    var blob, name;
    if (kind === 'json') { blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }); name = 'lattice-result.json'; }
    else return;
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    __lattice_env.toast('Downloaded ' + name);
  };

  __lattice_env.renderPalette = function renderPalette(filterText) {
    var f = String(filterText || '').trim().toLowerCase();
    __lattice_env.paletteItems = [];
    var all = __lattice_env.buildCommands();
    for (var i = 0; i < all.length; i++) {
      if (!f || (all[i].label + ' ' + (all[i].keywords || '')).toLowerCase().includes(f)) __lattice_env.paletteItems.push(all[i]);
    }
    __lattice_env.paletteIndex = __lattice_env.paletteItems.length ? 0 : -1;
    __lattice_env.paletteList.replaceChildren();
    if (!__lattice_env.paletteItems.length) {
      var emptyEl = document.createElement('div');
      emptyEl.className = 'palette-empty';
      emptyEl.textContent = 'No matching commands.';
      __lattice_env.paletteList.appendChild(emptyEl);
      return;
    }
    for (var j = 0; j < __lattice_env.paletteItems.length; j++) {
      (function (item, idx) {
        var el = document.createElement('button');
        el.type = 'button';
        el.className = 'palette-item';
        el.setAttribute('role', 'option');
        el.setAttribute('aria-selected', String(idx === __lattice_env.paletteIndex));
        var span = document.createElement('span');
        span.textContent = item.label;
        var small = document.createElement('small');
        small.textContent = item.hint || '';
        el.appendChild(span);
        el.appendChild(small);
        el.addEventListener('click', function () {
          __lattice_env.closePalette();
          try { item.run(); } catch (e) {}
        });
        __lattice_env.paletteList.appendChild(el);
      })(__lattice_env.paletteItems[j], j);
    }
  };

  __lattice_env.markSelection = function markSelection() {
    var kids = __lattice_env.paletteList.querySelectorAll('.palette-item');
    for (var i = 0; i < kids.length; i++) kids[i].setAttribute('aria-selected', String(i === __lattice_env.paletteIndex));
    if (kids[__lattice_env.paletteIndex] && kids[__lattice_env.paletteIndex].scrollIntoView) kids[__lattice_env.paletteIndex].scrollIntoView({ block: 'nearest' });
  };

  __lattice_env.openPalette = function openPalette() {
    if (!__lattice_env.palette) return;
    __lattice_env.renderPalette('');
    __lattice_env.palette.showModal();
    if (__lattice_env.paletteInput) { __lattice_env.paletteInput.value = ''; setTimeout(function () { __lattice_env.paletteInput.focus(); }, 30); }
  };

  __lattice_env.closePalette = function closePalette() { if (__lattice_env.palette && __lattice_env.palette.open) __lattice_env.palette.close(); };
    return function initializeSection() {


  /* ---------- Command palette (Ctrl+K) ---------- */
  __lattice_env.palette = __lattice_env.$('command-palette');
  __lattice_env.paletteInput = __lattice_env.$('palette-input');
  __lattice_env.paletteList = __lattice_env.$('palette-list');

  __lattice_env.paletteItems = [];
  __lattice_env.paletteIndex = 0;

  if (__lattice_env.palette && __lattice_env.paletteInput) {
    __lattice_env.paletteInput.addEventListener('input', function () { __lattice_env.renderPalette(__lattice_env.paletteInput.value); });
    __lattice_env.paletteInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!__lattice_env.paletteItems.length) return;
        __lattice_env.paletteIndex = (__lattice_env.paletteIndex + (e.key === 'ArrowDown' ? 1 : -1) + __lattice_env.paletteItems.length) % __lattice_env.paletteItems.length;
        __lattice_env.markSelection();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (__lattice_env.paletteItems[__lattice_env.paletteIndex]) { __lattice_env.closePalette(); try { __lattice_env.paletteItems[__lattice_env.paletteIndex].run(); } catch (err) {} }
      }
    });
    __lattice_env.palette.addEventListener('close', function () { __lattice_env.paletteList.replaceChildren(); });
  }

  document.addEventListener('keydown', function (e) {
    var layout = __lattice_env.$('workbench-layout');
    if (!layout || layout.hidden) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (__lattice_env.palette && __lattice_env.palette.open) __lattice_env.closePalette(); else __lattice_env.openPalette();
    }
  });


  window.LatticeUI = {
    toast: __lattice_env.toast,
    copyText: __lattice_env.copyText,
    pivotTo: __lattice_env.pivotTo,
    togglePin: __lattice_env.togglePin,
    syncPinState: __lattice_env.syncPinState,
    refreshPins: __lattice_env.refreshPins,
    mountEntitySection: __lattice_env.mountEntitySection,
    mountEntityMap: __lattice_env.mountEntityMap,
    enhanceCopyButtons: __lattice_env.enhanceCopyButtons,
    exportHtmlReport: __lattice_env.exportHtmlReport,
    exportRedacted: __lattice_env.exportRedacted,
    exportEvidenceBundle: __lattice_env.exportEvidenceBundle,
    openPalette: __lattice_env.openPalette
  };
  if (window.LatticeGraph) window.LatticeGraph.setPivot(__lattice_env.pivotTo);
    };
  });
})(window.__LatticeFrontend);
