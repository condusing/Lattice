# Lattice plugins

A plugin adds one lookup provider to Lattice as **one file**, with no changes to Lattice itself. Plugins run on the local server, in a sandbox, and only after you turn each one on in **Settings > Plugins**.

> **Plugins are unverified third-party code.** Lattice does not review them. The sandbox limits what a plugin can reach, but an enabled plugin receives every target you look up in the modules it supports. Turn on only plugins you trust, and read the file first.

## Where plugins live

| Folder | What it holds |
| --- | --- |
| `plugins/` inside the Lattice data folder (`%LOCALAPPDATA%\Lattice\plugins` on Windows, `~/.local/share/Lattice/plugins` on macOS and Linux, or `$LATTICE_DATA_DIR/plugins`) | Your plugins. Create the folder if it does not exist. |
| `plugins/examples/` in the Lattice app folder | Two bundled examples: **Shodan InternetDB** (IP) and **HackerTarget host search** (domain). Both keyless, both off by default. |

A plugin is a single `.cjs` (or `.js`) file, at most 256 KB, directly in one of those folders. Symlinks and subfolders are skipped. After adding or editing a file, press **Reload** in Settings > Plugins.

Every plugin starts **off**. Turning one on records the file's SHA-256: if the file changes later, the plugin turns itself off and the card says "File changed" until you turn it on again.

## The file format

A plugin is plain CommonJS that exports a `manifest` object and an async `lookup(query, ctx)` function.

```js
'use strict';
exports.manifest = {
  id: 'my-provider',                 // 2-40 chars: a-z, 0-9, hyphen. Unique.
  name: 'My provider',               // shown on source cards as "My provider (plugin)"
  version: '1.0.0',                  // semver
  modules: ['email'],                // one or more: email, username, phone, network, domain, crypto
  hosts: ['api.example.com'],// the only hosts ctx.fetch may reach (1-8, exact names)
  needsKey: { in: 'header', name: 'x-api-key', label: 'My provider API key' }, // optional
  keyTest: { url: 'https://api.example.com/v1/me' },                    // optional, keyed plugins only
  description: 'What the provider returns.',          // 1-600 chars
  limitations: 'What a result does not prove.',       // 1-600 chars
};

exports.lookup = async function lookup(query, ctx) {
  const res = await ctx.fetch('https://api.example.com/v1/email?' + ctx.query({ email: query }));
  if (res.status === 404) return { status: 'not_found' };
  if (res.status === 429) return { status: 'rate_limited' };
  if (!res.ok) return { status: 'unavailable', message: 'HTTP ' + res.status };
  const d = await res.json();
  return {
    status: 'ok',
    data: { firstSeen: d.first_seen, sites: d.sites },
    findings: [{ class: 'provider-reported', type: 'account', value: d.profile, url: d.profile_url }],
  };
};
```

### Manifest fields

| Field | Required | Rules |
| --- | --- | --- |
| `id` | yes | `^[a-z0-9][a-z0-9-]{1,39}$`, unique across all plugin files. |
| `name` | yes | 1-60 characters, no markup. |
| `version` | yes | Semver, such as `1.2.0`. |
| `modules` | yes | Any of `email`, `username`, `phone`, `network` (IP addresses), `domain`, `crypto`. The IP / Domain lookup sends an IP to `network` plugins and a domain to `domain` plugins. |
| `hosts` | yes | 1-8 lowercase public host names. No IP addresses, ports, wildcards or URLs, and no `localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`, `.onion`, `.test`, `.example` or `.invalid` names. |
| `needsKey` | no | `{ in: 'header' \| 'query', name, label? }`. Short forms `{ header: 'x-api-key' }` and `{ query: 'apikey' }` also work. Header names such as `cookie`, `host`, `user-agent`, `content-type` or `proxy-authorization` are not allowed. |
| `keyTest` | no | `{ url }`: a cheap, read-only https URL on one of `hosts`, used by the **Test** button. 2xx is valid, 401/403 invalid, 429 rate-limited, anything else unreachable. |
| `description`, `limitations` | yes | 1-600 characters each. Shown on the plugin card and in the provider catalog. |
| `author`, `homepage` | no | Up to 120 characters. |

Unknown manifest fields are rejected, so a typo shows up as an error on the card instead of being ignored.

## The `ctx` API

`lookup(query, ctx)` receives the normalized target (an email, a username, an E.164 phone number such as `+14155550100`, an IP, a domain, or a crypto address) and a frozen `ctx` object. That object is the plugin's only connection to the outside.

| Member | What it does |
| --- | --- |
| `ctx.fetch(url, options?)` | One HTTP request. `options`: `method` (`GET`, `POST`, `HEAD`), `headers` (only `accept` and `content-type` are kept), `body` (string, POST only, up to 32 KB) or `json` (an object, sent as JSON). Returns a promise of `{ status, ok, headers: { 'content-type', 'retry-after' }, text(), json() }`. |
| `ctx.query(params)` | Builds a URL query string from an object, with every value encoded. |
| `ctx.hasKey` | `true` when the plugin needs a key and one is set. The key itself is never given to the plugin. |
| `ctx.module` | The manifest module this call is for. |
| `ctx.limits` | The per-lookup limits below, read-only. |
| `ctx.log(...)` | Accepted and discarded (console output could hold identifiers). `console.log` is the same. |

### What ctx.fetch enforces

Every check runs on the server, outside the sandbox:

- **https only**, to a host that is **exactly** in `manifest.hosts`. No other host, no subdomain, no IP, no port, no `user:pass@` in the URL.
- Requests go through Lattice's own request layer, the same one built-in providers use. That means **Anonymity** (Tor or your proxy, with host names resolved by the proxy), the **kill switch**, the generic User-Agent while Anonymity is on, private-address and DNS-rebinding denial, per-host concurrency limits, retries for GET, timeouts and **circuit breakers**. A redirect to another origin is refused.
- **The key** (`needsKey`) is added by the server: as the named header, or the named query parameter. It is stored in the Lattice key store as `plugin.<id>`, never handed to the plugin, never returned to the page, and redacted from response text if the provider echoes it.
- Free-form headers are dropped. A plugin cannot set cookies, `authorization` (unless that is its declared key header), forwarding headers or its own User-Agent.

### Limits per lookup

| Limit | Value |
| --- | --- |
| Whole lookup, start to result | 20 s |
| Each `ctx.fetch` | 15 s |
| `ctx.fetch` calls | 8 |
| Each response body (after decompression) | 512 KB |
| Request body | 32 KB |
| The plugin's JSON result | 128 KB |
| Top-level code when the file loads | 1 s |
| Plugins running at once | 4 |

A plugin that goes over a limit, hangs or loops forever is stopped and its source shows as **unavailable**.

## What lookup returns

Return the normalized source-result shape:

```js
{
  status: 'ok' | 'not_found' | 'unavailable' | 'rate_limited',
  message: 'optional, up to 500 characters',
  data: { /* optional plain JSON object: any provider fields worth showing */ },
  findings: [ /* optional, up to 200 */
    { class: 'observed' | 'provider-reported' | 'candidate',
      type: 'account' | 'username' | 'email' | 'phone' | 'domain' | 'ip' | 'url' | 'crypto-address' | 'breach' | 'name' | 'person' | 'identity' | 'location' | 'organization' | 'note' | 'other',
      value: 'up to 500 characters',
      label: 'optional', note: 'optional', url: 'optional http(s) link', confidence: 'low' | 'medium' | 'high' },
  ],
}
```

- `observed`: something the provider's response itself shows (an open port, a DNS record).
- `provider-reported`: something the provider says, that Lattice cannot see directly (a breach name, an account the provider claims exists).
- `candidate`: a possible match or lead that needs checking.

### Rules Lattice applies to every result

1. **Schema check.** Anything malformed is rejected: a status outside the four above, unknown top-level or finding fields, a finding without a `value`, a `type` outside the list, data nested more than 8 levels, strings over 4,000 characters, arrays over 500 items, or a result that is not JSON. A rejected result shows as unavailable.
2. **Unknown is never negative.** Errors, timeouts, refusals, rate limits and rejected results are shown as unavailable or rate-limited, which Lattice treats as unknown. `not_found` is shown as "no record", with the note that it is not proof of absence.
3. **Candidates never become identity.** A plugin cannot confirm who someone is:
   - findings of type `name`, `person`, `identity`, `location` or `organization` are always `candidate`;
   - an unknown class (such as `confirmed`), or `confirmed: true`, `verified: true`, `identity: true` or a `confidence` of `confirmed`/`verified`/`certain`, turns the finding into a `candidate`;
   - a candidate is never `high` confidence (it is lowered to `medium`);
   - fields such as `identity_confirmed` or `same_person` are removed from `data`;
   - every finding and every plugin source carries `identityConfirmed: false`.
4. **No credentials.** The result goes through Lattice's breach redaction: fields named like passwords, hashes, salts, cookies, sessions, tokens, API keys, private keys, seed phrases or stealer logs are dropped wherever they appear, and credential-shaped strings (bcrypt and crypt hashes, 32-, 40- and 128-character hex hashes, `email:password` pairs, bearer tokens, JWTs, `key=` values, the plugin's own key) are redacted. Breach metadata (names, dates, data categories) is kept. Do not return credential contents at all.

## The sandbox

Each lookup runs in a fresh worker thread. Inside it, the plugin file is evaluated with `node:vm` in a new context that holds only the standard JavaScript built-ins:

- no `require` (a stub that throws), no `process`, `Buffer`, `fetch`, timers or any other Node global;
- `eval`, `new Function` and WebAssembly compilation are disabled;
- no host object is ever passed in: `ctx` and the responses are built inside the sandbox, and the only channel out is a string message that the server parses and checks;
- the worker has no environment variables, a memory cap, and is terminated at the lookup deadline.

`node:vm` on its own is not a hard security boundary; Lattice layers the worker, the string-only channel and the server-side checks on top of it. That is why plugins are disabled by default and labelled as unverified third-party code.

## Settings > Plugins

Each plugin card shows the name and version, whether it is a bundled example or your file, the modules it adds sources to, what it does, the hosts it can reach, its key status (with Save, Remove and Test), its limitations and an **Unverified** badge. Files that fail to load are listed with the reason.

Enabled plugins appear:

- as sources named "*Name* (plugin)" in the matching module lookups, with their status, data, findings and limitations;
- in the provider catalog (`GET /catalog`) with `kind: "plugin"` and `verifiedIntegration: false`.

## Local API

All routes need the per-launch API token (`X-Lattice-Token`); routes that change something also need a same-origin request.

| Route | What it does |
| --- | --- |
| `GET /plugins` | The plugin folder, limits and every plugin found, with its manifest, enabled state, key status (set or not, last four characters) and any load error. |
| `POST /plugins` `{ id, enabled }` | Turns a plugin on or off. |
| `POST /plugins/key` `{ id, key }` | Saves the plugin's key in the key store; `key: null` removes it. |
| `POST /plugins/key-test` `{ id }` | Runs the manifest's `keyTest`. |
| `POST /plugins/run` `{ id, module, query }` | Runs one enabled plugin and returns one normalized source record. |

`GET /credentials/plugin.<id>` and `POST /credentials` refuse plugin keys: they are set only through `/plugins/key` and never read back.

## A minimal plugin

```js
'use strict';
exports.manifest = {
  id: 'hello-dns',
  name: 'Hello DNS',
  version: '0.1.0',
  modules: ['domain'],
  hosts: ['dns.google'],
  description: 'A records for a domain from Google Public DNS.',
  limitations: 'Current answers from one resolver; not history, and not proof of ownership.',
};
exports.lookup = async function (domain, ctx) {
  const res = await ctx.fetch('https://dns.google/resolve?' + ctx.query({ name: domain, type: 'A' }));
  if (!res.ok) return { status: 'unavailable' };
  const d = await res.json();
  const answers = (d.Answer || []).filter((a) => a.type === 1).map((a) => String(a.data));
  if (!answers.length) return { status: 'not_found' };
  return { status: 'ok', data: { answers }, findings: answers.map((ip) => ({ class: 'observed', type: 'ip', value: ip })) };
};
```

Save it as `hello-dns.cjs` in your plugins folder, press **Reload** in Settings > Plugins, read the card, turn it on and run an IP / Domain lookup for a domain.
