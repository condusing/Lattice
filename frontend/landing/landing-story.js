// Landing storytelling: the kinetic hero headline, the header's scroll state
// and progress hairline, scroll-linked progress for the example case (it
// settles once and stays) and the method steps (which follow the reader), hero parallax, the hero figures counting up, and the "live"
// state that runs the story diagrams' loops only while they are on screen.
//
// Scroll-reveal itself is the shared runtime (frontend/runtime/motion.js,
// data-reveal attributes in lattice.html). Everything here is transform /
// opacity / CSS-variable only, so nothing shifts layout. One passive scroll
// listener batched into requestAnimationFrame, and it does no work while the
// landing is hidden (the workbench is open). Under prefers-reduced-motion the
// headline is left whole, progress reads as complete, nothing counts or
// loops; with JavaScript off the markup already shows the finished state.
(function () {
  'use strict';
  var land = document.getElementById('landing-page');
  var home = document.getElementById('home');
  if (!land || !home) return;
  var M = window.LatticeMotion || null;
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function still() { return M ? !M.enabled() : !!(mq && mq.matches) || !('IntersectionObserver' in window); }

  // ---------- kinetic headline: split into lines and words ----------
  // The words rise out of a clipped line, one after another. Text content and
  // reading order are unchanged; the split is skipped under reduced motion.
  var h1 = home.querySelector('.ld-hero h1');
  function splitHeadline() {
    if (!h1 || h1.getAttribute('data-split') === '1' || still()) return;
    var lines = [[]];
    Array.prototype.forEach.call(h1.childNodes, function (n) {
      if (n.nodeName === 'BR') lines.push([]);
      else lines[lines.length - 1].push(n.textContent);
    });
    var frag = document.createDocumentFragment(), i = 0;
    lines.forEach(function (parts, li) {
      var text = parts.join('').trim();
      if (!text) return;
      var line = document.createElement('span');
      line.className = 'ld-line ld-line-' + (li + 1);
      text.split(/\s+/).forEach(function (word, wi) {
        if (wi) line.appendChild(document.createTextNode(' '));
        var w = document.createElement('span'), inner = document.createElement('span');
        w.className = 'ld-w'; inner.className = 'ld-wi';
        inner.style.setProperty('--i', String(i++));
        inner.textContent = word;
        w.appendChild(inner); line.appendChild(w);
      });
      if (li) frag.appendChild(document.createElement('br'));
      frag.appendChild(line);
    });
    h1.textContent = '';
    h1.appendChild(frag);
    h1.setAttribute('data-split', '1');
    h1.classList.add('is-kinetic');
  }
  splitHeadline();

  // ---------- hero figures count up once ----------
  var counted = false;
  function countFigures() {
    if (counted || land.hidden || home.hidden) return;
    counted = true;
    if (still() || !M) return;
    home.querySelectorAll('.ld-proof [data-count]').forEach(function (el, k) {
      var to = parseFloat(el.getAttribute('data-count')) || 0;
      var fmt = function (n) { return Math.round(n).toLocaleString('en-US'); };
      el.textContent = fmt(0);
      setTimeout(function () { M.countUp(el, to, { duration: 1400 + k * 200, format: fmt }); }, 700 + k * 120);
    });
  }

  // ---------- scroll-linked progress ----------
  var header = land.querySelector('.ld-top');
  var bar = land.querySelector('.ld-progress');
  var hero = home.querySelector('.ld-hero');
  var tracked = Array.prototype.slice.call(home.querySelectorAll('[data-scroll-progress]'));
  var visible = new Set();
  var queued = false;
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function measure() {
    queued = false;
    if (land.hidden) return;
    var y = window.scrollY || window.pageYOffset || 0, vh = window.innerHeight || 1;
    if (header) header.classList.toggle('is-scrolled', y > 8);
    var calm = still();
    if (bar) {
      var max = Math.max(1, document.documentElement.scrollHeight - vh);
      bar.style.transform = 'scaleX(' + (home.hidden ? 0 : clamp(y / max)).toFixed(4) + ')';
    }
    if (hero) {
      var hh = hero.offsetHeight || 1;
      hero.style.setProperty('--hero-y', calm ? '0' : clamp(y / hh).toFixed(4));
    }
    var reads = [];
    visible.forEach(function (el) {
      var r = el.getBoundingClientRect(), last = el.classList.contains('ld-steps') ? el.lastElementChild : null;
      reads.push([el, r, last ? last.offsetTop : -1]);
    });
    reads.forEach(function (x) {
      var el = x[0], r = x[1], p;
      if (x[2] >= 0) el.style.setProperty('--rail-h', x[2] + 'px');
      if (calm) p = 1;
      else if (el.classList.contains('ld-steps')) p = clamp((vh * 0.62 - r.top) / Math.max(1, r.height));
      else p = Math.max(parseFloat(el.style.getPropertyValue('--p')) || 0, clamp((vh - r.top) / (vh * 0.75)));
      el.style.setProperty('--p', p.toFixed(4));
    });
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(measure); } }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) visible.add(e.target); else visible.delete(e.target); });
      queue();
    }, { rootMargin: '10% 0px 10% 0px' });
    tracked.forEach(function (el) { io.observe(el); });
    // Story diagrams and the closing panel loop only while on screen.
    var live = new IntersectionObserver(function (es) {
      es.forEach(function (e) { e.target.classList.toggle('is-live', e.isIntersecting && !still()); });
    }, { threshold: 0.2 });
    home.querySelectorAll('[data-live]').forEach(function (el) { live.observe(el); });
  } else {
    tracked.forEach(function (el) { el.style.setProperty('--p', '1'); });
  }
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue, { passive: true });
  window.addEventListener('hashchange', function () { requestAnimationFrame(function () { countFigures(); queue(); }); });
  if (M && M.onReducedChange) M.onReducedChange(function (r) {
    if (r) home.querySelectorAll('.is-live').forEach(function (el) { el.classList.remove('is-live'); });
    queue();
  });
  countFigures();
  queue();
})();
