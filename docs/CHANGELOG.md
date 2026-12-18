# Changelog

All notable changes to Lattice are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Lattice uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The version lives in `build-version.json`; `node tools/sync-build.cjs` copies it into the static labels.

## [0.1.0] - 2026-12-18

### Added

- Tiered username scan: a quick tier of about 1,450 highest-signal sites is shown first, then the deep scan streams on with progress and a Stop control. The scan now covers the full Maigret catalog alongside WhatsMyName and Sherlock, checking each site once.
- New keyless email sources: LeakCheck public breach metadata (breach names, months and field labels only), HKP public key servers (exact-address user IDs only) and ORCID public records.
- Results summary bar: each lookup run folds into a one-line summary with Edit search and New search, and the form reopens when you pick a module.
- Guess labelling: Leads and Bridges keep provider-reported values separate from generated guesses, which stay hidden until you ask for them.
- Collapsible FAQ of 24 questions, rewritten and checked against the code, plus a redesigned landing page with an animated lattice hero (depth layers, edge pulses, pointer parallax; calmer under reduced motion).
- Guide covers starting Lattice on Windows, macOS and Linux.

### Changed

- Text extraction is stricter: handles, fediverse handles, obfuscated emails, phone numbers, IPv4 addresses versus version numbers, domains with real TLDs only, and checksum-valid crypto addresses.
- A 404 on a Maigret or Sherlock status-code rule now reads as not found; timeouts, failures and blocks stay unknown.
- Risk Intelligence and Cases sit right after Findings in the sidebar; the coverage bar counts checked sources only.
- Workbench cleanup: graph tabs scroll on one line, quieter non-overlapping edge labels, stylesheets load in the head, one rail spec, Cases tabs only on narrow screens.
- Loading uses a pulsing indicator instead of a spinner; the status dot is replaced by the mode text.
- Copyright is held by the Lattice developers.

### Fixed

- Saved Text runs no longer produce a bogus username lead "name".
- `.test` and `.example` count as TLDs in domain checks.
- Hardening source count, dark-mode status token and stale Guide and README lines.

## [0.0.1] - 2026-12-17

- First public release.
