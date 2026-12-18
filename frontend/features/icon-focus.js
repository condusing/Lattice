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
