
(function () {
  'use strict';
  var KEY = 'lattice.theme.v1';
  var root = document.documentElement;
  function store() { try { return window.LatticeStore || window.localStorage; } catch (_) { return null; } }
  function read(st) { try { var v = st && st.getItem(KEY); return v === 'light' || v === 'dark' ? v : null; } catch (_) { return null; } }
  function write(v) { try { window.localStorage.setItem(KEY, v); } catch (_) {} try { if (window.LatticeStore) window.LatticeStore.setItem(KEY, v); } catch (_) {} }
  function syncControls(t) {
    var btns = document.querySelectorAll('#theme-toggle, [data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].textContent = t === 'dark' ? '☀' : '☾';
      btns[i].setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    }
    var m = document.querySelector('meta[name="color-scheme"]');
    if (m) m.setAttribute('content', t);
    var fav = document.querySelector('link[rel="icon"]');
    if (fav) {
      if (t === 'dark') { fav.setAttribute('href', 'branding/Lattice-icon-dark.png'); fav.setAttribute('type', 'image/png'); fav.removeAttribute('sizes'); }
      else { fav.setAttribute('href', 'branding/Lattice-icon.ico'); fav.removeAttribute('type'); }
    }
  }
  function apply(t) { root.setAttribute('data-lattice-theme', t); syncControls(t); }
  // In <head> the state.json bridge is not loaded yet, so boot from the
  // browser copy; the saved state is re-read once the page has loaded.
  var stored = read(store());
  if (!stored) { try { stored = read(window.localStorage); } catch (_) {} }
  // Boot without the icon flip: the brand icon should only animate on a real switch.
  root.classList.add('lt-boot');
  apply(stored || 'light');
  function ready() {
    var saved = window.LatticeStore ? read(window.LatticeStore) : null;
    if (saved && saved !== root.getAttribute('data-lattice-theme')) root.setAttribute('data-lattice-theme', saved);
    if (saved) { try { window.localStorage.setItem(KEY, saved); } catch (_) {} }
    syncControls(root.getAttribute('data-lattice-theme'));
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.remove('lt-boot'); }); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#theme-toggle, [data-theme-toggle]') : null;
    if (!b) return;
    var next = root.getAttribute('data-lattice-theme') === 'dark' ? 'light' : 'dark';
    write(next);
    apply(next);
    var icons = document.querySelectorAll('.lt-icon');
    for (var i = 0; i < icons.length; i++) {
      (function (el) { el.classList.remove('lt-anim'); void el.offsetWidth; el.classList.add('lt-anim'); setTimeout(function () { el.classList.remove('lt-anim'); }, 950); })(icons[i]);
    }
  });
})();
