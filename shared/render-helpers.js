'use strict';
/*
 * Lattice render helpers shared by the result-section modules
 * (contradictions, phone-agreement, timeline, key-uids, wayback): HTML and
 * Markdown escaping, and turning a section's HTML string into one DOM
 * element. Node and browser (window.LatticeRenderHelpers). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LatticeRenderHelpers = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mdEsc(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\n+/g, ' '); }
  /* The first element of `html` parsed in `doc` (default: the page), or null without a document or markup. */
  function toElement(html, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !html) return null;
    var t = d.createElement('template'); t.innerHTML = html;
    return t.content.firstElementChild;
  }
  return { esc: esc, mdEsc: mdEsc, toElement: toElement };
});
