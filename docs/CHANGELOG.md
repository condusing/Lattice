# Changelog

All notable changes to Lattice are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Lattice uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The version lives in `build-version.json`; `node tools/sync-build.cjs` copies it into the static labels.

## [2.2.1] - 2027-01-01

### Changed

- **Smaller download, nothing removed.** The README demo is now an animated WebP with the same frames and timing (1.9 MB to 0.7 MB), and the icons and screenshots are recompressed losslessly (pixel-identical). `tools/record-demo.cjs` writes the WebP directly.
- **Less duplicated code.** Shared helpers now live in `shared/render-helpers.js` (escaping and section rendering for the Insights modules), `server/settings-file.cjs` (atomic settings writes for Anonymity and Local AI) and `tools/lib/harness.cjs` (the live-verify and probe scripts). The light-theme icon animation shares one timing and playback routine. Behaviour is unchanged; the animation was compared frame by frame.

## [2.2.0] - 2026-12-31

### Added

- **Nano (XNO) addresses.** The Crypto module and the text extractor recognise `nano_…` and legacy `xrb_…` accounts, verify their Blake2b checksum locally (a pure-JS BLAKE2b sits beside the existing SHA-256 and Keccak), accept `nano:` payment URIs, and read the confirmed balance, block count and last change from a public Nano node (`account_info`). Manual links go to Nanolooker and NanExplorer. Contributed by @dhyabi2 (#1).

## [2.1.1] - 2026-12-28

### Changed

- **Light-theme icon animation has depth.** While the signal sweep runs, the web lifts off the tile (slightly larger, with a longer and softer shadow and a parallax shift), and marks 48px and larger tilt in 3D toward the travelling signal with a sliding highlight, then spring flat as the web locks. Small marks, such as the 29px sidebar icon, stay flat so they stay sharp. Timing is unchanged (3.2 s), the dark-theme lens animation is unchanged, and nothing moves under `prefers-reduced-motion`.

## [2.1.0] - 2026-12-28

### Changed

- **Cinematic redesign of the whole interface.** A shared design foundation (type scale, spacing, elevation, radii, durations and easings as tokens in `frontend/styles/theme.css`, primitives in `frontend/styles/foundation.css`, one motion runtime in `frontend/runtime/motion.js`) now drives every surface. See `docs/DESIGN.md`.
- **Landing page.** A storytelling layout: the headline animates in over the lattice background, each section (modules, breach exposure without the secrets, method, limits) builds as it scrolls into view with illustrated examples on reserved example data, and a scroll progress line runs under the header.
- **Workbench.** The lookup area is a console: smoother tab and module switches, result cards that settle in with a short stagger, skeleton loading states and clearer progress while sources answer.
- **Insights and Cases.** Restyled surfaces with animated counters and chart entrances.
- Apple light and graphite dark are unchanged as the two themes; everything still works at 390px and stays self-contained (no CDNs, fonts or runtime dependencies).

### Accessibility

- All motion respects `prefers-reduced-motion`: durations drop to near zero, nothing waits on a scroll to appear, and the background canvas stays still.

## [2.0.0] - 2026-12-28

### Added

- **Plugins.** Add a lookup provider as one CommonJS file in the `plugins` folder of your Lattice data folder, with no changes to Lattice. Each plugin declares the hosts it may reach and returns findings in the normal source format. Plugins are off until you turn them on in **Settings > Plugins**, which shows each plugin's hosts, key status and an "unverified third-party code" warning. They run in a sandbox (a worker thread with a `node:vm` context: no `require`, `process`, file system, network or timers). Their only way out is `ctx.fetch`, which reaches only the declared hosts over HTTPS through the normal request layer, so anonymity mode, the kill switch, proxy DNS, timeouts and circuit breakers apply. Output is schema-checked, credential-redacted and forced to candidate where it touches identity, and an edited plugin file turns itself off until you turn it on again. Plugin keys stay in the Lattice key store and never reach plugin code. Two example plugins (Shodan InternetDB, HackerTarget host search) ship off. See `docs/PLUGINS.md`.
- **Local AI summaries.** **Settings > Local AI** (off by default) connects Ollama or any OpenAI-compatible local server, such as LM Studio. Then use **Summarize with local AI** on a result, **Summarize case** in Cases (with an optional AI section in the case report), and **Summarize what changed** on a Watchlist check. Only loopback and private-network addresses are accepted, and this traffic never goes through Tor or a proxy. The model gets redacted findings with IDs (breach metadata only), must cite them, and its reply is checked: made-up citations are dropped, sentences that state identity or ownership as fact or call an unknown source negative are removed and shown struck through, and the output is labelled "AI-generated from the findings below, may be wrong".

### Fixed

- Browser test suites no longer share the saved-data folder (each gets its own temporary data folder), and four stale assertions were updated to the current, intended behaviour. All 29 browser suites now pass back to back.
- Desktop installers: the 1.2.1 macOS build never got a GitHub runner, so 1.2.1 has no installers attached; this release builds all three.

## [1.2.1] - 2026-12-28

### Fixed

- Desktop installers: the Windows build stopped at a unit test that read the workflow file with Windows (CRLF) line endings, so no installers were attached to 1.2.0. The test now normalises line endings; the Windows, macOS and Linux installers are attached to this release. No app changes.

## [1.2.0] - 2026-12-28

### Added

- **Desktop app for Windows, macOS and Linux.** Lattice no longer needs Node.js installed: the desktop app (Electron) brings its own and runs the same Lattice server on a free `127.0.0.1` port in its own window. Installers: Windows (`.exe`), macOS (`.dmg` for Apple silicon and Intel) and Linux (AppImage and `.deb`), attached to each GitHub Release. One window only (opening it again focuses it), the window's size and position are remembered, external links open in your browser, and quitting stops the server. It uses the same data folder as the ZIP version, so your history, cases and settings carry over. The window is locked down: sandboxed page with context isolation, no Node access, web security on, every permission request denied, and navigation limited to the local server. It makes no lookups of its own, so anonymity mode and the kill switch work as before. The installers are not code-signed; README explains the one-time Windows SmartScreen and macOS Gatekeeper steps.
- **Docker image** `ghcr.io/condusing/lattice` for `linux/amd64` and `linux/arm64`, plus `docker-compose.yml`. It runs as a non-root user with a health check and keeps data in a `/data` volume. Compose publishes Lattice to `127.0.0.1` only, with notes on exposing it on a LAN, and an optional Tor service (`docker compose --profile tor up -d`) for anonymity mode at `tor:9050`.
- **`LATTICE_HOST`: an explicit opt-in to listen beyond loopback** (the Docker image uses `0.0.0.0`). When it is set, every request needs the access token, opened once as a link (`/?access=…`) that signs the browser in with an HttpOnly cookie, and every API call also needs the per-session API token. The token comes from `LATTICE_ACCESS_TOKEN` or is generated and printed at start-up, together with a clear warning. `LATTICE_PUBLIC_ORIGIN` adds exact origins to the Host and Origin checks; wildcards are refused.
- `LATTICE_TOR_HOST` sets the default Tor host for anonymity mode (compose sets it to `tor`).

### Changed

- The page now sends its API token with every request to its own server (never to other sites).
- Without `LATTICE_HOST` nothing changes: the server binds `127.0.0.1` only, as before.

### Tests

- New offline suites for the desktop app's security settings, free-port and single-instance logic (`tests/lattice-desktop-unit.cjs`) and for the Dockerfile, compose file, bind default, access-token and origin rules (`tests/lattice-docker.cjs`). `tests/lattice-desktop.cjs` launches the desktop app under Xvfb and checks the window, `/health`, a mocked lookup, runtime security settings, link handling, single instance and shutdown.

## [1.1.0] - 2026-12-28

### Added

- **Watchlist.** Choose **Watch** on a lookup result, or add a subject in the new **Watchlist** view, and Lattice re-checks it daily, weekly or when you choose **Check now**. Checks run while Lattice is open, one at a time, through the normal lookup pipeline, so your Search settings, anonymity and the kill switch apply, and each check is saved to History (so **Changes** can compare it too). Each watch shows when it was last checked and **What's new since last check**: new breaches (metadata only), new accounts or profiles, and new identifiers. Items that disappear are listed as "no longer returned by sources", never as deleted. A source that was unavailable stays unknown and never causes a change, and candidates stay labelled as candidates. A count on the Watchlist menu item and an in-app notice tell you when a check finds something new; there are no system or email notifications. Export and import the watchlist as a JSON file.
- **Case reports.** In **Cases**, **Export case report** saves a whole case as one self-contained HTML file: a cover, a summary with findings by class (observed, provider-reported, inferred, candidate), one section per subject with sources, class labels, times and source links, breach metadata only, the case graph's links, the disclaimer, and an appendix of the sources checked with their status. **Print / Save as PDF** opens it ready to print. The report loads nothing from the internet and reads well on a phone.

### Changed

- History runs now also record which sources were checked with their status, and breach metadata when finding details are saved, so watch checks and case reports can tell unknown from empty.

## [1.0.1] - 2026-12-26

### Security

- **Anonymity now really routes lookups through Tor or your proxy.** In 1.0.0, turning anonymity on opened the tunnel but each lookup was still sent directly from your computer, with a local DNS lookup, so providers saw your own address. **Check my exit IP** used the same path and reported "not Tor", which is how this was found. If you used anonymity with 1.0.0, assume those lookups were not anonymous. Lookups and the exit check now go through the tunnel, with DNS at the proxy. Verified against a live Tor client: the exit check reports Tor, two providers see two different exit addresses, no DNS lookup is made on your computer, the kill switch blocks lookups when Tor is down, and real providers (GitHub, RDAP) answer normally.

### Fixed

- Requests sent through the tunnel carried a wrong `Host` header (`host:80`), which some providers rejected.

### Tests

- New offline test proves the HTTPS request itself travels through the proxy tunnel, with a correct `Host` header and no local DNS lookup. It fails on 1.0.0.

## [1.0.0] - 2026-12-20

### Added

- **Built-in anonymity (Settings > Privacy > Anonymity, off by default).** Route every lookup through Tor or a SOCKS5 or HTTP proxy you run, so providers see the proxy's address instead of yours. DNS is resolved by the proxy, so no lookup is made on your computer. With Tor, each provider gets its own circuit, so providers cannot link your requests to each other by exit address. Every request carries one generic browser User-Agent, no cookies and no Referer. A kill switch (on by default) blocks lookups when the proxy cannot be reached instead of sending them directly. **Check my exit IP** shows the address providers see. While anonymity is on, Holehe is off (it makes its own connections that cannot use the proxy) and remote images are blocked. A **Still identifies you** list says what the proxy cannot hide: API keys you added (a keyed request ties to your account at that provider), links you open in your own browser, and Holehe. Anonymity does not, and must not, get around a site's bans, rate limits or captchas.

### Changed

- **Fewer false positives in profile links.** A matching display name alone is now always a weak link, never medium, even for an unusual two-word name. Weak signals reach medium only when two independent kinds of evidence agree, and never strong on their own; a strong link needs one strong signal or two independent medium ones. Shared links (link-in-bio services, a common employer's site, CDNs) and disposable mail domains no longer count as evidence that two profiles belong to one person. On a new set of false-positive traps (`tests/fixtures/accuracy/false-positive-traps.json`), medium-link precision went from 40% to 100%; on the synthetic accuracy set, from 75% to 100%.
- **Settings spacing** tidied across sections.

### Fixed

- Long subjects in results are clamped instead of overflowing.
- A sentence could end with a double period.
- The **Selected run** picker works as expected.
- The Deep Dive facts row lays out correctly.
- The Insights tab fits at phone width.

## [0.9.0] - 2026-12-19

### Added

- **20 more API-key providers (39 in all), each with its own key Test.** Hosts and attack surface: Censys, FullHunt, Netlas, Criminal IP. Domains and DNS: WhoisXML API, DNSDumpster. IP reputation and geolocation: IPQualityScore (IP reputation only), ipgeolocation.io, ipdata. Threat intelligence: Pulsedive, abuse.ch (one Auth-Key for ThreatFox, URLhaus and MalwareBazaar), Google Safe Browsing, Hybrid Analysis. Email verification: ZeroBounce, NeverBounce, Kickbox. Phone (carrier and line type only): Numlookup API, Twilio Lookup (basic Lookup; no caller name, SIM-swap or identity packages). Blockchain: BlockCypher, Blockchair. Each Test makes the provider's cheapest read-only call and answers Valid, Invalid key, Rate-limited or Couldn't reach; the key goes only to that provider's own address.
- **New keys used by lookups.** IP lookups now use IPinfo (network geolocation, ASN, privacy flags), GreyNoise (community scanner context), IPQualityScore (fraud score, proxy, VPN, Tor flags) and Pulsedive (also for domains) when their keys are set and keyed checks are on. Phone lookups use Numlookup API alongside the other carrier and line-type providers. Each can be switched off per module in Settings > Search; a provider that does not answer is unknown, never a negative. The other new keys can be kept and tested now and are not used by a lookup yet.

### Changed

- **Grouped, collapsible provider list.** Settings > API keys groups providers by category in collapsible groups with a count of keys set; groups start closed on a phone and the filter opens every group with a match.
- **No more Veriphone card.** Veriphone is a normal row in the Phone group like every other provider.
- **The provider list always shows.** Opened as a file, Settings > API keys still lists every provider, with key fields and Test disabled and one line saying keys need the local server (it used to show an empty list).

## [0.8.0] - 2026-12-19

### Added

- **Test any key.** Every provider in Settings > API keys has a small **Test** button on its row, and Settings > Providers has one **Test** next to a list of the providers you have keys for. Lattice asks the provider for its cheapest read-only answer (an account, quota or ping page where one exists) through the local server and shows **Valid**, **Invalid key**, **Rate-limited** or **Couldn't reach**. Couldn't reach is unknown, never a verdict on the key. Hover a result to see what the test sent. The key goes only to that provider's own address and is never shown, logged or returned.
- **More providers:** EmailRep, IPinfo, GreyNoise, urlscan.io and AlienVault OTX. A urlscan.io, OTX or EmailRep key is sent with the existing urlscan, OTX and EmailRep lookups (they still run without one); IPinfo and GreyNoise keys can be kept and tested now and are not used by a lookup yet.

### Changed

- Removed the large **Test with current target** button (it ran a real Digital Footprint lookup) and the Veriphone card's own **Test key** button; both are replaced by the generic Test.

## [0.7.0] - 2026-12-19

### Added

- **PGP and ORCID IDs as evidence.** For an email lookup, the other names and addresses on a matching OpenPGP key, and the iD, names and public emails of a matching ORCID record, are listed in a **Key and ORCID IDs** section. An address on a keys.openpgp.org key counts as verified by the key holder (that directory publishes only verified addresses); user IDs on other keyservers and every name are claims, and a revoked key is history. Names are compared across keys and records: different names are **Not comparable**, never a conflict. No key or record is unknown, not a negative, and nothing here changes a score or decides identity. Exports include the section.
- **Archived copies of deleted links.** When a profile page a lookup found now answers 404 or 410, Lattice asks the Internet Archive for its closest capture and shows an **Archived copies** section with a link to it. Only real captures count (an archived error page does not); no capture or a failed lookup is unknown, never a negative. In Changes, domains that were not seen again link to their archive captures. Exports include the section.
- **Accuracy test set.** `node tools/accuracy.cjs` measures precision, recall and F1 of profile-link decisions (fingerprints and backlinks) at each strength on a set of synthetic identities with known owners, and lists the pairs it got wrong. You can measure your own set; a set of real people requires their consent and stays on your machine. Tests keep floors on the synthetic set so link quality cannot quietly get worse.

## [0.6.0] - 2026-12-19

### Added

- **Phone agreement across providers.** When more than one phone provider answers for a number, Lattice compares what they say about country, validity, carrier, line type and region. Agreement and disagreement are shown with the sources side by side; a country or validity disagreement is a major conflict, while carrier, line type and region differences are minor because numbers can be ported (brand names of the same carrier count as agreement), and a provider that did not answer is unknown, never evidence against. Regions are compared only at state or province level; anything less precise is shown as **Not comparable**. Region still means the numbering-plan area, not where the person is. Phone agreement appears in Why? without changing any score, and travels with exports.
- **Timeline sanity checks.** Lattice puts the dates it finds (account creation, breaches, domain registration, Deep Dive findings) on a timeline and flags ones that cannot be right: an account created before the site existed, a date in the future, a breach before the site or account existed, or a domain registered after accounts that point to it. Times without a time zone are read as UTC. Flags are cautions in Why?, never score changes, and are included in exports.

### Fixed

- Removed a page `unload` handler that the browser blocks and that kept Lattice out of the back/forward cache; the history lock is still released when the page closes.
- Updated browser tests to follow the current layout (the search form folds into a summary bar after a lookup; the sidebar scrolls on short windows).

### Planned

These are planned for a later release and are not in 0.6.0: PGP and ORCID identifiers as evidence, archived (Wayback) snapshots for deleted profile links, and an accuracy test set with precision and recall measured on consenting identities.

## [0.5.0] - 2026-12-19

### Added

- **Canary calibration per site.** Before trusting a site's "found", Lattice checks a random control username on it. Sites that answer "found" for anything (catch-all pages) are reported as unknown, never as a hit or as not found.
- **Profile fingerprints.** For accounts that were found, Lattice reads the public profile (display name, bio, declared links and avatar, including Gravatar) and compares them across sites. A matching avatar uses a perceptual hash; default and blank avatars are ignored. Matches are evidence to review, never proof that two accounts belong to one person.
- **Independent-source score.** Links and matches count agreement by source family, so sources that share the same upstream data count once instead of looking like separate confirmations.
- **Username rarity.** A handle is labelled from common to very distinctive (dictionary words, first names, digits, length, repeated patterns). Common handles like `mike123` get a weak-match note; distinctive handles weigh more. Handles in other scripts are marked unchecked and stay neutral.
- **Backlinks.** When two profiles link to each other, Lattice shows a **Mutual backlink** (self-asserted by the account owner); a one-way link is shown as a **Claims link**. Link shorteners and redirect wrappers are handled safely, and a missing link back is unknown, not evidence against.
- **Why? on every score.** Account confidence, username rarity, profile matches, graph links, case-link confidence and the risk tier each have a **Why?** button listing what raised the score, what lowered it, what was unknown and which sources it came from. It explains the score and never changes it. JSON (including redacted JSON), Markdown and HTML exports carry the explanations.
- **Conflict flags.** When linked accounts, profile matches, Deep Dive findings or case links disagree about something the profiles state themselves (display name, self-reported location at country level, languages, pronouns, stated gender), a **Conflict** badge shows the differing values side by side with their sources, and the result gets a **Conflicts** section. Lattice never picks a value, never geolocates anyone, and a conflict is a caution in Why? that does not change any score. Missing or unreadable values are never a conflict. Exports include conflicts.

### Changed

- Graph entities can be selected and dragged with the mouse again.
- Conflict flags treat ambiguous location text as unknown: a city name next to an unreadable region ("Paris, TX") and bare two-letter state or province codes are not read as countries, and names written in different scripts are not compared.

### Planned

These are planned for a later release and are not in 0.5.0: cross-provider phone agreement (flagging carrier or line-type conflicts between providers), PGP and ORCID identifiers as evidence, timeline sanity checks, archived (Wayback) snapshots for deleted profile links, and an accuracy test set with precision and recall measured on consenting identities.

## [0.4.0] - 2026-12-18

### Added

- Settings > Search: a new section with controls that change how lookups run, saved on this device with the other settings (`lattice.searchPrefs.v1` in `state.json`) and applied to the next lookup. **Restore defaults** puts them back.
  - Username **Scan depth**: Quick checks the highest-signal sites (about 1,400) and stops; Deep (default) keeps checking the rest of the catalogs in the background. Sites a quick scan skips are reported as unknown, not absent.
  - **Parallel site checks** (32, 64, 96, 128) and **Per-site timeout** (3, 5, 8, 10 s) for the username scan. The local server clamps both again (8 to 128, 2 to 10 s).
  - **Provider request timeout** (8 to 60 s, 14 s default) for every provider API request; a request that runs out of time is unknown.
  - **Accounts list shows** (Everything, Hide not found, Only hits) and **Minimum confidence to list** (Low, Medium, High) for the username Accounts list. Hidden rows stay counted and the result says what was hidden.
  - **Sources list opens on** (All sources, Found only).
  - Deep Dive: **Include candidate leads from provider responses** (on by default; off leaves payload-harvested identifiers out), **Run the extra pivot hop by default**, and **Most identifiers in the extra hop** (1 to 10). Candidates are never promoted to identity.
  - **Providers by module**: switch a source off for one module (catalogs and Holehe, and each keyed provider). A switched-off source gets no request and is listed as not checked.
  - **Export button format** (JSON, Redacted JSON, CSV, Plain text, Markdown, HTML report) for the Export button in a result header.
  - **Save lookups to History automatically**, per module, while History saving is on.
- Veriphone card at the top of API keys: what it adds (carrier and line type from numbering-plan data, not live location), the key field, a link to veriphone.io and **Test key**, which asks Veriphone's credits endpoint (no lookup credit) and shows Valid, Invalid or Unknown. Only Veriphone's own answer gives Valid or Invalid; any failure is Unknown, never a verdict on the key.
- Settings sidebar search (**Search settings**) narrows the section list, and General opens with an overview of version, mode, keys set and scan depth.

### Changed

- Settings is redesigned in the style of macOS System Settings: a wider window, a grouped sidebar (Workspace, Lookups, Data), grouped inset lists with right-aligned controls, a two-column provider grid, and a scrolling section row at 390 px. It keeps the Apple light and graphite dark tokens; the status dot next to set values is gone.
- The Veriphone key check accepts 32 hexadecimal characters in either case, and the Veriphone result note says it is numbering-plan information, not the current carrier after porting, the subscriber or a live location.
- The in-app guide's Settings section covers the new sections and controls.

## [0.3.0] - 2026-12-18

### Added

- Brand icon signal sweep animation (light theme): the hub charges and pulses, a comet of light races out along each spoke and lights it, each node pops with a glow ring as the signal lands, the hexagon edges trace bright around the ring, the web locks with a flash and a shimmer crosses the tile, then it settles back to the static mark. It plays over the Lattice mark wherever it appears, is masked to the icon's own shape, stays out of the dark theme (which keeps its lens focus animation unchanged), and is static under reduced motion.

### Changed

- The light icon has a smaller centre hub (`branding/Lattice-icon.svg`, `.png` and `.ico`), so the lattice around it reads more clearly at small sizes.
- The README demo GIF and screenshots are re-recorded from this build.

## [0.2.1] - 2026-12-18

### Fixed

- The logo reveal video (`branding/Lattice-logo-reveal.mp4`) shows the current Lattice mark. It was still the old green logo; it is now a 5-second reveal on graphite: the lattice's spokes, nodes and edges draw in, the dark mark resolves, its centre lens telescopes out and focuses, and the "Lattice" wordmark fades in beside it.
- Deep Dive discovery graph: the Infrastructure group used a green (`#1baf7a`, dark `#199e70`) and now uses the infrastructure cyan from the entity palette (`--ent-infra`, darkened in the light theme for contrast). "Provider-reported" uses the theme's `--positive` status colour instead of a bright `#0ca30c`. The dark graph background and round badges are graphite instead of green-tinted, and the selected node and focus outlines use the accent.
- Leftover green from the original palette is gone from the rest of the interface: green-tinted greys are neutral greys of the same lightness (contrast unchanged), old green accents use the accent token, the lookup graph and landing graph "infrastructure" category is cyan instead of teal, Text entity-map handles and Litecoin are cyan and IBANs purple, Cases graph nodes and arrows are neutral, and exported HTML reports use the current link colour. Success states (checks that returned data, found, observed, low risk) keep the theme's `--positive` green on purpose.
- The icon focus animation's lens coating reflection is amber instead of green.

## [0.2.0] - 2026-12-18

### Added

- Brand icon focus animation (dark theme): the centre of the Lattice mark extends as a telescoping lens out of the hub, racks focus while the red sensor dot sharpens and the aperture closes, locks with a glint, then retracts. It plays over the Lattice mark wherever it appears (landing header, app sidebar, empty results, Settings About), is masked to the icon's own shape so it never spills past the rounded square, stays out of the light theme, and is static under reduced motion.
### Changed

- The README demo GIF is re-recorded from this build.

### Fixed

- Header logo centring: the landing-page header mark's images now fill its 22px box, so the mark, its dark face and the focus animation share one centre instead of sitting slightly off.

## [0.1.2] - 2026-12-18

### Fixed

- Leads > Look up on a phone number works every time. Pressing it while another lookup was still running used to write the number into that lookup's form (for example Email) and announce "Loaded into Phone" without opening Phone or running anything. It now waits for the running lookup to finish, says so, then opens Phone with the number and runs it. A form that refuses the value says why instead of failing silently.
- Phone leads are always one valid E.164 number. A number written without a country code is read with your browser's region, then as a North American number, and the row says "Country assumed" with the code it used. A value that is not a valid number (an unknown calling code, too few digits) is listed with "Can't look up" and the reason, and its Look up button explains instead of sending it to Phone.
- DNS and table number rows are no longer phone leads. The extractor read SOA record timers such as "604800 1800" in Deep Dive and IP / Domain findings as a phone number; a run of digits that sits in a row of bare numbers is now skipped unless a phone word labels it. A space-separated list of national numbers is read as separate numbers.
- Text runs now feed Leads. Saved Text runs kept only the counts of what the extractor found, so Leads showed nothing for them; the extracted emails, phone numbers, handles, domains (including the host of each URL), IP addresses and wallets are now saved with the run as unverified candidates.
- Every number on Leads opens what it counts: the Unexplored leads and Bridges totals, each coloured segment of the explored bar (filters to that type), each type badge, a row's "N runs · N subjects" (lists the runs) and each Bridges subject (opens its latest saved run). When more than 40 leads match, Show more lists the rest instead of the total silently disagreeing with the list.

## [0.1.1] - 2026-12-18

### Fixed

- Stale MIT reference: the license comment at the top of the app page now states Lattice's own license first (`Apache-2.0 OR GPL-3.0-only`) and labels the bundled exifr and libphonenumber-js MIT notices as third-party. The Settings About row, footer note, Terms and Privacy pages, LICENSE, NOTICE and THIRD_PARTY_NOTICES.txt name the license as `Apache-2.0 OR GPL-3.0-only`. A test keeps the page from claiming Lattice is MIT.

### Changed

- The app page is renamed from `index.html` to `lattice.html`. The local server serves it at `/` and `/lattice.html`; `/index.html` redirects to `/lattice.html` (query string kept) so old bookmarks keep working. Launchers, tools, tests, docs and checksums follow the new name.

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
