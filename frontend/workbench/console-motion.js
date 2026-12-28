// Lattice workbench: restrained motion for the lookup console.
//
// Everything here is additive and goes through window.LatticeMotion, so it
// does nothing under prefers-reduced-motion and nothing at all when the
// runtime is missing. Nothing here changes what a result says, which
// elements exist, or their order; it only times how they appear.
//   - resultEntrance(root, r): first render of a result only. The top-level
//     blocks rise in with a small stagger, the four counts count up and the
//     coverage bar draws from the left. Re-renders of the same result (a deep
//     scan finishing, a filter change) are left alone, and there is no
//     scroll-reveal on the live result list.
//   - The module switcher gets one sliding indicator behind the active rail
//     item, positioned from the items' own aria-current state.
(function (loader) {
  "use strict";
  if (!loader) return;
  loader.register("workbench", function (__lattice_env) {
    const E = __lattice_env;
    const M = () => window.LatticeMotion || null;
    let lastEntered = null;

    function keyOf(r) {
      if (!r) return null;
      return String(r.id || "") + "|" + String(r.source || "") + "|" + String(r.query || "");
    }

    E.resultEntrance = function resultEntrance(root, r) {
      const key = keyOf(r);
      const same = key && key === lastEntered;
      lastEntered = key;
      // A zero count reads quieter than a real one (styling hook only).
      if (root) root.querySelectorAll(".rv-counts .rv-count").forEach((c) => {
        const b = c.querySelector(":scope > b");
        c.classList.toggle("is-zero", !!b && /^0$/.test(String(b.textContent).trim()));
      });
      const motion = M();
      if (same || !motion || motion.reduced() || !root) return;
      const t = motion.tokens();
      // Header, counts and the first blocks rise in turn; later blocks are
      // below the fold and simply appear, so long results stay snappy.
      const blocks = Array.from(root.children).filter((el) => !el.hidden).slice(0, 7);
      motion.enter(blocks, { variant: "rise", distance: 10, duration: t.durations.slow, stagger: Math.round(t.stagger * 0.6) });
      // Counts: the final value is written first (the DOM is already right),
      // then the figure counts up to it, clamped to 0..value so an early
      // animation frame can never show a figure outside that range.
      const fmt = E.fmt && E.fmt.count ? E.fmt.count : (n) => String(n);
      root.querySelectorAll(".rv-counts .rv-count > b").forEach((b) => {
        const to = Number(String(b.textContent).replace(/[^\d.-]/g, ""));
        if (!Number.isFinite(to) || to <= 0) return;
        motion.countUp(b, to, { from: 0, duration: t.durations.slow, format: (n) => fmt(Math.min(to, Math.max(0, Math.round(n)))) });
      });
      const track = root.querySelector(".rv-coverage-track");
      if (track) motion.animate(track, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: t.durations.slower, delay: 120, easing: t.easings.expensive, fill: "backwards" });
      const pill = root.querySelector(".rv-status");
      if (pill) pill.classList.add("rv-status-enter");
    };

    // ---------- module switcher indicator ----------
    function setupIndicator() {
      const nav = document.getElementById("module-nav");
      if (!nav || nav.__ltIndicator) return;
      nav.__ltIndicator = true;
      let ind = null, last = null, raf = 0;
      const ensure = () => {
        if (ind && ind.parentNode === nav) return ind;
        ind = document.createElement("span");
        ind.className = "nav-indicator";
        ind.setAttribute("aria-hidden", "true");
        nav.prepend(ind);
        return ind;
      };
      const place = () => {
        raf = 0;
        const active = nav.querySelector('.nav-item[aria-current="page"]');
        const el = ensure();
        if (!active || active.offsetParent === null) { el.classList.remove("is-on"); nav.classList.remove("has-indicator"); last = null; return; }
        const box = { x: active.offsetLeft, y: active.offsetTop, w: active.offsetWidth, h: active.offsetHeight };
        el.style.width = box.w + "px";
        el.style.height = box.h + "px";
        el.style.transform = "translate(" + box.x + "px," + box.y + "px)";
        el.classList.add("is-on");
        nav.classList.add("has-indicator");
        const motion = M();
        if (last && motion && !motion.reduced() && (last.x !== box.x || last.y !== box.y || last.w !== box.w)) {
          const t = motion.tokens();
          const sx = box.w ? last.w / box.w : 1, sy = box.h ? last.h / box.h : 1;
          motion.animate(el, [
            { transform: "translate(" + last.x + "px," + last.y + "px) scale(" + sx + "," + sy + ")" },
            { transform: "translate(" + box.x + "px," + box.y + "px) scale(1,1)" },
          ], { duration: t.durations.base + 60, easing: t.easings.expensive, fill: "none" });
        }
        last = box;
      };
      const schedule = () => { if (!raf) raf = requestAnimationFrame(place); };
      new MutationObserver((list) => {
        // Ignore our own indicator moving in and out of the nav.
        if (list.every((m) => m.target === ind || [...m.addedNodes, ...m.removedNodes].every((n) => n === ind))) return;
        schedule();
      }).observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-current"] });
      if (typeof ResizeObserver === "function") new ResizeObserver(() => { last = null; schedule(); }).observe(nav);
      window.addEventListener("resize", () => { last = null; schedule(); });
      schedule();
    }

    return function initializeSection() {
      setupIndicator();
    };
  });
})(window.__LatticeFrontend);
