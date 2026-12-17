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

  async function wmnPass(ctx, sites, handles, label) {
    const results=[];let attempted=0;const total=sites.length*handles.length;
    const jobs=[];for(const u of handles)for(const x of sites)jobs.push([u,x]);
    await runPool(jobs,CATALOG_WORKERS,ctx.signal,async([u,x])=>{attempted++;try{const z=await fetch("/wmn-probe",{method:"POST",signal:ctx.signal,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:x.id,username:u})});if(!z.ok)throw Error();const v=await z.json();results.push({...v,category:v.category??x.category??null,evidence:"content_marker",...(handles.length>1||u!==ctx.query?{username:u}:{})});}catch(e){if(!ctx.signal?.aborted)results.push({id:x.id,name:x.name,status:"unavailable",category:x.category??null,...(handles.length>1||u!==ctx.query?{username:u}:{})});}if(attempted%25===0)ctx.log?.(label+": "+attempted+" / "+total+" started");});
    return {results,attempted};
  }

  __lattice_env.wmnLookup = async function wmnLookup(ctx) {
    if(!ctx.options.useWmn||ctx.options.localOnly||!__lattice_env.isLocalPage)return;
    const rec={name:"WhatsMyName content checks",requestedAt:__lattice_env.stamp(),status:"pending",data:null};ctx.sources.push(rec);
    let sites=null,d=null;
    try {const r=await fetch("/wmn-catalog",{signal:ctx.signal});if(!r.ok)throw Error("Catalog unavailable");d=await r.json();sites=d.sites;const {results,attempted}=await wmnPass(ctx,sites,[ctx.query],"WhatsMyName content checks");
      rec.status=ctx.signal?.aborted?"cancelled":results.some(x=>["candidate","not_found","inconclusive"].includes(x.status))?"ok":"unavailable";rec.data={totalDefinitions:d.totalDefinitions,eligible:sites.length,attempted,completed:results.length,results};rec.message="Community page-content markers are unverified candidates; blocks and inconclusive responses are not negatives.";
    }catch(e){rec.status=ctx.signal?.aborted?"cancelled":"unavailable";rec.message="WhatsMyName checks unavailable or cancelled.";}finally{rec.completedAt=__lattice_env.stamp();}
    // Optional variant pass (case, separators, common suffixes). Content
    // markers only, kept in a separate record so variant hits never count as
    // matches for the handle that was entered.
    const variants=(ctx.local?.usernameVariants?.generated||[]).map(x=>x.username).slice(0,VARIANT_LIMIT);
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
    const rec={name:label,requestedAt:__lattice_env.stamp(),status:"pending",data:null};ctx.sources.push(rec);
    try {const r=await fetch("/integrated-catalog?source="+source,{signal:ctx.signal});if(!r.ok)throw Error("Catalog unavailable");const d=await r.json(),sites=d.sites,results=[];let attempted=0;
      const evidenceFor=x=>x.evidence||(x.checkType==="message"?"content_marker":x.checkType==="response_url"?"redirect":"status_only");
      await runPool(sites,CATALOG_WORKERS,ctx.signal,async(x)=>{attempted++;try{const z=await fetch("/integrated-probe",{method:"POST",signal:ctx.signal,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({source,id:x.id,username:ctx.query})});if(!z.ok)throw Error();const v=await z.json();results.push({...v,evidence:evidenceFor(x),...(Array.isArray(x.tags)&&x.tags.length?{tags:x.tags}:{})});}catch(e){if(!ctx.signal?.aborted)results.push({id:x.id,name:x.name,status:"unavailable"});}if(attempted%25===0)ctx.log?.(label+": "+attempted+" / "+sites.length+" started");});
      rec.status=ctx.signal?.aborted?"cancelled":results.some(x=>["candidate","not_found","inconclusive","not_checked"].includes(x.status))?"ok":"unavailable";rec.data={totalDefinitions:d.totalDefinitions,unsupported:d.unsupported,notRunnable:d.notRunnable||[],limited:d.limited,eligible:sites.length,attempted,completed:results.length,results};rec.message="The full bundled catalog was queued. Upstream-disabled or transport-incompatible definitions are listed as not checked; blocked, rate-limited and unavailable checks remain unknown, and candidates are unverified. Status-only candidates are flagged low confidence in the merged view."+(typeof d.limited==="number"&&d.limited>0?(" "+d.limited+" marker-only rules can report not-found but never turn a generic page into a candidate."):"");
    }catch(e){rec.status=ctx.signal?.aborted?"cancelled":"unavailable";rec.message="Catalog checks unavailable or cancelled.";}finally{rec.completedAt=__lattice_env.stamp();}
    } finally {
      // Sherlock is the last catalog pass for the Username module; rebuild the
      // merged per-site view once every catalog has reported.
      if (source === "sherlock" && ctx.module === "username") __lattice_env.finalizeUsernameIntel?.(ctx);
    }
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
