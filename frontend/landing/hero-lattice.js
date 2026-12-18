// Landing hero accent: a drifting lattice drawn on one canvas behind the
// headline. Three depth layers drift at different speeds (parallax); nodes in
// a layer are joined by thin lines that fade with distance; now and then a
// soft pulse travels along an edge and lights the node it reaches. On a
// desktop pointer the layers lean gently toward the cursor.
//
// Performance: one requestAnimationFrame loop that stops while the tab is
// hidden or the hero is off screen; device pixel ratio capped at 2; the node
// count scales with the hero's area (fewer on phones). The canvas is
// absolutely positioned, so it never moves the layout. Under
// prefers-reduced-motion it draws a single static frame. Colours come from
// the theme tokens and follow the light / graphite dark switch.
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
  var running = false, raf = 0, last = 0, nextPulse = 0, onScreen = true, t0 = performance.now();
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
      ? { node: rgb(text), edge: rgb(text2), pulse: rgb(strong), nodeA: 0.62, edgeA: 0.42, pulseA: 0.9 }
      : { node: rgb(accent), edge: rgb(accent), pulse: rgb(accent), nodeA: 0.62, edgeA: 0.42, pulseA: 0.8 };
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
          phase: rand(0, Math.PI * 2), glow: 0, sx: 0, sy: 0 });
      }
    });
  }

  function resize() {
    var r = hero.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    var d = Math.min(2, window.devicePixelRatio || 1);
    if (w === W && h === H && d === dpr && nodes.length) return false;
    var rebuild = !nodes.length || Math.abs(w - W) > 80 || Math.abs(h - H) > 80;
    W = w; H = h; dpr = d;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (rebuild) build();
    return true;
  }

  function step(dt, now) {
    var t = (now - t0) / 1000, padX = W * 0.1, padY = H * 0.12;
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 2.5);
    ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 2.5);
    for (var i = 0; i < nodes.length; i++) {
      var p = nodes[i], L = LAYERS[p.layer];
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.x < -padX) p.x = W + padX; else if (p.x > W + padX) p.x = -padX;
      if (p.y < -padY) p.y = H + padY; else if (p.y > H + padY) p.y = -padY;
      if (p.glow > 0) p.glow = Math.max(0, p.glow - dt * 0.9);
      // Slow sway plus pointer parallax: deeper layers move more.
      p.sx = p.x + Math.sin(t * 0.13 + p.phase) * 8 * L.depth - ptr.x * 22 * L.depth;
      p.sy = p.y + Math.cos(t * 0.11 + p.phase) * 6 * L.depth - ptr.y * 14 * L.depth;
    }
    for (var k = pulses.length - 1; k >= 0; k--) {
      var q = pulses[k]; q.t += dt / q.dur;
      if (q.t >= 1) { q.b.glow = 1; pulses.splice(k, 1); }
    }
    if (now >= nextPulse) { spawnPulse(); nextPulse = now + rand(1400, 3000); }
  }

  function spawnPulse() {
    if (pulses.length > 3) return;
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

  function draw(now) {
    var t = (now - t0) / 1000;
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
          var f = 1 - Math.sqrt(d2) / link;
          var near = ptr.active ? Math.max(0, 1 - Math.hypot((a.sx + b.sx) / 2 - ptr.px, (a.sy + b.sy) / 2 - ptr.py) / 160) : 0;
          ctx.globalAlpha = Math.min(1, colors.edgeA * L.alpha * f * Math.sqrt(f) * (1 + near * 0.9));
          ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
        }
      }
      ctx.fillStyle = colors.node;
      for (var n = 0; n < nodes.length; n++) {
        var p = nodes[n]; if (p.layer !== li) continue;
        var r = L.size * (1 + 0.12 * Math.sin(t * 1.3 + p.phase)) * (1 + p.glow * 0.8);
        ctx.globalAlpha = Math.min(1, colors.nodeA * L.alpha * (1 + p.glow * 1.2));
        ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, 6.2832); ctx.fill();
        if (p.glow > 0.02) {
          ctx.globalAlpha = 0.14 * p.glow * L.alpha;
          ctx.beginPath(); ctx.arc(p.sx, p.sy, r * 4.2, 0, 6.2832); ctx.fill();
        }
      }
    }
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

  function frame(now) {
    raf = 0;
    if (!running) return;
    var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    step(dt, now); draw(now);
    raf = requestAnimationFrame(frame);
  }
  function reduced() { return !!(reduceMq && reduceMq.matches); }
  function staticFrame() { var now = performance.now(); step(0, now); draw(now); }
  function update() {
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
    ptr.px = ev.clientX - r.left; ptr.py = ev.clientY - r.top; ptr.active = true;
  }, { passive: true });
  document.addEventListener('pointerleave', function () { ptr.tx = ptr.ty = 0; ptr.active = false; });
  update();
})();
