/* Lattice landing — hero case graph.
   A synthetic run that expands from one username, step by step, the way a
   real lookup fills the Workbench graph. Hover or focus any entity to inspect
   it. Respects prefers-reduced-motion (renders the finished graph at once).
   All values are reserved/example data (example.net, 203.0.113.0/24, AS64500). */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var host = document.getElementById('ld-hero-graph');
  if (!host) return;

  // category -> shape/glyph; colours come from CSS (--ent-*)
  var N = [
    { id: 'seed',  cat: 'identity',  shape: 'circle',  glyph: '@',  x: 300, y: 250, r: 30, label: 'rivera_a', type: 'Username', status: 'Starting point', via: 'You entered it', step: 0 },
    { id: 'gh',    cat: 'infra',     shape: 'square',  glyph: 'Ur', x: 165, y: 118, r: 19, label: 'github.com/rivera_a', type: 'Profile URL', status: 'Observed', via: 'GitHub profile API, HTTP 200', step: 1 },
    { id: 'rd',    cat: 'unknown',   shape: 'circle',  glyph: '?',  x: 135, y: 372, r: 16, label: 'reddit.com', type: 'Site check', status: 'Unknown, not a no', via: 'HTTP 429, rate limited', step: 1 },
    { id: 'mst',   cat: 'identity',  shape: 'circle',  glyph: '@',  x: 300, y: 430, r: 17, label: 'rivera_a on Mastodon', type: 'Alias', status: 'Candidate', via: 'WhatsMyName content marker', step: 2, cand: true },
    { id: 'em',    cat: 'contact',   shape: 'round',   glyph: 'Em', x: 470, y: 150, r: 21, label: 'a.rivera@example.net', type: 'Email address', status: 'Observed', via: 'Public GitHub commit', step: 2 },
    { id: 'dom',   cat: 'infra',     shape: 'hex',     glyph: 'Dn', x: 620, y: 80,  r: 19, label: 'example.net', type: 'Domain', status: 'Observed', via: 'MX and SPF records', step: 3 },
    { id: 'br',    cat: 'exposure',  shape: 'octagon', glyph: 'Br', x: 620, y: 250, r: 19, label: '2019 forum breach', type: 'Breach exposure', status: 'Exposure metadata', via: 'XposedOrNot: name, date, data categories', step: 3 },
    { id: 'gv',    cat: 'artifact',  shape: 'square',  glyph: 'Im', x: 455, y: 300, r: 15, label: 'Gravatar avatar', type: 'Image', status: 'Observed', via: 'Gravatar hash of the email', step: 3 },
    { id: 'ip',    cat: 'infra',     shape: 'hex',     glyph: 'IP', x: 660, y: 410, r: 18, label: '203.0.113.7', type: 'IP address', status: 'Observed', via: 'A record for example.net', step: 4 },
    { id: 'asn',   cat: 'infra',     shape: 'hex',     glyph: 'AS', x: 520, y: 455, r: 15, label: 'AS64500', type: 'Network', status: 'Observed', via: 'RDAP for 203.0.113.7', step: 5 },
    { id: 'wal',   cat: 'financial', shape: 'diamond', glyph: '₿',  x: 100, y: 228, r: 17, label: 'bc1qxy2k…fjhx0wlh', type: 'Bitcoin wallet', status: 'Candidate', via: 'Mentioned in the GitHub bio', step: 5, cand: true }
  ];
  var E = [
    ['seed', 'gh',  'profile',          'observed'],
    ['seed', 'rd',  'rate limited',     'unknown'],
    ['seed', 'mst', 'same handle',      'candidate'],
    ['gh',   'em',  'commit email',     'observed'],
    ['em',   'dom', 'mail domain',      'observed'],
    ['em',   'br',  'exposed in',       'exposure'],
    ['em',   'gv',  'avatar',           'observed'],
    ['dom',  'ip',  'resolves to',      'observed'],
    ['ip',   'asn', 'announced by',     'observed'],
    ['gh',   'wal', 'bio mentions',     'candidate']
  ];
  var LOG = [
    ['username', 'github.com/rivera_a', '200', 'observed'],
    ['username', 'reddit.com', '429', 'unknown'],
    ['username', 'Mastodon', 'marker', 'candidate'],
    ['profile', 'a.rivera@example.net', 'commit', 'observed'],
    ['email', 'example.net', 'MX', 'observed'],
    ['email', '2019 forum breach', 'metadata', 'exposure'],
    ['email', 'Gravatar avatar', '200', 'observed'],
    ['domain', '203.0.113.7', 'A', 'observed'],
    ['ip', 'AS64500', 'RDAP', 'observed'],
    ['profile', 'bc1q wallet', 'bio', 'candidate']
  ];

  // Sources tab: one row per source response, in the order E runs them
  // (row i appears when edge i lands). [source, request, code, returned, reads as, node]
  var SRC = [
    ['GitHub profile API', 'GET /users/rivera_a', '200', 'Profile github.com/rivera_a', 'observed', 'gh'],
    ['reddit.com', 'GET /user/rivera_a/about.json', '429', 'Rate limited, no answer', 'unknown', 'rd'],
    ['WhatsMyName', 'mastodon.social/@rivera_a', '200', 'Content marker matched', 'candidate', 'mst'],
    ['GitHub commits', 'Public commit search', '200', 'a.rivera@example.net', 'observed', 'em'],
    ['DNS', 'MX and TXT example.net', 'NOERROR', 'Mail domain example.net', 'observed', 'dom'],
    ['XposedOrNot', 'Breach check for the email', '200', '2019 forum breach: name, date, categories', 'exposure', 'br'],
    ['Gravatar', 'Avatar for the email hash', '200', 'Avatar image', 'observed', 'gv'],
    ['DNS', 'A example.net', 'NOERROR', '203.0.113.7', 'observed', 'ip'],
    ['RDAP', 'IP network 203.0.113.7', '200', 'AS64500', 'observed', 'asn'],
    ['GitHub profile API', 'Bio text', '200', 'bc1q wallet mentioned', 'candidate', 'wal']
  ];
  var READS = { observed: 'Observed', unknown: 'Unknown', candidate: 'Candidate', exposure: 'Exposure' };
  // Timeline tab: dated events the sources reported, oldest first. Each one
  // appears when the edge that reports it lands. [when, sort key, what, source, kind, edge, node]
  var TL = [
    ['Mar 2014', '2014-03', 'example.net registered', 'RDAP registration date', 'observed', 4, 'dom'],
    ['May 2016', '2016-05', 'GitHub account rivera_a created', 'GitHub profile API', 'observed', 0, 'gh'],
    ['Jun 2019', '2019-06', 'Forum breach includes the email', 'XposedOrNot breach date', 'exposure', 5, 'br'],
    ['Sep 2021', '2021-09', 'Commit signed a.rivera@example.net', 'GitHub public commit', 'observed', 3, 'em'],
    ['Nov 2022', '2022-11', 'rivera_a joins Mastodon', 'WhatsMyName, candidate only', 'candidate', 2, 'mst'],
    ['Feb 2024', '2024-02', 'Bio mentions a bc1q wallet', 'GitHub bio, candidate only', 'candidate', 9, 'wal'],
    ['Today', '9999-01', 'reddit.com check rate limited', 'HTTP 429, shown as unknown', 'unknown', 1, 'rd']
  ];

  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function shapePath(shape, r) {
    var pts = [], i, a;
    if (shape === 'hex') { for (i = 0; i < 6; i++) { a = Math.PI / 6 + i * Math.PI / 3; pts.push((Math.cos(a) * r).toFixed(1) + ',' + (Math.sin(a) * r).toFixed(1)); } return 'M' + pts.join('L') + 'Z'; }
    if (shape === 'octagon') { for (i = 0; i < 8; i++) { a = Math.PI / 8 + i * Math.PI / 4; pts.push((Math.cos(a) * r).toFixed(1) + ',' + (Math.sin(a) * r).toFixed(1)); } return 'M' + pts.join('L') + 'Z'; }
    if (shape === 'diamond') return 'M0,' + (-r) + 'L' + r + ',0L0,' + r + 'L' + (-r) + ',0Z';
    if (shape === 'square') { var s = r * .84; return 'M' + (-s) + ',' + (-s) + 'H' + s + 'V' + s + 'H' + (-s) + 'Z'; }
    if (shape === 'round') { var q = r * .88, c = r * .34; return 'M' + (-q + c) + ',' + (-q) + 'H' + (q - c) + 'Q' + q + ',' + (-q) + ' ' + q + ',' + (-q + c) + 'V' + (q - c) + 'Q' + q + ',' + q + ' ' + (q - c) + ',' + q + 'H' + (-q + c) + 'Q' + (-q) + ',' + q + ' ' + (-q) + ',' + (q - c) + 'V' + (-q + c) + 'Q' + (-q) + ',' + (-q) + ' ' + (-q + c) + ',' + (-q) + 'Z'; }
    return 'M' + (-r) + ',0A' + r + ',' + r + ' 0 1 0 ' + r + ',0A' + r + ',' + r + ' 0 1 0 ' + (-r) + ',0Z';
  }
  var byId = {}; N.forEach(function (n) { byId[n.id] = n; });

  var svg = el('svg', { viewBox: '30 50 660 440', role: 'img', 'aria-labelledby': 'ld-hg-title', class: 'hg-svg' });
  var title = el('title', { id: 'ld-hg-title' }, svg);
  title.textContent = 'Illustration: a username expands into a profile, an email address, its mail domain, a breach record, an IP address and its network, with candidate links shown dashed.';
  var defs = el('defs', {}, svg);
  var sh = el('filter', { id: 'hg-shadow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
  el('feDropShadow', { dx: '0', dy: '1', stdDeviation: '1.2', 'flood-opacity': '0.10' }, sh);
  el('feDropShadow', { dx: '0', dy: '4', stdDeviation: '5', 'flood-opacity': '0.08' }, sh);
  var glow = el('radialGradient', { id: 'hg-seed-glow' }, defs);
  el('stop', { offset: '0', class: 'hg-glow-a' }, glow); el('stop', { offset: '1', class: 'hg-glow-b' }, glow);
  el('circle', { cx: 300, cy: 250, r: 190, fill: 'url(#hg-seed-glow)', class: 'hg-glow' }, svg);
  var ringG = el('g', { class: 'hg-rings' }, svg);
  [90, 170, 250].forEach(function (r) { el('circle', { cx: 300, cy: 250, r: r }, ringG); });
  var gE = el('g', { class: 'hg-edges' }, svg), gL = el('g', { class: 'hg-elabels' }, svg), gN = el('g', { class: 'hg-nodes' }, svg);

  var edgeEls = E.map(function (e, i) {
    var a = byId[e[0]], b = byId[e[1]];
    var dx = b.x - a.x, dy = b.y - a.y, L = Math.sqrt(dx * dx + dy * dy), bend = Math.min(34, L * .14) * (i % 2 ? -1 : 1);
    var cx = (a.x + b.x) / 2 - dy / L * bend, cy = (a.y + b.y) / 2 + dx / L * bend;
    var path = el('path', { d: 'M' + a.x + ',' + a.y + 'Q' + cx.toFixed(1) + ',' + cy.toFixed(1) + ' ' + b.x + ',' + b.y, class: 'hg-edge hg-k-' + e[3] + ' hg-from-' + a.cat }, gE);
    var lx = (a.x + 2 * cx + b.x) / 4, ly = (a.y + 2 * cy + b.y) / 4;
    var lab = el('text', { x: lx.toFixed(1), y: (ly - 5).toFixed(1), class: 'hg-elabel' }, gL); lab.textContent = e[2];
    return { from: a, to: b, path: path, lab: lab, step: b.step };
  });
  edgeEls.forEach(function (x) { var len = x.path.getTotalLength ? x.path.getTotalLength() : 300; x.path.style.setProperty('--len', len.toFixed(0)); });

  var nodeEls = N.map(function (n) {
    var g = el('g', { class: 'hg-node hg-c-' + n.cat + (n.id === 'seed' ? ' hg-seed' : '') + (n.cand ? ' hg-cand' : ''), transform: 'translate(' + n.x + ',' + n.y + ')', tabindex: '0', role: 'button', 'aria-label': n.type + ': ' + n.label + ', ' + n.status }, gN);
    var inner = el('g', { class: 'hg-node-in' }, g);
    if (n.id === 'seed') { el('circle', { r: n.r + 12, class: 'hg-pulse' }, inner); }
    el('circle', { r: n.r + 7, class: 'hg-halo' }, inner);
    el('path', { d: shapePath('circle', n.r), class: 'hg-shape', filter: 'url(#hg-shadow)' }, inner);
    var gl = el('text', { class: 'hg-glyph', dy: '0.35em' }, inner); gl.textContent = n.glyph;
    var lb = el('text', { class: 'hg-label', y: n.r + 17 }, inner); lb.textContent = n.label;
    g.addEventListener('pointerenter', function () { inspect(n); });
    g.addEventListener('focus', function () { inspect(n); });
    g.addEventListener('click', function () { inspect(n, true); });
    return { n: n, g: g };
  });
  host.appendChild(svg);

  // Sources and Timeline panels share the graph's animation: each row is
  // revealed with the edge that reports it.
  var srcPanel = document.getElementById('ld-hg-panel-sources');
  var tlPanel = document.getElementById('ld-hg-panel-timeline');
  var srcRows = [], srcSum = null, tlItems = [];
  function hel(tag, cls, text, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; }
  if (srcPanel) {
    srcSum = hel('p', 'hgs-sum', '', srcPanel);
    var table = hel('table', 'hgs-table', null, srcPanel);
    var thr = hel('tr', null, null, hel('thead', null, null, table));
    ['Source', 'Code', 'Returned', 'Reads as'].forEach(function (h) { var th = hel('th', null, h, thr); th.scope = 'col'; });
    var tb = hel('tbody', null, null, table);
    SRC.forEach(function (r, i) {
      var tr = hel('tr', 'hgs-row hgs-' + r[4], null, tb);
      tr.tabIndex = 0; tr.dataset.edge = String(i);
      var td = hel('td', 'hgs-src', null, tr); hel('b', null, r[0], td); hel('small', null, r[1], td);
      hel('td', 'hgs-code', r[2], tr);
      hel('td', 'hgs-ret', r[3], tr);
      var st = hel('td', 'hgs-st', null, tr); hel('span', 'hgs-badge', READS[r[4]], st);
      var q = hel('span', 'hgs-wait', 'Queued', st); q.setAttribute('aria-hidden', 'true');
      var pick = function () { inspect(byId[r[5]]); };
      tr.addEventListener('pointerenter', pick); tr.addEventListener('focus', pick);
      srcRows.push(tr);
    });
  }
  if (tlPanel) {
    var ol = hel('ol', 'hgt-list', null, tlPanel);
    TL.slice().sort(function (a, b) { return a[1] < b[1] ? -1 : 1; }).forEach(function (t) {
      var li = hel('li', 'hgt-item hgt-' + t[4], null, ol);
      li.tabIndex = 0; li.dataset.edge = String(t[5]);
      hel('span', 'hgt-dot', null, li).setAttribute('aria-hidden', 'true');
      hel('time', 'hgt-when', t[0], li);
      var body = hel('div', 'hgt-body', null, li); hel('b', null, t[2], body); hel('small', null, t[3] + ' · ' + READS[t[4]], body);
      var pick = function () { inspect(byId[t[6]]); };
      li.addEventListener('pointerenter', pick); li.addEventListener('focus', pick);
      tlItems.push(li);
    });
    hel('p', 'hgt-empty', 'Dated events appear as sources report them.', tlPanel);
  }
  function revealRows(upTo) {
    var shown = { observed: 0, unknown: 0, candidate: 0, exposure: 0 }, n = 0;
    srcRows.forEach(function (tr, i) { var on = i <= upTo; tr.classList.toggle('hg-on', on); if (on) { n++; shown[SRC[i][4]]++; } });
    tlItems.forEach(function (li) { li.classList.toggle('hg-on', Number(li.dataset.edge) <= upTo); });
    if (tlPanel) tlPanel.classList.toggle('hgt-has', tlItems.some(function (li) { return li.classList.contains('hg-on'); }));
    if (srcSum) srcSum.textContent = n ? n + ' of ' + SRC.length + ' sources answered · ' + shown.observed + ' observed · ' + shown.candidate + ' candidate' + (shown.candidate === 1 ? '' : 's') + ' · ' + shown.exposure + ' exposure · ' + shown.unknown + ' unknown' : 'Waiting for the first source…';
  }

  // Graph / Sources / Timeline tabs.
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-hg-tab]'));
  var views = { graph: host, sources: srcPanel, timeline: tlPanel };
  function selectTab(name, focus) {
    tabs.forEach(function (t) {
      var on = t.dataset.hgTab === name;
      t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    Object.keys(views).forEach(function (k) {
      var v = views[k]; if (!v) return;
      if (k === 'graph') { v.classList.toggle('hg-off', name !== 'graph'); v.toggleAttribute('inert', name !== 'graph'); v.setAttribute('aria-hidden', name !== 'graph' ? 'true' : 'false'); }
      else { v.hidden = k !== name; if (k === name) { v.classList.remove('hg-enter'); void v.offsetWidth; v.classList.add('hg-enter'); } }
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { selectTab(t.dataset.hgTab); });
    t.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      var j = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
      selectTab(tabs[j].dataset.hgTab, true);
    });
  });

  // inspector + log
  var insp = document.getElementById('ld-hg-inspect');
  var log = document.getElementById('ld-hg-log');
  var stepOut = document.getElementById('ld-hg-step');
  var replay = document.getElementById('ld-hg-replay');
  function inspect(n, pin) {
    if (!insp) return;
    insp.className = 'ld-hg-inspect hg-c-' + n.cat;
    insp.innerHTML = '';
    function add(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; insp.appendChild(e); return e; }
    add('p', 'hgi-type', n.type);
    add('p', 'hgi-value', n.label);
    var dl = document.createElement('dl');
    [['Found by', n.via], ['Status', n.status]].forEach(function (r) { var d = document.createElement('div'); var dt = document.createElement('dt'); dt.textContent = r[0]; var dd = document.createElement('dd'); dd.textContent = r[1]; d.append(dt, dd); dl.appendChild(d); });
    insp.appendChild(dl);
    nodeEls.forEach(function (x) { x.g.classList.toggle('hg-active', x.n === n); });
    edgeEls.forEach(function (x) { x.path.classList.toggle('hg-near', x.from === n || x.to === n); x.lab.classList.toggle('hg-near', x.from === n || x.to === n); });
  }
  function addLog(i) {
    if (!log || !LOG[i]) return;
    var r = LOG[i], li = document.createElement('li'); li.className = 'hgl-' + r[3];
    var a = document.createElement('span'); a.className = 'hgl-from'; a.textContent = r[0];
    var b = document.createElement('span'); b.className = 'hgl-to'; b.textContent = r[1];
    var c = document.createElement('span'); c.className = 'hgl-code'; c.textContent = r[2];
    li.append(a, b, c); log.appendChild(li);
    while (log.children.length > 5) log.removeChild(log.firstChild);
  }

  var timers = [];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function showAll() {
    svg.classList.add('hg-done');
    nodeEls.forEach(function (x) { x.g.classList.add('hg-on'); });
    edgeEls.forEach(function (x) { x.path.classList.add('hg-on'); x.lab.classList.add('hg-on'); });
    if (log) { log.innerHTML = ''; for (var i = LOG.length - 5; i < LOG.length; i++) addLog(i); }
    if (stepOut) stepOut.textContent = N.length + ' entities, ' + E.length + ' links';
    revealRows(E.length - 1);
    inspect(byId.em);
  }
  function play() {
    timers.forEach(clearTimeout); timers = [];
    svg.classList.remove('hg-done');
    nodeEls.forEach(function (x) { x.g.classList.remove('hg-on', 'hg-active'); });
    edgeEls.forEach(function (x) { x.path.classList.remove('hg-on', 'hg-near'); x.lab.classList.remove('hg-on', 'hg-near'); });
    if (log) log.innerHTML = '';
    revealRows(-1);
    if (reduce) { showAll(); return; }
    var t = 250, count = 1;
    nodeEls[0].g.classList.add('hg-on'); inspect(byId.seed);
    if (stepOut) stepOut.textContent = '1 entity';
    E.forEach(function (e, i) {
      t += 520;
      timers.push(setTimeout(function () {
        var x = edgeEls[i]; x.path.classList.add('hg-on');
        timers.push(setTimeout(function () {
          x.lab.classList.add('hg-on');
          nodeEls.forEach(function (ne) { if (ne.n === x.to) ne.g.classList.add('hg-on'); });
          count++; addLog(i); revealRows(i);
          if (stepOut) stepOut.textContent = count + ' entities, ' + (i + 1) + (i ? ' links' : ' link');
        }, 380));
      }, t));
    });
    timers.push(setTimeout(function () { svg.classList.add('hg-done'); inspect(byId.em); }, t + 700));
  }
  if (replay) replay.addEventListener('click', play);

  // start when the hero is on screen (the landing can be hidden at load)
  var started = false;
  function start() { if (started) return; started = true; play(); }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting && host.offsetParent !== null) { start(); } }); }, { threshold: .25 });
    io.observe(host);
  } else { start(); }
  window.addEventListener('hashchange', function () { if ((location.hash === '' || location.hash === '#home') && host.offsetParent !== null) { started = false; setTimeout(start, 60); } });
})();
