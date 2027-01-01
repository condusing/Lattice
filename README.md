# Lattice

Version 2.2.1 · Apache-2.0 OR GPL-3.0-only

![Lattice demo: a lookup, its entity graph, Add to case, and the case workspace graph](docs/demo.webp)

Lattice is a local research workbench for public-source lookups. It runs on your own machine through a loopback server, shows every source response with its status and limits, organizes what it finds as a typed entity graph, and keeps cases as persistent investigations with evidence-backed links. `build-version.json` identifies this build as version `2.2.1`; exported results carry `appVersion: 2.2.1`.

| Light | Dark | Case graph |
|---|---|---|
| ![Workbench, light theme](docs/screenshot-light.png) | ![Workbench, graphite dark theme](docs/screenshot-dark.png) | ![Investigation workspace graph](docs/screenshot-graph.png) |

The demo and screenshots use made-up example identifiers only (example.com addresses, documentation IP ranges, +1 555 numbers).

## Install

There are three ways to run Lattice. They all run the same local server and use the same data folder, so you can switch between them and keep your history, cases and settings.

| | Needs | Best for |
|---|---|---|
| **Desktop app** | nothing | most people on Windows, macOS and Linux |
| **Docker** | Docker | servers, NAS boxes, keeping Lattice in a container |
| **ZIP** | Node.js 20+ | running from source, development, Holehe |

### Desktop app (Windows, macOS, Linux)

Download the installer for your system from the [latest GitHub Release](https://github.com/condusing/Lattice/releases/latest). The app includes its own copy of Node (Electron), so nothing else is needed. It starts the Lattice server on a free `127.0.0.1` port, opens it in its own window, and stops the server when you quit.

**Windows**: run `Lattice-Setup-<version>-x64.exe`. The installer is not code-signed, so Windows SmartScreen may say it "protected your PC": choose **More info**, then **Run anyway**.

**macOS**: open `Lattice-<version>-arm64.dmg` (Apple silicon) or `Lattice-<version>-x64.dmg` (Intel) and drag Lattice to Applications. The app is not signed or notarized, so Gatekeeper blocks a plain double-click the first time. In Finder, **right-click (or Control-click) Lattice > Open**, then **Open** in the dialog; macOS remembers the choice. On recent macOS versions, if there is no Open button, go to **System Settings > Privacy & Security**, find the note about Lattice, and choose **Open Anyway**. Do this only for a download from the official release page.

**Linux**: either the AppImage (`chmod +x Lattice-<version>-x86_64.AppImage`, then run it; some distributions need `libfuse2`) or the Debian/Ubuntu package (`sudo apt install ./Lattice-<version>-amd64.deb`, then start **Lattice** from your app menu).

The desktop app:

- keeps one window: opening it again brings the existing window forward, and the window's size and position are remembered;
- uses the same data folder as the ZIP version (below), so existing data carries over; `LATTICE_DATA_DIR` still works;
- opens external links in your normal browser; the window itself only ever shows the local Lattice page;
- runs the page sandboxed with context isolation, no Node access, web security on, every permission request (camera, microphone, location, notifications and so on) denied, and navigation locked to the local server;
- makes no lookups of its own: every lookup goes through the Lattice server, so anonymity mode and the kill switch work exactly as in the browser;
- does not include Holehe. Point `LATTICE_HOLEHE_PYTHON` at a Python that has Holehe installed, or use the ZIP version for it.

### Docker

The image is published to GitHub Container Registry for `linux/amd64` and `linux/arm64`. With the `docker-compose.yml` from the repository (or the ZIP):

    docker compose up -d
    docker compose logs lattice

The log prints an access link such as `http://127.0.0.1:3000/?access=…`. Open it once; it signs this browser in with a cookie and takes you to the app. Without compose:

    docker run -d --init --name lattice -p 127.0.0.1:3000:3000 -v lattice-data:/data ghcr.io/condusing/lattice:latest

How the container is set up:

- It runs as the unprivileged `node` user, keeps all data in the `/data` volume (`LATTICE_DATA_DIR`), and has a health check on `/health`. Remembered API keys use the encrypted-file store in `/data`, since a container has no system key store.
- Inside the container the server listens on all interfaces (`LATTICE_HOST=0.0.0.0`); compose and the command above publish it to `127.0.0.1` only, so only this computer can reach it.
- Because it listens beyond loopback, **every request needs the access token**, and every API call also needs the per-session API token that only the page served to a signed-in browser carries. Without `LATTICE_ACCESS_TOKEN` the server makes a new random token at each start and prints the link; set `LATTICE_ACCESS_TOKEN` (24+ letters, digits, `-` or `_`, for example in a `.env` file next to `docker-compose.yml`) to keep the same link.
- The Host and Origin checks accept `http://127.0.0.1:3000`, `http://localhost:3000` and the exact origins you list in `LATTICE_PUBLIC_ORIGIN` (comma-separated, no wildcards). If you publish on another port or address, add it there.
- **Using it from your LAN**: change the port line to `"3000:3000"` (or `"192.168.1.20:3000:3000"`) and set `LATTICE_PUBLIC_ORIGIN=http://192.168.1.20:3000`. Anyone who can reach the port can try to use the app; the access token is what stops them, and with it they can run lookups with your API keys and read your history. Traffic is plain HTTP, so put it behind HTTPS (a reverse proxy) if it crosses a network you do not trust; with an `https://` origin in `LATTICE_PUBLIC_ORIGIN` the cookie is marked Secure.
- **Tor**: `docker compose --profile tor up -d` also starts a Tor service (built locally from Debian's `tor` package, no published port). In **Settings > Privacy > Anonymity** choose Tor; its address is `tor:9050` (`socks5://tor:9050`), which is the default in the container (`LATTICE_TOR_HOST=tor`). Without the profile, turning on Tor mode finds no proxy and the kill switch blocks lookups.
- Holehe is not included in the image.

### ZIP (Node.js)

The ZIP needs **Node.js 20 or newer** (nodejs.org) and nothing else: no npm install and no build step. Python 3.11.5+ is optional, for the Holehe email checks. Extract the entire ZIP (or clone the repository) to a folder you control, then:

**Windows**

1. Double-click `start.bat` and keep the console open. It checks Node.js, sets up Holehe if Python is available, and opens your browser.
2. Stop with Ctrl+C.

**macOS**

1. Install Node.js 20+ (nodejs.org installer, or `brew install node`).
2. In Terminal: `cd` into the folder, then run `./start.sh` (or `sh start.sh`). It checks the Node version, sets up Holehe if `python3` 3.11.5+ is available, starts the server and opens your default browser.
3. Stop with Ctrl+C.

**Linux**

1. Install Node.js 20+ (your distribution's package, NodeSource or nvm).
2. Run `./start.sh` (or `sh start.sh`) from the folder. On a desktop session it opens the browser with `xdg-open`; otherwise it prints the address to open.
3. Stop with Ctrl+C.

On any system you can also run `node launch.cjs` directly. The address is `http://127.0.0.1:<port>/`, with the port from `PORT.txt` (default 3000; the `PORT` environment variable overrides it). Set `LATTICE_NO_BROWSER=1` to skip opening a browser and `LATTICE_SKIP_HOLEHE=1` to make `start.sh` skip the Holehe step. Holehe can be set up on its own with `install-holehe.bat` (Windows) or `./install-holehe.sh` (macOS, Linux); both create a private virtual environment in `.lattice-holehe` from the bundled offline wheels, and the shell script falls back to `pip install holehe==1.61` from PyPI if the offline install fails.

The app opens directly into the Workbench; no account or password is required. The source package is not a signed installer. If the port is busy, stop Lattice, change `PORT.txt`, and start again.

Local data (`state.json`: history, pins, cases, investigations) lives in `%LOCALAPPDATA%\Lattice` on Windows and `~/.local/share/Lattice` on macOS and Linux; set `LATTICE_DATA_DIR` to use another folder. Remembered API keys go to the system key store (Windows DPAPI, macOS Keychain, Linux Secret Service), or an encrypted file in the data folder when none is available.

## Lookup modules

- **Phone:** built-in table of 405 North American area codes (state/province, main city, time zones, overlays) plus city prefixes for 11 countries; a "Numbering-plan location" card with local time. This is the allocation/registration area, never the subscriber's live location. NumVerify, Veriphone and Abstract keys feed one Number profile (line type, carrier, provider location, validity). Accepts national formats, extensions, vanity numbers and up to 20 numbers per paste.
- **Email:** a "Registered on" view merging Holehe, Digital Footprint, IntelBase, Gravatar and GitHub into one row per site, grouped by category with confidence and checked/registered/unknown counts. Holehe runs automatically when installed and explains setup when not. Adds address normalization, mail-provider detection (MX/SPF), parsed SPF/DMARC, and merged breach-exposure metadata (names, dates, data categories only).
- **Username:** API, URL-status, WhatsMyName, Maigret and Sherlock results merged per site, with confidence from agreeing sources and evidence type; optional handle variants (off by default).
- **IP / Domain:** auto-detects IPv4/IPv6/CIDR/domain/URL/email/defanged input; DNS record set, RDAP registration, certificate-transparency subdomains, ASN and reverse DNS.
- **Crypto:** offline checksum validation for BTC, ETH, LTC, DOGE, TRX, XRP, XNO, SOL and XMR (format only); balances and activity from mempool.space/Blockstream, Litecoin Space, Solana RPC, TronGrid, XRP Ledger, a public Nano node, ENS, and Etherscan (optional key).
- **Text:** refangs input; extracts dates, platforms, handles, hashes and checksum-valid addresses; one-click pivots to modules.
- **Image:** deeper EXIF/XMP/IPTC (GPS direction/speed, offsets, lens, serial, author, edit history), local perceptual hash, manual reverse-image links.
- **Deep Dive:** typed seeds, 1–4 parallel checks, optional capped pivot hop, merged entity graph with sources, and a timeline.
- All modules emit typed links into the entity graph.
- There is no Local-only switch; lookups always contact the providers listed for each module.

## Interface, settings and entity graph

- **Interface.** A light theme by default with a graphite dark mode, one accent colour, and a compact density option in Settings.
- **Settings** in grouped sections: General, Appearance, API keys (with the OS key store status), Providers, Data & history, Privacy, and About & legal.
- **Bring your own keys.** Every keyed provider (39 in all) is listed by group with the modules it serves, a link to where the key is issued, a masked status (last four characters), show/hide, per-key removal, a local format check, a filter, and import/export of a JSON key file (export asks first, because the file is plain text). Keys stay in memory unless you tick "Remember keys on this device". Keys saved by earlier builds (`lattice.keys.v1`) still load.
- **Entity graph (Maltego-style).** A shared model and renderer (`frontend/graph/entity-graph.js`) turns results into typed entities (Alias, Email Address, Phone Number, Domain, URL, IP Address, Crypto Wallet, Location, Person, Breach, Lookup Run and more) joined by labelled links that record their source and whether they were provider-reported, observed or candidate. Select an entity to see its properties, links and transforms; a transform loads the value into the matching lookup form and never runs it for you. Layouts: organic, hierarchy, circular. Filter by type, search, pan, zoom, drag, and export as JSON, GraphML (opens in Gephi, yEd and Maltego's graph import) or a CSV link table. It appears in:
  - Deep Dive results (every finding and pivot),
  - every other result, replacing the old entity map (kept as a collapsed "Radial overview"),
  - Cases (entities now have a type; you can add entities from a run already in the case by ticking the identifiers you want; connections are still only the ones you create),
  - Analytics (one graph across saved runs, where shared identifiers connect runs) and Findings (the selected run).
- **Input handling.** Pasted profile URLs (github.com/name, reddit.com/user/name, tiktok.com/@name and similar) become usernames; `mailto:` links and `Name <address>` become plain addresses; `bitcoin:` and `ethereum:` payment URIs become addresses. A note in the result records any change. Email validation is stricter (one address, no double dots).
- **Fixes.** Text extraction no longer reports the local part of an address (`jane.doe` in `jane.doe@example.org`) or file names such as `report.pdf` as domains. Graph transforms into Deep Dive now fill the Deep Dive text area.
- **History filters** by query, module and status.

## Lookup modules and review views

Workspace: Username, Email, Phone, IP / Domain, Crypto, Text, Image and Deep Dive. Insights: History, Analytics, Findings, Risk Intelligence and Cases.

- **Username** — keyless API checks (GitHub, GitLab, Reddit, Chess.com, Hacker News, npm, Bluesky, DEV, Lichess, Codeberg, Mastodon, Keybase, Codewars, Wikipedia, Stack Exchange, OpenAlex, Docker Hub, Roblox, Speedrun.com), plus four automatic catalogs in local-server mode: the URL-status catalog (511 templates, 504 eligible for a DNS-label handle), WhatsMyName (510 of 691 definitions), the full bundled Maigret declarative catalog (28,490 definitions; 26,486 runnable) and the bundled Sherlock HTTPS catalog (481 definitions; 474 runnable). Every site is checked once per lookup: definitions are matched by site across the four catalogs and a site another catalog already covers is skipped, which leaves about 26,700 distinct sites. WhatsMyName, Maigret and Sherlock run as one streamed scan on the local server (up to 96 requests at a time, at most two per site, a 6-second budget per check, header-only requests for status rules), and candidates appear while the scan runs. A timeout, block or error is unknown, never not found. Catalog candidates are unverified and carry page evidence where the adapter fetches it.
- **Email** — MX/DNS analysis, GitHub public commit-email associations, Gravatar, keyless provider checks, and automatic Holehe in local-server mode (123 upstream modules through the bundled offline Python).
- **Phone / IP / Domain / Image** — local libphonenumber parsing with honest region labels; DNS, RDAP (all-registry IP data plus universal domain RDAP through the bundled IANA bootstrap snapshot), Wayback history, bounded subdomain wordlist; local EXIF parsing with optional ExifTool.
- **Crypto** — local chain detection (BTC/ETH/LTC/DOGE) and a keyless Blockchair address summary. Addresses describe wallets, not people.
- **Text** — extracts emails, phones, IPs, URLs, domains, handles, crypto addresses, hashes, UUIDs, MACs, IBANs, coordinates and base64 blobs from pasted text in the browser, with one-click pivots.
- **Deep Dive** — paste any mix of identifiers; seeds are extracted, checked with their matching modules, and structured discoveries pivot into further rounds (1–4, default 2) under a soft source-record threshold (20–600, default 150) that is checked between batches and can be exceeded. Person names fan out to labelled handle-variant guesses, GitHub profile search and an optional exact-phrase web query; street addresses geocode through OpenStreetMap. Findings carry confidence tiers, discovery paths and merged provenance; differing values are shown side by side, never merged.
- **History** — session, 30-day or until-deleted retention with one-writer cross-tab locking.

## Match evidence and explanations

- **Canary calibration.** Each site is checked with a random control username; catch-all sites are reported as unknown.
- **Profile fingerprints and backlinks.** Found profiles are compared by display name, bio, declared links and avatar (perceptual hash, Gravatar included); profiles that link to each other are marked as mutual backlinks (self-asserted). Matches are evidence to review, not proof.
- **False-positive rules.** A matching display name alone is always a weak link. Weak signals reach medium only when two independent kinds of evidence agree, never strong on their own; shared links (link-in-bio services, a common employer's site, CDNs) and disposable mail domains do not count. A trap set (`tests/fixtures/accuracy/false-positive-traps.json`) keeps these rules from regressing.
- **Independent sources and username rarity.** Agreement is counted per source family, so shared upstream data counts once; common handles get a weak-match note.
- **Why? and Conflict flags.** Every score has a Why? breakdown (raised, lowered, unknown, sources) that never changes it. Self-reported values that disagree across linked profiles are shown side by side with a Conflict badge; Lattice never picks one and never geolocates anyone. Both travel with exports.
- **Phone agreement.** When two or more phone providers answer, Lattice compares their country, validity, carrier, line type and region; disagreements are flagged, an unknown provider never counts against, and regions are only compared at state or province level (otherwise Not comparable).
- **Timeline checks.** Dates from accounts, breaches, domains and Deep Dive findings are put in order and impossible ones are flagged, such as an account older than the site itself, a future date, or a breach before the account existed. Flags are cautions in Why?, not score changes.

## Breach exposure context

Non-Email modules automatically check up to eight discovered email-shaped values with XposedOrNot. When keyed checks are enabled (the default in local-server mode), only the first discovered email is selected; HIBP and IntelBase also receive it if their keys are configured. The Email module checks the submitted address directly. Lattice does not coordinate provider quotas across tabs, runs or other applications.

Lattice handles breach **exposure metadata** only: which breach, its date and the categories of data involved. It does not request, store or display passwords, password hashes, session cookies or stealer-log contents. The IntelBase request sets `include_stealer_logs: false`, and the local server reduces the IntelBase response to an allowlist of summary fields before it reaches the browser (raw upstream bytes still pass briefly through server memory). Results are provider reports, not verified facts. Empty results do not prove absence or safety; matches do not prove identity or current compromise.

## Holehe and WhatsMyName

`start.bat` runs `install-holehe.bat` (and `start.sh` runs `install-holehe.sh`), which installs Holehe and its locked dependencies offline into `.lattice-holehe` from `vendor/holehe` when Python 3.11.5+ is available. If it fails, the rest of Lattice still starts. Holehe results are upstream heuristics, not registration proof; signup and recovery checks may trigger notices to the address owner. Status-only and ambiguous modules stay unknown. WhatsMyName, Maigret and Sherlock are bounded declarative adapters over bundled snapshots, not the upstream engines. GPL-3.0 text for Holehe is in `licenses/`.

## Local evidence tools

Compare the source statuses of two pinned runs without new lookups; export a best-effort redacted JSON copy; or export a full-result evidence bundle with a SHA-256 payload checksum and verify it offline. HTML/Markdown report links reject unsafe schemes and credentials. Redaction can miss sensitive content; checksums are not signatures.

## Cases and investigations

Open **Insights → Cases**, create a case and add saved runs. Each case opens as an investigation workspace with tabs for Overview, Graph, Entities, Links, Evidence, Timeline, Notes, Compare and Export. Every change is saved as it is made (to `state.json` through the local server, under the key `lattice.investigations.v1`), and a case reopens where you left it. Cases from earlier builds are migrated on first open; the migration is recorded in the timeline.

- **Add to case.** Every lookup result and Deep Dive has an *Add to case* action. Import runs eight steps: identify entities with the entity graph's parser, normalize identifiers, match existing entities, deduplicate by canonical key, keep the provider and run as provenance, create only the links the result supports, attach a sanitized evidence snapshot with timestamps, and update the graph and timeline. Candidate links stay candidate. Sources that did not answer are recorded as unknown, never as negative.
- **Relationships carry provenance.** Each link keeps its source and target, type, providers or collection method, evidence, first and latest observation time, investigations and a classification: *Observed*, *Provider-reported*, *Inferred*, *Candidate*, *Disputed* or *Analyst-confirmed*. Only you can confirm or dispute a link. Identity-type links (same mailbox, possible same person) are capped at Inferred/Candidate until you confirm them. Confidence is derived from the classification, independent corroboration, evidence count, staleness and disputes, and every factor is listed next to the score.
- **Graph exploration.** Shortest path, multi-hop neighbourhood, shared neighbours, connected components, degree and betweenness centrality (sampled above 600 entities, and labelled as sampled) and deterministic relationship clusters. Heavy analysis runs in a Web Worker when the browser allows it. The workspace graph draws the 400 most connected entities; the rest stay in the Entities tab and in exports.
- **Correlation rules.** Correlation rules add observed syntax facts (an address belongs to its mail domain, a URL to its host), inferred links (Gmail addresses that differ only by dots or +tags, domains resolving to the same IP), candidate links (a handle that matches an email local part) and recurring identifiers and wallets across investigations. Rules can be enabled, disabled or made more cautious through `LatticeCorrelation.rules.config()`; there is no settings screen for them yet. Duplicate candidates are suggested, never merged automatically; a merge you approve keeps both entities' provenance.
- **Compare.** Cross-case analysis lists shared entities, shared runs, common domains and infrastructure, and overlapping links as *shared evidence*, separately from inferred associations and structural clusters. Common mail and hosting domains are ignored as overlaps.
- **Case reports.** *Export case report* saves the whole case (every linked run and subject, plus the case graph's links) as one self-contained HTML file with a summary by finding class, per-subject findings with sources and links, breach metadata only, and the sources checked. *Print / Save as PDF* opens it ready to print. It loads nothing from the internet.
- **Dossiers.** Export an investigation as JSON, HTML or print-to-PDF: metadata, executive summary, entities, relationship graph, evidence references with digests, timeline, source attribution, confidence factors, annotations and known limitations. Exports are passed through secret redaction and never contain API keys.

## Watchlist

Choose **Watch** on a result, or add a subject in **Watchlist**, to have Lattice re-check an email, username, domain or IP, phone number or wallet daily, weekly or on demand. Checks run while Lattice is open, one at a time, through the normal lookup pipeline (Search settings, anonymity and the kill switch apply), and each check is saved to History. Each watch shows what is new since the last check: breaches (metadata only), accounts or profiles, and identifiers. Items a source stops returning are shown as "no longer returned by sources"; an unavailable source is unknown and never counts as a change; candidates stay candidates. New findings raise a count on the Watchlist menu item and an in-app notice; there are no system or email notifications. Watches are stored under `lattice.watchlist.v1` and can be exported and imported as JSON.

## Provider health and reliability

**Insights → Provider health** shows, per provider the local server talks to, availability, p50/p95 latency, error rate, rate-limit state, request volume (1 h / 24 h), coverage, freshness and 24 hourly buckets. Metrics are measured by the local server for the requests it carries and reset when it restarts; browser-only providers have no measurements. Server-side provider calls use exponential-backoff retries with jitter for retryable errors, timeouts, per-host concurrency limits, Retry-After awareness, a circuit breaker per provider and structured error classes; one failing provider leaves the rest of a run intact. Incoming records are checked for malformed or unexpected structures, invalid identifiers, conflicts, duplicates, stale data and missing provenance.

API keys can be stored in the operating system's credential store (Windows DPAPI, macOS Keychain, Linux Secret Service via `secret-tool`); when none is available, Lattice falls back to an encrypted file in its data folder and labels it as such in Settings. Key-management endpoints require a per-launch token that only pages served by the running server carry.

## Accuracy core (username URL-status catalog)

Every expected-status hit is verified through the local server with a bounded page fetch (`/probe-page`, 256 KB cap) and classified: soft 404s (fingerprinted against a cached control fetch, `lattice.negbase.v1`, 7-day TTL), challenge/bot-block, parked and login-wall pages each get their own bucket, and candidates survive only with page evidence and a confidence tier. Hits that cannot be fetched back stay inconclusive. Cross-origin redirects are denied and reported inconclusive. Every proxied response carries a provenance envelope (`X-Lattice-Final-Host`, `-Sha256`, `-Bytes`, `-Duration-Ms`, `-Fetched-At`) shown as "Response evidence" on each source card.

## Anonymity

Settings > Privacy > Anonymity (off by default) routes every lookup through Tor (the local SOCKS port, 9050 or 9150) or a SOCKS5 or HTTP proxy you run, so providers see the proxy's address, not yours.

- DNS is resolved by the proxy, so no lookup is made on your computer. With Tor, each provider gets its own circuit.
- One generic browser User-Agent for every provider, no cookies, no Referer.
- Kill switch, on by default: if the proxy cannot be reached, lookups are blocked instead of going out directly. **Check my exit IP** shows the address providers see.
- Holehe and remote images are blocked while anonymity is on.
- **Still identifies you:** API keys you added (a keyed request ties to your account at that provider, even through Tor) and links you open in your own browser (use Tor Browser for those). Proxy usernames and passwords are kept in memory for the current launch only.
- Anonymity hides your network address; it does not, and must not, get around a site's bans, rate limits or captchas.

## Plugins

Anyone can add a lookup provider as **one file**, with no changes to Lattice: a CommonJS file that exports a `manifest` (id, name, version, modules, the hosts it may reach, an optional key) and an async `lookup(query, ctx)`. Put it in the `plugins` folder inside the Lattice data folder and turn it on in **Settings > Plugins**. Two keyless examples ship in `plugins/examples/` (Shodan InternetDB for IPs, HackerTarget host search for domains). The format, the `ctx` API and the rules are in `docs/PLUGINS.md`.

- **Off by default.** Every plugin, the examples included, stays off until you turn it on. Its card shows the manifest, the hosts it can reach, its key status and an "unverified third-party code" warning. Turning it on pins the file's hash; an edited file turns itself off.
- **Sandboxed.** Each lookup runs in a worker thread with a `node:vm` context that has no `require`, `process`, file system, network or timers. The only way out is `ctx.fetch`, which reaches only the manifest's hosts over HTTPS and goes through the same request layer as built-in providers (Anonymity and the kill switch, proxy-side DNS, generic User-Agent, private-address denial, concurrency limits, timeouts, circuit breakers). Per-lookup time, request count, response size and output size are capped.
- **Checked output.** Results are schema-validated (malformed means unavailable), run through breach redaction so nothing credential-like survives, and forced to candidates where they touch identity. A plugin can never mark identity as confirmed, and a failed plugin is unknown, never a negative.
- **Keys** go in the Lattice key store as `plugin.<id>`, are added to requests by the server, and are never handed to the plugin code or returned to the page.
- Files: `server/plugins.cjs` (discovery, enable state, `ctx.fetch`, output checks), `server/plugin-worker.cjs` (the sandbox), `frontend/providers/plugins.js` (plugin sources in lookups), `frontend/workbench/plugins-settings.js` (Settings > Plugins), tests in `tests/lattice-plugins.cjs` and `tests/lattice-plugins-ui.cjs`.

## Local AI

Settings > Local AI (off by default) lets a model on your own computer or private network write plain-English summaries. It works with [Ollama](https://ollama.com) (default `http://127.0.0.1:11434`, `/api/chat`) or any OpenAI-compatible local server such as LM Studio (default `http://127.0.0.1:1234/v1`, `/v1/chat/completions`). Choose the provider, the base URL and a model (**Find models** lists what the server offers), then **Test**.

- **Uses:** **Summarize with local AI** on a lookup result; **Summarize case** in Cases, with an optional "AI summary" section in the case report; and **Summarize what changed** for a Watchlist check.
- **Local only:** the base URL must be a loopback address (`127.0.0.1`, `localhost`, `::1`) or a private LAN address (`10.x`, `172.16-31.x`, `192.168.x`, IPv6 `fc00::/7`). Public hosts and other host names are refused, with or without anonymity, and local AI traffic never goes through Tor or your proxy. The Lattice server makes the request, with a timeout and a size cap. In Docker, point it at the host's bridge address (for example `http://172.17.0.1:11434`) and have Ollama listen on it.
- **What the model gets:** structured findings with IDs (F1, F2 ...), redacted first: no passwords, hashes, cookies, tokens or API keys, breach metadata only, no image coordinates. Unavailable sources are sent as unknown.
- **How the reply is checked:** it must cite finding IDs; citations to findings that do not exist are dropped; sentences that state identity or ownership as fact, or describe an unknown source as negative, are removed and listed. Every summary is labelled "AI-generated from the findings below, may be wrong" and shows the findings it was given.

## Ethical use

Lattice is built for authorized research: checking your own exposure, investigations you have permission to carry out, security work for an organization that asked you to, and journalism or academic research done within the law. Do not use it to stalk, harass, dox, threaten or track anyone, to build profiles of people without a lawful basis, or to get around the terms of the providers it queries. It shows breach metadata only, never stolen credentials or stealer logs, and phone results stop at the numbering-plan area and carrier. Every match is a lead to verify, not proof of who someone is. You are responsible for following the laws that apply to you and the [Terms of Service](docs/TERMS.md).

## Privacy and safety

- Starting a lookup sends identifiers to the providers listed for that module. The large catalogs send usernames to many third-party sites, including niche and adult sites. Username results come from a quick tier of the highest-signal sites first; a deep scan of the full catalog (about 26,600 sites) continues in the background until it finishes or you stop it. Email lookups with Holehe can take several minutes.
- The server binds to loopback (unless you opt in with `LATTICE_HOST`, as the Docker image does; then every request needs the access token), applies Host, Origin and Fetch-Metadata checks, keeps credentials out of logs, and enforces allowlisting, public-address validation, same-origin-only redirects, TLS hostname verification, response limits, timeouts and concurrency limits.
- History, pins, cases and investigations live in `state.json` under `%LOCALAPPDATA%\Lattice` (Windows) or `~/.local/share/Lattice` (macOS, Linux). Pins can contain raw GPS even if History excludes coordinates; use Unpin all. Free-text coordinate redaction is best-effort.
- A provider match is a lead, not identity or ownership proof. Unavailable, blocked, rate-limited and unsupported checks are never treated as negative results. Risk Intelligence is an unvalidated review-priority heuristic.
- AI summaries use a review-then-send flow with a bounded payload; coordinates are excluded by default.
- Only investigate identifiers you are authorized to research. Providers may log identifiers and charge for requests.

## Tests

From the extracted folder, with Node.js 20+:

    node --test tests/lattice-core.cjs tests/lattice-regression.cjs tests/lattice-backend.cjs tests/lattice-route-e2e.cjs tests/lattice-modular-boundaries.cjs tests/lattice-audit-security.cjs tests/lattice-security.cjs tests/lattice-breach-redaction.cjs tests/lattice-catalog.cjs tests/lattice-providers.cjs tests/lattice-provider-adapters.cjs tests/lattice-integrations.cjs tests/lattice-footprint-route.cjs tests/lattice-local-storage-concurrency.cjs tests/holehe-full-node.cjs tests/lattice-correlation.cjs tests/lattice-investigations.cjs tests/lattice-reliability.cjs tests/lattice-security-boundaries.cjs tests/lattice-modules-email-username.cjs tests/lattice-modules-phone-ip.cjs tests/lattice-modules-crypto-text-image-deep.cjs tests/lattice-graph-reliability.cjs tests/lattice-launch.cjs tests/lattice-legal.cjs tests/lattice-desktop-fixes.cjs

These offline suites need no browser and use only synthetic data. The remaining suites drive Chromium through Playwright, which is not bundled; see `tests/README.md`. Every browser suite passes when run one at a time; `tests/lattice-workspace-ui.cjs` covers the investigation workflow in Chromium. GitHub Actions runs the offline suites on every push and pull request (`.github/workflows/test.yml`). `tests/lattice-launch.cjs` starts the real server through `start.sh` and `node launch.cjs`. `tests/lattice-desktop-unit.cjs` and `tests/lattice-docker.cjs` check the desktop app's security settings and the Docker binding and token rules offline; `tests/lattice-desktop.cjs` launches the desktop app under Xvfb when Electron is installed (`cd desktop && npm ci`) and skips otherwise.

This release was built and tested on Linux (including `start.sh` and `install-holehe.sh`). It was not tested on a Windows or macOS machine or against live providers. Before relying on it, run the offline suites above on Windows, including `tests/lattice-local-storage-concurrency.cjs`, which has a Windows-only branch.

## Source layout

- `start.bat` / `start.sh`, `install-holehe.bat` / `install-holehe.sh`, `launch.cjs` — launchers for Windows and macOS/Linux and the cross-platform Node launcher they call.
- `desktop/` — the Electron desktop app (`main.cjs`, `preload.cjs`, `lib.cjs`, electron-builder config in `package.json`). `cd desktop && npm ci && npm start` runs it from source; `npm run dist` builds installers into `desktop/dist/`. `.github/workflows/desktop.yml` builds the installers for each release.
- `Dockerfile`, `.dockerignore`, `docker-compose.yml` — the container image and compose file; `.github/workflows/docker.yml` publishes `ghcr.io/condusing/lattice`. `server/exposure.cjs` holds the bind address, access-token and Host/Origin rules.
- `docs/` — README demo GIF and screenshots (example data only).
- `lattice.html` — entry markup and ordered classic asset references (no build step).
- `frontend/` — styles, lookup modules (`modules/`), engine, workbench, Insights, features, providers, catalog, entity graph (`graph/entity-graph.js`) and browser vendor libraries.
- `server/frontend-assets.cjs` — exact frontend asset allowlist.
- `local-proxy.cjs` — loopback server, route guards, `/probe-page`, `/rdap-domain`, `/wmn-*`, `/integrated-*`, `/holehe-check` routes.
- `server/request.cjs` — pinned HTTPS transport, DNS/public-address checks, redirect policy, bounded responses.
- `server/catalog/` — source catalog metadata and probe-host allowlist, IANA RDAP snapshot (`tools/refresh-rdap-snapshot.cjs` regenerates it), integrated catalog host policy.
- `server/integrated-catalogs.cjs`, `server/wmn.cjs`, `server/holehe.cjs`, `server/holehe_full_runner.py` — catalog and Holehe adapters.
- `server/breach-redaction.cjs` — IntelBase response allowlist.
- `shared/correlation/` — entity normalization, relationship model with provenance and explainable confidence, correlation rules, graph algorithms and the Web Worker client; `frontend/investigations/` — investigation model, store, ingest pipeline, comparison, dossier export and the case workspace.
- `server/provider-health.cjs`, `server/execution.cjs`, `server/verify.cjs`, `server/security.cjs`, `server/credential-store.cjs` — provider health metrics, retries/circuit breakers, response verification, redaction and API token, OS-backed key storage.
- `server/concurrency.cjs`, `server/providers.cjs` — concurrency/cancellation; FTC, Digital Footprint, ExifTool, NVIDIA adapters.
- `tools/` — verification harnesses and generators; `tools/sync-build.cjs` copies the version in `build-version.json` (the single source of truth) into the static labels.
- `branding/`, `licenses/` — assets and third-party notices.
- `docs/CHANGELOG.md` — what changed in each release.
- `docs/TERMS.md`, `docs/PRIVACY.md` — Terms of Service and Privacy Policy, also shown in the app at `#terms` and `#privacy` (`tools/build-legal.cjs` regenerates the in-app pages from these files).

## License

Lattice is dual-licensed under the [Apache License 2.0](LICENSE-APACHE) or the [GNU General Public License v3](LICENSE-GPL), at your option (SPDX: `Apache-2.0 OR GPL-3.0-only`); see [LICENSE](LICENSE) and [NOTICE](NOTICE). Bundled components keep their own licenses; see [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). For security reports and responsible use, see [SECURITY.md](.github/SECURITY.md).

## Contact

Questions, bug reports and support: [latticetechsupport@gmail.com](mailto:latticetechsupport@gmail.com). See also the [Terms of Service](docs/TERMS.md) and [Privacy Policy](docs/PRIVACY.md).
