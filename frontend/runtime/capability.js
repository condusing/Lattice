/* Lattice runtime capability contract.  Hostname alone is never enough. */
(function (root) {
  "use strict";
  const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
  const MARKER = 'meta[name="lattice-local-backend"][content="state-json"]';
  function isLoopbackLocation(loc) {
    return !!loc && loc.protocol === "http:" && LOOPBACK.has(String(loc.hostname || "").toLowerCase());
  }
  function hasLocalBackend(doc, loc) {
    const d = doc || root.document;
    const l = loc || root.location;
    return isLoopbackLocation(l) && !!d?.querySelector?.(MARKER);
  }
  root.LatticeRuntime = Object.freeze({
    markerSelector: MARKER,
    isLoopbackLocation,
    hasLocalBackend,
    isBrowserFixture: (doc, loc) => isLoopbackLocation(loc || root.location) && !hasLocalBackend(doc, loc),
  });
})(window);
