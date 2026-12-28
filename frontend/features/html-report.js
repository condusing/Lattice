// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";


  /* ---------- HTML case report ---------- */
  __lattice_env.esc = function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  __lattice_env.valueBlock = function valueBlock(value) {
    if (value === null || value === undefined || value === '') return '<div class="v">Not available</div>';
    if (typeof value === 'boolean') return '<div class="v">' + (value ? 'Yes' : 'No') + '</div>';
    if (Array.isArray(value)) {
      if (!value.length) return '<div class="v">None</div>';
      // Truncation is explicit, never silent: the omitted count is shown and
      // the JSON export carries the complete list (fix spec §3).
      return value.slice(0, 40).map(function (x) { return __lattice_env.valueBlock(x); }).join('') +
        (value.length > 40 ? '<div class="v">… ' + (value.length - 40) + ' more entr' + (value.length - 40 === 1 ? 'y' : 'ies') + ' omitted in this report view; use the JSON export for the complete list.</div>' : '');
    }
    if (typeof value === 'object') {
      var vkeys = Object.keys(value);
      return '<table>' + vkeys.slice(0, 30).map(function (k) {
        return '<tr><th>' + __lattice_env.esc(k) + '</th><td>' + __lattice_env.valueBlock(value[k]) + '</td></tr>';
      }).join('') +
        (vkeys.length > 30 ? '<tr><th>…</th><td>' + (vkeys.length - 30) + ' more field' + (vkeys.length - 30 === 1 ? '' : 's') + ' omitted in this report view</td></tr>' : '') +
        '</table>';
    }
    return '<div class="v">' + __lattice_env.esc(value) + '</div>';
  };

  __lattice_env.statusClass = function statusClass(s) {
    if (s === 'ok') return 'ok';
    if (s === 'not_found' || s === 'empty') return 'empty';
    if (s === 'unavailable' || s === 'rate_limited' || s === 'cancelled') return 'warn';
    return 'muted';
  };

  __lattice_env.exportHtmlReport = function exportHtmlReport(r) {
    if (!r || !r.data) { __lattice_env.toast('No result to export', true); return; }
    var rows = r.data.sources || [];
    var counts = { ok: 0, empty: 0, warn: 0, muted: 0 };
    for (var i = 0; i < rows.length; i++) {
      var cls = __lattice_env.statusClass(rows[i].status);
      counts[cls === 'ok' ? 'ok' : cls === 'empty' ? 'empty' : cls === 'warn' ? 'warn' : 'muted']++;
    }
    var localKeys = Object.keys(r.data.local || {}).filter(function (k) { return k !== 'entities'; });
    var html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lattice case report — ' + __lattice_env.esc(r.query) + '</title><style>' +
      'body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1d1d1f;background:#f7f7f3;margin:0;padding:32px}' +
      '.wrap{max-width:880px;margin:auto;background:#fff;border:1px solid #dfe6dd;border-radius:14px;padding:34px 38px}' +
      'h1{font-size:24px;letter-spacing:-.03em;margin:0 0 4px}.sub{color:#727275;font-size:12px;margin:0 0 22px}' +
      '.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:#e5ece3;border:1px solid #e5ece3;border-radius:10px;overflow:hidden;margin:0 0 18px}' +
      '.stat{background:#f8fbf7;padding:12px}.stat b{font-size:19px;display:block}.stat span{font-size:10px;color:#8d8d90;text-transform:uppercase;letter-spacing:.06em}' +
      'h2{font-size:16px;margin:26px 0 10px;border-top:1px solid #e8eee5;padding-top:18px}' +
      '.note{background:#f2f7ef;border:1px solid #e8e8eb;color:#6f6f72;padding:11px 13px;border-radius:9px;font-size:12px}' +
      'table{width:100%;border-collapse:collapse;font-size:12.5px}th{text-align:left;color:#89898c;width:34%;font-weight:650;vertical-align:top;padding:7px 8px 7px 0}td{padding:7px 0;vertical-align:top;border-top:1px solid #eef2ec}' +
      '.src{border:1px solid #e8e8eb;border-radius:10px;margin:0 0 10px;overflow:hidden}.src>summary{padding:11px 13px;font-weight:650;cursor:default;display:flex;justify-content:space-between;gap:10px}' +
      '.src>div{padding:0 13px 13px}.pill{font-size:10px;font-weight:750;border-radius:20px;padding:4px 8px;white-space:nowrap}.pill.ok{color:#248a3d;background:#e6f4ea}.pill.empty{color:#737376;background:#eef1ee}.pill.warn{color:#8c7235;background:#faf2dd}.pill.muted{color:#808083;background:#f0f0f3}' +
      '.v{overflow-wrap:anywhere}.links a{color:#0071e3}' +
      '.lt-why-block{border:1px solid #e8e8eb;border-radius:10px;padding:10px 13px;margin:0 0 10px;font-size:12.5px}.lt-why-head{display:flex;justify-content:space-between;gap:10px;margin:0 0 4px}.lt-why-sect h5{margin:6px 0 2px;font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:#89898c}.lt-why-sect ul{margin:0;padding-left:18px}.lt-why-d{font-weight:700;margin-right:6px}.lt-why-items{display:block;color:#727275;overflow-wrap:anywhere}.lt-why-note{color:#727275;font-size:11.5px;margin:4px 0 0}' +
      '.foot{margin-top:26px;color:#9b9b9e;font-size:11px;border-top:1px solid #e8eee5;padding-top:14px}' +
      (window.LatticeContradictions ? window.LatticeContradictions.EXPORT_CSS : '') +
      (window.LatticePhoneAgreement ? window.LatticePhoneAgreement.EXPORT_CSS : '') +
      (window.LatticeTimeline ? window.LatticeTimeline.EXPORT_CSS : '') +
      (window.LatticeKeyUids ? window.LatticeKeyUids.EXPORT_CSS : '') +
      (window.LatticeWayback ? window.LatticeWayback.EXPORT_CSS : '') +
      '</style></head><body><div class="wrap">' +
      '<h1>Lattice case report</h1><p class="sub">' + __lattice_env.esc(__lattice_env.modLabel(r.source)) + ' · ' + __lattice_env.esc(r.query) + ' · generated ' + new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC · status ' + __lattice_env.esc(r.status) + '</p>' +
      '<div class="stats"><div class="stat"><b>' + counts.ok + '</b><span>Data returned</span></div><div class="stat"><b>' + counts.empty + '</b><span>No result</span></div><div class="stat"><b>' + counts.warn + '</b><span>Unavailable</span></div><div class="stat"><b>' + counts.muted + '</b><span>Not checked</span></div></div>' +
      '<div class="note">Source results are leads, not identity verification. Blocked, limited or unavailable checks do not prove a record is absent or private. This report reflects public-source responses at the time of the lookup only.</div>';
    if (localKeys.length) {
      html += '<h2>Local analysis</h2><table>';
      for (var lk = 0; lk < localKeys.length; lk++) html += '<tr><th>' + __lattice_env.esc(localKeys[lk]) + '</th><td>' + __lattice_env.valueBlock(r.data.local[localKeys[lk]]) + '</td></tr>';
      html += '</table>';
    }
    if (rows.length) {
      html += '<h2>Sources · ' + rows.length + '</h2>';
      for (var s = 0; s < rows.length; s++) {
        var src = rows[s];
        html += '<details class="src" open><summary><span>' + __lattice_env.esc(src.name) + '</span><span class="pill ' + __lattice_env.statusClass(src.status) + '">' + __lattice_env.esc(String(src.status).replace(/_/g, ' ')) + '</span></summary><div>';
        if (src.message) html += '<div class="v">' + __lattice_env.esc(src.message) + '</div>';
        if (src.data) html += __lattice_env.valueBlock(src.data);
        if (!src.message && !src.data) html += '<div class="v">No payload.</div>';
        html += '</div></details>';
      }
    }
    if (r.data.notes && r.data.notes.length) {
      html += '<h2>Important notes</h2>';
      for (var nt = 0; nt < r.data.notes.length; nt++) html += '<p class="v">' + __lattice_env.esc(r.data.notes[nt]) + '</p>';
    }
    if (r.data.links && r.data.links.length) {
      html += '<h2>Manual research links · not checked</h2><p class="links">';
      for (var ln = 0; ln < r.data.links.length; ln++) {
        var link=r.data.links[ln], href=null;
        try { var parsed=new URL(String(link.url)); if ((parsed.protocol==='https:'||parsed.protocol==='http:') && !parsed.username && !parsed.password) href=parsed.href; } catch (_) {}
        html += href ? '<a href="' + __lattice_env.esc(href) + '" target="_blank" rel="noopener noreferrer">' + __lattice_env.esc(link.name) + '</a> &nbsp; ' : '<span>' + __lattice_env.esc(link.name) + ' (unsafe link omitted)</span> &nbsp; ';
      }
      html += '</p>';
    }
    // Conflicts (shared/contradictions.js), values side by side.
    try { var CX = window.LatticeContradictions; if (CX) { var cxs = CX.htmlSection(CX.forRun(r).items); if (cxs) html += cxs; } } catch (_) {}
    try { var PA = window.LatticePhoneAgreement; if (PA) html += PA.htmlSection(PA.forRun(r)); } catch (_) {}
    try { var TL = window.LatticeTimeline; if (TL) html += TL.htmlSection(TL.forRun(r)); } catch (_) {}
    try { var KU = window.LatticeKeyUids; if (KU) html += KU.htmlSection(KU.forRun(r)); } catch (_) {}
    try { var WB = window.LatticeWayback; if (WB) html += WB.htmlSection(WB.forRun(r)); } catch (_) {}
    try { var SX = window.LatticeScoreExplain; if (SX) html += SX.htmlSection(SX.forRunWithGlobals(r)); } catch (_) {}
    html += '<div class="foot">Generated locally by Lattice ' + __lattice_env.esc(r.appVersion || '') + '. Every value above came from a public-source response or local parsing; verify before acting on it.</div></div></body></html>';
    var blob = new Blob([html], { type: 'text/html' });
    var a = document.createElement('a');
    var stampName = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob);
    a.download = 'lattice-report-' + String(r.source || 'scan').replace(/[^a-z0-9]+/gi, '-') + '-' + stampName + '.html';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    __lattice_env.toast('HTML report downloaded');
  };
    return function initializeSection() {
      // The report helpers, shared with the whole-case report
      // (frontend/features/case-report.js) so both escape and lay out values
      // the same way.
      window.LatticeReportKit = Object.freeze({ esc: __lattice_env.esc, valueBlock: __lattice_env.valueBlock, statusClass: __lattice_env.statusClass });
    };
  });
})(window.__LatticeFrontend);
