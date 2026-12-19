// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  __lattice_env.deepNodeIcon = function deepNodeIcon(kind) {
    return (__lattice_env.DEEP_SEED_META[kind] && __lattice_env.DEEP_SEED_META[kind][0]) || "·";
  };

  __lattice_env.renderDeep = function renderDeep(root, r) {
    const inv = r.data.local.investigation;
    const byId = Object.fromEntries(inv.findings.map((f) => [f.id, f]));
    const sec = __lattice_env.section("Deep investigation — chained findings");
    sec.classList.add("deep-section");
    const head = __lattice_env.node("div", "deep-hero");
    head.append(
      __lattice_env.node(
        "p",
        "deep-honesty",
        "Chained identifiers are research candidates with their discovery path recorded. Agreement across independent source families may strengthen a lead: sources that share upstream data count once, and unknown sources add nothing. Nothing here proves two identifiers belong to the same person, and conflicting values are shown side by side — never merged.",
      ),
    );
    sec.append(head);
    // Stat tiles.
    const tiles = __lattice_env.node("div", "deep-tiles");
    const SF = window.LatticeSourceFamilies;
    const indepOf = (f) => f.independence || (SF ? SF.score(f.via || []) : null);
    const corroborated = inv.findings.filter((f) => !f.excluded && (indepOf(f)?.count || 0) >= 2).length;
    const tileDefs = [
      [String(inv.findings.length), "identifiers found" + (inv.findings.length > 40 ? " · first 40 drawn" : "")],
      [String((inv.attributes || []).length), "reported attributes"],
      [String(corroborated), "identifiers backed by 2+ independent source families"],
      [inv.budget.used + " / " + inv.budget.cap, "source records / soft threshold (includes skipped records; checked between batches, may exceed)"],
      [String(inv.budget.urlCatalog?.attempted || 0), "URL-status logical site attempts outside threshold (option " + (inv.budget.urlCatalog?.enabled ? "on" : "off") + ") · " + (inv.budget.urlCatalog?.completed || 0) + " responses · " + (inv.budget.urlCatalog?.notAttempted || 0) + " eligible not attempted · " + (inv.budget.urlCatalog?.pageFetchAttempts || 0) + " candidate/control page fetch attempts; retries and other requests not counted"],
      [String(inv.sweep?.adapterRecords || 0), "sweep adapter records outside threshold · " + (inv.sweep?.sitesAttempted || 0) + " site attempts / " + (inv.sweep?.sitesCompleted || 0) + " results returned, " + (inv.sweep?.sitesUnknown || 0) + " unknown, " + (inv.sweep?.sitesNotRun || 0) + " eligible not run, " + (inv.sweep?.sitesUnsupported || 0) + " unsupported · Holehe " + (inv.sweep?.holeheAttempted || 0) + " modules attempted, " + (inv.sweep?.holeheInterpretable || 0) + " interpretable, " + (inv.sweep?.holeheUnknown || 0) + " unknown, " + (inv.sweep?.holeheNotRun || 0) + " not run, " + (inv.sweep?.holeheUnspecified || 0) + " unspecified attempt status; " + (inv.sweep?.unknownAdapters || 0) + " adapters without results (totals incomplete); backend HTTP calls not tallied"],
      ["R" + inv.rounds.executed + " of " + inv.rounds.configured, "rounds run" + (inv.stoppedReason !== "complete" ? " · stopped: " + inv.stoppedReason : "")],
      [String((inv.sweep && inv.sweep.candidates) || 0), "sweep candidates (unverified)"],
    ];
    for (const [num, label] of tileDefs) {
      const t = __lattice_env.node("div", "deep-tile");
      t.append(__lattice_env.node("b", null, num), __lattice_env.node("span", null, label));
      tiles.append(t);
    }
    sec.append(tiles);
    // Graph.
    const shown = inv.findings.slice(0, 40);
    if (shown.length) {
      const graphWrap = __lattice_env.node("div", "deep-graph-wrap");
      const legend = __lattice_env.node("div", "deep-graph-legend");
      for (const g of Object.values(__lattice_env.DEEP_GROUP_META)) {
        const item = __lattice_env.node("span", "deep-legend-item");
        const dot = __lattice_env.node("i");
        dot.style.background = g.color;
        item.append(dot, __lattice_env.node("span", null, g.label));
        legend.append(item);
      }
      for (const c of Object.values(__lattice_env.DEEP_CONF_META)) {
        const item = __lattice_env.node("span", "deep-legend-item " + c.cls);
        item.append(__lattice_env.node("i", null, c.icon), __lattice_env.node("span", null, c.word));
        legend.append(item);
      }
      const graphTitle=__lattice_env.node("div", "deep-graph-titlebar");
      const graphCopy=__lattice_env.node("div");
      graphCopy.append(__lattice_env.node("h3", null, "Explore the discovery graph"),__lattice_env.node("p", null, "Select a node to inspect its discovery path. Connections show how a candidate was discovered, not confirmed identity."));
      graphTitle.append(graphCopy); graphWrap.prepend(graphTitle); graphWrap.append(legend);
      const tools=__lattice_env.node("div", "deep-tools");
      const searchLabel=__lattice_env.node("label", null, "Find identifier"), search=document.createElement("input");
      search.type="search"; search.placeholder="Search shown nodes"; search.maxLength=200; searchLabel.append(search);
      const filterLabel=__lattice_env.node("label", null, "Identifier group"), filter=document.createElement("select");
      for(const [value,text] of [["all","All groups"],["contact","Contact identifiers"],["handle","Handles / usernames"],["infra","Infrastructure"]]) {const o=document.createElement("option");o.value=value;o.textContent=text;filter.append(o);} filterLabel.append(filter);
      const providerLabel=__lattice_env.node("label", null, "Provider/source"), providerFilter=document.createElement("select");
      const providers=[["all","All providers"],...new Set((inv.provenanceLedger||[]).map(x=>x.providerId).filter(Boolean).map(x=>[x,x]))];
      for(const [value,text] of providers){const o=document.createElement("option");o.value=value;o.textContent=text;providerFilter.append(o);} providerLabel.append(providerFilter);
      const statusLabel=__lattice_env.node("label", null, "Evidence status"), statusFilter=document.createElement("select");
      for(const [value,text] of [["all","All statuses"],["ok","Observed"],["empty","Empty"],["unavailable","Unavailable"],["blocked","Blocked"],["rate_limited","Rate limited"],["unknown","Unknown"]]){const o=document.createElement("option");o.value=value;o.textContent=text;statusFilter.append(o);} statusLabel.append(statusFilter);
      const roundLabel=__lattice_env.node("label", null, "Round"), roundFilter=document.createElement("select");
      for(const value of ["all",...new Set(shown.map(f=>String(f.round)))]){const o=document.createElement("option");o.value=value;o.textContent=value==="all"?"All rounds":"Round "+value;roundFilter.append(o);} roundLabel.append(roundFilter);
      const zoomOut=__lattice_env.node("button","secondary", "−"), zoomIn=__lattice_env.node("button","secondary", "+"), zoomReset=__lattice_env.node("button","secondary", "Reset view"), zoomValue=__lattice_env.node("span","deep-zoom-value", "100%");
      for(const b of [zoomOut,zoomIn,zoomReset]) b.type="button";
      zoomOut.setAttribute("aria-label","Zoom out graph");zoomIn.setAttribute("aria-label","Zoom in graph");
      const zoomGroup=__lattice_env.node("div","deep-zoom-group");zoomGroup.append(zoomOut,zoomValue,zoomIn,zoomReset);tools.append(searchLabel,filterLabel,providerLabel,statusLabel,roundLabel,zoomGroup);graphWrap.append(tools);
      const graphMeta=__lattice_env.node("p","deep-graph-meta");graphMeta.setAttribute("aria-live","polite");graphWrap.append(graphMeta);
      const COLW = 240, ROWH = 74, W = Math.min(4, Math.max(...shown.map((f) => f.round))) * COLW + 60;
      const colCounts = {};
      const pos = {};
      for (const f of shown) {
        const col = Math.min(f.round, 4) - 1;
        const row = colCounts[col] = (colCounts[col] || 0);
        colCounts[col]++;
        pos[f.id] = { x: 24 + col * COLW, y: 18 + row * ROWH, col, row };
      }
      const H = 18 + Math.max(...Object.values(colCounts)) * ROWH + 10;
      const stage = __lattice_env.node("div", "deep-graph");
      stage.style.height = Math.min(H + 2, 510) + "px";
      stage.tabIndex=0;stage.setAttribute("role","region");stage.setAttribute("aria-label","Discovery graph; use zoom controls, scroll or drag empty space to navigate");
      const frame=__lattice_env.node("div","deep-graph-frame"), scene=__lattice_env.node("div","deep-graph-scene");
      scene.style.width=W+"px";scene.style.height=H+"px";frame.style.width=W+"px";frame.style.height=H+"px";frame.append(scene);stage.append(frame);
      const svgNS = "http://www.w3.org/2000/svg";
      const svgEl = document.createElementNS(svgNS, "svg");
      svgEl.setAttribute("class", "deep-edges");
      svgEl.setAttribute("viewBox", "0 0 " + W + " " + H);
      // Pin the SVG to 1:1 CSS pixels (viewBox == element size). A stretched
      // svg (width:100%) would scale/center its content and detach the edge
      // paths from the absolutely-positioned node cards.
      svgEl.setAttribute("width", W);
      svgEl.setAttribute("height", H);
      let edgeIndex = 0, drawnEdges = 0;
      for (const e of (inv.edges || []).slice(0, 120)) {
        const from = pos[e.from], to = pos[e.to];
        if (!from || !to) continue;
        const target = byId[e.to];
        const group = target ? __lattice_env.DEEP_GROUPS[target.kind] : "infra";
        const path = document.createElementNS(svgNS, "path");
        const x1 = from.x + 196, y1 = from.y + 25, x2 = to.x, y2 = to.y + 25;
        const mid = (x1 + x2) / 2;
        path.setAttribute("d", "M" + x1 + " " + y1 + " C" + mid + " " + y1 + " " + mid + " " + y2 + " " + x2 + " " + y2);
        path.setAttribute("class", "ig-edge g-" + group);
        path.dataset.from=e.from;path.dataset.to=e.to;
        path.tabIndex = 0;
        path.setAttribute("role", "button");
        const eIndep = e.independence || (SF ? SF.score([{ name: e.via || e.module, providerId: e.providerId, status: e.requestStatus }]) : null);
        if (eIndep) path.dataset.independent = String(eIndep.count);
        path.setAttribute("aria-label", "Evidence edge: " + String(e.type || "discovered-by") + " via " + String(e.via || "unknown source") + (eIndep ? ", " + eIndep.label : ""));
        path.style.setProperty("--i", String(edgeIndex++));
        const title = document.createElementNS(svgNS, "title");
        title.textContent = (byId[e.from]?.value || e.from) + " → " + (target?.value || e.to) + " · " + e.via + (eIndep ? " · " + SF.summary(eIndep) : "");
        path.appendChild(title);
        const selectEdge = () => {
          svgEl.querySelectorAll(".ig-edge").forEach((edge) => edge.classList.toggle("is-related", edge === path));
          detailBox.replaceChildren(
            __lattice_env.node("h4", null, "Selected evidence edge"),
            __lattice_env.node("p", null, String(e.type || "discovered-by") + " · " + String(e.via || "unknown source")),
            __lattice_env.node("p", null, "Provider: " + String(e.providerId || "not mapped") + " · status: " + String(e.requestStatus || "unknown") + " · round: " + String(e.round || "unknown")),
            __lattice_env.node("p", null, "Source record: " + String(e.sourceRecordId || "unknown") + " · exact match: " + (e.exactMatch === true ? "yes" : "no")),
            __lattice_env.node("p", "deep-detail-note", String(e.evidenceSummary || "Redacted provenance summary only.")),
          );
          if (eIndep && SF) { const row = __lattice_env.node("div", "deep-indep-row"); row.append(__lattice_env.node("span", "deep-indep-k", "Evidence strength"), SF.element(eIndep)); const w = __lattice_env.whyEl(__lattice_env.SX()?.fromIndependence(eIndep, { title: "Evidence edge strength" })); if (w) row.append(w); detailBox.append(row); }
        };
        path.addEventListener("click", selectEdge);
        path.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectEdge(); } });
        svgEl.appendChild(path);drawnEdges++;
      }
      scene.append(svgEl);
      for (const f of shown) {
        const p = pos[f.id];
        const conf = __lattice_env.DEEP_CONF_META[f.confidence] || __lattice_env.DEEP_CONF_META.candidate;
        const group = __lattice_env.DEEP_GROUPS[f.kind] || "infra";
        const n = __lattice_env.node("button", "ig-node g-" + group + " " + conf.cls + (f.excluded ? " off" : ""));
        n.type = "button";
        n.dataset.nodeId = f.id;
        n.style.left = p.x + "px";
        n.style.top = p.y + "px";
        n.style.setProperty("--i", String(edgeIndex++));
        const val = f.value.length > 26 ? f.value.slice(0, 25) + "…" : f.value;
        n.append(
          __lattice_env.node("i", "ig-ico", __lattice_env.deepNodeIcon(f.kind)),
          __lattice_env.node("b", null, val),
          __lattice_env.node("small", null, (__lattice_env.DEEP_SEED_META[f.kind] && __lattice_env.DEEP_SEED_META[f.kind][1]) || f.kind),
          __lattice_env.node("span", "ig-conf", conf.icon + " " + conf.word),
        );
        if (f.round > 1) n.append(__lattice_env.node("span", "ig-round", "round " + f.round));
        const nIndep = indepOf(f);
        if (nIndep) n.dataset.independent = String(nIndep.count);
        n.setAttribute("aria-label", (__lattice_env.DEEP_SEED_META[f.kind]?.[1] || f.kind) + " " + f.value + ", " + conf.word + ", round " + f.round + (nIndep ? ", " + nIndep.label : ""));
        n.setAttribute("aria-pressed","false");
        n.onclick = () => {
          if(n.classList.contains("sel")){clearGraphSelection();return;}
          stage.querySelectorAll(".ig-node").forEach((x) => {x.classList.remove("sel");x.setAttribute("aria-pressed","false");});
          n.classList.add("sel");n.setAttribute("aria-pressed","true");
          svgEl.querySelectorAll(".ig-edge").forEach(edge=>{const related=edge.dataset.from===f.id||edge.dataset.to===f.id;edge.classList.toggle("is-related",related);edge.classList.toggle("is-dim",!related);});
          __lattice_env.renderDeepNodeDetail(detailBox, f, inv, byId, r);
        };
        scene.append(n);
      }
      graphWrap.append(stage);
      const detailBox = __lattice_env.node("div", "deep-node-detail");
      detailBox.append(__lattice_env.node("p", "deep-detail-empty", "Select a node to see its full value, discovery path, confidence and related attributes."));
      function clearGraphSelection(){stage.querySelectorAll(".ig-node").forEach(x=>{x.classList.remove("sel");x.setAttribute("aria-pressed","false");});svgEl.querySelectorAll(".ig-edge").forEach(x=>x.classList.remove("is-related","is-dim"));detailBox.replaceChildren(__lattice_env.node("p","deep-detail-empty","Select a node to see its full value, discovery path, confidence and related attributes."));}
      graphWrap.append(detailBox);
      const refreshFilter=()=>{const q=search.value.trim().toLocaleLowerCase(), group=filter.value, provider=providerFilter.value, status=statusFilter.value, roundValue=roundFilter.value;let matched=0, hiddenEdges=0;for(const f of shown){const n=Array.from(scene.querySelectorAll(".ig-node")).find(x=>x.dataset.nodeId===f.id);const evidence=(inv.provenanceLedger||[]).filter(x=>f.via?.some(v=>v.sourceRecordId===x.sourceRecordId||v.source===x.source));const yes=(!q||String(f.value).toLocaleLowerCase().includes(q)||String(f.kind).toLocaleLowerCase().includes(q)||String(f.nodeType||"").toLocaleLowerCase().includes(q))&&(group==="all"||(__lattice_env.DEEP_GROUPS[f.kind]||"infra")===group)&&(provider==="all"||evidence.some(x=>x.providerId===provider||f.via?.some(v=>v.providerId===provider)))&&(status==="all"||f.confidence===status||evidence.some(x=>x.status===status))&&(roundValue==="all"||String(f.round)===roundValue);if(yes)matched++;n?.classList.toggle("is-dim",!yes);}for(const e of inv.edges||[]){const a=shown.find(f=>f.id===e.from),b=shown.find(f=>f.id===e.to);if(a&&b&&(!provider||provider==="all"||e.providerId===provider) && (!roundValue||roundValue==="all"||String(e.round)===roundValue)){}else hiddenEdges++;}graphMeta.textContent=matched+" of "+shown.length+" displayed nodes match; "+hiddenEdges+" edges hidden by filters. "+inv.findings.length+" total identifiers; "+drawnEdges+" of "+(inv.edges||[]).length+" discovery links drawn (maximum 120).";};
      search.addEventListener("input",refreshFilter);for(const el of [filter,providerFilter,statusFilter,roundFilter])el.addEventListener("change",refreshFilter);refreshFilter();
      let zoom=1;const setZoom=z=>{zoom=Math.max(.6,Math.min(1.6,Math.round(z*10)/10));scene.style.transform="scale("+zoom+")";frame.style.width=(W*zoom)+"px";frame.style.height=(H*zoom)+"px";zoomValue.textContent=Math.round(zoom*100)+"%";};
      zoomOut.onclick=()=>setZoom(zoom-.1);zoomIn.onclick=()=>setZoom(zoom+.1);zoomReset.onclick=()=>{setZoom(1);stage.scrollTo({left:0,top:0});search.value="";filter.value="all";clearGraphSelection();refreshFilter();};
      let pan=null;stage.addEventListener("pointerdown",e=>{if(e.button!==0||e.target.closest("button, input, select"))return;pan={id:e.pointerId,x:e.clientX,y:e.clientY,left:stage.scrollLeft,top:stage.scrollTop};stage.setPointerCapture(e.pointerId);stage.classList.add("is-panning");});stage.addEventListener("pointermove",e=>{if(!pan||pan.id!==e.pointerId)return;stage.scrollLeft=pan.left-(e.clientX-pan.x);stage.scrollTop=pan.top-(e.clientY-pan.y);});const endPan=()=>{pan=null;stage.classList.remove("is-panning");};stage.addEventListener("pointerup",endPan);stage.addEventListener("pointercancel",endPan);stage.addEventListener("lostpointercapture",endPan);
      graphWrap.append(__lattice_env.node("p","deep-graph-tools-note","Drag empty space or scroll to navigate. Use Tab and Enter to select a node. Filters dim nodes and edges; they do not remove evidence. Select a node for its provenance and source-record details."));
      if (inv.findings.length > shown.length) {
        graphWrap.append(__lattice_env.node("p", "deep-graph-more", "Graph capped at 40 nodes; " + (inv.findings.length - shown.length) + " more identifiers are not drawn; review the full result or export."));
      }
      sec.append(graphWrap);
    }
    // Profile: every reported attribute, grouped by label, conflicts kept.
    if ((inv.attributes || []).length) {
      const groups = new Map(), refOf = new Map();
      inv.attributes.forEach((a, i) => {
        if (!groups.has(a.label)) groups.set(a.label, []);
        groups.get(a.label).push(a);
        refOf.set(a, "attr:" + i);
      });
      // Contradiction flags (shared/contradictions.js) for each group.
      let crun = null; try { crun = window.LatticeContradictions ? window.LatticeContradictions.forRun(r) : null; } catch (_) { crun = null; }
      const prof = __lattice_env.node("div", "deep-profile");
      prof.append(__lattice_env.node("h3", null, "Everything reported about these identifiers"));
      prof.append(__lattice_env.node("p", "deep-profile-note", "Provider-reported values with their source. Disagreements are kept side by side. Agreement across independent source families may provide corroboration, not proof; sources that share upstream data count once."));
      for (const [label, items] of groups) {
        const byVal = new Map();
        for (const a of items) {
          const k = a.value.toLowerCase();
          if (!byVal.has(k)) byVal.set(k, []);
          byVal.get(k).push(a);
        }
        const g = __lattice_env.node("div", "deep-attr-group");
        g.append(__lattice_env.node("h4", null, label));
        const refs = new Set(items.map((a) => refOf.get(a)));
        const gc = crun ? crun.items.filter((c) => c.refs.some((x) => refs.has(x))) : [];
        if (gc.length) { const cb = window.LatticeContradictions.element(gc); if (cb) { g.append(cb); g.dataset.conflict = "true"; } }
        for (const [, parts] of byVal) {
          const row = __lattice_env.node("div", "deep-attr-row");
          const srcSet = new Set(parts.map((p) => p.source));
          const valEl = __lattice_env.node("b", null, parts[0].value);
          row.append(valEl);
          if (srcSet.size >= 2 && SF) {
            const sc = SF.score(parts.map((p) => ({ name: p.source, providerId: p.providerId, status: p.requestStatus })));
            const el = SF.element(sc);
            if (sc.count < 2) el.querySelector(".lt-indep-chip").textContent = srcSet.size + " named sources · " + (sc.count === 1 ? "1 source family" : "no independent family");
            row.append(el);
            const w = __lattice_env.whyEl(__lattice_env.SX()?.fromIndependence(sc, { title: "Attribute strength: " + String(parts[0].value).slice(0, 60) }));
            if (w) row.append(w);
          }
          const srcs = __lattice_env.node("small", null, parts.map((p) => p.source + " (r" + p.round + (p.seedValue && p.seedValue.toLowerCase() !== parts[0].value.toLowerCase() ? " · " + (p.seedValue.length > 18 ? p.seedValue.slice(0, 17) + "…" : p.seedValue) : "") + ")").join(" · "));
          row.append(srcs);
          g.append(row);
        }
        prof.append(g);
      }
      sec.append(prof);
    }
    // Run log console.
    if ((inv.log || []).length) {
      const [con, conBody] = __lattice_env.details("Run log · every step, in order");
      con.classList.add("evidence-box");
      const pre = __lattice_env.node("pre", "deep-console");
      for (const l of inv.log.slice(-200)) pre.append(l.at ? "[" + l.at.slice(11, 19) + "] " : "", l.message + "\n");
      conBody.append(pre);
      sec.append(con);
    }
    // Maltego-style typed entity graph over the same findings and edges.
    if (window.LatticeGraph) {
      const gsec = __lattice_env.node("div", "deep-entity-graph");
      gsec.id = "deep-entity-graph";
      window.LatticeGraph.mount(gsec, window.LatticeGraph.fromRun(r), {
        title: "Entity graph",
        note: "Every finding as a typed entity, every pivot as a labelled link (provider, observed or candidate). Breach entities show exposure metadata only. Select an entity for its properties, links and transforms.",
        height: 560, idPrefix: "dg",
        onTransform: (m, v) => window.LatticeUI?.pivotTo ? window.LatticeUI.pivotTo(m, v) : null,
      });
      sec.insertBefore(gsec, sec.children[2] || null);
    }
    root.append(sec);
  };

  __lattice_env.renderDeepNodeDetail = function renderDeepNodeDetail(box, f, inv, byId, r) {
    box.replaceChildren();
    const group = __lattice_env.DEEP_GROUPS[f.kind] || "infra";
    const head = __lattice_env.node("div", "deep-detail-head g-" + group);
    head.append(
      __lattice_env.node("i", "ig-ico", __lattice_env.deepNodeIcon(f.kind)),
      __lattice_env.node("b", null, f.value),
      __lattice_env.node("span", "ig-conf " + (__lattice_env.DEEP_CONF_META[f.confidence] || __lattice_env.DEEP_CONF_META.candidate).cls,
        (__lattice_env.DEEP_CONF_META[f.confidence] || __lattice_env.DEEP_CONF_META.candidate).icon + " " + (__lattice_env.DEEP_CONF_META[f.confidence] || __lattice_env.DEEP_CONF_META.candidate).word),
    );
    box.append(head);
    const fw = __lattice_env.whyEl(__lattice_env.SX()?.fromDeepFinding(f));
    if (fw) { const row = __lattice_env.node("div", "deep-indep-row deep-status-row"); row.append(__lattice_env.node("span", "deep-indep-k", "Finding status"), fw); box.append(row); }
    const body = __lattice_env.node("div", "deep-detail-body");
    const SF = window.LatticeSourceFamilies, RU = window.LatticeUsernameRarity;
    // Handle rarity: how much a match on this handle means on its own.
    const rar = f.kind === "handle" && RU ? (f.rarity && RU.LABELS[f.rarity.id] ? f.rarity : RU.score(f.value)) : null;
    // Saved runs carry the weighted score; older ones are weighed here.
    const indep = f.independence || (SF ? (rar ? RU.weigh(SF.score(f.via || []), rar) : SF.score(f.via || [])) : null);
    if (indep && SF) {
      const row = __lattice_env.node("div", "deep-indep-row");
      row.append(__lattice_env.node("span", "deep-indep-k", "Independent sources"), SF.element(indep));
      const w = __lattice_env.whyEl(__lattice_env.SX()?.fromIndependence(indep, { title: "Evidence strength: " + String(f.value).slice(0, 60) }));
      if (w) row.append(w);
      body.append(row);
    }
    if (rar) {
      const row = __lattice_env.node("div", "deep-indep-row deep-rarity-row");
      const chip = RU.element(rar);
      row.append(__lattice_env.node("span", "deep-indep-k", "Handle rarity"));
      if (chip) row.append(chip);
      const w = __lattice_env.whyEl(__lattice_env.SX()?.fromRarity(rar));
      if (w) row.append(w);
      body.append(row);
    }
    body.append(__lattice_env.node("h5", null, "Discovery path"));
    const path = __lattice_env.node("ul", "deep-via");
    if (!f.via.length) path.append(__lattice_env.node("li", null, "No source has reported this identifier yet."));
    for (const v of f.via.slice(0, 12))
      path.append(__lattice_env.node("li", null, (v.module ? "[" + v.module + "] " : "") + (v.source || "input") + (v.status ? " — " + v.status : "")));
    body.append(path);
    const related = (inv.attributes || []).filter((a) => a.seedId === f.id);
    if (related.length) {
      body.append(__lattice_env.node("h5", null, "Reported while checking this identifier"));
      // Conflict badge on the finding when one of its reported values disagrees with another linked value.
      try {
        const CX = window.LatticeContradictions, refs = new Set(related.map((a) => "attr:" + inv.attributes.indexOf(a)));
        const fc = CX && r ? CX.forRun(r).items.filter((c) => c.refs.some((x) => refs.has(x))) : [];
        const cb = fc.length ? CX.element(fc) : null;
        if (cb) body.append(cb);
      } catch (_) {}
      const t = __lattice_env.node("div", "deep-detail-attrs");
      for (const a of related.slice(0, 14))
        t.append(__lattice_env.node("div", "deep-attr-row", a.label + ": "), __lattice_env.node("div", "deep-attr-row deep-attr-val", a.value + " — " + a.source));
      body.append(t);
    }
    // Pivot: continue investigating this value in its dedicated module.
    const targetModule = ({ email: "email", handle: "username", phone: "phone", domain: "ip", ip: "ip", crypto: "crypto" })[f.kind];
    if (targetModule) {
      const pivot = __lattice_env.node("button", "secondary deep-pivot");
      pivot.type = "button";
      pivot.textContent = "Open in " + (__lattice_env.mods.find((m) => m.id === targetModule)?.label || targetModule) + " module ↗";
      pivot.onclick = () => {
        __lattice_env.select(targetModule);
        const input = __lattice_env.$("target-input");
        if (input) { input.value = f.value; input.focus(); }
        document.querySelector("#scan-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
      };
      body.append(pivot);
    }
    box.append(body);
  };
    return function initializeSection() {

  // ── Deep investigation result view ───────────────────────────────────
  // Node colors encode identifier groups (contact / handle / infrastructure)
  // with the type icon + label always present, so color never carries
  // meaning alone; confidence uses the reserved status colors with an icon
  // and word. Layout: one column per round, seeds left, discoveries right.
  __lattice_env.DEEP_GROUPS = {
    email: "contact", phone: "contact", name: "contact", address: "contact",
    handle: "handle",
    domain: "infra", ip: "infra", crypto: "infra",
  };

  __lattice_env.DEEP_GROUP_META = {
    contact: { label: "Contact identifiers", color: "var(--deep-contact)" },
    handle: { label: "Handles / usernames", color: "var(--deep-handle)" },
    infra: { label: "Infrastructure", color: "var(--deep-infra)" },
  };

  // Why? breakdowns (shared/score-explain.js).
  __lattice_env.SX = function SX() { return window.LatticeScoreExplain || null; };
  __lattice_env.whyEl = function whyEl(ex) { const SX = window.LatticeScoreExplain; return SX && ex ? SX.element(ex) : null; };
  __lattice_env.DEEP_CONF_META = {
    seed: { cls: "c-seed", icon: "◇", word: "starting point" },
    reported: { cls: "c-reported", icon: "✓", word: "provider-reported" },
    candidate: { cls: "c-candidate", icon: "~", word: "candidate — verify" },
  };
    };
  });
})(window.__LatticeFrontend);
