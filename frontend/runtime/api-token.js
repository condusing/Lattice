/* Lattice API token on every same-origin request.
 *
 * The local server puts a per-launch API token in the page it serves. Routes
 * for keys and anonymity have always needed it; a server started with
 * LATTICE_HOST (Docker, a trusted LAN) needs it on every API call. This adds
 * the X-Lattice-Token header to same-origin fetch and XMLHttpRequest calls
 * that do not set it already. Requests to any other origin are left
 * untouched, so the token never leaves the Lattice server's own origin.
 * Pages without the token (opened as a file, fixture servers) are unchanged.
 */
(function (root) {
  "use strict";
  const doc = root.document;
  const token = doc && doc.querySelector('meta[name="lattice-api-token"]')?.content;
  if (!token || !/^[A-Za-z0-9_-]{20,}$/.test(token)) return;
  const HEADER = "X-Lattice-Token";
  function sameOrigin(u) { try { return new URL(String(u), root.location.href).origin === root.location.origin; } catch (_) { return false; } }
  const nativeFetch = root.fetch;
  if (typeof nativeFetch === "function") {
    root.fetch = function (input, init) {
      try {
        const isRequest = typeof Request !== "undefined" && input instanceof Request;
        const url = isRequest ? input.url : input;
        if (sameOrigin(url)) {
          const headers = new Headers((init && init.headers) || (isRequest ? input.headers : undefined));
          if (!headers.has(HEADER)) { headers.set(HEADER, token); init = Object.assign({}, init, { headers }); }
        }
      } catch (_) {}
      return nativeFetch.call(this, input, init);
    };
  }
  const XHR = root.XMLHttpRequest && root.XMLHttpRequest.prototype;
  if (XHR) {
    const open = XHR.open, set = XHR.setRequestHeader, send = XHR.send;
    XHR.open = function (method, url) { this.__latticeSame = sameOrigin(url); this.__latticeToken = false; return open.apply(this, arguments); };
    XHR.setRequestHeader = function (name, value) { if (String(name).toLowerCase() === HEADER.toLowerCase()) this.__latticeToken = true; return set.call(this, name, value); };
    XHR.send = function () { if (this.__latticeSame && !this.__latticeToken) { try { set.call(this, HEADER, token); } catch (_) {} } return send.apply(this, arguments); };
  }
})(window);
