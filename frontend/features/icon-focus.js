/* Lattice brand icon: dark-theme "focus" animation.
   A small canvas over each .lt-icon draws the icon's centre camera as a real telescoping lens:
   three nested barrel segments slide out of the hub one after another (lit as 3D cylinders,
   with a knurled focus ring and a ticked bezel), the lens glances and then faces the viewer,
   the focus ring racks back and forth while the red sensor dot hunts from bokeh to sharp and
   the seven aperture blades close down, focus locks with a pulse and a glint crosses the glass,
   then the segments retract in reverse. The canvas is hidden at rest, so the PNG shows
   unchanged before and after. Dark theme only; static under prefers-reduced-motion.
   Alignment: the canvas covers exactly the dark PNG's rendered box (never a margin around it) and every
   frame is masked by that PNG's own alpha, so the lens can never spill past the rounded square and its
   centre is the PNG hub's centre. Marks under 48px extend straight at the viewer (no glance or tilt),
   so the lens stays dead centre on the hub; their barrel depth reads as concentric stepped rings and a
   concentric shadow instead of the 3D barrel walls a glance reveals. */
(function () {
  'use strict';
  var root = document.documentElement;
  var DURATION = 4200;
  var REPEAT_MS = 10000;
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var running = [];
  var rafId = 0;
  var TAU = Math.PI * 2;
  var DEG = Math.PI / 180;

  function isDark() { return root.getAttribute('data-lattice-theme') === 'dark'; }

  /* ---------- timing ---------- */
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function prog(t, a, b) { return clamp((t - a) / (b - a), 0, 1); }
  function smooth(x) { return x * x * (3 - 2 * x); }
  function inOut(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function outBack(x, k) { if (x <= 0) return 0; if (x >= 1) return 1; x -= 1; return 1 + (k + 1) * x * x * x + k * x * x; }
  function kf(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (var i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        var a = keys[i - 1], b = keys[i];
        return a[1] + (b[1] - a[1]) * smooth((t - a[0]) / (b[0] - a[0]));
      }
    }
    return keys[keys.length - 1][1];
  }

  /* Step-by-step timeline (ms):
     0–160      fade the canvas over the identical PNG
     120–1240   barrel segments slide out one after another (spring overshoot), lens glances
     700–1350   rack fully soft: red dot is a heptagonal bokeh, iris wide open
     1350–2140  focus hunts (past, back, past) while the focus ring turns and the iris closes
     2140–2450  focus lock: dot snaps crisp with a pulse, ticks flash, the barrel gives a tiny jolt
     2300–2800  glint sweeps the glass
     2950–3950  segments retract in reverse, iris reopens
     4000–4200  canvas fades out; the PNG is what remains */
  function state(t) {
    var r3 = inOut(prog(t, 2950, 3450)), r2 = inOut(prog(t, 3200, 3700)), r1 = inOut(prog(t, 3450, 3950));
    var s = {
      veil: kf(t, [[0, 0], [160, 1], [4000, 1], [4200, 0]]),
      e1: outBack(prog(t, 120, 640), 1.1) * (1 - r1),
      e2: outBack(prog(t, 420, 940), 1.25) * (1 - r2),
      e3: outBack(prog(t, 720, 1240), 1.4) * (1 - r3),
      yaw: kf(t, [[0, 0], [250, 0], [880, 7 * GL], [1420, -1], [1650, 0], [1880, 0.7], [2140, 0], [3000, 0], [3400, -3.5], [3950, 0]]) * DEG,
      pitch: kf(t, [[0, 0], [250, 0], [880, -5.5 * GL], [1420, 0.8], [1650, 0], [1940, -0.5], [2140, 0], [3000, 0], [3400, 2.6], [3950, 0]]) * DEG,
      focus: kf(t, [[0, 1], [260, 1], [760, 0], [1350, 0], [1640, 0.84], [1800, 0.58], [2000, 1.07], [2140, 1]]),
      aperture: kf(t, [[0, 1], [420, 0.94], [1420, 0.94], [1700, 0.64], [1860, 0.72], [2100, 0.44], [2200, 0.47], [2950, 0.47], [3500, 1]]),
      lock: kf(t, [[0, 0], [2090, 0], [2170, 1], [2460, 0]]),
      glint: prog(t, 2300, 2800),
      zoom: kf(t, [[0, 0], [1150, 0], [1600, 1], [2950, 1], [3300, 0]])
    };
    s.ext = (s.e1 + s.e2 + s.e3) / 3;
    s.ring = 1.4 * (1 - clamp(s.focus, 0, 1.2)) * clamp(s.e3 * 1.2, 0, 1) + 0.9 * s.e3 + 0.35 * s.lock;
    return s;
  }

  /* ---------- 3D model (icon space: 1024 units, hub at 512,512; z toward the viewer) ---------- */
  var GL = 1.6;                      // how far the lens glances while it extends (reveals the barrel walls)
  var D = 510;                       // eye distance: strong perspective so the lens grows toward the viewer
  var L1 = 110, L2 = 100, L3 = 95, LB = 14, LZ = 45;
  var R1 = 60, R2 = 54, R3 = 49, RB = 52, RG = 44;
  var LIGHT = norm([-0.45, -0.62, 0.64]);
  var HALF = norm([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);

  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  function Cam(s, boost, flat) {
    var yaw = flat ? 0 : s.yaw, pitch = flat ? 0 : s.pitch;
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var B = 1 + boost * s.ext + 0.025 * s.lock;
    this.rot = function (x, y, z) {
      var x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
      return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
    };
    this.proj = function (q) { var k = D / (D - q[2]) * B; return [512 + q[0] * k, 512 + q[1] * k]; };
    this.pt = function (x, y, z) { return this.proj(this.rot(x, y, z)); };
  }

  function rgb(c, m, add) {
    return 'rgb(' + Math.round(clamp(c[0] * m + add, 0, 255)) + ',' + Math.round(clamp(c[1] * m + add, 0, 255)) + ',' + Math.round(clamp(c[2] * m + add, 0, 255)) + ')';
  }

  // A barrel: a lit cylinder from zb to zf, drawn as front-facing quads (painter's order is safe:
  // a convex cylinder's visible quads never overlap).
  function barrel(ctx, cam, r, zb, zf, mat, rot) {
    if (zf - zb < 0.5) return;
    var N = mat.ribs || 64, step = TAU / N, eye = [0, 0, D];
    for (var i = 0; i < N; i++) {
      var a0 = i * step + (rot || 0), a1 = a0 + step, am = a0 + step / 2;
      var n = cam.rot(Math.cos(am), Math.sin(am), 0);
      var mid = cam.rot(r * Math.cos(am), r * Math.sin(am), (zb + zf) / 2);
      if (dot(n, [eye[0] - mid[0], eye[1] - mid[1], eye[2] - mid[2]]) <= 0) continue;
      var diff = Math.max(0, dot(n, LIGHT)), spec = Math.pow(Math.max(0, dot(n, HALF)), mat.shine);
      var m = mat.amb + mat.dif * diff;
      if (mat.ribs) m *= (i % 2 ? 0.55 : 1.05);
      var p0 = cam.pt(r * Math.cos(a0), r * Math.sin(a0), zb), p1 = cam.pt(r * Math.cos(a1), r * Math.sin(a1), zb);
      var p2 = cam.pt(r * Math.cos(a1), r * Math.sin(a1), zf), p3 = cam.pt(r * Math.cos(a0), r * Math.sin(a0), zf);
      ctx.fillStyle = rgb(mat.c, m, 255 * mat.spec * spec);
      ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.closePath();
      ctx.fill(); ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.8; ctx.stroke(); // seal hairline seams
    }
  }

  function ringPath(ctx, cam, r, z, rev) {
    var N = 72;
    for (var i = 0; i <= N; i++) {
      var a = (rev ? -i : i) * TAU / N, p = cam.pt(r * Math.cos(a), r * Math.sin(a), z);
      if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
    }
    ctx.closePath();
  }

  // Flat front lip of a segment (annulus facing the viewer) with a lit outer edge.
  function lip(ctx, cam, ro, ri, z, light, dark) {
    var c = cam.pt(0, 0, z), e = cam.pt(ro, 0, z), rad = Math.hypot(e[0] - c[0], e[1] - c[1]);
    var g = ctx.createLinearGradient(c[0] - rad * 0.7, c[1] - rad * 0.7, c[0] + rad * 0.7, c[1] + rad * 0.7);
    g.addColorStop(0, light); g.addColorStop(1, dark);
    ctx.beginPath(); ringPath(ctx, cam, ro, z); ringPath(ctx, cam, ri, z, true);
    ctx.fillStyle = g; ctx.fill('evenodd');
    ctx.beginPath(); ringPath(ctx, cam, ro, z);
    var h = ctx.createLinearGradient(c[0] - rad, c[1] - rad, c[0] + rad, c[1] + rad);
    h.addColorStop(0, 'rgba(255,255,255,.85)'); h.addColorStop(0.45, 'rgba(255,255,255,.08)'); h.addColorStop(1, 'rgba(255,255,255,.25)');
    ctx.strokeStyle = h; ctx.lineWidth = Math.max(0.6, rad * 0.03); ctx.stroke();
    ctx.beginPath(); ringPath(ctx, cam, ri, z);
    ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = Math.max(0.6, rad * 0.025); ctx.stroke();
  }

  // Put ctx in the local 2D frame of the plane at depth z (affine fit of the projection there).
  function plane(ctx, cam, base, z) {
    var o = cam.pt(0, 0, z), ex = cam.pt(10, 0, z), ey = cam.pt(0, 10, z);
    var a = (ex[0] - o[0]) / 10, b = (ex[1] - o[1]) / 10, c = (ey[0] - o[0]) / 10, d = (ey[1] - o[1]) / 10;
    ctx.setTransform(base.k * a, base.k * b, base.k * c, base.k * d, base.k * o[0] + base.x, base.k * o[1] + base.y);
  }

  function poly(ctx, n, r, rot) {
    for (var i = 0; i < n; i++) {
      var a = rot + i * TAU / n;
      if (i === 0) ctx.moveTo(r * Math.cos(a), r * Math.sin(a)); else ctx.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    ctx.closePath();
  }

  var SILVER = { c: [196, 199, 207], amb: 0.42, dif: 0.7, shine: 28, spec: 0.55 };
  var GRAPH = { c: [74, 77, 86], amb: 0.45, dif: 0.75, shine: 40, spec: 0.45 };
  var BAND = { c: [150, 154, 163], amb: 0.45, dif: 0.65, shine: 30, spec: 0.5 };
  var KNURL = { c: [52, 54, 60], amb: 0.5, dif: 0.8, shine: 16, spec: 0.35, ribs: 96 };
  var BEZEL = { c: [34, 35, 40], amb: 0.5, dif: 0.7, shine: 50, spec: 0.6 };

  // Straight-on, a telescoping barrel hides its walls behind the front bezel, so small marks show the
  // segments as stepped concentric rings around the bezel (silver outer barrel, then graphite), each
  // growing in as its segment slides out. Radial shading only, so nothing pulls the eye off centre.
  function steps(ctx, fr, s) {
    var rG = fr * (1 + 0.075 * clamp(s.e2, 0, 1.3)), rS = rG + fr * 0.11 * clamp(s.e1, 0, 1.3);
    if (rS > fr + 0.5) {
      var g1 = ctx.createRadialGradient(512, 512, rG, 512, 512, rS);
      g1.addColorStop(0, '#8d9099'); g1.addColorStop(0.45, '#d9dce3'); g1.addColorStop(1, '#6c7079');
      ctx.fillStyle = g1; ctx.beginPath(); ctx.arc(512, 512, rS, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = Math.max(1, fr * 0.012);
      ctx.beginPath(); ctx.arc(512, 512, rS, 0, TAU); ctx.stroke();
    }
    if (rG > fr + 0.5) {
      var g2 = ctx.createRadialGradient(512, 512, fr, 512, 512, rG);
      g2.addColorStop(0, '#1b1c21'); g2.addColorStop(0.55, '#5a5e68'); g2.addColorStop(1, '#2a2c33');
      ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(512, 512, rG, 0, TAU); ctx.fill();
    }
  }

  function draw(ctx, base, t, opt) {
    var s = state(t), flat = !!opt.flat, cam = new Cam(s, opt.boost || 0, flat);
    var z1 = L1 * s.e1, z2 = z1 + L2 * s.e2, z3a = z2 + L3 * 0.42 * s.e3, z3 = z2 + L3 * s.e3 + LZ * s.zoom;
    var zf = z3 + LB * clamp(s.e3, 0, 1) - 8 * (1 - clamp(s.focus, 0, 1)) * clamp(s.e3, 0, 1);
    var zb = Math.max(z3, zf - LB);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(base.k, 0, 0, base.k, base.x, base.y);

    // Shadow cast on the lattice, growing as the lens comes out.
    var fc = cam.pt(0, 0, zf), fe = cam.pt(RB, 0, zf), fr = Math.hypot(fe[0] - fc[0], fe[1] - fc[1]);
    if (s.ext > 0.01) {
      // Large marks cast it down-right (key light top-left); small marks keep it concentric so it reads as even depth.
      var sx = flat ? 512 : 512 + (fc[0] - 512) * 0.6 + 0.16 * zf, sy = flat ? 512 : 512 + (fc[1] - 512) * 0.6 + 0.24 * zf;
      var sr = fr * 1.05 + (flat ? 46 : 30);
      var sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
      sg.addColorStop(0, 'rgba(0,0,0,' + (0.62 * s.ext) + ')'); sg.addColorStop(0.6, 'rgba(0,0,0,' + (0.38 * s.ext) + ')'); sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, sr, 0, TAU); ctx.fill();
      // Dark socket in the hub where the barrel leaves.
      ctx.fillStyle = '#060607'; ctx.beginPath(); ctx.arc(512, 512, R1 + 1, 0, TAU); ctx.fill();
      if (flat) steps(ctx, fr, s);
    }

    // Segment 1: brushed silver, the outer barrel.
    barrel(ctx, cam, R1, 0, z1, SILVER, 0);
    lip(ctx, cam, R1, R2, z1, '#e9ebf0', '#7d818b');
    // Segment 2: graphite.
    barrel(ctx, cam, R2, z1, z2, GRAPH, 0);
    lip(ctx, cam, R2, R3, z2, '#8d919b', '#26282e');
    // Segment 3: a bright band, then the knurled focus ring (rotates).
    barrel(ctx, cam, R3, z2, z3a, BAND, 0);
    barrel(ctx, cam, R3, z3a, zb, KNURL, s.ring * 0.6);
    // Front bezel, flared a little wider than the barrel behind it.
    if (zb > z3 + 0.5 || s.ext > 0.01) {
      lip(ctx, cam, RB, R3, zb, '#3c3e45', '#0c0c0e');
      barrel(ctx, cam, RB, zb, zf, BEZEL, 0);
    }
    lip(ctx, cam, RB, RG, zf, '#4a4c55', '#101114');

    // Bezel ticks on the focus ring's face; they flash red at focus lock.
    plane(ctx, cam, base, zf);
    var tickCol = 'rgba(' + Math.round(200 + 55 * s.lock) + ',' + Math.round(204 - 140 * s.lock) + ',' + Math.round(212 - 150 * s.lock) + ',' + (0.55 + 0.4 * s.lock) + ')';
    ctx.strokeStyle = tickCol; ctx.lineCap = 'round';
    for (var i = 0; i < 48; i++) {
      var a = i * TAU / 48 + s.ring, long = i % 4 === 0;
      ctx.lineWidth = long ? 1.1 : 0.7;
      ctx.beginPath(); ctx.moveTo((RG + 3) * Math.cos(a), (RG + 3) * Math.sin(a));
      ctx.lineTo((long ? RB - 3 : RG + 6.5) * Math.cos(a), (long ? RB - 3 : RG + 6.5) * Math.sin(a)); ctx.stroke();
    }

    // Glass: deep, faintly coated.
    var gg = ctx.createRadialGradient(-12, -14, 2, 0, 0, RG);
    gg.addColorStop(0, '#22242c'); gg.addColorStop(0.55, '#0a0b0f'); gg.addColorStop(1, '#020203');
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, 0, RG, 0, TAU); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, RG, 0, TAU); ctx.clip();

    // Inner elements sit deeper, so they shift against the front glass (parallax).
    var ext = clamp(s.ext, 0, 1);
    var depths = [zf - 18 * ext, zf - 36 * ext, zf - 52 * ext, zf - 70 * ext];
    plane(ctx, cam, base, depths[0]);
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(170,176,196,.16)'; ctx.beginPath(); ctx.arc(0, 0, RG - 5, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(150,110,255,' + (0.5 * ext) + ')'; ctx.beginPath(); ctx.arc(0, 0, RG - 7, 3.55, 4.25); ctx.stroke();
    plane(ctx, cam, base, depths[1]);
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(170,176,196,.13)'; ctx.beginPath(); ctx.arc(0, 0, RG - 12, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,184,92,' + (0.38 * ext) + ')'; ctx.beginPath(); ctx.arc(0, 0, RG - 13, 0.2, 0.85); ctx.stroke();
    ctx.strokeStyle = 'rgba(90,150,255,' + (0.35 * ext) + ')'; ctx.beginPath(); ctx.arc(0, 0, RG - 15, 2.3, 2.75); ctx.stroke();

    // Sensor + red dot, deepest. Out of focus it is a heptagonal bokeh shaped by the iris.
    plane(ctx, cam, base, depths[3]);
    var f = clamp(s.focus, 0, 1.1), blur = clamp(1 - f, 0, 1), over = Math.max(0, s.focus - 1);
    var halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 30 + 10 * blur);
    halo.addColorStop(0, 'rgba(255,59,48,' + (0.55 - 0.25 * blur + 0.35 * s.lock) + ')'); halo.addColorStop(1, 'rgba(255,59,48,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, 40, 0, TAU); ctx.fill();
    if (blur > 0.01 || over > 0) {
      var amt = clamp(blur + over * 2, 0, 1), br = 11 + 22 * blur + 30 * over, rot = s.ring * 0.5;
      var bg = ctx.createRadialGradient(0, 0, 0, 0, 0, br);
      bg.addColorStop(0, 'rgba(255,70,56,' + (0.1 * amt) + ')'); bg.addColorStop(0.72, 'rgba(255,70,56,' + (0.2 * amt) + ')'); bg.addColorStop(0.95, 'rgba(255,120,100,' + (0.42 * amt) + ')'); bg.addColorStop(1, 'rgba(255,120,100,' + (0.12 * amt) + ')');
      // Soft edge without a filter: a few stacked heptagons, slightly larger and fainter each time.
      ctx.fillStyle = bg;
      for (var bi = 0; bi < 4; bi++) {
        ctx.globalAlpha = bi === 0 ? 1 : 0.22;
        ctx.beginPath(); poly(ctx, 7, br * (1 + bi * 0.06 * amt), rot); ctx.fill();
      }
      ctx.globalAlpha = 1;
      var bc = ctx.createRadialGradient(0, 0, 0, 0, 0, br * 0.9);
      bc.addColorStop(0, 'rgba(255,40,30,' + (0.18 * amt) + ')'); bc.addColorStop(1, 'rgba(255,40,30,0)');
      ctx.fillStyle = bc; ctx.beginPath(); ctx.arc(0, 0, br * 0.9, 0, TAU); ctx.fill();
    }
    var sharp = clamp(f * f, 0, 1) * (1 - Math.min(1, over * 6));
    var pulse = 1 + 0.4 * s.lock;
    var dg = ctx.createRadialGradient(-2, -2, 0, 0, 0, 10.5 * pulse);
    dg.addColorStop(0, 'rgba(255,190,180,' + sharp + ')'); dg.addColorStop(0.35, 'rgba(255,72,60,' + sharp + ')'); dg.addColorStop(0.92, 'rgba(235,40,32,' + sharp + ')'); dg.addColorStop(1, 'rgba(235,40,32,0)');
    ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(0, 0, 10.5 * pulse, 0, TAU); ctx.fill();
    if (s.lock > 0.01) { // lock pulse ring
      ctx.strokeStyle = 'rgba(255,80,66,' + (0.7 * s.lock) + ')'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(0, 0, 12 + 20 * (1 - s.lock), 0, TAU); ctx.stroke();
    }

    // Aperture: seven blades closing down and turning, in front of the sensor.
    plane(ctx, cam, base, depths[2]);
    var AR = RG - 2, open = AR * clamp(s.aperture, 0.3, 1.02), prot = -0.9 * (1 - s.aperture) + 0.2;
    if (open < AR) {
      var verts = [];
      for (var v = 0; v < 7; v++) { var va = prot + v * TAU / 7; verts.push([open * Math.cos(va), open * Math.sin(va)]); }
      ctx.beginPath(); ctx.arc(0, 0, AR + 4, 0, TAU); ctx.moveTo(verts[0][0], verts[0][1]);
      for (v = 6; v >= 0; v--) ctx.lineTo(verts[v][0], verts[v][1]);
      ctx.closePath();
      var blg = ctx.createRadialGradient(-10, -12, open * 0.5, 0, 0, AR + 4);
      blg.addColorStop(0, '#3b3e47'); blg.addColorStop(0.6, '#1f2126'); blg.addColorStop(1, '#0d0e11');
      ctx.fillStyle = blg; ctx.fill('evenodd');
      // Blade edges run on past each vertex to the housing, giving the pinwheel.
      for (v = 0; v < 7; v++) {
        var p = verts[v], q = verts[(v + 1) % 7], dx = q[0] - p[0], dy = q[1] - p[1], dl = Math.hypot(dx, dy);
        dx /= dl; dy /= dl;
        var bq = q[0] * dx + q[1] * dy, cq = q[0] * q[0] + q[1] * q[1] - (AR + 4) * (AR + 4), tt = -bq + Math.sqrt(Math.max(0, bq * bq - cq));
        ctx.strokeStyle = 'rgba(178,184,200,' + (0.55 * ext) + ')'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0] + dx * tt, q[1] + dy * tt); ctx.stroke();
        // soft shade on each blade's trailing side
        ctx.fillStyle = 'rgba(0,0,0,.28)';
        ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0] + dx * tt, q[1] + dy * tt);
        var nq = verts[(v + 2) % 7]; ctx.lineTo(nq[0] * 1.6, nq[1] * 1.6); ctx.closePath(); ctx.fill();
      }
    }

    // Front glass reflections: coating sheen, a soft crescent, the PNG's catch-light, the glint.
    plane(ctx, cam, base, zf);
    var cr = ctx.createRadialGradient(-16, -18, 4, -10, -12, RG * 0.95);
    cr.addColorStop(0, 'rgba(255,255,255,' + (0.1 * ext) + ')'); cr.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cr; ctx.beginPath(); ctx.arc(0, 0, RG, 0, TAU); ctx.fill();
    ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(170,120,255,' + (0.45 * ext) + ')'; ctx.beginPath(); ctx.arc(0, 0, RG - 2.5, 3.6, 4.5); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,196,110,' + (0.3 * ext) + ')'; ctx.beginPath(); ctx.arc(0, 0, RG - 2.5, 0.35, 1.05); ctx.stroke();
    ctx.fillStyle = 'rgba(190,192,198,' + (0.8 * (1 - ext)) + ')'; ctx.beginPath(); ctx.arc(-21, -23, 6.5, 0, TAU); ctx.fill();
    var cl = ctx.createRadialGradient(-21, -23, 0, -21, -23, 7);
    cl.addColorStop(0, 'rgba(255,255,255,' + (0.85 * ext) + ')'); cl.addColorStop(0.5, 'rgba(235,238,245,' + (0.45 * ext) + ')'); cl.addColorStop(1, 'rgba(235,238,245,0)');
    ctx.fillStyle = cl; ctx.beginPath(); ctx.arc(-21, -23, 7, 0, TAU); ctx.fill();
    if (s.glint > 0 && s.glint < 1) {
      var gx = -RG * 1.6 + RG * 3.2 * inOut(s.glint);
      ctx.save(); ctx.rotate(-0.55);
      var gl = ctx.createLinearGradient(gx - 14, 0, gx + 14, 0);
      gl.addColorStop(0, 'rgba(255,255,255,0)'); gl.addColorStop(0.5, 'rgba(255,255,255,' + (0.42 * Math.sin(Math.PI * s.glint)) + ')'); gl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gl; ctx.fillRect(gx - 14, -RG * 1.5, 28, RG * 3);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.16 * Math.sin(Math.PI * s.glint)) + ')'; ctx.fillRect(gx + 18, -RG * 1.5, 4, RG * 3);
      ctx.restore();
    }
    ctx.restore();
    // Mask by the PNG's own alpha: the lens is clipped to the icon's rounded square, equally on every side.
    if (opt.mask && opt.mask.complete && opt.mask.naturalWidth) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(opt.mask, 0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    }
    return s;
  }

  /* ---------- per-icon canvas ---------- */
  function setup(icon) {
    var st = icon.__ltf, ir = icon.getBoundingClientRect(), size = ir.width || icon.offsetWidth || 0;
    if (!size) return false;
    // Cover exactly the box the dark PNG is drawn in (it can differ from the icon box if a page rule sizes
    // the img), so the canvas and the PNG share one centre and one pixel grid.
    var img = st.img, r = img && img.getBoundingClientRect();
    var sc = icon.offsetWidth ? icon.offsetWidth / size : 1;           // undo any ancestor scale
    var x = 0, y = 0, w = size * sc, h = (ir.height || size) * sc;
    if (r && r.width > 0) { x = (r.left - ir.left) * sc; y = (r.top - ir.top) * sc; w = r.width * sc; h = r.height * sc; }
    var small = w < 48;
    var dpr = window.devicePixelRatio || 1;
    // Whole device pixels: small marks at 2x the screen when it is 1x (cheap supersampling), large ones capped at 2x.
    var ratio = small ? (dpr < 2 ? 2 * Math.max(1, Math.round(dpr)) : Math.min(dpr, 4)) : Math.min(dpr, 2);
    var px = Math.max(1, Math.round(w * ratio));
    var cv = st.canvas;
    cv.style.left = x + 'px'; cv.style.top = y + 'px';
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    st.base = { k: px / 1024, x: 0, y: 0 };
    st.opt = { boost: small ? 0.32 : 0, flat: small, mask: img };
    st.ctx = cv.getContext('2d');
    return true;
  }

  function render(icon, t) {
    var st = icon.__ltf;
    var s = draw(st.ctx, st.base, t, st.opt);
    st.canvas.style.opacity = s.veil.toFixed(3);
  }

  function finish(icon) {
    var st = icon.__ltf;
    icon.classList.remove('lt-focus');
    st.start = 0;
    if (st.ctx) { st.ctx.setTransform(1, 0, 0, 1, 0, 0); st.ctx.clearRect(0, 0, st.canvas.width, st.canvas.height); }
    st.canvas.style.opacity = '0';
  }

  function tick(now) {
    rafId = 0;
    for (var i = running.length - 1; i >= 0; i--) {
      var icon = running[i], st = icon.__ltf, t = now - st.start;
      if (!isDark() || t >= DURATION) { running.splice(i, 1); finish(icon); continue; }
      render(icon, Math.max(0, t));
    }
    if (running.length) rafId = requestAnimationFrame(tick);
  }

  function play(icon) {
    if (!isDark() || reduce.matches || !icon.__ltf) return;
    if (icon.classList.contains('lt-focus') || icon.classList.contains('lt-anim')) return;
    if (!setup(icon)) return;
    icon.classList.add('lt-focus');
    icon.__ltf.start = performance.now();
    running.push(icon);
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  // For previews and frame capture: stop the clock on one icon and draw it at time t (ms).
  function seek(icon, t) {
    if (!icon.__ltf) return;
    var i = running.indexOf(icon);
    if (i >= 0) running.splice(i, 1);
    if (!setup(icon)) return;
    icon.classList.add('lt-focus');
    render(icon, clamp(t, 0, DURATION));
  }

  function attach(icon) {
    if (icon.__ltf || !icon.querySelector('.lt-dark')) return;
    var cv = document.createElement('canvas');
    cv.className = 'lt-focus-canvas';
    cv.setAttribute('aria-hidden', 'true');
    icon.appendChild(cv);
    icon.__ltf = { canvas: cv, img: icon.querySelector('.lt-dark'), start: 0 };
    var host = icon.closest('a, button, .brand, .st-about-head') || icon;
    host.addEventListener('mouseenter', function () { play(icon); });
    host.addEventListener('focusin', function () { play(icon); });
  }

  function visible(icon) {
    if (!icon.offsetParent && getComputedStyle(icon).position !== 'fixed') return false;
    var r = icon.getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < (window.innerHeight || 0) && r.left < (window.innerWidth || 0);
  }

  function playVisible(sel) {
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) if (visible(list[i])) play(list[i]);
  }

  function init() {
    var icons = document.querySelectorAll('.lt-icon');
    for (var i = 0; i < icons.length; i++) attach(icons[i]);
    // Once on load, for every icon on screen.
    setTimeout(function () { playVisible('.lt-icon'); }, 500);
    // A repeat for the persistent brand marks only, while on screen and the tab is in view.
    setInterval(function () {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      playVisible('.ld-brand .lt-icon, .brand-mark .lt-icon');
    }, REPEAT_MS);
    // After switching to dark, let the flip land, then focus.
    var last = isDark();
    new MutationObserver(function () {
      var now = isDark();
      if (now && !last) setTimeout(function () { playVisible('.lt-icon'); }, 980);
      if (!now) { for (var q = running.length - 1; q >= 0; q--) finish(running[q]); running.length = 0; }
      last = now;
    }).observe(root, { attributes: true, attributeFilter: ['data-lattice-theme'] });
  }

  window.LatticeIconFocus = { play: play, seek: seek, duration: DURATION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* Lattice brand icon: light-theme "signal sweep" animation.
   The canvas redraws the light mark from its own geometry (blue tile, white hub, six spokes, six nodes,
   translucent hexagon, one drop shadow under the web) and animates it: the web dims as the hub charges,
   the hub pulses, a comet of light races out along each spoke (staggered clockwise from the top) and lights
   it behind itself, each node pops with a glow ring as the signal lands, the hexagon edges trace bright one
   after another around the ring, the web locks with a flash and a shimmer crosses the tile, then everything
   eases back to the static mark and the canvas fades off over the identical PNG.
   Depth: while the signal runs the web lifts off the tile (larger, with a longer, softer shadow and a parallax
   shift), and marks 48px and up tilt in 3D toward the travelling signal with a sliding specular highlight,
   then spring flat on the lock.
   Alignment matches the dark animation: the canvas covers exactly the light PNG's rendered box, every frame
   is masked by that PNG's alpha, and its pixel grid is whole device pixels. Light theme only; static under
   prefers-reduced-motion. */
(function () {
  'use strict';
  var root = document.documentElement;
  var DURATION = 3200;
  var REPEAT_MS = 10000;
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var running = [];
  var rafId = 0;
  var TAU = Math.PI * 2;

  function isLight() { return root.getAttribute('data-lattice-theme') !== 'dark'; }

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function prog(t, a, b) { return clamp((t - a) / (b - a), 0, 1); }
  function smooth(x) { return x * x * (3 - 2 * x); }
  function inOut(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function kf(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (var i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        var a = keys[i - 1], b = keys[i];
        return a[1] + (b[1] - a[1]) * smooth((t - a[0]) / (b[0] - a[0]));
      }
    }
    return keys[keys.length - 1][1];
  }
  // Damped spring: 0 at q=0, overshoots, settles to 0 by q=1.
  function spring(q) { return q <= 0 || q >= 1 ? 0 : Math.exp(-4.2 * q) * Math.sin(2.4 * Math.PI * q) * (1 - q); }

  /* ---------- geometry (icon space, 1024 units) ---------- */
  var C = 512, RH = 76, RN = 46, SW = 30, HW = 22;   // RH matches the light PNG/SVG hub (r 76)
  var NODES = [[512, 242], [745.8, 377], [745.8, 647], [512, 782], [278.2, 647], [278.2, 377]]; // clockwise from top
  var LEN = 270;
  // The SVG's own numbers (the hexagon measures ~0.56 white on the PNG). The canvas cross-fades with the PNG
  // while the web charges and while it settles, so the few-level resampling differences never show as a step.
  var SH_A = 0.28, SH_BLUR = 28, HEX_A = 0.56;
  var TILE_IN = 150;   // the tile is a plain gradient inside this inset (the web and its shadow sit within 190..850)
  // Tile colour at a height, exactly: vertical gradient #2a9bff -> #0058d6 plus the white sheen (22% at the top,
  // gone by the middle). Linear on each half, so three stops reproduce it.
  var BG = [[0, [88.86, 177, 255]], [0.5, [21, 121.5, 234.5]], [1, [0, 88, 214]]];

  /* Step-by-step timeline (ms):
     0–300      canvas cross-fades in over the identical PNG while the web charges
     60–320     charge: the web dims, the hub draws in (anticipation)
     300–760    hub pulse with a shock ring
     360–1225   six comets race hub -> node, 65 ms apart clockwise from the top; each spoke lights behind its comet
     800–1700   each node pops (spring bounce + glow ring) as its comet lands
     1260–2060  hexagon edges trace bright in sequence clockwise, starting at the top node
     2060–2460  lock: the whole web flashes and blooms, a tiny scale settle
     2120–2780  shimmer sweeps diagonally across the tile
     2400–3080  hexagon and glow ease back to the static mark
     2650–3200  canvas cross-fades back to the PNG as the web settles; the PNG is what remains */
  var COMET0 = 360, COMET_GAP = 65, COMET_DUR = 440;
  var EDGE0 = 1260, EDGE_GAP = 110, EDGE_DUR = 250;
  function state(t) {
    var s = {
      veil: kf(t, [[0, 0], [300, 1], [2650, 1], [3200, 0]]),
      charge: kf(t, [[0, 0], [60, 0], [320, 1]]),
      hub: 1 + kf(t, [[0, 0], [120, 0], [300, -0.04], [440, 0.08], [600, -0.015], [780, 0.006], [900, 0]]),
      shock: prog(t, 330, 820),
      lock: kf(t, [[0, 0], [2060, 0], [2140, 1], [2460, 0]]),
      shimmer: prog(t, 2120, 2780),
      hexBright: kf(t, [[0, 1], [2400, 1], [3060, 0]]),
      spokes: [], nodes: [], edges: []
    };
    for (var i = 0; i < 6; i++) {
      var x = prog(t, COMET0 + i * COMET_GAP, COMET0 + i * COMET_GAP + COMET_DUR);
      var p = 0.35 * x + 0.65 * inOut(x);                                  // leaves briskly, lands softly
      var arrive = COMET0 + i * COMET_GAP + COMET_DUR;
      s.spokes.push({ p: p, on: x > 0 && t < arrive + 160 ? (t < arrive ? 1 : 1 - (t - arrive) / 160) : 0 });
      var q = prog(t, arrive - 30, arrive + 560);
      s.nodes.push({ lit: smooth(prog(t, arrive - 50, arrive + 40)), pop: 1 + 0.3 * spring(q), ring: q > 0 && q < 1 ? q : 0, flash: kf(t, [[0, 0], [arrive - 40, 0], [arrive + 30, 1], [arrive + 420, 0]]) });
      var e = prog(t, EDGE0 + i * EDGE_GAP, EDGE0 + i * EDGE_GAP + EDGE_DUR);
      s.edges.push({ p: inOut(e), on: e > 0 && e < 1 ? 1 : 0 });
    }
    s.scale = 1 + 0.022 * kf(t, [[0, 0], [2060, 0], [2150, 1], [2300, -0.3], [2460, 0]]);
    // Depth: the web lifts off the tile (its shadow drops and softens) and the tile tilts toward the signal,
    // leaning after the comets as they race clockwise, then springs flat on the lock and the web settles back.
    s.lift = kf(t, [[0, 0], [180, 0], [760, 1], [2460, 1], [3050, 0]]) + 0.25 * s.lock;
    s.tiltX = kf(t, [[0, 0], [260, 0], [620, -5.5], [980, 1.5], [1340, 5], [1760, 1], [2060, -1.5], [2200, 1.6], [2420, -0.5], [2700, 0]]);
    s.tiltY = kf(t, [[0, 0], [260, 0], [560, 2], [900, 6.5], [1260, 1], [1640, -6], [2060, -2], [2200, 1.8], [2420, -0.5], [2700, 0]]);
    return s;
  }

  function mix(a, b, m) { return a + (b - a) * m; }
  function bgAt(y) {
    var u = clamp(y / 1024, 0, 1), i = u < 0.5 ? 0 : 1, k = (u - BG[i][0]) / 0.5, a = BG[i][1], b = BG[i + 1][1];
    return [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
  }
  // White mixed toward the tile colour by m (0 = white, 1 = tile), as a gradient in icon space.
  function dimStyle(ctx, m) {
    if (m <= 0.001) return '#ffffff';
    var g = ctx.createLinearGradient(0, 0, 0, 1024);
    for (var i = 0; i < 3; i++) {
      var c = BG[i][1];
      g.addColorStop(BG[i][0], 'rgb(' + Math.round(mix(255, c[0], m)) + ',' + Math.round(mix(255, c[1], m)) + ',' + Math.round(mix(255, c[2], m)) + ')');
    }
    return g;
  }

  function line(ctx, a, b, u0, u1) {
    ctx.beginPath();
    ctx.moveTo(mix(a[0], b[0], u0), mix(a[1], b[1], u0));
    ctx.lineTo(mix(a[0], b[0], u1), mix(a[1], b[1], u1));
    ctx.stroke();
  }
  function glow(ctx, x, y, r, a, tint) {
    if (a <= 0.004) return;
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,' + a + ')');
    g.addColorStop(0.3, 'rgba(' + (tint || '214,238,255') + ',' + (0.55 * a) + ')');
    g.addColorStop(1, 'rgba(' + (tint || '214,238,255') + ',0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  function setK(ctx, base, sc, off) {
    var k = base.k * sc, ox = off ? off[0] * base.k : 0, oy = off ? off[1] * base.k : 0;
    ctx.setTransform(k, 0, 0, k, base.x + base.k * C * (1 - sc) + ox, base.y + base.k * C * (1 - sc) + oy);
  }
  // Parallax: the lifted web shifts with the tilt (icon units), so it reads as floating above the tile.
  function parallax(s, small) { var m = small ? 0 : 2.6 * s.lift; return [s.tiltY * m, -s.tiltX * m]; }

  // The web (hexagon, spokes, nodes, hub) on its own layer, so one drop shadow falls under it as in the SVG.
  function web(ctx, base, s, off) {
    var DIM_SPOKE = 0.62, DIM_NODE = 0.5, HEX_DIM = 0.24, HEX_LIT = 0.97;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    setK(ctx, base, s.scale * (1 + 0.035 * s.lift), off);
    ctx.lineCap = 'butt';
    // Hexagon edges: static .55 white; dimmed while the web charges, traced to near-solid, then eased back.
    ctx.lineWidth = HW;
    for (var j = 0; j < 6; j++) {
      var a = NODES[j], b = NODES[(j + 1) % 6], e = s.edges[j];
      var dimA = mix(HEX_A, HEX_DIM, s.charge), litA = mix(HEX_A, mix(HEX_LIT, 1, s.lock), s.hexBright);
      if (s.charge < 0.001 && s.hexBright < 0.001) { ctx.strokeStyle = 'rgba(255,255,255,' + HEX_A + ')'; line(ctx, a, b, 0, 1); continue; }
      if (e.p > 0) { ctx.strokeStyle = 'rgba(255,255,255,' + litA.toFixed(4) + ')'; line(ctx, a, b, 0, e.p); }
      if (e.p < 1) { ctx.strokeStyle = 'rgba(255,255,255,' + dimA.toFixed(4) + ')'; line(ctx, a, b, e.p, 1); }
    }
    // Spokes: solid white; ahead of each comet still dimmed, behind it lit.
    ctx.lineWidth = SW;
    for (var i = 0; i < 6; i++) {
      var n = NODES[i], sp = s.spokes[i], u = (RH * 0.6 + (LEN - RH * 0.6 - RN * 0.5) * sp.p) / LEN;
      if (sp.p <= 0) u = 0;
      if (sp.p >= 1) u = 1;
      if (u > 0) { ctx.strokeStyle = '#ffffff'; line(ctx, [C, C], n, 0, u); }
      if (u < 1) { ctx.strokeStyle = dimStyle(ctx, DIM_SPOKE * s.charge); line(ctx, [C, C], n, u, 1); }
    }
    // Nodes: dimmed until the signal lands, then a spring pop.
    for (i = 0; i < 6; i++) {
      var nd = s.nodes[i];
      ctx.fillStyle = dimStyle(ctx, DIM_NODE * s.charge * (1 - nd.lit));
      ctx.beginPath(); ctx.arc(NODES[i][0], NODES[i][1], RN * nd.pop, 0, TAU); ctx.fill();
    }
    // Hub: stays lit (it is the source); draws in, then pulses.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(C, C, RH * s.hub, 0, TAU); ctx.fill();
  }

  function draw(st, t) {
    var ctx = st.ctx, base = st.base, s = state(t), W = ctx.canvas.width, H = ctx.canvas.height;
    var L = st.layer, lc = L.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    // Tile: the PNG itself (so its rounded edge is exactly the mark's), then the web area repainted with the
    // tile's own gradient, which is flat there, so the seam is invisible and the web can be redrawn freely.
    var ok = st.img && st.img.complete && st.img.naturalWidth;
    if (ok) ctx.drawImage(st.img, 0, 0, W, H);
    ctx.setTransform(base.k, 0, 0, base.k, base.x, base.y);
    var g = ctx.createLinearGradient(0, 0, 0, 1024);
    for (var i = 0; i < 3; i++) { var c = BG[i][1]; g.addColorStop(BG[i][0], 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'); }
    ctx.fillStyle = g;
    if (ok) ctx.fillRect(TILE_IN, TILE_IN, 1024 - 2 * TILE_IN, 1024 - 2 * TILE_IN); else ctx.fillRect(0, 0, 1024, 1024);
    // Specular: a broad soft highlight slides across the tile opposite the tilt, like light on a glass tile.
    var tiltAmt = Math.min(1, Math.sqrt(s.tiltX * s.tiltX + s.tiltY * s.tiltY) / 6);
    if (!st.small && tiltAmt > 0.01) {
      var hx0 = C - s.tiltY * 46, hy0 = 300 + s.tiltX * 46;
      var hg = ctx.createRadialGradient(hx0, hy0, 0, hx0, hy0, 560);
      hg.addColorStop(0, 'rgba(255,255,255,' + (0.2 * tiltAmt) + ')'); hg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hg; ctx.fillRect(0, 0, 1024, 1024);
    }
    var off = parallax(s, st.small), wsc = s.scale * (1 + 0.035 * s.lift);
    // Light under the web: glows sit on the tile around the shapes, so the white web itself stays crisp.
    setK(ctx, base, wsc, off);
    glow(ctx, C, C, RH * 2.2, 0.7 * kf(t, [[0, 0], [150, 0], [330, 0.4], [450, 1], [950, 0]]));
    var heads = [];
    for (i = 0; i < 6; i++) {
      var sp = s.spokes[i]; if (!sp.on) continue;
      var n = NODES[i], dx = (n[0] - C) / LEN, dy = (n[1] - C) / LEN;
      var r = RH + (LEN - RH - RN * 0.55) * sp.p, hx = C + dx * r, hy = C + dy * r, on = sp.on * smooth(clamp(sp.p * 6, 0, 1));
      var tail = Math.min(r - RH * 0.7, 160 * Math.sin(Math.PI * clamp(sp.p * 1.1, 0, 1)) + 30);
      var tg = ctx.createLinearGradient(hx, hy, hx - dx * tail, hy - dy * tail);
      tg.addColorStop(0, 'rgba(225,243,255,' + (0.75 * on) + ')'); tg.addColorStop(1, 'rgba(225,243,255,0)');
      ctx.strokeStyle = tg; ctx.lineCap = 'round'; ctx.lineWidth = SW + 26;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - dx * tail, hy - dy * tail); ctx.stroke();
      glow(ctx, hx, hy, 80, on);
      heads.push([hx, hy, on]);
    }
    for (i = 0; i < 6; i++) glow(ctx, NODES[i][0], NODES[i][1], RN * 2.4, 0.85 * s.nodes[i].flash);
    var traces = [];
    for (i = 0; i < 6; i++) {
      var e = s.edges[i]; if (!e.on) continue;
      var a = NODES[i], b = NODES[(i + 1) % 6], ex = mix(a[0], b[0], e.p), ey = mix(a[1], b[1], e.p);
      var fade = Math.sin(Math.PI * clamp(e.p * 1.2, 0, 1)) * 0.6 + 0.4;
      glow(ctx, ex, ey, 64, fade);
      traces.push([ex, ey, fade]);
    }

    // Web, with the SVG's drop shadow (dy 10, sigma 14, #00245e at 28%). Canvas shadows ignore the transform.
    web(lc, base, s, off);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    // Lifted: the shadow falls further and softer, and away from the parallax shift.
    ctx.shadowColor = 'rgba(0,36,94,' + (SH_A + 0.1 * s.lift).toFixed(3) + ')';
    ctx.shadowOffsetX = -off[0] * 1.6 * base.k; ctx.shadowOffsetY = (10 + 30 * s.lift - off[1] * 1.6) * base.k; ctx.shadowBlur = (SH_BLUR + 30 * s.lift) * base.k;
    ctx.drawImage(L, 0, 0);
    ctx.restore();
    // Lock bloom: the web glows white for a moment.
    if (s.lock > 0.01) {
      ctx.save();
      ctx.globalAlpha = 0.85 * s.lock;
      ctx.shadowColor = 'rgba(225,242,255,1)'; ctx.shadowBlur = 46 * base.k;
      ctx.drawImage(L, 0, 0);
      ctx.restore();
      ctx.drawImage(L, 0, 0);       // the web again on top, so the bloom only lights the tile around it
    }

    setK(ctx, base, wsc, off);
    // Hub shock ring.
    if (s.shock > 0 && s.shock < 1) {
      var sr = RH * 1.02 + 150 * (1 - Math.pow(1 - s.shock, 2.2)), sa = 0.5 * Math.pow(1 - s.shock, 1.6);
      ctx.strokeStyle = 'rgba(255,255,255,' + sa + ')'; ctx.lineWidth = 14 * (1 - s.shock) + 3;
      ctx.beginPath(); ctx.arc(C, C, sr, 0, TAU); ctx.stroke();
    }
    // Comet heads: a bright bead a little wider than the spoke.
    for (i = 0; i < heads.length; i++) {
      ctx.fillStyle = 'rgba(255,255,255,' + heads[i][2] + ')'; ctx.beginPath(); ctx.arc(heads[i][0], heads[i][1], SW * 0.72, 0, TAU); ctx.fill();
    }
    // Node landings: an expanding glow ring.
    for (i = 0; i < 6; i++) {
      var nd = s.nodes[i], p = NODES[i];
      if (nd.ring > 0) {
        var q = 1 - Math.pow(1 - nd.ring, 2.4);
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.62 * Math.pow(1 - nd.ring, 1.4)) + ')';
        ctx.lineWidth = 11 * (1 - nd.ring) + 2;
        ctx.beginPath(); ctx.arc(p[0], p[1], RN * nd.pop + 8 + 58 * q, 0, TAU); ctx.stroke();
      }
    }
    // Hexagon trace heads.
    for (i = 0; i < traces.length; i++) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.95 * traces[i][2]) + ')'; ctx.beginPath(); ctx.arc(traces[i][0], traces[i][1], HW * 0.78, 0, TAU); ctx.fill();
    }
    // Shimmer: a soft diagonal band of light crosses the tile as the web locks.
    if (s.shimmer > 0 && s.shimmer < 1) {
      ctx.setTransform(base.k, 0, 0, base.k, base.x, base.y);
      ctx.save(); ctx.translate(C, C); ctx.rotate(-0.5);
      var sx = -640 + 1280 * inOut(s.shimmer), amp = Math.sin(Math.PI * s.shimmer);
      var sg = ctx.createLinearGradient(sx - 150, 0, sx + 150, 0);
      sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,' + (0.3 * amp) + ')'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg; ctx.fillRect(sx - 150, -900, 300, 1800);
      var tl = ctx.createLinearGradient(sx + 168, 0, sx + 196, 0);
      tl.addColorStop(0, 'rgba(255,255,255,0)'); tl.addColorStop(0.5, 'rgba(255,255,255,' + (0.16 * amp) + ')'); tl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = tl; ctx.fillRect(sx + 168, -900, 28, 1800);
      ctx.restore();
    }
    // Mask by the PNG's own alpha: nothing leaves the rounded tile.
    if (st.img && st.img.complete && st.img.naturalWidth) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(st.img, 0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    return s;
  }

  /* ---------- per-icon canvas ---------- */
  function setup(icon) {
    var st = icon.__lts, ir = icon.getBoundingClientRect(), size = ir.width || icon.offsetWidth || 0;
    if (!size) return false;
    var img = st.img, r = img && img.getBoundingClientRect();
    var sc = icon.offsetWidth ? icon.offsetWidth / size : 1;
    var x = 0, y = 0, w = size * sc, h = (ir.height || size) * sc;
    if (r && r.width > 0) { x = (r.left - ir.left) * sc; y = (r.top - ir.top) * sc; w = r.width * sc; h = r.height * sc; }
    var small = w < 48, dpr = window.devicePixelRatio || 1;
    var ratio = small ? (dpr < 2 ? 2 * Math.max(1, Math.round(dpr)) : Math.min(dpr, 4)) : Math.min(dpr, 2);
    var px = Math.max(1, Math.round(w * ratio));
    var cv = st.canvas;
    cv.style.left = x + 'px'; cv.style.top = y + 'px'; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    if (!st.layer) st.layer = document.createElement('canvas');
    if (st.layer.width !== px) { st.layer.width = px; st.layer.height = px; }
    st.base = { k: px / 1024, x: 0, y: 0 };
    st.small = small;
    st.ctx = cv.getContext('2d');
    return true;
  }

  function render(icon, t) {
    var st = icon.__lts, s = draw(st, t);
    st.canvas.style.opacity = s.veil.toFixed(3);
    // Marks under 48px stay flat (a tilt only blurs them); larger ones lean in 3D.
    icon.style.transform = st.small || (Math.abs(s.tiltX) < 0.01 && Math.abs(s.tiltY) < 0.01) ? '' :
      'perspective(' + Math.round(icon.offsetWidth * 3.2) + 'px) rotateX(' + s.tiltX.toFixed(2) + 'deg) rotateY(' + s.tiltY.toFixed(2) + 'deg)';
  }

  function finish(icon) {
    var st = icon.__lts;
    icon.classList.remove('lt-sweep');
    icon.style.transform = '';
    st.start = 0;
    if (st.ctx) { st.ctx.setTransform(1, 0, 0, 1, 0, 0); st.ctx.clearRect(0, 0, st.canvas.width, st.canvas.height); }
    st.canvas.style.opacity = '0';
  }

  function tick(now) {
    rafId = 0;
    for (var i = running.length - 1; i >= 0; i--) {
      var icon = running[i], t = now - icon.__lts.start;
      if (!isLight() || t >= DURATION) { running.splice(i, 1); finish(icon); continue; }
      render(icon, Math.max(0, t));
    }
    if (running.length) rafId = requestAnimationFrame(tick);
  }

  function play(icon) {
    if (!isLight() || reduce.matches || !icon.__lts) return;
    if (icon.classList.contains('lt-sweep') || icon.classList.contains('lt-anim')) return;
    if (!icon.__lts.img.complete || !icon.__lts.img.naturalWidth) return;
    if (!setup(icon)) return;
    icon.classList.add('lt-sweep');
    icon.__lts.start = performance.now();
    running.push(icon);
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  // For previews and frame capture: stop the clock on one icon and draw it at time t (ms).
  function seek(icon, t) {
    if (!icon.__lts) return;
    var i = running.indexOf(icon);
    if (i >= 0) running.splice(i, 1);
    if (!setup(icon)) return;
    icon.classList.add('lt-sweep');
    render(icon, clamp(t, 0, DURATION));
  }

  function attach(icon) {
    if (icon.__lts || !icon.querySelector('.lt-light')) return;
    var cv = document.createElement('canvas');
    cv.className = 'lt-sweep-canvas';
    cv.setAttribute('aria-hidden', 'true');
    icon.appendChild(cv);
    icon.__lts = { canvas: cv, img: icon.querySelector('.lt-light'), start: 0, layer: null };
    var host = icon.closest('a, button, .brand, .st-about-head') || icon;
    host.addEventListener('mouseenter', function () { play(icon); });
    host.addEventListener('focusin', function () { play(icon); });
  }

  function visible(icon) {
    if (!icon.offsetParent && getComputedStyle(icon).position !== 'fixed') return false;
    var r = icon.getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < (window.innerHeight || 0) && r.left < (window.innerWidth || 0);
  }
  function playVisible(sel) {
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) if (visible(list[i])) play(list[i]);
  }

  function init() {
    var icons = document.querySelectorAll('.lt-icon');
    for (var i = 0; i < icons.length; i++) attach(icons[i]);
    setTimeout(function () { playVisible('.lt-icon'); }, 500);
    setInterval(function () {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      playVisible('.ld-brand .lt-icon, .brand-mark .lt-icon');
    }, REPEAT_MS);
    // After switching to light, let the flip land, then sweep.
    var last = isLight();
    new MutationObserver(function () {
      var now = isLight();
      if (now && !last) setTimeout(function () { playVisible('.lt-icon'); }, 980);
      if (!now) { for (var q = running.length - 1; q >= 0; q--) finish(running[q]); running.length = 0; }
      last = now;
    }).observe(root, { attributes: true, attributeFilter: ['data-lattice-theme'] });
  }

  window.LatticeIconSweep = { play: play, seek: seek, duration: DURATION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
