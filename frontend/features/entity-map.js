// Lattice advanced section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("advanced", function (__lattice_env) {
    "use strict";

  __lattice_env.collectMapEntities = function collectMapEntities(r) {
    if (r.source === 'text' && r.data && r.data.local && r.data.local.entities) {
      return r.data.local.entities;
    }
    var extract = window.LatticeEngine && window.LatticeEngine.extractEntities;
    if (!extract) return null;
    /* Provider endpoints and manual links are infrastructure, not subject
       identifiers; strip their hosts so the map stays about the target. */
    var infra = {};
    var sources = (r.data && r.data.sources) || [];
    for (var i = 0; i < sources.length; i++) {
      var ep = String(sources[i] && sources[i].endpoint || '');
      if (ep) { try { infra[new URL(ep).hostname.toLowerCase()] = true; } catch (e) {} }
    }
    var links = (r.data && r.data.links) || [];
    for (var j = 0; j < links.length; j++) {
      try { infra[new URL(links[j].url).hostname.toLowerCase()] = true; } catch (e) {}
    }
    /* Scan what the run returned about the subject only: the query, local
       analysis and the data of sources that answered. Prose (notes, caveats,
       provider messages, source names, endpoints) mentions reference sites
       such as standards bodies and would otherwise become fake entities. */
    var PROSE = /^(?:note|notes|caveat|message|explanation|honesty|privacy|precision|source|sources|reportedBy|.*ReportedBy|.*Note|confidenceKey|label|metadataSource|areaCodeSource|syntax|disclaimer|basis|unknownMeans|links|endpoint|name|log|provenanceLedger)$/;
    var subject = function (v, depth) {
      if (depth > 8 || v == null) return undefined;
      if (Array.isArray(v)) return v.slice(0, 400).map(function (x) { return subject(x, depth + 1); });
      if (typeof v !== 'object') return v;
      var o = {};
      for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && !PROSE.test(k)) o[k] = subject(v[k], depth + 1);
      return o;
    };
    var parts = [r.query || ''];
    try {
      parts.push(JSON.stringify(subject(r.data && r.data.local, 0) || {}));
      for (var si = 0; si < sources.length; si++) if (sources[si] && sources[si].status === 'ok' && sources[si].data) parts.push(JSON.stringify(subject(sources[si].data, 0)));
    } catch (e) {}
    var ents = extract(parts.join(' ').slice(0, 120000));
    var FILE_TLD = /\.(?:aspx?|php|html?|jsp|json|js|css|csv|xml|txt|pdf|png|jpe?g|gif|svg|zip|exe)$/i;
    var notInfra = function (v) {
      if (FILE_TLD.test(String(v))) return false;
      try { return !infra[new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v + '/').hostname.toLowerCase()]; } catch (e) { return true; }
    };
    if (ents.domains) ents.domains = ents.domains.filter(notInfra);
    // Outside the Phone module, bare digit runs in returned data are serials,
    // TTLs and counters far more often than phone numbers: keep only numbers
    // written in an explicit international or NANP format.
    if (ents.phones && r.source !== 'phone') ents.phones = ents.phones.filter(function (v) { return /^\s*\+\d/.test(v) || /^\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}$/.test(String(v).trim()); });
    if (ents.urls) ents.urls = ents.urls.filter(notInfra);
    return ents;
  };

  __lattice_env.mountEntityMap = function mountEntityMap(root, r) {
    if (!root || !r || !r.data) return;
    var ents = __lattice_env.collectMapEntities(r);
    if (!ents) return;
    var totalEntities=__lattice_env.MAP_ORDER.reduce(function(count,kind){return count+(Array.isArray(ents[kind])?ents[kind].length:0);},0);
    var picked = [];
    for (var o = 0; o < __lattice_env.MAP_ORDER.length && picked.length < 26; o++) {
      var kind = __lattice_env.MAP_ORDER[o];
      var values = Array.isArray(ents[kind]) ? ents[kind] : [];
      for (var i = 0; i < values.length && picked.length < 26; i++) picked.push([kind, String(values[i])]);
    }
    if (picked.length < 2) {
      if (r.source !== 'deep') __lattice_env.mountEntityGraph(root, r, ents, null);
      return;
    }
    var label = String(r.query || '');
    if (label.length > 26) label = label.slice(0, 26) + '…';
    var wrap = document.createElement('div');
    wrap.className = 'result-section';
    var h3 = document.createElement('h3');
    h3.textContent = 'Entity map · overview of identifiers in this result';
    var p = document.createElement('p');
    p.textContent = 'Pattern-matched candidates from this result, drawn for orientation. Nodes are unverified candidates, not confirmed relationships.' + (totalEntities>picked.length ? ' Showing the first '+picked.length+' of '+totalEntities+' candidates.' : '') + (picked.length>10 ? ' In dense maps, select a node or browse the list for its label.' : '');
    var mapBox = document.createElement('div');
    mapBox.className = 'entity-map';
    var W = Math.max(560, 40 + picked.length * 34), H = 300, cx = W / 2, cy = H / 2;
    var NS = 'http://www.w3.org/2000/svg';
    var svgEl = document.createElementNS(NS, 'svg');
    svgEl.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svgEl.setAttribute('width', '100%');
    var center = document.createElementNS(NS, 'circle');
    center.setAttribute('cx', cx); center.setAttribute('cy', cy); center.setAttribute('r', '14');
    center.setAttribute('class', 'em-center');
    svgEl.appendChild(center);
    var centerText = document.createElementNS(NS, 'text');
    centerText.setAttribute('x', cx); centerText.setAttribute('y', cy + 3.5);
    centerText.setAttribute('class', 'em-center-label');
    centerText.textContent = __lattice_env.modLabel(r.source || '').slice(0, 2).toUpperCase();
    svgEl.appendChild(centerText);
    var shownTypes = {};
    var selection=document.createElement('div');selection.className='entity-map-selection';selection.setAttribute('role','status');selection.setAttribute('aria-live','polite');selection.textContent='Select a candidate to see its full value. Candidates and links are not verified relationships.';
    var candidateList=document.createElement('details');candidateList.className='entity-map-candidates';var candidateSummary=document.createElement('summary');candidateSummary.textContent='Browse all '+picked.length+' displayed candidates';candidateList.appendChild(candidateSummary);var candidateButtons=document.createElement('div');candidateButtons.className='entity-map-candidates-list';candidateList.appendChild(candidateButtons);
    for (var n = 0; n < picked.length; n++) {
      var kind2 = picked[n][0], value = picked[n][1];
      var color = (__lattice_env.TYPE_STYLE[kind2] || ['#64748b', 'Other'])[0];
      shownTypes[kind2] = true;
      var angle = (n / picked.length) * Math.PI * 2 - Math.PI / 2;
      var rx = Math.min(W / 2 - 60, 60 + picked.length * 4.6), ry = 96;
      var x = cx + Math.cos(angle) * rx, y = cy + Math.sin(angle) * ry;
      var line = document.createElementNS(NS, 'line');
      line.setAttribute('x1', cx); line.setAttribute('y1', cy);
      line.setAttribute('x2', x); line.setAttribute('y2', y);
      line.setAttribute('class', 'em-link');
      svgEl.appendChild(line);
      var node = document.createElementNS(NS, 'circle');
      node.setAttribute('cx', x); node.setAttribute('cy', y); node.setAttribute('r', '5.5');
      node.setAttribute('fill', color);
      node.dataset.labelIndex=String(n);node.setAttribute('class', 'em-node');node.setAttribute('tabindex','0');node.setAttribute('role','button');node.setAttribute('aria-label',(__lattice_env.TYPE_STYLE[kind2] || [color,kind2])[1]+': '+value);node.setAttribute('aria-pressed','false');
      (function(kind,value,mark,edge){function choose(){svgEl.querySelectorAll('.em-node').forEach(function(x){x.classList.remove('is-selected');x.setAttribute('aria-pressed','false');});svgEl.querySelectorAll('.em-link').forEach(function(x){x.classList.remove('is-selected');});mark.classList.add('is-selected');mark.setAttribute('aria-pressed','true');edge.classList.add('is-selected');if(picked.length>10){svgEl.querySelectorAll('.em-node-label').forEach(function(x){x.textContent=x.dataset.owner===mark.dataset.labelIndex?(value.length>16?value.slice(0,15)+'…':value):'';});}selection.textContent=(__lattice_env.TYPE_STYLE[kind]||['',kind])[1]+': '+value+' — pattern-matched candidate, not a verified relationship.';}mark.addEventListener('click',choose);mark.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}});var b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=(__lattice_env.TYPE_STYLE[kind]||['',kind])[1]+': '+value;b.addEventListener('click',choose);candidateButtons.appendChild(b);})(kind2,value,node,line);
      var title = document.createElementNS(NS, 'title');
      title.textContent = (__lattice_env.TYPE_STYLE[kind2] || [color, kind2])[1] + ': ' + value;
      node.appendChild(title);
      svgEl.appendChild(node);
      var text = document.createElementNS(NS, 'text');
      text.setAttribute('x', x); text.setAttribute('y', y - 10);
      text.setAttribute('class', 'em-node-label');text.dataset.owner=String(n);
      text.setAttribute('fill', '#53685a');
      text.textContent = picked.length>10 ? '' : (value.length > 16 ? value.slice(0, 15) + '…' : value);
      svgEl.appendChild(text);
    }
    mapBox.appendChild(svgEl);
    var legend = document.createElement('div');
    legend.className = 'entity-map-legend';
    var seenLegend = {};
    for (var t = 0; t < __lattice_env.MAP_ORDER.length; t++) {
      var tk = __lattice_env.MAP_ORDER[t];
      if (!shownTypes[tk] || seenLegend[tk]) continue;
      seenLegend[tk] = true;
      var item = document.createElement('span');
      var dot = document.createElement('i');
      dot.style.background = (__lattice_env.TYPE_STYLE[tk] || ['#64748b'])[0];
      item.appendChild(dot);
      item.appendChild(document.createTextNode((__lattice_env.TYPE_STYLE[tk] || ['', tk])[1]));
      legend.appendChild(item);
    }
    mapBox.appendChild(legend);mapBox.appendChild(selection);mapBox.appendChild(candidateList);
    wrap.appendChild(h3); wrap.appendChild(p); wrap.appendChild(mapBox);
    if (r.source !== 'deep' && __lattice_env.mountEntityGraph(root, r, ents, wrap)) return;
    root.appendChild(wrap);
  };

  /* typed entity graph (Maltego-style) for every non-Deep-Dive result.
     The earlier radial map is kept as a collapsed "Radial overview". */
  __lattice_env.mountEntityGraph = function mountEntityGraph(root, r, ents, radialWrap) {
    var G = window.LatticeGraph;
    if (!G || !root || !r) return false;
    var graph = G.fromRun(r, ents);
    if (graph.nodes.length < 2) return false;
    var sec = document.createElement('div');
    sec.className = 'result-section lg-section';
    sec.id = 'entity-graph-section';
    var h3 = document.createElement('h3');
    h3.textContent = 'Entity graph · identifiers in this result';
    var p = document.createElement('p');
    p.textContent = 'Typed entities and the links this run reported. Select an entity for its properties and transforms; a transform only loads the value into a lookup form. Links record where a value appeared, not that identifiers belong together.';
    sec.appendChild(h3); sec.appendChild(p);
    G.mount(sec, graph, { height: 460, idPrefix: 'rg', onTransform: function (m, v) { __lattice_env.pivotTo(m, v); } });
    if (radialWrap) {
      var det = document.createElement('details');
      det.className = 'lg-radial';
      var sum = document.createElement('summary');
      sum.textContent = 'Radial overview';
      det.appendChild(sum);
      while (radialWrap.childNodes.length) det.appendChild(radialWrap.firstChild);
      var heading = det.querySelector('h3');
      if (heading) heading.remove();
      sec.appendChild(det);
    }
    root.appendChild(sec);
    return true;
  };
    return function initializeSection() {


  /* ---------- Entity map (all modules) ---------- */
  __lattice_env.TYPE_STYLE = {
    emails: ['#2563eb', 'Emails'], phones: ['#7c3aed', 'Phones'], handles: ['#0d9488', 'Handles'],
    domains: ['#b45309', 'Domains'], urls: ['#475569', 'URLs'], ipv4: ['#dc2626', 'IPv4'],
    ipv6: ['#dc2626', 'IPv6'], bitcoin: ['#ca8a04', 'Bitcoin'], ethereum: ['#6d28d9', 'Ethereum'],
    litecoin: ['#0f766e', 'Litecoin'], dogecoin: ['#ca8a04', 'Dogecoin'], coordinates: ['#db2777', 'Coordinates'],
    ibans: ['#65a30d', 'IBANs'], uuids: ['#64748b', 'UUIDs'], macs: ['#64748b', 'MACs'],
    md5: ['#9333ea', 'Hashes'], sha1: ['#9333ea', 'Hashes'], sha256: ['#9333ea', 'Hashes'], base64: ['#78716c', 'Base64']
  };

  __lattice_env.MAP_ORDER = ['emails', 'handles', 'phones', 'domains', 'ipv4', 'urls', 'bitcoin', 'ethereum', 'coordinates', 'sha256', 'sha1', 'md5', 'ipv6', 'litecoin', 'dogecoin', 'uuids', 'macs', 'ibans', 'base64'];
    };
  });
})(window.__LatticeFrontend);
