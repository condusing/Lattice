// Landing hero background: a living lattice drawn on one canvas behind the
// headline. Three depth layers drift at different speeds (parallax); nodes in
// a layer are joined by thin lines that fade with distance. One focal "case"
// node sits off to the side of the copy: the nearest front-layer nodes are
// tied to it, and pulses travel inward along those ties, so scattered sources
// visibly converge on one graph. On load the lattice assembles outward from
// that focal node. On a desktop pointer the layers lean toward the cursor.
//
// Performance: one requestAnimationFrame loop that stops while the tab is
// hidden or the hero is off screen, and drops to ~30 fps once the intro is
// over and the pointer is idle; device pixel ratio capped at 2; the node
// count scales with the hero's area (fewer on phones). The canvas is
// absolutely positioned, so it never moves the layout. Under
// prefers-reduced-motion it draws a single static, fully assembled frame.
// Colours come from the theme tokens and follow the light / graphite dark
// switch.
(function () {
  'use strict';
  var hero = document.querySelector('#landing-page .ld-hero');
  if (!hero || hero.querySelector('.ld-hero-accent')) return;
  var canvas = document.createElement('canvas');
  canvas.className = 'ld-hero-accent';
  canvas.setAttribute('aria-hidden', 'true');
  var ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  hero.prepend(canvas);

  var root = document.documentElement;
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var fineMq = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;
  var LAYERS = [
    { depth: 0.38, share: 0.40, link: 125, speed: 0.35, size: 1.4, alpha: 0.5 },
    { depth: 0.68, share: 0.35, link: 150, speed: 0.6, size: 2, alpha: 0.78 },
    { depth: 1.0, share: 0.25, link: 180, speed: 0.9, size: 2.6, alpha: 1 }
  ];
  var W = 0, H = 0, dpr = 1, nodes = [], pulses = [], colors = null;
  var running = false, raf = 0, last = 0, lastDraw = 0, nextPulse = 0, onScreen = true, t0 = performance.now();
  var seed = { x: 0, y: 0, sx: 0, sy: 0, glow: 0 }, ties = [], lastPointer = 0, intro = 1.7;
  var ptr = { x: 0, y: 0, tx: 0, ty: 0, px: -1e4, py: -1e4, active: false };

  function rand(a, b) { return a + Math.random() * (b - a); }
  function parse(c, fb) {
    c = (c || '').trim();
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    if (m) { var h = m[1]; if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
    m = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(c);
    return m ? [+m[1], +m[2], +m[3]] : fb;
  }
  function rgb(a) { return 'rgb(' + a[0] + ',' + a[1] + ',' + a[2] + ')'; }
  function readColors() {
    var cs = getComputedStyle(hero), dark = root.getAttribute('data-lattice-theme') === 'dark';
    var accent = parse(cs.getPropertyValue('--accent'), [0, 113, 227]);
    var text = parse(cs.getPropertyValue('--text'), [29, 29, 31]);
    var text2 = parse(cs.getPropertyValue('--text-2'), [110, 110, 115]);
    var strong = parse(cs.getPropertyValue('--accent-strong'), accent);
    colors = dark
      ? { node: rgb(text), edge: rgb(text2), pulse: rgb(strong), seed: rgb(strong), nodeA: 0.62, edgeA: 0.42, pulseA: 0.9 }
      : { node: rgb(accent), edge: rgb(accent), pulse: rgb(accent), seed: rgb(accent), nodeA: 0.62, edgeA: 0.42, pulseA: 0.8 };
  }

  function build() {
    var area = W * H, mobile = W < 640;
    var total = Math.round(area / (mobile ? 6200 : 6800));
    total = Math.max(mobile ? 26 : 48, Math.min(mobile ? 40 : 120, total));
    nodes = []; pulses = [];
    LAYERS.forEach(function (L, li) {
      var n = Math.max(6, Math.round(total * L.share));
      for (var i = 0; i < n; i++) {
        nodes.push({ layer: li, x: rand(-0.08, 1.08) * W, y: rand(-0.1, 1.1) * H,
          vx: rand(-1, 1) * 6 * L.speed, vy: rand(-1, 1) * 4 * L.speed,
          phase: rand(0, Math.PI * 2), glow: 0, sx: 0, sy: 0, born: 0 });
      }
    });
    placeSeed();
    // A loose constellation around the focal node: front-layer nodes tethered
    // to home positions on a ring, so the case reads as a cluster of sources.
    var ring = mobile ? 6 : 12;
    for (var c = 0; c < ring; c++) {
      var ang = (c / ring) * Math.PI * 2 + rand(-0.25, 0.25), rad = (mobile ? rand(46, 120) : rand(70, 230));
      var hx = seed.x + Math.cos(ang) * rad, hy = seed.y + Math.sin(ang) * rad * 0.78;
      nodes.push({ layer: 2, x: hx, y: hy, hx: hx, hy: hy, vx: rand(-1, 1) * 3, vy: rand(-1, 1) * 2,
        phase: rand(0, Math.PI * 2), glow: 0, sx: 0, sy: 0, born: 0, tether: true });
    }
    // Assemble outward from the focal node: nearer nodes appear first.
    var far = Math.hypot(Math.max(seed.x, W - seed.x), Math.max(seed.y, H - seed.y)) || 1;
    for (var k = 0; k < nodes.length; k++) nodes[k].born = 0.15 + 1.05 * Math.hypot(nodes[k].x - seed.x, nodes[k].y - seed.y) / far + rand(0, 0.12);
  }

  // The focal node sits beside the copy: right of centre on wide screens,
  // top right on phones, where the headline leaves room.
  function placeSeed() {
    if (W < 640) { seed.x = W * 0.84; seed.y = Math.min(H * 0.1, 64); }
    else if (W < 980) { seed.x = W * 0.8; seed.y = H * 0.2; }
    else { seed.x = W * 0.75; seed.y = H * 0.44; }
  }

  // Front-layer nodes within reach of the focal node, nearest first.
  function pickTies() {
    var reach = W < 640 ? 140 : 260, list = [];
    for (var i = 0; i < nodes.length; i++) {
      var p = nodes[i]; if (p.layer !== 2) continue;
      var d = Math.hypot(p.sx - seed.sx, p.sy - seed.sy);
      if (d < reach && d > 26) list.push({ p: p, d: d });
    }
    list.sort(function (a, b) { return a.d - b.d; });
    ties = list.slice(0, W < 640 ? 4 : 7);
  }

  function resize() {
    var r = hero.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    var d = Math.min(2, window.devicePixelRatio || 1);
    if (w === W && h === H && d === dpr && nodes.length) return false;
    var rebuild = !nodes.length || Math.abs(w - W) > 80 || Math.abs(h - H) > 80;
    W = w; H = h; dpr = d;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (rebuild) build(); else placeSeed();
    return true;
  }

  function step(dt, now) {
    var t = (now - t0) / 1000, padX = W * 0.1, padY = H * 0.12;
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 2.5);
    ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 2.5);
    for (var i = 0; i < nodes.length; i++) {
      var p = nodes[i], L = LAYERS[p.layer];
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.tether) { p.x += (p.hx - p.x) * Math.min(1, dt * 0.25); p.y += (p.hy - p.y) * Math.min(1, dt * 0.25); }
      if (p.x < -padX) p.x = W + padX; else if (p.x > W + padX) p.x = -padX;
      if (p.y < -padY) p.y = H + padY; else if (p.y > H + padY) p.y = -padY;
      if (p.glow > 0) p.glow = Math.max(0, p.glow - dt * 0.9);
      // Slow sway plus pointer parallax: deeper layers move more.
      p.sx = p.x + Math.sin(t * 0.13 + p.phase) * 8 * L.depth - ptr.x * 22 * L.depth;
      p.sy = p.y + Math.cos(t * 0.11 + p.phase) * 6 * L.depth - ptr.y * 14 * L.depth;
    }
    seed.sx = seed.x + Math.sin(t * 0.17) * 4 - ptr.x * 22;
    seed.sy = seed.y + Math.cos(t * 0.13) * 3 - ptr.y * 14;
    if (seed.glow > 0) seed.glow = Math.max(0, seed.glow - dt * 0.7);
    pickTies();
    for (var k = pulses.length - 1; k >= 0; k--) {
      var q = pulses[k]; q.t += dt / q.dur;
      if (q.t >= 1) { q.b.glow = 1; pulses.splice(k, 1); }
    }
    if (now >= nextPulse) { spawnPulse(); nextPulse = now + rand(1400, 3000); }
  }

  function spawnPulse() {
    if (pulses.length > 3) return;
    // Every other pulse converges on the focal node along one of its ties.
    if (ties.length && Math.random() < 0.55) {
      var tie = ties[(Math.random() * ties.length) | 0];
      pulses.push({ a: tie.p, b: seed, t: 0, dur: Math.max(1.0, tie.d / 110), toSeed: true }); tie.p.glow = Math.max(tie.p.glow, 0.6); return;
    }
    for (var tries = 0; tries < 24; tries++) {
      var a = nodes[(Math.random() * nodes.length) | 0];
      if (!a || a.layer === 0) continue;
      var L = LAYERS[a.layer], best = null, bd = Infinity;
      for (var i = 0; i < nodes.length; i++) {
        var b = nodes[i]; if (b === a || b.layer !== a.layer) continue;
        var d = Math.hypot(b.sx - a.sx, b.sy - a.sy);
        if (d < L.link * 0.85 && d > 30 && d < bd && Math.random() > 0.3) { bd = d; best = b; }
      }
      if (best && a.sx > 0 && a.sx < W && a.sy > 0 && a.sy < H) { pulses.push({ a: a, b: best, t: 0, dur: Math.max(1.1, bd / 120) }); a.glow = Math.max(a.glow, 0.6); return; }
    }
  }

  function born(p, t) { var u = (t - p.born) / 0.55; return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u); }
  function draw(now) {
    var t = still ? 99 : (now - t0) / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1;
    for (var li = 0; li < LAYERS.length; li++) {
      var L = LAYERS[li], link = L.link * (W < 640 ? 0.8 : 1), link2 = link * link;
      ctx.strokeStyle = colors.edge;
      for (var i = 0; i < nodes.length; i++) {
        var a = nodes[i]; if (a.layer !== li) continue;
        for (var j = i + 1; j < nodes.length; j++) {
          var b = nodes[j]; if (b.layer !== li) continue;
          var dx = b.sx - a.sx, dy = b.sy - a.sy, d2 = dx * dx + dy * dy;
          if (d2 > link2) continue;
          var f = (1 - Math.sqrt(d2) / link) * Math.min(born(a, t), born(b, t));
          if (f <= 0) continue;
          var near = ptr.active ? Math.max(0, 1 - Math.hypot((a.sx + b.sx) / 2 - ptr.px, (a.sy + b.sy) / 2 - ptr.py) / 160) : 0;
          ctx.globalAlpha = Math.min(1, colors.edgeA * L.alpha * f * Math.sqrt(f) * (1 + near * 0.9));
          ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
        }
      }
      ctx.fillStyle = colors.node;
      for (var n = 0; n < nodes.length; n++) {
        var p = nodes[n]; if (p.layer !== li) continue;
        var bn = born(p, t); if (bn <= 0) continue;
        var r = L.size * (1 + 0.12 * Math.sin(t * 1.3 + p.phase)) * (1 + p.glow * 0.8) * (0.4 + 0.6 * bn);
        ctx.globalAlpha = Math.min(1, colors.nodeA * L.alpha * (1 + p.glow * 1.2)) * bn;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, 6.2832); ctx.fill();
        if (p.glow > 0.02) {
          ctx.globalAlpha = 0.14 * p.glow * L.alpha;
          ctx.beginPath(); ctx.arc(p.sx, p.sy, r * 4.2, 0, 6.2832); ctx.fill();
        }
      }
    }
    drawSeed(t);
    ctx.fillStyle = colors.pulse;
    for (var k = 0; k < pulses.length; k++) {
      var q = pulses[k], e = q.t < 0.5 ? 2 * q.t * q.t : 1 - Math.pow(-2 * q.t + 2, 2) / 2;
      var fade = Math.sin(Math.PI * Math.min(1, q.t)), Lq = LAYERS[q.a.layer];
      for (var s = 0; s < 5; s++) {
        var u = Math.max(0, e - s * 0.035), x = q.a.sx + (q.b.sx - q.a.sx) * u, y = q.a.sy + (q.b.sy - q.a.sy) * u;
        ctx.globalAlpha = colors.pulseA * fade * Lq.alpha * (1 - s / 5) * (s ? 0.5 : 1);
        ctx.beginPath(); ctx.arc(x, y, (s ? 1.6 : 2.4) * (0.8 + Lq.depth * 0.4), 0, 6.2832); ctx.fill();
      }
      var hx = q.a.sx + (q.b.sx - q.a.sx) * e, hy = q.a.sy + (q.b.sy - q.a.sy) * e;
      ctx.globalAlpha = 0.12 * fade;
      ctx.beginPath(); ctx.arc(hx, hy, 9, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // The focal node: ties to its nearest sources, a soft halo and a core.
  function drawSeed(t) {
    var s = still ? 1 : Math.max(0, Math.min(1, (t - 0.1) / 0.6)); if (s <= 0) return;
    var breathe = still ? 0 : Math.sin(t * 1.1) * 0.5 + 0.5;
    ctx.strokeStyle = colors.seed; ctx.lineWidth = 1;
    for (var i = 0; i < ties.length; i++) {
      var p = ties[i].p, f = 1 - i / (ties.length + 1), bn = born(p, t);
      if (bn <= 0) continue;
      ctx.globalAlpha = 0.34 * f * bn * s;
      ctx.beginPath(); ctx.moveTo(seed.sx, seed.sy); ctx.lineTo(p.sx, p.sy); ctx.stroke();
    }
    ctx.fillStyle = colors.seed;
    ctx.globalAlpha = (0.07 + 0.05 * breathe + 0.12 * seed.glow) * s;
    ctx.beginPath(); ctx.arc(seed.sx, seed.sy, 26 + 6 * breathe + 10 * seed.glow, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = 0.55 * s; ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.arc(seed.sx, seed.sy, 10 + 2 * seed.glow, 0, 6.2832); ctx.stroke();
    ctx.globalAlpha = 0.95 * s;
    ctx.beginPath(); ctx.arc(seed.sx, seed.sy, 4.2 + seed.glow * 1.4, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 1;
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    raf = requestAnimationFrame(frame);
    // Idle: once the intro is over and the pointer has rested, ~30 fps is plenty.
    var idle = (now - t0) / 1000 > intro + 0.6 && now - lastPointer > 3000;
    if (idle && now - lastDraw < 31) return;
    var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now; lastDraw = now;
    step(dt, now); draw(now);
  }
  function reduced() { return !!(reduceMq && reduceMq.matches); }
  var still = reduced();
  function staticFrame() { var now = performance.now(); step(0, now); draw(now); }
  function update() {
    still = reduced();
    var want = onScreen && !document.hidden && !reduced() && W > 1;
    if (want && !running) { running = true; last = 0; if (!raf) raf = requestAnimationFrame(frame); }
    else if (!want && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
    if (!running && W > 1) staticFrame();
  }

  readColors(); resize(); nextPulse = performance.now() + 900;
  staticFrame();
  if ('ResizeObserver' in window) new ResizeObserver(function () { if (resize() && !running) staticFrame(); }).observe(hero);
  else window.addEventListener('resize', function () { if (resize() && !running) staticFrame(); }, { passive: true });
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { onScreen = es[es.length - 1].isIntersecting; if (onScreen) resize(); update(); }).observe(hero);
  document.addEventListener('visibilitychange', update);
  if (reduceMq && reduceMq.addEventListener) reduceMq.addEventListener('change', update);
  new MutationObserver(function () { readColors(); if (!running) staticFrame(); }).observe(root, { attributes: true, attributeFilter: ['data-lattice-theme'] });
  window.addEventListener('pointermove', function (ev) {
    if (!running || !fineMq || !fineMq.matches || ev.pointerType === 'touch') return;
    var r = hero.getBoundingClientRect();
    if (ev.clientY > r.bottom + 120 || ev.clientY < r.top - 120) { ptr.tx = ptr.ty = 0; ptr.active = false; return; }
    ptr.tx = Math.max(-1, Math.min(1, (ev.clientX - r.left - r.width / 2) / (r.width / 2)));
    ptr.ty = Math.max(-1, Math.min(1, (ev.clientY - r.top - r.height / 2) / (r.height / 2)));
    ptr.px = ev.clientX - r.left; ptr.py = ev.clientY - r.top; ptr.active = true; lastPointer = performance.now();
  }, { passive: true });
  document.addEventListener('pointerleave', function () { ptr.tx = ptr.ty = 0; ptr.active = false; });
  update();
})();
