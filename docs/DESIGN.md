# Lattice design foundation

The shared base every surface (landing, workbench, insights, cases) builds on:
tokens in `frontend/styles/theme.css`, shared primitives in
`frontend/styles/foundation.css` (loaded last), and one motion runtime,
`frontend/runtime/motion.js` (`window.LatticeMotion`, loaded in `<head>`).

Two themes only: Apple light (default, `html[data-lattice-theme="light"]`) and
graphite dark (`html[data-lattice-theme="dark"]`). Restrained palette, one
accent (blue in light, silver in dark), hierarchy from weight, size and grey.
Everything is self-contained: system font stacks, no CDNs, no network fonts,
no runtime dependencies, no build step.

## Rules for surfaces

- Use tokens, never raw hex or ad-hoc durations. Every colour token has a
  light and a dark value, so a surface that only uses tokens is themed for free.
- Keep existing class names, IDs, `data-*` hooks and ARIA. Change appearance
  in CSS; add classes rather than rewrite markup.
- Animate `transform` and `opacity` only (colour/shadow transitions are fine
  on hover). No layout-affecting animation, no per-frame JS on the workbench.
- Must work at 390px. Wide tables go in `.lt-table-wrap`.
- Reduced motion is automatic if you time things with `--dur-*` tokens or go
  through `LatticeMotion`. If you write a raw `@keyframes`, add it to a
  `@media (prefers-reduced-motion: reduce)` block too.
- Register every new JS/CSS file in `server/frontend-assets.cjs` and link it
  in `lattice.html`, or it 404s.

## Tokens (theme.css)

Existing names (`--canvas`, `--surface`, `--surface-2/3`, `--text`, `--text-body`,
`--text-2..4`, `--accent`, `--accent-strong`, `--accent-soft`, `--on-accent`,
`--positive|candidate|warning|error|unknown` + `-soft`, `--ent-*`, `--hairline`,
`--border`, `--border-strong`, `--fill`, `--track`, `--sh-card|panel|lift|overlay`,
`--r-pill|chip|thumb|card|panel|hero`, `--radius-sm|md|lg`, `--glass`, `--sans`,
`--mono`, `--ease-spring`, `--ease-out-quart`) all still work.

Added:

| Group | Tokens |
|---|---|
| Type families | `--font-display` (SF Pro Display / Segoe UI Variable Display), `--font-text` (= `--sans`), `--font-mono` (= `--mono`) |
| Type scale | `--fs-2xs` 11, `--fs-xs` 12, `--fs-sm` 13, `--fs-base` 14, `--fs-md` 15, `--fs-lg` 17, `--fs-xl` 21, `--fs-2xl` 28, `--fs-3xl` 34, `--fs-4xl` clamp(36–48), `--fs-hero` clamp(40–72) |
| Line height | `--lh-tight` 1.08, `--lh-snug` 1.25, `--lh-base` 1.47, `--lh-loose` 1.6 |
| Weight | `--fw-regular` 400, `--fw-medium` 500, `--fw-semibold` 600, `--fw-bold` 700 |
| Tracking | `--tracking-hero` -0.035em, `--tracking-title` -0.022em, `--tracking-tight` -0.01em, `--tracking-normal` 0, `--tracking-caps` 0.06em |
| Spacing (4px base) | `--space-0` 0, `-1` 4, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-7` 32, `-8` 40, `-9` 48, `-10` 64, `-11` 80, `-12` 112 |
| Radii | `--radius-xs` 6, (`--radius-sm` 8, `--radius-md` 12, `--radius-lg` 18), `--radius-xl` 22, `--radius-2xl` 26, `--radius-pill` |
| Elevation | `--elev-0` … `--elev-5` (1 hairline lift → 5 overlay); dark uses a 1px light ring + deep shadow |
| Lines | `--divider`, `--line-subtle`, `--line-strong`, `--line-focus` |
| Accent states | `--accent-hover`, `--accent-press`, `--accent-ring` (focus ring colour) |
| Surfaces | `--surface-sunken`, `--surface-overlay` (glass menus), `--scrim` (dialog backdrop) |
| Loading / toast | `--skeleton-base`, `--skeleton-shine`, `--toast-bg`, `--toast-text` |
| Durations | `--dur-instant` 80ms, `--dur-fast` 140ms, `--dur-base` 220ms, `--dur-slow` 360ms, `--dur-slower` 560ms, `--dur-reveal` 720ms |
| Easings | `--ease-standard` (0.2,0,0,1), `--ease-out` (0.22,1,0.36,1), `--ease-in` (0.4,0,1,1), `--ease-in-out` (0.65,0,0.35,1), `--ease-expensive` (0.16,1,0.3,1), `--ease-emphasized` (0.05,0.7,0.1,1), `--ease-press` (0.34,1.36,0.64,1, slight overshoot) |
| Choreography | `--stagger-step` 60ms, `--reveal-distance` 18px |
| Layers | `--z-base` 0, `--z-raised` 10, `--z-sticky` 30, `--z-overlay` 60, `--z-toast` 80, `--z-modal` 100 |

Under `prefers-reduced-motion: reduce` every `--dur-*` becomes 1ms,
`--stagger-step` 0 and `--reveal-distance` 0, so anything timed with them
stops on its own.

Guidance: use `--ease-expensive` + `--dur-slow`/`--dur-reveal` for entrances
and big moves (the "cinematic" feel), `--ease-standard` + `--dur-fast` for
colour/state changes, `--ease-press` for press feedback.

## Motion runtime (`window.LatticeMotion`)

Loaded synchronously in `<head>`; it sets `html.lt-motion` before first paint
when motion is allowed (not reduced, IntersectionObserver available) and, on
DOMContentLoaded, starts observing every `[data-reveal]` in the document.

| Call | What it does |
|---|---|
| `reduced()` | `true` when the user prefers reduced motion (live). |
| `enabled()` | Motion allowed and IntersectionObserver available. |
| `onReducedChange(cb)` | Called with the new `reduced()` value; returns an unsubscribe fn. |
| `tokens()` | `{ durations:{instant,fast,base,slow,slower,reveal}, easings:{standard,out,in,inOut,expensive,emphasized,press}, stagger }` read from the CSS tokens (ms numbers / easing strings). |
| `reveal(root?)` | Observe every not-yet-revealed `[data-reveal]` under `root` (default document). Call it again after you render new content. Returns `{ disconnect() }`. |
| `revealNow(root?)` | Show every `[data-reveal]` under `root` immediately, no motion. |
| `watch(root)` | Opt-in MutationObserver on one subtree that auto-calls `reveal` (rAF-batched). For landing-style pages; do **not** use on the dense workbench result list. Returns `stop()`. |
| `enter(elOrList, opts?)` | Scripted entrance with the Web Animations API. `opts`: `variant` (`rise`\|`fade`\|`scale`\|`left`\|`right`), `duration`, `delay`, `easing`, `stagger` (ms between items), `distance` (px). Resolves when done; no-op under reduced motion. |
| `stagger(container, opts?)` | `enter()` on a container's children (or `opts.selector` inside it). |
| `animate(el, keyframes, options)` | `Element.animate` that returns `null` (and does nothing) under reduced motion. Defaults: `--dur-base`, `--ease-out`, `fill: backwards`. |
| `countUp(el, to, { from, duration, format })` | Counts a number up into `el.textContent` (insights figures). Instant under reduced motion. |
| `keyframesFor(variant, distance)` | The keyframes `enter` uses. |

### Opting a section into scroll-reveal

```html
<section class="ld-section" data-reveal>…</section>            <!-- rise + fade -->
<div data-reveal="fade">…</div>                                <!-- fade | rise | scale | left | right -->
<ul data-reveal-stagger="70">                                  <!-- children enter in turn, 70ms apart (default --stagger-step) -->
  <li data-reveal>…</li><li data-reveal>…</li><li data-reveal>…</li>
</ul>
<div data-reveal data-reveal-delay="120">…</div>               <!-- extra delay in ms -->
```

Content rendered later by JS: call `LatticeMotion.reveal(container)` after
inserting it. State classes: `.is-revealed` (transition running) then
`.is-reveal-done` (transition removed, so the element's own hover
transitions work again). Elements are hidden only while `html.lt-motion` is
present, so no-JS, print (`beforeprint` reveals all) and reduced-motion
users always see everything. Reveal the hero/above-the-fold content with a
load-in, not scroll-reveal.

For a one-shot CSS entrance on insert, add `.lt-enter` (optional
`style="--enter-delay:120ms"`).

## Primitives (foundation.css)

All keep their existing class names and box sizes; foundation.css only adds
states, transitions and token colours.

- **Buttons**: `button.primary` / `.primary-btn` (accent pill, inner highlight,
  accent glow on hover, `--accent-press` + `scale(.97)` on press),
  `button.secondary` / `.secondary-btn`, `.ghost-btn`, `.text-button`,
  `.filter-btn[aria-pressed]`, `.st-small-btn`. Disabled = 42% opacity,
  not-allowed cursor.
- **Focus**: keyboard-only 3px `--accent-ring` outline, 2px offset.
- **Inputs**: text/search/email/password/number/url, `select`, `textarea`,
  `.input-wrap`: hover border, focus ring (theme.css), `[aria-invalid="true"]`
  error ring, disabled state.
- **Tabs / segmented**: `[role="tablist"] [role="tab"]`, `.insights-tabs`,
  `.ws-tabs`, `.st-seg`, `.ld-seg`: eased colour/shadow; selected segment is
  a raised chip (`--elev-1`).
- **Menus / palette**: `.palette-item` hover/selected on `--accent-soft`;
  `[role="menu"]` is a glass overlay (`--surface-overlay`, `--elev-4`) that
  pops in; `[role="menuitem"]` hover.
- **Dialogs**: every `dialog[open]` pops in (`--dur-slow`, `--ease-expensive`)
  over a fading `--scrim` backdrop.
- **Cards**: `.tile`, `.source-card`, `.case-card`, `.lr-card` ease their
  lift; `<summary>` rows get a hover ground. New: `.lt-card`
  (+ `.is-interactive` for a hover lift).
- **Tables**: `.lattice-run-table`, `.ph-table`, `.data-table`: tabular
  numerals, `--divider` rules, row hover, first column emphasised. New:
  `.lt-table-wrap` horizontal scroller for 390px.
- **Empty states**: `.empty-state` with a soft top glow, `.empty-art` in a
  filled circle.
- **Loading**: `.pulse-indicator` (same three-`<i>` markup) is now the
  "lattice relay": three nodes on a hairline with a light travelling along it
  (results.css). `.run-progress.is-indeterminate` gets a sweeping light.
  New: `.lt-skeleton` (shimmer line; `.is-block` for a 72px block) inside
  `.lt-skeleton-group`. `[aria-busy="true"]` shows a progress cursor.
- **Errors / notices**: `.error` (rises in when shown). New: `.lt-notice`
  with `.is-error` / `.is-warning` / `.is-success`.
- **Toast**: `.lattice-toast` uses `--toast-bg`/`--toast-text`, `--elev-4`, and
  rises in; `.warn` uses the warning colour.

## Checks

`tests/lattice-motion.cjs` covers the runtime API, the reduced-motion guard,
asset registration and the CSS contract. Screenshot pattern:
`work/foundation-shots.cjs` (light, dark, 390px).
