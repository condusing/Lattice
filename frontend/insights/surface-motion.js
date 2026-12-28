/* Lattice — motion for the Insights, Cases and Investigation surfaces.
 *
 * window.LatticeInsightsMotion choreographs what a view does when it
 * appears: cards and panels enter in turn, figures count up, bars and the
 * risk dial grow to their value, the section tab highlight slides to the
 * new tab and <details> open with a short reveal. Everything goes through
 * window.LatticeMotion (frontend/runtime/motion.js), so it is skipped
 * entirely under prefers-reduced-motion and when the runtime is missing.
 *
 * Nothing here changes text, order, focus or ARIA. Counting figures are
 * drawn in a closed shadow root over the real number, so textContent and
 * the accessible name always read the final value. Re-renders of the same
 * view stay still; only a view change (or the first paint) animates.
 */
(function (root) {
  'use strict';
  var doc = root.document;
  function M() { return root.LatticeMotion || null; }
  function on() { var m = M(); return !!(m && !m.reduced() && typeof Element !== 'undefined' && Element.prototype.animate); }
  function tk() { var m = M(); return m ? m.tokens() : { durations: { fast: 140, base: 220, slow: 360, slower: 560, reveal: 720 }, easings: { expensive: 'cubic-bezier(0.16,1,0.3,1)', out: 'cubic-bezier(0.22,1,0.36,1)', standard: 'cubic-bezier(0.2,0,0,1)' }, stagger: 60 }; }
  function list(rootEl, sel) { return rootEl ? Array.prototype.slice.call(rootEl.querySelectorAll(sel)) : []; }
  function visible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < (root.innerHeight || 900) + 40; }

  /* Cards and panels: rise in turn, at most a dozen, only what is in view. */
  function stagger(items, opts) {
    if (!on() || !items || !items.length) return;
    var o = opts || {}, t = tk(), max = o.max || 12, shown = items.filter(visible).slice(0, max);
    if (!shown.length) return;
    M().enter(shown, { variant: o.variant || 'rise', distance: o.distance == null ? 12 : o.distance, duration: o.duration || t.durations.slow, easing: t.easings.expensive, stagger: o.stagger == null ? Math.min(45, t.stagger) : o.stagger, delay: o.delay || 0 });
  }

  /* A figure counts up from zero. The real text stays in the light DOM. */
  var NUM = /^(\D{0,3}?)(\d{1,3}(?:,\d{3})+|\d+)(\s?(?:%|\/\s?\d+)?)$/;
  function countUp(el, delay) {
    if (!on() || !el || el.children.length || el.__ltCounted || !visible(el)) return;
    var text = el.textContent.trim(), m = NUM.exec(text);
    if (!m) return;
    var target = Number(m[2].replace(/,/g, ''));
    if (!(target > 1) || target > 1e7 || !Element.prototype.attachShadow) return;
    el.__ltCounted = true;
    var host = doc.createElement('span'); host.className = 'lt-num'; host.textContent = el.textContent; el.replaceChildren(host);
    var shadow; try { shadow = host.attachShadow({ mode: 'closed' }); } catch (_) { return; }
    var face = doc.createElement('span'); face.setAttribute('aria-hidden', 'true'); face.style.fontVariantNumeric = 'tabular-nums';
    var keep = doc.createElement('span'); keep.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
    keep.append(doc.createElement('slot'));
    var grouped = m[2].indexOf(',') >= 0, fmt = function (n) { var v = Math.round(n); return m[1] + (grouped ? v.toLocaleString('en-US') : String(v)) + m[3]; };
    face.textContent = fmt(0); shadow.append(face, keep);
    setTimeout(function () {
      M().countUp(face, target, { from: 0, duration: tk().durations.slower + 120, format: fmt }).then(function () { shadow.replaceChildren(doc.createElement('slot')); });
    }, delay || 0);
  }
  function countAll(rootEl, sel) { list(rootEl, sel).slice(0, 16).forEach(function (el, i) { countUp(el, i * 40); }); }

  /* Bars grow from their start; the risk dial sweeps to its value. */
  function grow(rootEl) {
    if (!on() || !rootEl) return;
    // A wipe (clip-path) rather than a scale: boxes keep their size, so
    // hit-testing, focus rings and segment buttons stay where they are.
    var t = tk(), bars = list(rootEl, '.ri-driver-bar > span, .ri-cat-track > span, .ri-queue-bar > span, .module-bar-fill, .risk-scale-fill, .ri-coverage-bar, .lx-frontier-bar').filter(visible).slice(0, 40);
    bars.forEach(function (b, i) {
      M().animate(b, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: t.durations.slower, delay: 80 + Math.min(i, 12) * 30, easing: t.easings.expensive, fill: 'backwards' });
    });
    list(rootEl, '.ri-dial-fill').forEach(function (c) {
      var end = root.getComputedStyle(c).strokeDasharray;
      if (!end || end === 'none') return;
      M().animate(c, [{ strokeDasharray: '0 100' }, { strokeDasharray: end }], { duration: t.durations.reveal, delay: 120, easing: t.easings.expensive, fill: 'backwards' });
    });
    list(rootEl, '.insight-chart .trend-line').forEach(function (p) {
      var len = 0; try { len = p.getTotalLength(); } catch (_) {}
      if (!(len > 0)) return;
      M().animate(p, [{ strokeDasharray: len + ' ' + len, strokeDashoffset: len }, { strokeDasharray: len + ' ' + len, strokeDashoffset: 0 }], { duration: t.durations.reveal + 200, delay: 120, easing: t.easings.expensive, fill: 'backwards' });
    });
    list(rootEl, '.insight-chart .trend-dot').forEach(function (d, i) { M().animate(d, [{ opacity: 0 }, { opacity: 1 }], { duration: t.durations.base, delay: 260 + i * 24, fill: 'backwards' }); });
  }

  /* The section tab strip: a highlight slides from the previous tab. */
  function ink(strip, prevName) {
    if (!strip) return;
    var cur = strip.querySelector('[aria-selected="true"]');
    var bar = strip.querySelector('.insights-tab-ink');
    if (!on() || !cur) { if (bar) bar.remove(); strip.classList.remove('has-ink'); return; }
    if (!bar) { bar = doc.createElement('span'); bar.className = 'insights-tab-ink'; bar.setAttribute('aria-hidden', 'true'); strip.prepend(bar); }
    strip.classList.add('has-ink');
    var place = function (b) { return { x: b.offsetLeft, w: b.offsetWidth, y: b.offsetTop, h: b.offsetHeight }; };
    var to = place(cur);
    if (!to.w) { strip.classList.remove('has-ink'); return; }
    bar.style.width = to.w + 'px'; bar.style.height = to.h + 'px'; bar.style.transform = 'translate(' + to.x + 'px,' + to.y + 'px)';
    var prev = prevName && strip.querySelector('[data-insight-tab="' + prevName + '"]');
    if (prev && prev !== cur) {
      var from = place(prev), t = tk();
      M().animate(bar, [{ transform: 'translate(' + from.x + 'px,' + from.y + 'px) scaleX(' + (from.w / to.w).toFixed(3) + ')' }, { transform: 'translate(' + to.x + 'px,' + to.y + 'px) scaleX(1)' }], { duration: t.durations.slow, easing: t.easings.expensive, fill: 'none' });
    }
  }

  /* <details>: content rises in when opened; the chevron eases in CSS. */
  function bindDetails(rootEl) {
    if (!rootEl || rootEl.__ltDetails) return;
    rootEl.__ltDetails = true;
    rootEl.addEventListener('toggle', function (e) {
      var d = e.target;
      if (!d || d.tagName !== 'DETAILS' || !d.open || !on()) return;
      var kids = Array.prototype.filter.call(d.children, function (k) { return k.tagName !== 'SUMMARY'; });
      if (kids.length) M().enter(kids.slice(0, 6), { variant: 'rise', distance: 6, duration: tk().durations.slow, stagger: 30 });
    }, true);
  }

  /* One view of the Insights dashboard has rendered. */
  var CARD_SEL = '.insight-card, .ws-stat, .wl-card, .context-coverage, .context-section, .risk-hero, .insight-panel, .insights-run-context, .lx-hero, .cx-hero, .case-layout > *, .ri-grid > *, .insight-empty';
  function afterRender(dash, info) {
    if (!dash) return;
    var i = info || {};
    bindDetails(dash);
    ink(dash.querySelector('.insights-tabs'), i.changed ? i.prevView : null);
    if (!i.changed) return;
    var cards = list(dash, CARD_SEL).filter(function (el) { var p = el.parentElement && el.parentElement.closest(CARD_SEL); return !p || !dash.contains(p); });
    stagger(cards, { max: 10 });
    var head = dash.querySelector('.insights-head');
    if (head && on()) M().enter(head, { variant: 'fade', duration: tk().durations.slow });
    list(dash, '.context-findings').forEach(function (c) { stagger(Array.prototype.slice.call(c.children), { max: 6, delay: 120, distance: 8 }); });
    countAll(dash, '.insight-card strong, .ri-dial-value strong, .ws-stat strong, .context-section-head > span, .lx-stat strong, .cx-metrics strong');
    grow(dash);
  }

  /* The investigation workspace switched tab (or opened). */
  function workspaceTab(panel, changed) {
    if (!panel || !changed || !on()) return;
    var t = tk();
    M().enter(Array.prototype.slice.call(panel.children, 0, 8), { variant: 'rise', distance: 8, duration: t.durations.slow, stagger: 35 });
    var tl = panel.querySelector('.ws-timeline');
    if (tl) {
      M().animate(tl, [{ backgroundSize: '2px 0%' }, { backgroundSize: '2px 100%' }], { duration: t.durations.reveal, easing: t.easings.expensive, fill: 'backwards' });
      stagger(list(tl, '.ws-ev'), { variant: 'left', distance: 10, max: 14, stagger: 40, delay: 80 });
    }
    countAll(panel, '.ws-stat strong');
    bindDetails(panel);
  }

  root.LatticeInsightsMotion = Object.freeze({ afterRender: afterRender, workspaceTab: workspaceTab, stagger: stagger, countUp: countUp, grow: grow, ink: ink, bindDetails: bindDetails, enabled: on });
})(window);
