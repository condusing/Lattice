/* Lattice motion runtime: one place every surface calls for entrance and
   scroll-reveal motion. Zero dependencies; CSS transitions for reveals,
   the Web Animations API for scripted entrances, IntersectionObserver for
   scroll. prefers-reduced-motion is checked live: under it nothing moves,
   content is shown in its final state at once. See docs/DESIGN.md.

   Markup contract (opt a section in):
     <section data-reveal>                      rise + fade when it scrolls in
     <div data-reveal="fade|rise|scale|left|right">
     <ul data-reveal-stagger="70">              children with data-reveal enter in turn (ms step, optional)
     <div data-reveal data-reveal-delay="120">  extra delay in ms
   Content is only hidden while <html> carries .lt-motion, which this file
   sets before first paint when motion is allowed, so no-JS, print and
   reduced-motion users always see everything. */
(function (root, factory) {
  "use strict";
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LatticeMotion = api;
})(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";
  const doc = root.document;
  const DEFAULTS = Object.freeze({
    durations: { instant: 80, fast: 140, base: 220, slow: 360, slower: 560, reveal: 720 },
    easings: {
      standard: "cubic-bezier(0.2, 0, 0, 1)", out: "cubic-bezier(0.22, 1, 0.36, 1)", in: "cubic-bezier(0.4, 0, 1, 1)",
      inOut: "cubic-bezier(0.65, 0, 0.35, 1)", expensive: "cubic-bezier(0.16, 1, 0.3, 1)", emphasized: "cubic-bezier(0.05, 0.7, 0.1, 1)",
      press: "cubic-bezier(0.34, 1.36, 0.64, 1)",
    },
    stagger: 60, distance: 18, maxStaggerSteps: 10,
  });
  const VARIANTS = ["rise", "fade", "scale", "left", "right"];
  const mq = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const listeners = new Set();
  const hasIO = typeof root.IntersectionObserver === "function";

  function reduced() { return !!(mq && mq.matches); }
  function enabled() { return !reduced() && hasIO; }
  function onReducedChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }

  function cssVar(name) {
    try { return doc ? getComputedStyle(doc.documentElement).getPropertyValue(name).trim() : ""; } catch { return ""; }
  }
  function ms(v, fallback) {
    const m = /^(-?[\d.]+)(ms|s)$/.exec(String(v || "").trim());
    if (!m) return fallback;
    return m[2] === "s" ? parseFloat(m[1]) * 1000 : parseFloat(m[1]);
  }
  /** Current motion tokens from theme.css (falls back to the defaults off-DOM). */
  function tokens() {
    const d = DEFAULTS.durations, e = DEFAULTS.easings;
    return {
      durations: { instant: ms(cssVar("--dur-instant"), d.instant), fast: ms(cssVar("--dur-fast"), d.fast), base: ms(cssVar("--dur-base"), d.base), slow: ms(cssVar("--dur-slow"), d.slow), slower: ms(cssVar("--dur-slower"), d.slower), reveal: ms(cssVar("--dur-reveal"), d.reveal) },
      easings: { standard: cssVar("--ease-standard") || e.standard, out: cssVar("--ease-out") || e.out, in: cssVar("--ease-in") || e.in, inOut: cssVar("--ease-in-out") || e.inOut, expensive: cssVar("--ease-expensive") || e.expensive, emphasized: cssVar("--ease-emphasized") || e.emphasized, press: cssVar("--ease-press") || e.press },
      stagger: ms(cssVar("--stagger-step"), DEFAULTS.stagger),
    };
  }

  function toList(target, scope) {
    if (!target) return [];
    if (typeof target === "string") return Array.from((scope || doc).querySelectorAll(target));
    if (target.nodeType === 1 || target.nodeType === 9 || target.nodeType === 11) return [target];
    return Array.from(target).filter((n) => n && n.nodeType === 1);
  }

  /** Keyframes for an entrance variant (from hidden to rest). */
  function keyframesFor(variant, distance) {
    const d = distance == null ? DEFAULTS.distance : distance;
    switch (variant) {
      case "fade": return [{ opacity: 0 }, { opacity: 1 }];
      case "scale": return [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }];
      case "left": return [{ opacity: 0, transform: "translate3d(" + -d + "px,0,0)" }, { opacity: 1, transform: "none" }];
      case "right": return [{ opacity: 0, transform: "translate3d(" + d + "px,0,0)" }, { opacity: 1, transform: "none" }];
      default: return [{ opacity: 0, transform: "translate3d(0," + d + "px,0)" }, { opacity: 1, transform: "none" }];
    }
  }

  /** Reduced-motion-safe Element.animate. Returns the Animation, or null when
      motion is reduced or unsupported (the element is left in its final state). */
  function animate(el, keyframes, options) {
    if (!el || typeof el.animate !== "function" || reduced()) return null;
    const t = tokens();
    const opts = Object.assign({ duration: t.durations.base, easing: t.easings.out, fill: "backwards" }, options || {});
    return el.animate(keyframes, opts);
  }

  /** Scripted entrance for one element or a list (staggered). Resolves when done.
      opts: variant (rise|fade|scale|left|right), duration, delay, easing, stagger (ms), distance (px). */
  function enter(target, opts) {
    const o = opts || {};
    const list = toList(target);
    if (!list.length || reduced()) return Promise.resolve();
    const t = tokens();
    const step = o.stagger == null ? t.stagger : o.stagger;
    const frames = keyframesFor(o.variant || "rise", o.distance);
    const anims = list.map((el, i) => animate(el, frames, {
      duration: o.duration == null ? t.durations.slow : o.duration,
      delay: (o.delay || 0) + Math.min(i, DEFAULTS.maxStaggerSteps) * step,
      easing: o.easing || t.easings.expensive, fill: "backwards",
    })).filter(Boolean);
    return Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(() => {});
  }

  /** Staggered entrance of a container's children (or a selector inside it). */
  function stagger(container, opts) {
    const o = opts || {};
    const host = toList(container)[0];
    if (!host) return Promise.resolve();
    const kids = o.selector ? Array.from(host.querySelectorAll(o.selector)) : Array.from(host.children);
    return enter(kids, o);
  }

  // ---------- scroll reveal ----------
  const SELECTOR = "[data-reveal]";
  let io = null;
  const observed = new WeakSet();

  function finish(el) {
    el.classList.add("is-revealed");
    const done = () => { el.classList.add("is-reveal-done"); el.style.removeProperty("--reveal-delay"); };
    if (!enabled()) { done(); return; }
    let fired = false;
    const once = (e) => { if (e && e.target !== el) return; if (fired) return; fired = true; el.removeEventListener("transitionend", once); done(); };
    el.addEventListener("transitionend", once);
    const delay = parseFloat(el.style.getPropertyValue("--reveal-delay")) || 0;
    setTimeout(once, tokens().durations.reveal + delay + 120);
  }

  function staggerParent(el) {
    const p = el.parentElement && el.parentElement.closest("[data-reveal-stagger]");
    return p && p.contains(el) ? p : null;
  }

  function onIntersect(entries) {
    const hits = entries.filter((e) => e.isIntersecting).map((e) => e.target);
    if (!hits.length) return;
    hits.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
    const counters = new Map();
    const base = tokens().stagger;
    for (const el of hits) {
      io.unobserve(el);
      let delay = parseFloat(el.getAttribute("data-reveal-delay")) || 0;
      const parent = staggerParent(el);
      if (parent) {
        const n = counters.get(parent) || 0;
        counters.set(parent, n + 1);
        const attr = parseFloat(parent.getAttribute("data-reveal-stagger"));
        delay += Math.min(n, DEFAULTS.maxStaggerSteps) * (isFinite(attr) && attr >= 0 ? attr : base);
      }
      if (delay && enabled()) el.style.setProperty("--reveal-delay", Math.round(delay) + "ms");
      finish(el);
    }
  }

  function ensureObserver() {
    if (io || !enabled()) return io;
    io = new root.IntersectionObserver(onIntersect, { root: null, rootMargin: "0px 0px -8% 0px", threshold: 0.01 });
    return io;
  }

  /** Show every [data-reveal] in root (or the element itself) at once, no motion. */
  function revealNow(target) {
    const scope = target ? toList(target)[0] : doc;
    if (!scope) return;
    const els = (scope.matches && scope.matches(SELECTOR) ? [scope] : []).concat(Array.from(scope.querySelectorAll(SELECTOR)));
    for (const el of els) { if (io) io.unobserve(el); el.classList.add("is-revealed", "is-reveal-done"); el.style.removeProperty("--reveal-delay"); }
  }

  /** Start observing every not-yet-revealed [data-reveal] under root (default: document).
      Safe to call repeatedly, e.g. after a surface renders new content. */
  function reveal(target) {
    const scope = target ? toList(target)[0] : doc;
    if (!scope) return { disconnect() {} };
    if (!enabled()) { revealNow(scope); return { disconnect() {} }; }
    const obs = ensureObserver();
    const els = (scope.matches && scope.matches(SELECTOR) ? [scope] : []).concat(Array.from(scope.querySelectorAll(SELECTOR)));
    const mine = [];
    for (const el of els) {
      if (el.classList.contains("is-revealed") || observed.has(el)) continue;
      observed.add(el); obs.observe(el); mine.push(el);
    }
    return { disconnect() { for (const el of mine) { obs.unobserve(el); observed.delete(el); } } };
  }

  /** Watch a subtree for newly added [data-reveal] nodes (opt-in, scoped; use on
      landing-style surfaces, not on the dense workbench result list). Returns stop(). */
  function watch(target) {
    const scope = toList(target)[0];
    if (!scope || typeof root.MutationObserver !== "function") return () => {};
    reveal(scope);
    let queued = false;
    const mo = new root.MutationObserver(() => {
      if (queued) return; queued = true;
      (root.requestAnimationFrame || setTimeout)(() => { queued = false; reveal(scope); });
    });
    mo.observe(scope, { childList: true, subtree: true });
    return () => mo.disconnect();
  }

  /** Count a number up into el.textContent (insights figures). format(n) optional. */
  function countUp(el, to, opts) {
    const o = opts || {};
    const target = Number(to) || 0;
    const fmt = typeof o.format === "function" ? o.format : (n) => String(Math.round(n));
    if (!el) return Promise.resolve();
    if (reduced() || !root.requestAnimationFrame) { el.textContent = fmt(target); return Promise.resolve(); }
    const from = Number(o.from) || 0, dur = o.duration == null ? tokens().durations.slower : o.duration;
    return new Promise((resolve) => {
      const t0 = root.performance ? root.performance.now() : Date.now();
      const tick = (now) => {
        const p = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - Math.pow(1 - p, 4);
        el.textContent = fmt(from + (target - from) * e);
        if (p < 1) root.requestAnimationFrame(tick); else resolve();
      };
      root.requestAnimationFrame(tick);
    });
  }

  function syncRootClass() {
    if (!doc || !doc.documentElement) return;
    doc.documentElement.classList.toggle("lt-motion", enabled());
  }

  if (doc) {
    syncRootClass();
    const handle = () => {
      syncRootClass();
      if (reduced()) revealNow(doc);
      else reveal(doc);
      for (const cb of listeners) { try { cb(reduced()); } catch {} }
    };
    if (mq) { if (mq.addEventListener) mq.addEventListener("change", handle); else if (mq.addListener) mq.addListener(handle); }
    const boot = () => reveal(doc);
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot, { once: true }); else boot();
    root.addEventListener && root.addEventListener("beforeprint", () => revealNow(doc));
  }

  return Object.freeze({
    VARIANTS, DEFAULTS, reduced, enabled, onReducedChange, tokens, keyframesFor,
    animate, enter, stagger, reveal, revealNow, watch, countUp,
  });
});
