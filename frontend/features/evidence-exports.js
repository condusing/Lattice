// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";


  /* ---------- Local, explicitly selected evidence exports ---------- */
  __lattice_env.redactExport = function redactExport(value, key) {
    var k = String(key || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (/^(?:lat|lon|lng|latdeg|londeg|lngdeg|latitude|longitude|gps|gpslatitude|gpslongitude|coordinate|coordinates|position|apikey|xapikey|authorization|password|secret|clientsecret|accesstoken|refreshtoken|sessiontoken|token|privatekey|cookie|setcookie)$/.test(k) || k.indexOf('gps') !== -1) return '[redacted]';
    if (Array.isArray(value)) return value.map(function (v) { return __lattice_env.redactExport(v, ''); });
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (name) { Object.defineProperty(out, name, { value: __lattice_env.redactExport(value[name], name), enumerable:true, configurable:true, writable:true }); });
      return out;
    }
    if (typeof value !== 'string') return value;
    return value.replace(/(?<![\d.])-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+(?!\d|\.\d)/g, '[coordinates redacted]')
      .replace(/(["']?(?:gpslatitude|gpslongitude|latitude|longitude|lat|lon|lng|coordinates?)["']?\s*[=:]\s*)(?:\[[^\]]*\]|["'][^"']*["']|-?\d+(?:\.\d+)?)/gi, '$1[redacted]')
      .replace(/\b\d{1,3}\s*°\s*\d{1,2}(?:\s*['′]\s*\d{1,2}(?:\.\d+)?\s*["″]?)?\s*[NSEW]\b/gi, '[coordinates redacted]')
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]');
  };

  __lattice_env.saveEvidenceFile = function saveEvidenceFile(name, text) {
    var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
    a.download=name; document.body.appendChild(a); a.click(); setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},400);
  };

  // Score explanations (shared/score-explain.js) are added before redaction,
  // so the same redaction pass covers their text too.
  __lattice_env.withWhy = function withWhy(r) {
    try { var SX = window.LatticeScoreExplain; return SX ? SX.withExplanations(r) : r; } catch (_) { return r; }
  };

  __lattice_env.exportRedacted = function exportRedacted(r) {
    try { __lattice_env.saveEvidenceFile('lattice-redacted.json', JSON.stringify({schema:'lattice-redacted-export/1', redaction:'Best effort: common coordinate patterns and credential field names only; review before sharing.', result:__lattice_env.redactExport(__lattice_env.withWhy(r),'')},null,2)); }
    catch (_) { __lattice_env.toast('Could not create redacted export',true); }
  };

  __lattice_env.exportEvidenceBundle = async function exportEvidenceBundle(r) {
    try {
      if (!window.crypto || !window.crypto.subtle) throw new Error('SHA-256 unavailable');
      var payload=JSON.stringify(r), bytes=new TextEncoder().encode(payload);
      var digest=await window.crypto.subtle.digest('SHA-256',bytes);
      var hash=Array.from(new Uint8Array(digest),function(x){return x.toString(16).padStart(2,'0')}).join('');
      var bundle={schema:'lattice-evidence-bundle/1', createdAt:new Date().toISOString(), payloadFormat:'application/json; utf-8', hashAlgorithm:'SHA-256', payloadSha256:hash, payload:payload, limitation:'Checksum covers the exact UTF-8 payload string only. It detects changes relative to a separately trusted checksum; it is not a signature, trusted timestamp, proof of source, or verification of the findings.'};
      __lattice_env.saveEvidenceFile('lattice-evidence-bundle.json',JSON.stringify(bundle,null,2));
    } catch (_) { __lattice_env.toast('Evidence bundle unavailable: SHA-256 or export failed',true); }
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
