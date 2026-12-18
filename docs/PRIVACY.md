# Lattice Privacy Policy

Effective date: 17 December 2026

This Privacy Policy explains how Lattice, a public-source research workbench provided by the Lattice developers ("we", "us"), handles information. Lattice is dual-licensed under Apache-2.0 OR GPL-3.0-only, at your option (see LICENSE). It runs locally on your own computer.

## 1. The short version

- Lattice runs on your computer. There is no Lattice account, no Lattice cloud and no Lattice server.
- We collect nothing. Lattice sends no telemetry, analytics, crash reports or usage data to us, and we never see your lookups, results, history, cases or API keys.
- When you run a lookup, your computer sends the identifier directly to the third-party providers listed for that module. Those providers have their own terms and privacy policies and may log your queries and your IP address.
- What Lattice stores (history, cases, settings and, if you choose, API keys) stays on your device, and you can delete it at any time.

## 2. Information we collect

None. The Lattice developers do not operate any server that Lattice connects to, and Lattice does not send us any information about you or your use of it. If you email us, we receive what you choose to put in the email, and we use it only to reply to you (see section 10).

## 3. What happens when you run a lookup

Lattice starts a small server that listens only on your own computer (127.0.0.1) and serves the workbench to your browser. When you start a lookup, the identifier you entered goes from your computer directly to the providers listed for that module. Depending on the module, these can include:

- **Username:** public profile APIs and the WhatsMyName, Maigret, Sherlock and URL-status catalogs, which send the username to many third-party websites, some of them niche or adult sites, and may fetch short, bounded excerpts of candidate pages to compare them;
- **Email:** mail and DNS checks, Holehe registration checks (the address can be sent to more than 100 websites, and some of them may send the address holder a notice), and breach-notification services;
- **Phone:** the offline numbering-plan library on your computer and, if you add keys, NumVerify, Veriphone or Abstract;
- **IP / Domain:** DNS, RDAP, certificate and archive services and, if you add keys, Shodan, AbuseIPDB, VirusTotal or SecurityTrails;
- **Crypto:** public blockchain explorers;
- **Breach context:** email addresses found during a lookup may be checked automatically with XposedOrNot and, if you add keys, Have I Been Pwned and IntelBase. Lattice keeps breach metadata only (the breach name, its date and the categories of data involved) and never requests or stores passwords, hashes, session cookies or stealer-log contents.

Some features stay on your computer unless you turn on an option: the Text module extracts identifiers locally; the Image module reads metadata locally, and sends a file hash to Wikimedia Commons or CIRCL Hashlookup, or coordinates to OpenStreetMap, only if you choose those options; the optional AI summary sends a bounded summary of a result to the AI provider (NVIDIA) only after you review it and press send, and excludes image coordinates unless you confirm them.

Each provider receives the identifier you looked up, your IP address and ordinary request information. Providers are independent of us. They may log, keep and use that information under their own terms and privacy policies, apply rate limits and charge for requests. Read the terms of any provider you use. Each result in Lattice shows which providers were contacted.

## 4. API keys

API keys are optional. By default a key you enter is kept only in memory and is gone when you close Lattice. If you turn on **Remember keys on this device**, Lattice stores the key with your operating system's key store through the local server: Windows DPAPI (protected by your Windows account), the macOS Keychain, or the Secret Service (GNOME Keyring or KWallet) on Linux. If none of these is available, keys are kept in an encrypted file in the Lattice data folder, and Settings tells you that this store is not OS-backed. Keys are never included in history, exports or the package, and are sent only to the provider they belong to. You can remove one key or all keys in **Settings** > **API keys**.

## 5. Information stored on your device

Lattice stores the following on your computer only:

- lookup history, in the retention you choose: this session only, 30 days, or until you delete it. You can also turn history off, or exclude finding details or image coordinates from it;
- cases, investigations, notes, pins and risk-scoring rules;
- settings, such as theme, density and default options;
- remembered API keys, if you turn that on (section 4); and
- files you export, such as reports, graphs and evidence bundles, which are saved wherever you choose.

With the local server, this data is kept in `state.json` in the Lattice data folder: `%LOCALAPPDATA%\Lattice` on Windows, and `~/.local/share/Lattice` on macOS and Linux (or the folder set in `LATTICE_DATA_DIR`). Session-only history stays in the browser tab. Some settings are also kept in your browser's storage for the local site. Pins are stored separately from history and can contain image coordinates even when history excludes them.

## 6. Deleting your data

You are in control of everything Lattice stores:

- delete single history entries, or use **Clear all history**, in History;
- remove keys in **Settings** > **API keys** (**Remove all keys**);
- unpin results with **Unpin all**, and delete cases in Cases;
- to remove everything, close Lattice and delete the Lattice data folder listed in section 5, clear the browser's site data for the local Lattice address, and delete any exported files and the Lattice folder itself.

Backups, synced folders, screenshots and other software on your computer may keep copies independently of Lattice. To ask a provider about data it holds about your queries, contact that provider directly. We cannot delete or retrieve data held on your device or by a provider, because we never receive it.

## 7. Security

Lattice's server listens only on your own computer, checks the origin of requests, requires a per-launch token for key storage, sends lookups over HTTPS to allowlisted hosts, blocks private-network destinations and keeps keys out of logs. No software is perfectly secure. Keep your computer, user account, browser profile, keys and exports protected, and keep Lattice up to date.

## 8. Children

Lattice is not intended for anyone under 18. We do not knowingly collect information from children; Lattice collects no information about its users at all. Do not use Lattice to research children except where the law clearly allows it and you have a protective purpose.

## 9. Your rights

Because we do not collect or hold personal information about you, there is generally nothing for us to access, correct or delete on your behalf. You can view, export and delete everything Lattice stores using the controls in section 6. If you use Lattice to process other people's personal information, you may have legal obligations toward those people, and those obligations are yours.

## 10. Contacting us

If you email us, we use your message and email address only to answer you, and we keep the correspondence only as long as needed for that purpose. Please do not send identifiers, results or keys that you are not allowed to share.

## 11. Changes to this policy

We may update this policy. The current version and its effective date are published with Lattice, in docs/PRIVACY.md and on the Privacy page in the app. If a change is material, we will say so in the release notes.

## 12. Contact

Questions about privacy: [latticetechsupport@gmail.com](mailto:latticetechsupport@gmail.com).
