// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";

  __lattice_env.modLabel = function modLabel(id) {
    if (!__lattice_env.MODS) __lattice_env.MODS = (window.LatticeWorkbench && window.LatticeWorkbench.mods) || [];
    for (var i = 0; i < __lattice_env.MODS.length; i++) if (__lattice_env.MODS[i].id === id) return __lattice_env.MODS[i].label;
    return id;
  };

  __lattice_env.toast = function toast(message, warn) {
    var el = __lattice_env.$('lattice-toast');
    if (!el) return;
    el.textContent = String(message || '');
    el.className = 'lattice-toast' + (warn ? ' warn' : '');
    el.hidden = false;
    el.style.opacity = '1';
    if (__lattice_env.toastTimer) clearTimeout(__lattice_env.toastTimer);
    __lattice_env.toastTimer = setTimeout(function () {
      el.style.opacity = '0';
      setTimeout(function () { el.hidden = true; }, 220);
    }, 2400);
  };


  /* ---------- Clipboard ---------- */
  __lattice_env.copyText = function copyText(text) {
    var value = String(text == null ? '' : text);
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(value).then(function () { __lattice_env.toast('Copied to clipboard'); }, function () { __lattice_env.legacyCopy(value); });
    }
    __lattice_env.legacyCopy(value);
    return Promise.resolve();
  };

  __lattice_env.legacyCopy = function legacyCopy(value) {
    var ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    __lattice_env.toast(ok ? 'Copied to clipboard' : 'Copy failed — select the text manually', !ok);
  };

  /* Small copy buttons on rendered field values. */
  __lattice_env.enhanceCopyButtons = function enhanceCopyButtons(root) {
    if (!root || !root.querySelectorAll) return;
    var nodes = root.querySelectorAll('.field-value, .item-scalar');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.dataset.copyBound === '1' || el.querySelector('[data-copy]')) continue;
      var text = el.textContent || '';
      if (!text.trim() || /^(not available|no error \(0\))$/i.test(text.trim())) continue;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-field-btn';
      btn.textContent = 'Copy';
      btn.title = 'Copy this value';
      btn.setAttribute('data-copy', text.trim());
      el.appendChild(btn);
      el.dataset.copyBound = '1';
    }
  };
    return function initializeSection() {

  /* Advanced research UI: entity pivots and map, pinned results, command
     palette (Ctrl+K), copy-to-clipboard with toasts, and the HTML case
     report.  Runs after the workbench scripts; every hook is optional so the
     workbench keeps working if this layer fails to load. */
  __lattice_env.$ = function (id) { return document.getElementById(id); };

  __lattice_env.MODS = null;


  /* ---------- Toast ---------- */
  __lattice_env.toastTimer = null;

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-copy]') : null;
    if (!btn) return;
    e.preventDefault();
    __lattice_env.copyText(btn.getAttribute('data-copy'));
  });
    };
  });
})(window.__LatticeFrontend);
