/* Device-local storage bridge.  Direct-file mode uses browser storage; the
 * loopback package uses state.json through the local server and keeps the
 * state filename so existing history, cases, pins and settings remain usable.
 */
(function () {
  'use strict';
  const keys = new Set([
    'lattice.analytics.v1', 'lattice.historyPrefs.v1', 'lattice.cases.v1',
    'lattice.pins.v1', 'lattice.riskRules.v1', 'lattice.theme.v1', 'lattice.investigations.v1',
    'lattice.historyPins.v1', 'lattice.searchPrefs.v1', 'lattice.watchlist.v1',
  ]);
  // A loopback origin alone is not proof that the Lattice backend is present:
  // fixture servers and other local HTTP servers are intentionally browser-only.
  // The local proxy injects this marker into the document it serves.
  const isLocalServer = !!window.LatticeRuntime?.hasLocalBackend?.(document, location);
  function showWarning() {
    const show = () => {
      if (document.getElementById('local-storage-warning')) return;
      const box = document.createElement('div');
      box.id = 'local-storage-warning';
      box.setAttribute('role', 'alert');
      box.style.cssText = 'position:fixed;z-index:99999;top:0;left:0;right:0;padding:12px;background:#812e2e;color:#fff;text-align:center;font:14px system-ui';
      box.textContent = 'Local storage is unavailable. Existing data was not changed; recent changes may not be saved.';
      document.body.appendChild(box);
    };
    if (document.body) show(); else window.addEventListener('DOMContentLoaded', show, { once: true });
  }
  function call(method, url, value) {
    try {
      const request = new XMLHttpRequest();
      request.open(method, url, false);
      if (method === 'POST') request.setRequestHeader('Content-Type', 'application/json');
      request.send(value === undefined ? null : JSON.stringify(value));
      if (request.status !== 200) throw new Error('Local storage unavailable (HTTP ' + request.status + ').');
      return JSON.parse(request.responseText);
    } catch (e) { showWarning(); throw e; }
  }
  const browserStore = window.localStorage;
  window.LatticeStore = {
    backend: isLocalServer,
    getItem(key) {
      if (!isLocalServer || !keys.has(key)) return browserStore.getItem(key);
      return call('GET', '/local/storage?key=' + encodeURIComponent(key)).value;
    },
    setItem(key, value) {
      if (!isLocalServer || !keys.has(key)) return browserStore.setItem(key, value);
      call('POST', '/local/storage', { key, value: String(value) });
    },
    removeItem(key) {
      if (!isLocalServer || !keys.has(key)) return browserStore.removeItem(key);
      call('POST', '/local/storage', { key, value: null });
    },
  };
})();
