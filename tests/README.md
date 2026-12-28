# Automated tests

The app needs Node.js 20 or newer and has no npm installation step. The Chromium UI tests additionally require Playwright (vendored outside the project). The offline checks that need no browser are listed in the main `README.md` under Tests. Every suite in `tests/` passes on Linux; browser suites are run one at a time (`NODE_PATH` pointing at a Playwright install, `CHROMIUM_PATH` at its Chromium). Tests that targeted earlier interface layouts were removed rather than kept failing. Run only suites with mocked/blocked provider traffic; do not use live diagnostics without authorization. On Windows PowerShell, set Playwright and Chromium paths if they are not otherwise available:

    $env:NODE_PATH = 'C:\path\to\node_modules'
    $env:CHROMIUM_PATH = 'C:\path\to\chrome.exe'

The optional Python Holehe tests run separately against the bundled runner:

    python tests/holehe_full_test.py

This release was not tested on Windows in this environment.

Suites never share saved state. Every suite that starts the local server gives it its own temporary data folder (`LATTICE_DATA_DIR`): suites that spawn `local-proxy.cjs` pass one, and suites that load it in-process call `helpers/isolated-data-dir.cjs` first, so no suite reads or writes `state.json` in the user's real Lattice folder or in another suite's. Suites can therefore run in any order.

The optional `lattice-feature-catalog.cjs` suite checks local evidence exports, pinned-run comparisons, link safety, CSV formula handling and the offline checksum verifier. 

## Suites

- `lattice-regression.cjs` (23) — source-string pins over the HTML and referenced frontend assets, `local-proxy.cjs`, `server/request.cjs` and `server/catalog/registry.cjs`: local-only guards, MX/DNS classification, AI payload bounds, history controls, scoring semantics, layout pins, release identity, and the ported original feature set (accuracy core, 405/POST-only links, engine and render-side deep dive, A5 history integration, deep-dive max mode, practitioner modules, person mode).
- `lattice-breach.cjs` — cross-module breach pass bounds and opt-out, default-off and declined-approval behavior, discovered-address consent for nested emails, removed breach panels with engine-only Local-only isolation, and explicit approval for engine callers. No breach provider is contacted.
- `lattice-ui.cjs` (26) — full-Chromium interaction tests over the real served `lattice.html` (HTTP origin): module exposure, automatic catalog defaults and eligibility, local-only zero-outbound, scoring/findings/redaction, Risk rule controls, history memory vs storage, card layout, sidebar scroll, AI review-then-send, meaningful-fields guards, Digital Footprint gating and error categories, catalog page-verification buckets, ported engine modules, deep-dive workspace and max mode, A4 enhancement layer, A5 pin restore, text extractor, crypto, command palette, pins round-trip. The harness includes an `openWorkbench` retry helper: on cold starts the reveal click can race the app script, so it retries until `#module-nav` is visible.
- `lattice-local-mode.cjs`, `lattice-modular-boundaries.cjs`, `lattice-backend.cjs`, `lattice-route-e2e.cjs` — real local-proxy process: direct startup, state retention, loopback/same-origin protections, private-destination rejection, catalog endpoints, cancellation and concurrency ceilings.
- `lattice-provider-adapters.cjs` — shared Reddit/Roblox/search adapter contracts and registry consistency using synthetic responses only.
- `lattice-catalog.cjs`, `lattice-providers.cjs` — registry hygiene (no key/secret strings), provider adapter shapes.
- `lattice-integrations.cjs`, `lattice-integrations-ui.cjs`, `lattice-maigret.cjs`, `holehe-full-node.cjs`, `lattice-footprint-route.cjs` — WhatsMyName / Maigret / Sherlock / Holehe adapters: rule classification, ambiguous-response handling, same-origin-protected routes, mock-rendered results.
- `lattice-followup.cjs`, `lattice-workbench-ui.cjs`, `lattice-audit-followup.cjs`, `lattice-history.cjs`, `lattice-hardening.cjs`, `lattice-remediation.cjs`, `lattice-audit-security.cjs`, `lattice-audit-ui.cjs` — historical regression banks carried forward from the earlier remediation program (history locking, retention, storage failures, cross-tab behavior, security pins).

All provider, catalog and AI responses in these tests are mocked or synthetic; no real identifiers, API keys or live providers are used. Mocked checks are not proof that a live provider works — see the main README.

The app opens the Workbench directly. Maintained local-server tests use the exact
loopback `Origin` and Fetch-Metadata protections; there is no account, password,
session, cookie, or token bootstrap. Browser fixture tests deliberately omit the
local-proxy capability marker and therefore exercise browser `localStorage`.
`account.json`, if present, is an inactive compatibility artifact only.

- `lattice-cases.cjs` — case navigation and explicit saved-run selection using local Text runs; reload and session-retention behavior, History clearing, rename/removal/deletion, HTML escaping, malformed/unwritable storage, and multi-tab lock handoff. All requests outside the local test server are blocked.

The `lattice-case-graph.cjs` suite exercises manual case entities, three connection types, evidence for and against, persistence, escaped text, storage errors and missing History references using synthetic data and the actual loopback server.

- `lattice-keyed-checkbox.cjs` — the keyed-provider checkbox stays identifiable in light, dark and forced-colors modes.

- `lattice-insights-correlated.cjs` — local server with synthetic saved runs; shared History/Findings/Risk selection, Analytics chart drilldown, explicit Case links, unknown exposure and absent metadata, stored-detail privacy, escaping and removed-run behavior. All provider requests are blocked.

- `lattice-modular-boundaries.cjs` — exact asset allowlist, load order, loopback and same-origin protection, MIME types, CSP, and traversal/source-file denial.

- `lattice-local-storage-concurrency.cjs` — synthetic cross-process writers,
stale-lock recovery, atomic state replacement, and a Windows-conditional check.
Run the conditional replacement coverage on Windows with:

      node --test tests/lattice-local-storage-concurrency.cjs

Earlier baseline assertions expecting outdated pin disclosures were updated to the current equivalent wording. Run tests with synthetic data and mocked/blocked providers.

- `lattice-module-boundaries.cjs` — pre-cancelled status for all eight engine entry points and offline invalid-input handling.

## Core

- `lattice-core.cjs` — offline: entity graph model (typed dedupe, Deep Dive and per-run builders, cross-run bridges, case nodes, exports, layouts), input normalization, text-extraction fixes, typed case validation, Local-only wiring, BYOK settings structure, the no-credential-contents rule (no stealer-log requests; IntelBase allowlist drops passwords, hashes and cookies), asset allowlist and docs cleanup.

## Results focus and generated guesses

- `lattice-desktop-fixes.cjs` — offline: the results summary-bar helpers, the generated-guess split used by Leads and Bridges (local permutations, handle variants, catalog candidates and Deep Dive guessed pivots are guesses; provider-reported values are not), sidebar order for Risk Intelligence and Cases, the dark status-dot token, the coverage bar and the cross-platform start copy in the landing Guide and FAQ.
- `lattice-results-focus.cjs` — Chromium: after a lookup in each of the eight modules the picker and form fold into a summary bar and the results come into view, at 1280px and 390px with no horizontal overflow; Edit search, New search, module choice and the result header's New lookup reopen the form; Risk Intelligence and Cases stay in view in the sidebar on short desktop windows.
- `lattice-insights-leads.cjs` also checks that generated guesses stay out of Leads and Bridges until "Show generated guesses" is on, and then carry a Guess badge.

## Accuracy set

`node tools/accuracy.cjs` measures precision and recall of profile-link decisions (fingerprints and backlinks) on `tests/fixtures/accuracy/synthetic-identities.json`, invented people with known owners. Pass your own set as an argument to measure it; a set of real people needs their consent (`"consent": "consented"`) and stays on your machine. `tests/lattice-accuracy.cjs` keeps floors on the synthetic set.
