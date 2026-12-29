// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  // Raw integer base units → "1,234.5 BTC (raw 123,450,000,000)". Unsafe
  // numbers are reported as unknown rather than rounded.
  __lattice_env.formatCryptoUnits = function formatCryptoUnits(raw, digits, unitName) {
    if (raw === null || raw === undefined || raw === "") return null;
    if (typeof raw === "number" && (!Number.isSafeInteger(raw) || raw < 0))
      return "Unknown exact amount (provider supplied an unsafe numeric value)";
    const text = String(raw);
    if (!/^\d+$/.test(text)) return null;
    const normalized = BigInt(text).toString();
    const padded = normalized.padStart(digits + 1, "0");
    const whole = padded.slice(0, -digits).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const fraction = padded.slice(-digits).replace(/0+$/, "");
    return whole + (fraction ? "." + fraction : "") + " " + unitName + " (raw " + normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + ")";
  };

  const isoFromUnix = (sec) => (Number.isFinite(Number(sec)) && Number(sec) > 0 ? new Date(Number(sec) * 1000).toISOString() : null);

  // Esplora (mempool.space / Blockstream / Litecoin Space) address summary.
  // One address call plus at most one transaction-page call; first-seen is
  // only reported when the page covers the whole confirmed history.
  async function esploraLookup(ctx, q, cfg) {
    const pairs = [];
    for (let i = 0; i < cfg.esplora.length; i += 2) pairs.push([cfg.esplora[i], cfg.esplora[i + 1]]);
    for (const [label, base] of pairs) {
      const name = label + " address statistics";
      const stats = await __lattice_env.source(ctx, name, base + "/address/" + encodeURIComponent(q), {}, (d) => {
        const c = d && d.chain_stats, m = d && d.mempool_stats;
        if (!c || typeof c !== "object" || typeof c.tx_count !== "number") return null;
        if (d.address && String(d.address) !== q) throw Error("Unexpected address in provider response");
        const bal = BigInt(c.funded_txo_sum || 0) - BigInt(c.spent_txo_sum || 0);
        return {
          chain: cfg.unitName,
          balance: __lattice_env.formatCryptoUnits(bal >= 0n ? bal.toString() : "0", cfg.digits, cfg.unitName),
          received: __lattice_env.formatCryptoUnits(String(c.funded_txo_sum ?? ""), cfg.digits, cfg.unitName),
          spent: __lattice_env.formatCryptoUnits(String(c.spent_txo_sum ?? ""), cfg.digits, cfg.unitName),
          transactionCount: c.tx_count,
          unconfirmedTransactions: m && typeof m.tx_count === "number" ? m.tx_count : null,
          note: "Confirmed-chain statistics reported by " + label + "; unconfirmed activity is listed separately.",
        };
      });
      const rec = [...ctx.sources].reverse().find((x) => x.name === name);
      if (!stats) {
        // Unavailable or blocked: try the next public instance. An empty
        // answer is a provider answer — do not ask a second provider to
        // overrule it.
        if (rec && window.LatticeSourceGroup?.(rec) === "unavailable") continue;
        return null;
      }
      if (stats.transactionCount > 0 && !ctx.signal?.aborted) {
        const page = await __lattice_env.source(ctx, label + " recent transactions", base + "/address/" + encodeURIComponent(q) + "/txs", {}, (list) => {
          if (!Array.isArray(list)) throw Error("Unexpected transaction list");
          const times = list.map((t) => t && t.status && t.status.confirmed ? Number(t.status.block_time) : null).filter((x) => Number.isFinite(x) && x > 0);
          const complete = list.filter((t) => t?.status?.confirmed).length >= stats.transactionCount;
          return {
            lastSeen: times.length ? isoFromUnix(Math.max(...times)) : null,
            firstSeen: complete && times.length ? isoFromUnix(Math.min(...times)) : null,
            firstSeenNote: complete ? "Whole confirmed history fits on the first page." : "Older history is beyond the first page and was not paginated; first activity is unknown here.",
            transactionsOnPage: list.length,
          };
        });
        if (page) Object.assign(stats, { firstSeen: page.firstSeen, lastSeen: page.lastSeen });
      }
      return stats;
    }
    return null;
  }

  // Crypto address module: on-chain statistics describe an address, not a
  // person.  Keyless Blockchair data plus manual explorer links.
  // Named cryptoModule (impl key stays "crypto"): a function named `crypto`
  // would shadow the global Web Crypto object inside this IIFE and break
  // the image module's crypto.subtle hashing.
  __lattice_env.cryptoModule = async function cryptoModule(ctx) {
    const q = __lattice_env.requireText(ctx.query).trim();
    const chain = __lattice_env.detectCryptoChain(q);
    if (!chain)
      throw Error(
        "Enter a Bitcoin (1…/3…/bc1…), Ethereum/EVM (0x…), Litecoin (L…/M…/ltc1…), Dogecoin (D…), Monero (4…/8…), Nano (nano_…), Solana, Tron (T…) or XRP (r…) address.",
      );
    const validation = __lattice_env.validateCryptoAddress(q, chain);
    const cfg = __lattice_env.CRYPTO_CHAINS[chain];
    if (validation.valid === false)
      throw Error(
        "This looks like a " + cfg.label + " address, but it fails local validation: " + (validation.note || "checksum mismatch") + " No lookup was made; check the address for a typo.",
      );
    ctx.query = q;
    const graph = __lattice_env.graphEmitter();
    const wallet = graph.entity("wallet", q, { chain, source: "local address validation" });
    const chainNode = graph.entity("chain", cfg.label, { unit: cfg.unitName, source: "local address validation" });
    graph.link(wallet, chainNode, "on chain", { kind: validation.valid === true ? "observed" : "candidate", source: "local " + (validation.encoding || "format") + " check" });
    ctx.local = {
      address: q,
      chain,
      unit: cfg.unitName,
      chainLabel: cfg.label,
      validation,
      note: "On-chain statistics describe an address, not a person or entity.",
      entities: { [chain]: [q] },
    };
    const e = encodeURIComponent(q);
    const fmt = (raw) => __lattice_env.formatCryptoUnits(raw, cfg.digits, cfg.unitName);
    if (cfg.blockchair)
      await __lattice_env.source(
        ctx,
        "Blockchair address summary",
        "https://api.blockchair.com/" + cfg.blockchair + "/dashboards/address/" + e,
        {},
        (d) => {
          const a = d?.data?.[q]?.address || d?.data?.[q.toLowerCase()]?.address;
          if (!a) return null;
          const first = a.first_seen_receiving || a.first_seen_spending || null;
          const last = a.last_seen_spending || a.last_seen_receiving || null;
          return {
            chain: cfg.unitName,
            balance: fmt(a.balance),
            received: fmt(a.received),
            spent: fmt(a.spent),
            transactionCount: a.transaction_count,
            firstSeen: first,
            lastSeen: last,
            note: "Provider-reported on-chain statistics; they do not identify a person, and a zero balance does not mean the address was never used.",
          };
        },
      );
    if (cfg.esplora) await esploraLookup(ctx, q, cfg);
    if (chain === "ethereum") {
      // Reverse ENS: only a primary name whose forward record resolves back
      // to this address is treated as provider-reported.
      await __lattice_env.source(ctx, "ENS reverse name (ENS data)", "https://api.ensdata.net/" + e, {}, (d) => {
        const name = typeof d?.ens_primary === "string" && d.ens_primary ? d.ens_primary : typeof d?.ens === "string" && d.ens ? d.ens : null;
        if (!name || !/^[^\s/]{1,250}\.[a-z0-9-]{2,}$/i.test(name)) return null;
        const forward = typeof d.address === "string" ? d.address.toLowerCase() === q.toLowerCase() : null;
        return {
          ensName: name,
          primaryName: !!d.ens_primary,
          forwardResolvesToAddress: forward,
          note: forward === true ? "Primary ENS name whose forward record resolves to this address. A name is self-chosen; it does not identify a person." : "ENS name reported without a confirmed forward match; treat as a candidate.",
        };
      });
      // Optional keyed EVM explorer (BYOK "etherscan").
      const keyName = "Etherscan account activity (keyed)";
      const etherscan = (action, extra) => (key) => "https://api.etherscan.io/v2/api?chainid=1&module=account&action=" + action + "&address=" + e + extra + "&apikey=" + encodeURIComponent(key);
      const parse = (d) => {
        if (!d || typeof d !== "object") throw Error("Unexpected Etherscan response");
        if (String(d.status) === "0" && /no transactions found/i.test(String(d.message || ""))) return [];
        if (String(d.status) !== "1") throw Error("Etherscan returned an error status; result unknown");
        return d.result;
      };
      const bal = await __lattice_env.keyed(ctx, "etherscan", keyName, etherscan("balance", "&tag=latest"), {}, (d) => {
        const r = parse(d);
        return { balance: fmt(r), chain: "ETH", note: "Balance at the latest block reported by Etherscan." };
      });
      if (bal) {
        await await __lattice_env.keyed(ctx, "etherscan", "Etherscan first transaction (keyed)", etherscan("txlist", "&startblock=0&endblock=99999999&page=1&offset=1&sort=asc"), {}, (d) => {
          const r = parse(d);
          if (!Array.isArray(r) || !r.length) return null;
          return { firstSeen: isoFromUnix(r[0].timeStamp), note: "Earliest normal transaction reported by Etherscan (internal and token transfers are not included)." };
        });
        await __lattice_env.keyed(ctx, "etherscan", "Etherscan latest transaction (keyed)", etherscan("txlist", "&startblock=0&endblock=99999999&page=1&offset=1&sort=desc"), {}, (d) => {
          const r = parse(d);
          if (!Array.isArray(r) || !r.length) return null;
          return { lastSeen: isoFromUnix(r[0].timeStamp), note: "Latest normal transaction reported by Etherscan." };
        });
      }
    }
    if (chain === "solana") {
      const rpc = (method, params) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      await __lattice_env.source(ctx, "Solana public RPC balance", "https://api.mainnet-beta.solana.com", rpc("getBalance", [q]), (d) => {
        const v = d?.result?.value;
        if (typeof v !== "number") throw Error("Unexpected Solana RPC response");
        return { chain: "SOL", balance: fmt(v), note: "Lamport balance reported by the public Solana RPC endpoint." };
      });
      await __lattice_env.source(ctx, "Solana public RPC latest signature", "https://api.mainnet-beta.solana.com", rpc("getSignaturesForAddress", [q, { limit: 1 }]), (d) => {
        const list = d?.result;
        if (!Array.isArray(list)) throw Error("Unexpected Solana RPC response");
        if (!list.length) return null;
        return { lastSeen: isoFromUnix(list[0].blockTime), note: "Most recent signature that touched this account; transaction count is not reported by this method." };
      });
    }
    if (chain === "tron")
      await __lattice_env.source(ctx, "TronGrid account summary", "https://api.trongrid.io/v1/accounts/" + e, {}, (d) => {
        const a = Array.isArray(d?.data) ? d.data[0] : null;
        if (!a) return null;
        return {
          chain: "TRX",
          balance: fmt(a.balance ?? 0),
          firstSeen: isoFromUnix(Number(a.create_time) / 1000),
          lastSeen: isoFromUnix(Number(a.latest_opration_time || a.latest_operation_time) / 1000),
          note: "Account record reported by TronGrid (TRX balance only; token balances are not summarized). An empty answer can mean the account was never activated.",
        };
      });
    if (chain === "ripple")
      await __lattice_env.source(ctx, "XRP Ledger account info", "https://xrplcluster.com/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ method: "account_info", params: [{ account: q, ledger_index: "validated" }] }) }, (d) => {
        const r = d?.result;
        if (r?.error === "actNotFound") return null;
        if (!r || r.status !== "success" || !r.account_data) throw Error("Unexpected XRPL response");
        return { chain: "XRP", balance: fmt(r.account_data.Balance), accountSequence: r.account_data.Sequence, note: "Validated-ledger account data from a public XRPL cluster. Account sequence counts transactions sent, not received." };
      });
    if (chain === "nano")
      await __lattice_env.source(ctx, "Nano node account info", "https://rainstorm.city/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "account_info", account: q, include_confirmed: "true" }) }, (d) => {
        if (!d || typeof d.balance !== "string" || !/^\d+$/.test(d.balance)) throw Error("Unexpected Nano node response");
        const confirmed = typeof d.confirmed_balance === "string" && /^\d+$/.test(d.confirmed_balance);
        const height = Number(confirmed ? d.confirmed_height : d.block_count);
        return {
          chain: "XNO",
          balance: fmt(confirmed ? d.confirmed_balance : d.balance),
          transactionCount: Number.isSafeInteger(height) && height >= 0 ? height : null,
          lastSeen: isoFromUnix(d.modified_timestamp),
          note: "Account data from a public Nano node. Each send or receive is one block in the account's own chain, so the count is blocks, not distinct counterparties; funds sent to the account but not yet received are not included. An unopened account is reported as empty.",
        };
      });
    if (chain === "monero")
      ctx.notes.push("Monero hides balances and transaction graphs by design, so no explorer lookup is made; only the address format was checked locally.");
    // Consolidated view: one value per field with the source that reported
    // it; differing reports are kept side by side, never merged.
    const summary = {}, conflicts = [];
    for (const s of ctx.sources) {
      if (s.status !== "ok" || !s.data) continue;
      for (const field of ["balance", "transactionCount", "firstSeen", "lastSeen"]) {
        const v = s.data[field];
        if (v === null || v === undefined || v === "") continue;
        if (!summary[field]) summary[field] = { value: v, source: s.name };
        else if (String(summary[field].value) !== String(v)) conflicts.push({ field, values: [summary[field], { value: v, source: s.name }] });
      }
      if (s.data.ensName) {
        summary.ensName = { value: s.data.ensName, source: s.name, forwardResolvesToAddress: s.data.forwardResolvesToAddress };
        const ens = graph.entity("ens", s.data.ensName, { primaryName: s.data.primaryName, source: s.name });
        graph.link(wallet, ens, "reverse ENS name", { kind: s.data.forwardResolvesToAddress === true ? "provider" : "candidate", source: s.name });
      }
    }
    for (const field of ["balance", "transactionCount", "firstSeen", "lastSeen"])
      if (!summary[field]) summary[field] = { value: null, source: ctx.options.localOnly ? "Not checked (Local-only mode)" : "Unknown — no source reported this field" };
    ctx.local.onChainSummary = summary;
    if (conflicts.length) ctx.local.onChainConflicts = conflicts.slice(0, 12);
    if (summary.balance.value) wallet.props.balance = summary.balance.value;
    ctx.local.graph = graph.toJSON();
    for (const [name, url] of cfg.explorers(q))
      __lattice_env.link(ctx, name + " (manual)", url);
    __lattice_env.link(
      ctx,
      "Google exact-address search (manual)",
      "https://www.google.com/search?q=" + encodeURIComponent('"' + q + '"'),
    );
    if (validation.checksum === "none" && chain === "ethereum")
      ctx.notes.push("This EVM address is written in a single case, so it carries no EIP-55 checksum and a typo cannot be detected locally. The same address can exist on other EVM chains; only Ethereum mainnet was queried.");
    ctx.notes.push(
      "On-chain data is public and permanent, but it describes an address, not an identified person. Balance, received and spent figures are provider-reported snapshots and can lag the chain. A source that was unavailable or not configured is unknown, not zero. Manual explorer links are not checked by Lattice.",
    );
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
