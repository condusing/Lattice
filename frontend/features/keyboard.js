
(function () {
  'use strict';
  /* Keyboard shortcuts: "/" focuses the search input, Ctrl+Enter runs the lookup. */
  document.addEventListener('keydown', function (e) {
    var input = document.getElementById('target-input');
    var layout = document.getElementById('workbench-layout');
    if (!input || !layout || layout.hidden) return;
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName || '');
    if (e.key === '/' && !typing) {
      e.preventDefault();
      input.focus();
      input.select && input.select();
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      var form = document.getElementById('scan-form');
      if (form && document.getElementById('search-panel') && !document.getElementById('search-panel').hidden) {
        if (typeof form.requestSubmit === 'function') form.requestSubmit();
        else form.dispatchEvent(new Event('submit', { cancelable: true }));
      }
    }
  });
})();
