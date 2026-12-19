// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  // Tuning. The local server caps upstream work (8 concurrent requests,
  // queue of 512), so a few extra browser workers only keep that pipeline
  // full; they do not raise the load on any single site.
  const CATALOG_WORKERS = 12;
  const VARIANT_LIMIT = 6;
  const HOLEHE_SETUP = "Holehe is optional. Install Python 3.11.5 or newer (on Windows, from python.org with \u201cAdd python.exe to PATH\u201d ticked), then run start.bat or start.sh again: it installs Holehe into .lattice-holehe from vendor/holehe. Restart Lattice afterwards. Until then the email registration checks stay unknown, not negative.";

  async function runPool(items, workers, signal, task) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(workers, items.length) }, async () => {
      while (i < items.length && !signal?.aborted) { const item = items[i++]; await task(item); }
    }));
  }

  __lattice_env.holeheLookup = async function holeheLookup(ctx) {
    try {
      if (!ctx.options.useHolehe || ctx.options.localOnly || !__lattice_env.isLocalPage) return;
      if (__lattice_env.providerDisabled?.(ctx, "holehe")) { __lattice_env.skippedBySettings(ctx, "Holehe email checks"); return; }
      const rec={name:"Holehe email checks",requestedAt:__lattice_env.stamp(),status:"pending",data:null};ctx.sources.push(rec);
      ctx.log?.("Holehe: checking which sites report a signup for this address (up to about two minutes)…");
      try {const r=await fetch("/holehe-check",{method:"POST",credentials:"same-origin",signal:ctx.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({email:ctx.query})});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error||"Holehe unavailable"),{code:d.code});rec.data=d;const hhCounts={reported:0,negative:0,unknown:0};for(const x of d.results||[])if(x&&hhCounts[x.state]!==undefined)hhCounts[x.state]++;const hhInterpretable=hhCounts.reported+hhCounts.negative>0;rec.status=hhInterpretable?"ok":"unavailable";rec.message=hhInterpretable?("Unverified signup indicators: "+hhCounts.reported+" reported registered, "+hhCounts.negative+" reported not registered, "+hhCounts.unknown+" unknown or not checked. A match is not proof of ownership; failures are unknown. Recovery requests may generate notices."):("No check produced an interpretable result: "+hhCounts.unknown+" results remain unknown or not checked; no negative conclusion can be drawn.");}
      catch(e){rec.status=ctx.signal?.aborted?"cancelled":"unavailable";rec.message=ctx.signal?.aborted?"Cancelled":String(e.message||"Holehe unavailable");if(typeof e.code==="string")rec.code=e.code.slice(0,40);if(["HOLEHE_NOT_INSTALLED","HOLEHE_START_FAILED"].includes(e.code))rec.setup=HOLEHE_SETUP;else if(e.code==="HOLEHE_BUSY")rec.message+=" Another Holehe check is still running; run this lookup again when it finishes.";}finally{rec.completedAt=__lattice_env.stamp();}
    } finally {
      // Always rebuild the merged "Registered on" view, including when Holehe
      // did not run, so the result explains why.
      if (ctx.module === "email") __lattice_env.finalizeEmailIntel?.(ctx);
    }
  };

  // Fallback passes ask the server for the deduplicated site list so a site
  // another catalog checks in the same lookup is not checked again.
  function dedupeHeaders(ctx) {
    const flags = [];
    if (ctx.module === "username" && ctx.options.usernameCatalog) flags.push("url");
    if (ctx.module === "username") flags.push("api");
    return flags.length ? { "X-Lattice-Dedupe": flags.join(",") } : {};
  }

  async function wmnPass(ctx, sites, handles, label) {
    const results=[];let attempted=0;const total=sites.length*handles.length;
    const jobs=[];for(const u of handles)for(const x of sites)jobs.push([u,x]);
    await runPool(jobs,CATALOG_WORKERS,ctx.signal,async([u,x])=>{attempted++;try{const z=await fetch("/wmn-probe",{method:"POST",signal:ctx.signal,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:x.id,username:u,...(ctx.options.usernameCalibrate===false?{calibrate:false}:{})})});if(!z.ok)throw Error();const v=await z.json();results.push({...v,category:v.category??x.category??null,evidence:"content_marker",...(handles.length>1||u!==ctx.query?{username:u}:{})});if(v&&v.status==="candidate")try{ctx.options.onLive?.({type:"hit",source:label,site:v.name||x.name,url:v.profileUrl||v.url||null,username:u!==ctx.query?u:null});}catch(_){}}catch(e){if(!ctx.signal?.aborted)results.push({id:x.id,name:x.name,status:"unavailable",category:x.category??null,...(handles.length>1||u!==ctx.query?{username:u}:{})});}if(attempted%25===0)ctx.log?.(label+": "+attempted+" / "+total+" started");});
    return {results,attempted};
  }

  __lattice_env.wmnLookup = async function wmnLookup(ctx) {
    if(!ctx.options.useWmn||ctx.options.localOnly||!__lattice_env.isLocalPage)return;
    if(__lattice_env.providerDisabled?.(ctx,"wmn")){__lattice_env.skippedBySettings(ctx,"WhatsMyName content checks");return;}
    const rec={name:"WhatsMyName content checks",requestedAt:__lattice_env.stamp(),status:"pending",data:null};ctx.sources.push(rec);
    let sites=null,d=null;
    try {const r=await fetch("/wmn-catalog",{signal:ctx.signal,headers:dedupeHeaders(ctx)});if(!r.ok)throw Error("Catalog unavailable");d=await r.json();sites=d.sites;const {results,attempted}=await wmnPass(ctx,sites,[ctx.query],"WhatsMyName content checks");
      rec.status=ctx.signal?.aborted?"cancelled":results.some(x=>["candidate","not_found","inconclusive"].includes(x.status))?"ok":"unavailable";rec.data={totalDefinitions:d.totalDefinitions,eligible:sites.length,attempted,completed:results.length,results,...(typeof d.deduplicated==="number"?{deduplicated:d.deduplicated}:{})};rec.message="Community page-content markers are unverified candidates; blocks and inconclusive responses are not negatives.";
    }catch(e){rec.status=ctx.signal?.aborted?"cancelled":"unavailable";rec.message="WhatsMyName checks unavailable or cancelled.";}finally{rec.completedAt=__lattice_env.stamp();}
    // Optional variant pass (case, separators, common suffixes). Content
    // markers only, kept in a separate record so variant hits never count as
    // matches for the handle that was entered.
    const variants=(ctx.local?.usernameVariants?.generated||(ctx.options.usernameVariants&&window.LatticeUsernameIntel?window.LatticeUsernameIntel.generateVariants(ctx.query,{max:VARIANT_LIMIT}):[])).map(x=>x.username).slice(0,VARIANT_LIMIT);
    if(variants.length&&sites&&!ctx.signal?.aborted){
      const vrec={name:"WhatsMyName variant checks",requestedAt:__lattice_env.stamp(),status:"pending",data:null};ctx.sources.push(vrec);
      try{const {results,attempted}=await wmnPass(ctx,sites,variants,"WhatsMyName variant checks");vrec.status=ctx.signal?.aborted?"cancelled":results.some(x=>["candidate","not_found","inconclusive"].includes(x.status))?"ok":"unavailable";vrec.data={variants,eligible:sites.length,attempted,completed:results.length,results};vrec.message="Variant guesses are different handles. A match is the weakest signal: another person often holds a similar name.";if(ctx.local?.usernameVariants)ctx.local.usernameVariants.checked=true;}
      catch(_){vrec.status=ctx.signal?.aborted?"cancelled":"unavailable";vrec.message="Variant checks unavailable or cancelled.";}finally{vrec.completedAt=__lattice_env.stamp();}
    }
  };

  __lattice_env.integratedCatalogLookup = async function integratedCatalogLookup(ctx,source) {
    try {
    if(!ctx.options[source === "maigret" ? "useMaigret" : "useSherlock"] || ctx.options.localOnly || !__lattice_env.isLocalPage)return;
    const label=source === "maigret" ? "Maigret catalog checks" : "Sherlock catalog checks";
    if(__lattice_env.providerDisabled?.(ctx,source)){__lattice_env.skippedBySettings(ctx,label);return;}
    const rec={name:label,requestedAt:__lattice_env.stamp(),status:"pending",data:null};ctx.sources.push(rec);
    try {const r=await fetch("/integrated-catalog?source="+source,{signal:ctx.signal,headers:dedupeHeaders(ctx)});if(!r.ok)throw Error("Catalog unavailable");const d=await r.json(),sites=d.sites,results=[];let attempted=0;
      const evidenceFor=x=>x.evidence||(x.checkType==="message"?"content_marker":x.checkType==="response_url"?"redirect":"status_only");
      await runPool(sites,CATALOG_WORKERS,ctx.signal,async(x)=>{attempted++;try{const z=await fetch("/integrated-probe",{method:"POST",signal:ctx.signal,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({source,id:x.id,username:ctx.query,...(ctx.options.usernameCalibrate===false?{calibrate:false}:{})})});if(!z.ok)throw Error();const v=await z.json();results.push({...v,evidence:evidenceFor(x),...(Array.isArray(x.tags)&&x.tags.length?{tags:x.tags}:{})});if(v&&v.status==="candidate")try{ctx.options.onLive?.({type:"hit",source:label,site:v.name||x.name,url:v.profileUrl||v.url||null});}catch(_){}}catch(e){if(!ctx.signal?.aborted)results.push({id:x.id,name:x.name,status:"unavailable"});}if(attempted%25===0)ctx.log?.(label+": "+attempted+" / "+sites.length+" started");});
      rec.status=ctx.signal?.aborted?"cancelled":results.some(x=>["candidate","not_found","inconclusive","not_checked"].includes(x.status))?"ok":"unavailable";rec.data={totalDefinitions:d.totalDefinitions,unsupported:d.unsupported,notRunnable:d.notRunnable||[],limited:d.limited,eligible:sites.length,attempted,completed:results.length,results,...(typeof d.deduplicated==="number"?{deduplicated:d.deduplicated}:{})};rec.message="The full bundled catalog was queued. Upstream-disabled or transport-incompatible definitions are listed as not checked; blocked, rate-limited and unavailable checks remain unknown, and candidates are unverified. Status-only candidates are flagged low confidence in the merged view."+(typeof d.limited==="number"&&d.limited>0?(" "+d.limited+" marker-only rules can report not-found but never turn a generic page into a candidate."):"");
    }catch(e){rec.status=ctx.signal?.aborted?"cancelled":"unavailable";rec.message="Catalog checks unavailable or cancelled.";}finally{rec.completedAt=__lattice_env.stamp();}
    } finally {
      // Sherlock is the last catalog pass for the Username module; rebuild the
      // merged per-site view once every catalog has reported.
      if (source === "sherlock" && ctx.module === "username") __lattice_env.finalizeUsernameIntel?.(ctx);
    }
  };
  /* ---------------- Streamed username scan ---------------- */
  // One request to the local server checks WhatsMyName, Maigret and Sherlock
  // together, one check per site (sites the URL-status catalog or a keyless
  // API covers in the same lookup are left to them). Results arrive as they
  // finish and fill the same source records the per-catalog passes use, so
  // the merged view, Findings and exports read them unchanged. Resolves to
  // "streamed" when the scan ran (complete, cancelled or partial) and to
  // "fallback" when the server could not start it, in which case the caller
  // runs the per-catalog passes instead.
  const SCAN_LABEL = { wmn: "WhatsMyName content checks", variants: "WhatsMyName variant checks", maigret: "Maigret catalog checks", sherlock: "Sherlock catalog checks" };
  __lattice_env.usernameCatalogScan = async function usernameCatalogScan(ctx, opts = {}) {
    const o = ctx.options || {};
    if (o.localOnly || !__lattice_env.isLocalPage) return "skipped";
    const offBySettings = [["wmn", o.useWmn], ["maigret", o.useMaigret], ["sherlock", o.useSherlock]].filter((x) => x[1] && __lattice_env.providerDisabled?.(ctx, x[0])).map((x) => x[0]);
    const sources = [["wmn", o.useWmn], ["maigret", o.useMaigret], ["sherlock", o.useSherlock]].filter((x) => x[1] && !offBySettings.includes(x[0])).map((x) => x[0]);
    // Catalogs switched off in Settings > Search are recorded as not checked.
    for (const id of offBySettings) __lattice_env.skippedBySettings(ctx, SCAN_LABEL[id]);
    const q = String(ctx.query || "").trim().replace(/^@/, "");
    if (!sources.length || !/^[A-Za-z0-9_.-]{1,64}$/.test(q)) return "skipped";
    const variants = sources.includes("wmn") && o.usernameVariants && window.LatticeUsernameIntel ? window.LatticeUsernameIntel.generateVariants(q, { max: VARIANT_LIMIT }).map((x) => x.username) : [];
    // Tiered mode (the Username module): the quick tier is the main result;
    // the deep tier keeps streaming afterwards on its own controller and is
    // reported through ctx.deepScan and options.onDeep.
    // Settings > Search: quick scan skips the deep tier entirely (its sites
    // stay unknown); concurrency and per-site timeout go to the server, which
    // clamps them again.
    const quickOnly = o.usernameScanTier === "quick";
    const tiered = opts.tiered === true && !quickOnly;
    const ac = new AbortController();
    const relay = () => ac.abort();
    if (ctx.signal?.aborted) ac.abort(); else ctx.signal?.addEventListener("abort", relay, { once: true });
    let res;
    try {
      res = await fetch("/username-scan", { method: "POST", signal: ac.signal, credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({ username: q, sources, variants, withUrlCatalog: opts.withUrlCatalog === true, withApi: opts.withApi === true, ...(quickOnly ? { quickOnly: true } : {}), ...(o.usernameCalibrate === false ? { calibrate: false } : {}), ...(Number(o.usernameConcurrency) > 0 ? { concurrency: Math.max(8, Math.min(128, Number(o.usernameConcurrency))) } : {}), ...(Number(o.usernameTimeoutMs) > 0 ? { timeoutMs: Math.max(2000, Math.min(10000, Number(o.usernameTimeoutMs))) } : {}) }) });
    } catch (_) { return ctx.signal?.aborted ? "streamed" : "fallback"; }
    if (!res || !res.ok || !res.body || typeof res.body.getReader !== "function" || !/ndjson/i.test(String(res.headers?.get?.("content-type") || ""))) return "fallback";
    const recs = {}, live = o.onLive, onDeep = typeof o.onDeep === "function" ? o.onDeep : null;
    let plan = null, done = null, lastLog = 0, seen = 0, quick = null, deepSeen = 0, deepHits = 0, lastDeep = 0, stopped = false;
    const deepTotal = () => Math.max(0, (plan?.total || 0) - (plan?.tiers?.quick ?? plan?.total ?? 0));
    const deepEvent = (ev) => { if (onDeep) try { onDeep(ev); } catch (_) {} };
    // Settles every record (`all`) or only those still pending.
    const finish = (status, message, all) => {
      for (const [k, rec] of Object.entries(recs)) {
        if (!all && rec.status !== "pending") continue;
        const d = rec.data;
        const interpretable = d.results.some((x) => ["candidate", "not_found", "inconclusive", "not_checked"].includes(x.status));
        rec.status = status || (interpretable ? "ok" : "unavailable");
        d.completed = d.results.length;
        d.notAttempted = Math.max(0, d.eligible - d.attempted);
        rec.message = message || (k === "variants"
          ? "Variant guesses are different handles. A match is the weakest signal: another person often holds a similar name."
          : (plan && plan.skippedDeep > 0 ? "Quick scan (Settings > Search): the " + plan.skippedDeep + " deep-tier checks were skipped and those sites are unknown, not absent. " : "") + "Checked once per site across catalogs" + (d.deduplicated ? " (" + d.deduplicated + " definitions here were covered by another catalog in this lookup and were not checked twice)" : "") + ". Timeouts, blocks, rate limits and errors are unknown, never not found; candidates are unverified." + (typeof d.limited === "number" && d.limited > 0 ? " " + d.limited + " marker-only rules can report not-found but never turn a generic page into a candidate." : "") + catchAllNote(d));
        rec.completedAt = __lattice_env.stamp();
        try { o.log?.({ name: rec.name, status: rec.status }); } catch (_) {}
      }
    };
    // Canary calibration: hits a random control handle also got.
    const catchAllNote = (d) => { const n = d.results.filter((x) => x.reason === "catch_all").length; return n ? " " + n + " catch-all site" + (n === 1 ? "" : "s") + " set to unknown (" + (n === 1 ? "it answers" : "they answer") + " positively for any username)." : ""; };
    const onPlan = (p) => {
      plan = p;
      const add = (key) => {
        const st = key === "variants" ? p.stats.wmn : p.stats[key];
        const rec = { name: SCAN_LABEL[key], requestedAt: __lattice_env.stamp(), status: "pending", data: null };
        const eligible = key === "variants" ? (st.planned || 0) * p.variants.length : st.planned || 0;
        rec.data = key === "wmn" || key === "variants"
          ? { totalDefinitions: st.totalDefinitions, eligible, attempted: 0, completed: 0, results: [], deduplicated: key === "wmn" ? st.duplicates : 0, ...(key === "variants" ? { variants: p.variants } : {}), transport: "streamed scan" }
          : { totalDefinitions: st.totalDefinitions, unsupported: st.totalDefinitions - st.runnable, notRunnable: st.notRunnable || [], limited: st.limited || 0, eligible, attempted: 0, completed: 0, results: [], deduplicated: st.duplicates, duplicateOf: st.duplicateOf, transport: "streamed scan" };
        recs[key] = rec;
        ctx.sources.push(rec);
        try { o.log?.({ name: rec.name, status: "pending", phase: "queued" }); } catch (_) {}
      };
      for (const k of ["wmn", "variants", "maigret", "sherlock"]) if (k === "variants" ? p.variants.length && sources.includes("wmn") : sources.includes(k)) add(k);
      if (ctx.local && typeof ctx.local === "object" && ctx.local.usernameVariants && p.variants.length) ctx.local.usernameVariants.checked = true;
      ctx.log?.("Username catalogs: 0 of " + (tiered && p.tiers ? p.tiers.quick + " quick-tier sites" : p.total) + " started · " + p.uniqueSites + " unique sites, each checked once");
    };
    const onResult = (r) => {
      const rec = recs[r.s];
      if (!rec) return;
      seen++;
      rec.data.attempted++;
      const { type, s, ms, http, tier, ...row } = r;
      if (s !== "wmn" && s !== "variants") delete row.category;
      // Only candidates need their URLs and tags; thousands of not-found and
      // unknown rows stay small in saved History.
      if (r.status !== "candidate") { delete row.url; delete row.profileUrl; delete row.tags; }
      const isDeep = tiered && !!plan.tiers && tier !== "quick";
      if (isDeep) { row.deep = true; deepSeen++; if (r.status === "candidate") deepHits++; }
      rec.data.results.push(row);
      const now = Date.now();
      if (isDeep) {
        if (quick && (now - lastDeep > 250 || deepSeen >= deepTotal())) { lastDeep = now; deepEvent({ type: "progress", done: deepSeen, total: deepTotal(), candidates: deepHits }); }
        return;
      }
      if (r.status === "candidate" && typeof live === "function") {
        try { live({ type: "hit", source: rec.name, site: r.name, url: r.profileUrl || r.url || null, username: r.username || null, evidence: r.evidence || null }); } catch (_) {}
      }
      if (now - lastLog > 400 || seen === plan.total) {
        lastLog = now;
        const total = tiered && plan.tiers ? plan.tiers.quick : plan.total;
        const n = seen - deepSeen;
        ctx.log?.("Username catalogs: " + n + " of " + total + (tiered && plan.tiers ? " quick-tier sites" : "") + " started");
        if (typeof live === "function") try { live({ type: "progress", done: n, total }); } catch (_) {}
      }
    };
    let quickResolve;
    const quickReady = new Promise((r) => { quickResolve = r; });
    const onQuick = (ev) => {
      if (quick || !tiered || !plan.tiers) return;
      quick = ev;
      // Results that arrived after the last quick-tier check but before this
      // line belong to the deep tier.
      for (const rec of Object.values(recs)) rec.data.quickElapsedMs = ev.elapsedMs;
      const remaining = deepTotal();
      finish(null, null, true);
      for (const [k, rec] of Object.entries(recs)) {
        rec.data.tiers = { quick: plan.tiers.quick, deep: remaining };
        rec.data.deepScan = { state: remaining ? "running" : "complete", checked: 0, total: remaining };
        if (remaining && k !== "variants") rec.message += " Quick tier: the " + plan.tiers.quick + " highest-signal sites answered in " + Math.max(1, Math.round(ev.elapsedMs / 1000)) + " s; the deep scan of the other " + remaining + " checks continues in the background.";
      }
      if (typeof live === "function") try { live({ type: "done", elapsedMs: ev.elapsedMs, counts: ev.counts }); } catch (_) {}
      quickResolve("quick");
    };
    const reader = res.body.getReader(), decoder = new TextDecoder();
    const pump = async () => {
      let buf = "", failed = false;
      try {
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          buf += decoder.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1);
            if (!line.trim()) continue;
            let ev; try { ev = JSON.parse(line); } catch (_) { continue; }
            if (ev.type === "plan" && !plan) onPlan(ev);
            else if (ev.type === "r" && plan) onResult(ev);
            else if (ev.type === "tier" && plan && ev.tier === "quick") onQuick(ev);
            else if (ev.type === "done") done = ev;
            else if (ev.type === "error") failed = true;
          }
        }
      } catch (_) {
        failed = !ac.signal.aborted;
      } finally {
        ctx.signal?.removeEventListener?.("abort", relay);
      }
      return failed;
    };
    const settle = (failed) => {
      if (!plan) return;
      if (done && typeof live === "function" && !quick) try { live({ type: "done", elapsedMs: done.elapsedMs, counts: done.counts }); } catch (_) {}
      for (const rec of Object.values(recs)) if (done) rec.data.elapsedMs = done.elapsedMs;
      if (quick) {
        // Deep tier ended: completed, stopped by the user, or cut short. The
        // quick-tier results stand either way.
        const state = done && !done.cancelled && !failed ? "complete" : stopped ? "stopped" : "incomplete";
        const tail = state === "complete" ? " Deep scan finished: all " + deepTotal() + " further checks ran."
          : " Deep scan " + (state === "stopped" ? "stopped" : "ended early") + " after " + deepSeen + " of " + deepTotal() + " further checks; sites it did not reach are unknown, not absent.";
        finish(null, null, true);
        for (const [k, rec] of Object.entries(recs)) {
          rec.data.deepScan = { state, checked: deepSeen, total: deepTotal(), candidates: deepHits };
          if (k !== "variants") rec.message += tail;
        }
        return;
      }
      if (ctx.signal?.aborted || done?.cancelled) finish("cancelled", "Cancelled; sites not reached are unknown, not absent.");
      else if (failed || !done) finish(null, "The scan stopped early; sites it did not reach are unknown, not absent.");
      else finish();
    };
    if (!tiered) {
      const failed = await pump();
      if (!plan) return ctx.signal?.aborted ? "streamed" : "fallback";
      settle(failed);
      return "streamed";
    }
    const pumped = pump().then((failed) => { quickResolve("ended"); return failed; });
    const first = await quickReady;
    if (!plan) { await pumped; return ctx.signal?.aborted ? "streamed" : "fallback"; }
    if (first === "ended") { settle(await pumped); return "streamed"; }
    // Quick tier done: the caller renders it; the deep tier continues.
    const deepDone = pumped.then((failed) => { settle(failed); deepEvent({ type: "done", state: Object.values(recs)[0]?.data.deepScan?.state || "complete", done: deepSeen, total: deepTotal(), candidates: deepHits }); });
    ctx.deepScan = { total: deepTotal(), done: deepDone, stop() { if (!ac.signal.aborted) { stopped = true; ac.abort(); } } };
    deepEvent({ type: "start", done: deepSeen, total: deepTotal(), candidates: deepHits });
    return "streamed";
  };

    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
