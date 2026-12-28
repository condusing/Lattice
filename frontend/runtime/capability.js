/* Lattice runtime capability contract.  Hostname alone is never enough. */
(function (root) {
  "use strict";
  const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
  const MARKER = 'meta[name="lattice-local-backend"][content="state-json"]';
  function isLoopbackLocation(loc) {
    return !!loc && loc.protocol === "http:" && LOOPBACK.has(String(loc.hostname || "").toLowerCase());
  }
  // A server started with LATTICE_HOST (Docker, a trusted LAN) lists the exact
  // origins it answers on; the page counts as served by it only on one of them.
  function isServedOrigin(doc, loc) {
    const list = String(doc?.querySelector?.('meta[name="lattice-served-origins"]')?.content || "").split(/\s+/).filter(Boolean);
    return !!loc && (loc.protocol === "http:" || loc.protocol === "https:") && list.includes(String(loc.origin || ""));
  }
  function hasLocalBackend(doc, loc) {
    const d = doc || root.document;
    const l = loc || root.location;
    return (isLoopbackLocation(l) || isServedOrigin(d, l)) && !!d?.querySelector?.(MARKER);
  }
  root.LatticeRuntime = Object.freeze({
    markerSelector: MARKER,
    isLoopbackLocation,
    hasLocalBackend,
    isBrowserFixture: (doc, loc) => isLoopbackLocation(loc || root.location) && !hasLocalBackend(doc, loc),
  });
})(window);
