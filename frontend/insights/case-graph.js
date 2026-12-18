// Lattice insights section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  // Entity types a case node may carry. Untyped legacy nodes remain valid.
  __lattice_env.CASE_ENTITY_TYPES = ['phrase','person','alias','email','phone','location','organization','domain','url','ip','mac','wallet','iban','hash','uuid','image','document','breach'];

  __lattice_env.validCaseExtras = function validCaseExtras(c) {
    const graph = c.graph;
    if (graph !== undefined && (!graph || typeof graph !== 'object' || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges) ||
      graph.nodes.length > 40 || graph.edges.length > 150 ||
      graph.nodes.some(n => !n || typeof n.id !== 'string' || typeof n.label !== 'string' || n.label.length > 120 || (n.type !== undefined && !__lattice_env.CASE_ENTITY_TYPES.includes(n.type))) ||
      new Set(graph.nodes.map(n => n.id)).size !== graph.nodes.length ||
      graph.edges.some(e => !e || typeof e.id !== 'string' || typeof e.from !== 'string' || typeof e.to !== 'string' || !['observed','inferred','asserted'].includes(e.kind) || typeof e.label !== 'string' || typeof e.note !== 'string' || typeof e.runId !== 'string') ||
      new Set(graph.edges.map(e => e.id)).size !== graph.edges.length ||
      graph.edges.some(e => !graph.nodes.some(n=>n.id===e.from) || !graph.nodes.some(n=>n.id===e.to)))) return false;
    if (c.hypotheses !== undefined && (!Array.isArray(c.hypotheses) || c.hypotheses.length > 100 ||
      c.hypotheses.some(h => !h || typeof h.id !== 'string' || typeof h.statement !== 'string' || h.statement.length > 1000 || !Array.isArray(h.evidence) || h.evidence.length > 100 ||
        h.evidence.some(e => !e || typeof e.id !== 'string' || !['for','against'].includes(e.side) || typeof e.text !== 'string' || e.text.length > 1000 || typeof e.runId !== 'string') ||
        new Set(h.evidence.map(e => e.id)).size !== h.evidence.length) || new Set(c.hypotheses.map(h=>h.id)).size !== c.hypotheses.length)) return false;
    return true;
  };

  __lattice_env.caseExtraGraph = function caseExtraGraph(c) { return c.graph || { nodes: [], edges: [] }; };

  __lattice_env.caseRunOptions = function caseRunOptions(c, saved) {
    return '<option value="">No saved run linked</option>' + c.runIds.map(id => {
      const r=saved.find(x=>x.id===id);
      return '<option value="'+__lattice_env.esc(id)+'">'+__lattice_env.esc(r ? (r.query || r.module || 'Saved run') : 'Run unavailable in current History')+'</option>';
    }).join('');
  };

  __lattice_env.caseRunReference = function caseRunReference(c, id, saved) {
    if (!id) return 'No run linked';
    if (!c.runIds.includes(id)) return 'Run reference removed from case';
    const r=saved.find(x=>x.id===id);
    return r ? 'Run: '+String(r.query || r.module || 'Saved run') : 'Run unavailable in current History';
  };

  __lattice_env.caseGraphSvg = function caseGraphSvg(graph) {
    if (!graph.nodes.length) return '<p class="case-note">No entities yet. Add entities and connect them below.</p>';
    const coords=new Map(); graph.nodes.forEach((n,i)=>coords.set(n.id,{x:95+(i%4)*190,y:55+Math.floor(i/4)*95}));
    const height=Math.max(130,Math.ceil(graph.nodes.length/4)*95+30);
    const lines=graph.edges.map((e,i)=>{
      const a=coords.get(e.from),b=coords.get(e.to);if(!a||!b)return '';
      const peers=graph.edges.filter(x=>(x.from===e.from&&x.to===e.to)||(x.from===e.to&&x.to===e.from));
      const offset=(peers.findIndex(x=>x.id===e.id)-(peers.length-1)/2)*28;
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1;
      const trim=Math.min(dx ? 78/Math.abs(dx) : Infinity,dy ? 20/Math.abs(dy) : Infinity,.45);
      const x1=a.x+dx*trim,y1=a.y+dy*trim,x2=b.x-dx*trim,y2=b.y-dy*trim;
      const cx=(a.x+b.x)/2-dy/len*offset,cy=(a.y+b.y)/2+dx/len*offset;
      const stroke={observed:'var(--positive, #248a3d)',inferred:'#a76b1f',asserted:'#74549a'}[e.kind];
      const dash=e.kind==='inferred'?' stroke-dasharray="8 5"':e.kind==='asserted'?' stroke-dasharray="2 4"':'';
      return '<path class="case-graph-edge" data-case-edge-from="'+__lattice_env.esc(e.from)+'" data-case-edge-to="'+__lattice_env.esc(e.to)+'" d="M '+x1+' '+y1+' Q '+cx+' '+cy+' '+x2+' '+y2+'" fill="none" style="stroke:'+stroke+'" stroke-width="3"'+dash+' marker-end="url(#case-arrow)"><title>'+__lattice_env.esc(e.kind+': '+e.label)+'</title></path>';
    }).join('');
    const nodes=graph.nodes.map(n=>{const p=coords.get(n.id),label=n.label.length>19?n.label.slice(0,18)+'…':n.label;return '<g class="case-graph-node" tabindex="0" role="button" aria-pressed="false" aria-label="'+__lattice_env.esc('Select entity '+n.label)+'" data-case-graph-node="'+__lattice_env.esc(n.id)+'"><rect x="'+(p.x-78)+'" y="'+(p.y-20)+'" width="156" height="40" rx="8" fill="#f0f0f3" stroke="#bfbfc2"/><text x="'+p.x+'" y="'+(p.y+5)+'" text-anchor="middle" fill="#1d1d1f" font-size="14">'+__lattice_env.esc(label)+'</text></g>';}).join('');
    return '<div class="case-graph-scroll"><svg viewBox="0 0 760 '+height+'" role="group" aria-label="Entity graph. Select a node to inspect its manually classified connections; a text list follows."><defs><marker id="case-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#6e6e73"/></marker></defs>'+lines+nodes+'</svg></div><p class="case-graph-selection" data-case-graph-selection role="status">Select an entity to inspect its connections. Classification is user supplied.</p>';
  };

  __lattice_env.caseTypeLabel = function caseTypeLabel(t) {
    const meta = window.LatticeGraph && t ? window.LatticeGraph.typeMeta(t) : null;
    return meta && t ? meta.label : 'Entity';
  };

  __lattice_env.caseTypeOptions = function caseTypeOptions() {
    return __lattice_env.CASE_ENTITY_TYPES.map(t => '<option value="'+t+'"'+(t==='phrase'?' selected':'')+'>'+__lattice_env.esc(t==='phrase'?'Entity / free text':__lattice_env.caseTypeLabel(t))+'</option>').join('');
  };

  // Explicit import: list identifiers mentioned by a run already in this case
  // and let the analyst pick which become entities. No links are created.
  __lattice_env.caseImportCandidatesFor = function caseImportCandidatesFor(run) {
    const extract = window.LatticeEngine && window.LatticeEngine.extractEntities;
    if (!run || !extract) return [];
    let blob = '';
    try { blob = String(run.query || '').replace(/…$/, '') + ' ' + JSON.stringify(run.findings || {}); } catch (_) { blob = String(run.query || ''); }
    const ents = extract(blob.slice(0, 60000)) || {}, out = [], seen = new Set();
    for (const kind of ['emails','handles','phones','domains','ipv4','ipv6','urls','bitcoin','ethereum','litecoin','dogecoin','coordinates']) {
      for (const v of (ents[kind] || [])) {
        const type = window.LatticeGraph ? window.LatticeGraph.typeFor(kind) : 'phrase', value = String(v).slice(0, 120), key = type + ':' + value.toLowerCase();
        if (seen.has(key) || /(^|\.)(xposedornot\.com|haveibeenpwned\.com|gravatar\.com|cloudflare-dns\.com|rdap\.org)$/i.test(value)) continue;
        seen.add(key); out.push({ type, value });
        if (out.length >= 40) return out;
      }
    }
    return out;
  };

  __lattice_env.caseImportView = function caseImportView(c, saved, disabled) {
    if (!c.runIds.length) return '';
    const st = __lattice_env.caseImportState && __lattice_env.caseImportState.caseId === c.id ? __lattice_env.caseImportState : null;
    const existing = new Set(__lattice_env.caseExtraGraph(c).nodes.map(n => (n.type || 'phrase') + ':' + n.label.toLowerCase()));
    let list = '';
    if (st) {
      const rows = st.items.map((it, i) => {
        const dup = existing.has(it.type + ':' + it.value.toLowerCase());
        return '<li><label><input type="checkbox" name="pick" value="'+i+'"'+(dup?' disabled':'')+disabled+'> <span class="case-entity-type">'+__lattice_env.esc(__lattice_env.caseTypeLabel(it.type))+'</span> '+__lattice_env.esc(it.value)+(dup?' <small>already in graph</small>':'')+'</label></li>';
      }).join('');
      list = st.items.length ? '<form class="case-extra-form case-import-pick" data-case-import-add><ul class="case-import-list">'+rows+'</ul><button type="submit" class="secondary"'+disabled+'>Add selected entities</button> <button type="button" class="secondary" data-case-import-cancel>Cancel</button></form>' : '<p class="case-note">No identifiers were found in the saved summary of that run.</p>';
    }
    return '<details class="case-import"'+(st?' open':'')+'><summary>Add entities from a run in this case</summary><p class="case-note">Lists identifiers mentioned in the saved summary of a run you added to this case. Only the ones you tick are added, as entities without connections.</p><form class="case-extra-form" data-case-import-list><label>Saved run <select name="runId"'+disabled+'>'+__lattice_env.caseRunOptions(c,saved).replace('<option value="">No saved run linked</option>','')+'</select></label><button type="submit" class="secondary"'+disabled+'>List identifiers</button></form>'+list+'</details>';
  };

  __lattice_env.mountCaseEntityGraph = function mountCaseEntityGraph() {
    const box = __lattice_env.$('[data-case-entity-graph]');
    if (!box || !window.LatticeGraph) return;
    const c = __lattice_env.readCases()?.find(x => x.id === __lattice_env.selectedCaseId);
    if (!c) return;
    box.replaceChildren();
    window.LatticeGraph.mount(box, window.LatticeGraph.fromCase(c), {
      height: 440, idPrefix: 'cg', emptyText: 'No entities yet. Add entities and connect them below.',
      onTransform: (m, v) => { window.LatticeInsights?.setView?.('workbench'); setTimeout(() => window.LatticeUI?.pivotTo?.(m, v), 60); },
    });
  };

  __lattice_env.caseExtrasView = function caseExtrasView(c, saved, disabled) {
    const g=__lattice_env.caseExtraGraph(c), hypotheses=c.hypotheses || [];
    const nodeChoices=g.nodes.map(n=>'<option value="'+__lattice_env.esc(n.id)+'">'+__lattice_env.esc(n.label)+'</option>').join('');
    const entityRows=g.nodes.map(n=>'<li><span class="case-entity-type">'+__lattice_env.esc(__lattice_env.caseTypeLabel(n.type))+'</span> <span>'+__lattice_env.esc(n.label)+'</span> <button type="button" class="secondary" data-case-node-delete="'+__lattice_env.esc(n.id)+'"'+disabled+'>Delete entity</button></li>').join('') || '<li>No entities yet.</li>';
    const edges=g.edges.map(e=>{const a=g.nodes.find(n=>n.id===e.from),b=g.nodes.find(n=>n.id===e.to);const kind={observed:'Observed',inferred:'Inferred',asserted:'Manually asserted'}[e.kind];return '<li><strong>'+__lattice_env.esc(a?.label || 'Unknown')+' → '+__lattice_env.esc(b?.label || 'Unknown')+'</strong><br>'+__lattice_env.esc(kind)+': '+__lattice_env.esc(e.label)+'<br><small>'+__lattice_env.esc(e.note || 'No note')+' · '+__lattice_env.esc(__lattice_env.caseRunReference(c,e.runId,saved))+'</small> <button type="button" class="secondary" data-case-edge-delete="'+__lattice_env.esc(e.id)+'"'+disabled+'>Delete connection</button></li>';}).join('') || '<li>No connections yet.</li>';
    const cards=hypotheses.map(h=>{
      const evidenceSide=(side)=>h.evidence.filter(e=>e.side===side).map(e=>'<li>'+__lattice_env.esc(e.text)+'<br><small>'+__lattice_env.esc(__lattice_env.caseRunReference(c,e.runId,saved))+'</small> <button type="button" class="secondary" data-case-evidence-delete="'+__lattice_env.esc(e.id)+'" data-hypothesis-id="'+__lattice_env.esc(h.id)+'"'+disabled+'>Remove evidence</button></li>').join('') || '<li>None added.</li>';
      return '<article class="case-hypothesis"><h4>'+__lattice_env.esc(h.statement)+'</h4><button type="button" class="secondary" data-case-hypothesis-edit="'+__lattice_env.esc(h.id)+'"'+disabled+'>Edit hypothesis</button> <button type="button" class="secondary" data-case-hypothesis-delete="'+__lattice_env.esc(h.id)+'"'+disabled+'>Delete hypothesis</button><div class="case-sides"><div><strong>Evidence for</strong><ul>'+evidenceSide('for')+'</ul></div><div><strong>Evidence against</strong><ul>'+evidenceSide('against')+'</ul></div></div><form class="case-extra-form" data-case-evidence-add="'+__lattice_env.esc(h.id)+'"><label>Direction <select name="side"'+disabled+'><option value="for">For</option><option value="against">Against</option></select></label><label>Evidence or reasoning <textarea name="evidence" required maxlength="1000"'+disabled+'></textarea></label><label>Optional saved run <select name="runId"'+disabled+'>'+__lattice_env.caseRunOptions(c,saved)+'</select></label><button type="submit" class="secondary"'+disabled+'>Add evidence</button></form></article>';
    }).join('') || '<p class="case-note">No hypotheses yet.</p>';
    return '<div class="case-extra-notice" role="status" aria-live="polite">'+__lattice_env.esc(__lattice_env.caseExtrasNotice)+'</div>'+
      '<section class="case-section case-extras"><h3>Entity graph</h3><p class="case-note">Connections are classified by the user; observed, inferred, and manually asserted do not verify identity or ownership. The graph never adds relationships automatically.</p><div class="case-entity-graph" data-case-entity-graph></div><details class="case-grid-view"><summary>Grid view</summary>'+__lattice_env.caseGraphSvg(g)+'</details>'+
      '<p class="case-note">Observed — solid green · Inferred — dashed amber · Manually asserted — dotted purple. The text list below also identifies each type.</p><form class="case-extra-form" data-case-node-add><label>Entity type <select name="type"'+disabled+'>'+__lattice_env.caseTypeOptions()+'</select></label><label>Entity value <input name="label" required maxlength="120"'+disabled+'></label><button class="secondary" type="submit"'+disabled+'>Add entity</button></form>'+__lattice_env.caseImportView(c,saved,disabled)+'<ul class="case-extra-list">'+entityRows+'</ul>'+
      '<form class="case-extra-form" data-case-edge-add><h4>Add connection</h4><label>From <select name="from" required'+disabled+'><option value="">Select entity</option>'+nodeChoices+'</select></label><label>To <select name="to" required'+disabled+'><option value="">Select entity</option>'+nodeChoices+'</select></label><label>Type <select name="kind"'+disabled+'><option value="observed">Observed</option><option value="inferred">Inferred</option><option value="asserted">Manually asserted</option></select></label><label>Relationship <input name="label" required maxlength="120"'+disabled+'></label><label>Evidence / context <input name="note" maxlength="500"'+disabled+'></label><label>Optional saved run <select name="runId"'+disabled+'>'+__lattice_env.caseRunOptions(c,saved)+'</select></label><button type="submit" class="secondary"'+disabled+'>Add connection</button></form><p class="case-note">Observed connections require a context note or a linked saved run. A user label is not independent verification.</p><ul class="case-extra-list">'+edges+'</ul></section>'+
      '<section class="case-section case-extras"><h3>Hypothesis board</h3><p class="case-note">Record evidence for and against each hypothesis. These are working ideas, not established facts. Optional links refer to case runs, not copies of result data.</p><form class="case-extra-form" data-case-hypothesis-add><label>Hypothesis <textarea name="statement" required maxlength="1000"'+disabled+'></textarea></label><button type="submit" class="secondary"'+disabled+'>Add hypothesis</button></form>'+cards+'</section>';
  };

  __lattice_env.mutateCaseExtras = function mutateCaseExtras(fn) {
    let problem='';
    const ok=__lattice_env.writeCases(rows=>{
      const c=rows.find(x=>x.id===__lattice_env.selectedCaseId); if(!c){problem='The selected case is unavailable.';return null;}
      if(!__lattice_env.validCaseExtras(c)){problem='Case annotations are malformed and were not overwritten.';return null;}
      try { fn(c); if(!__lattice_env.validCaseExtras(c)) throw Error('Case annotation limits or validation failed.'); return rows; } catch(e) { problem=e.message; return null; }
    });
    __lattice_env.caseExtrasNotice=ok?'Saved on this device.':(problem || 'Could not save case annotations. Check the case lock and local storage, then retry.');
    __lattice_env.render(); return ok;
  };

  __lattice_env.bindCaseExtras = function bindCaseExtras() {
    __lattice_env.$$('[data-case-graph-node]').forEach(mark=>{const choose=()=>{const c=__lattice_env.readCases()?.find(x=>x.id===__lattice_env.selectedCaseId),g=c&&__lattice_env.caseExtraGraph(c),n=g?.nodes.find(x=>x.id===mark.dataset.caseGraphNode);if(!n)return;__lattice_env.$$('[data-case-graph-node]').forEach(x=>{x.classList.toggle('is-selected',x===mark);x.setAttribute('aria-pressed',x===mark?'true':'false');});__lattice_env.$$('[data-case-edge-from]').forEach(x=>{const related=x.dataset.caseEdgeFrom===n.id||x.dataset.caseEdgeTo===n.id;x.classList.toggle('is-related',related);x.classList.toggle('is-dim',!related);});const incident=g.edges.filter(e=>e.from===n.id||e.to===n.id);const detail=__lattice_env.$('[data-case-graph-selection]');detail.textContent=n.label+' · '+incident.length+' user-classified connection'+(incident.length===1?'':'s')+(incident.length?': '+incident.map(e=>{const a=g.nodes.find(x=>x.id===e.from),b=g.nodes.find(x=>x.id===e.to);return (a?.label||'Unknown')+' → '+(b?.label||'Unknown')+' ('+e.kind+': '+e.label+')';}).join('; '):'.')+' These labels do not verify identity or ownership.';};mark.addEventListener('click',choose);mark.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}});});
    __lattice_env.$('[data-case-node-add]')?.addEventListener('submit',e=>{e.preventDefault();const label=e.currentTarget.elements.label.value.trim(),type=e.currentTarget.elements.type?.value||'phrase';if(!label)return;__lattice_env.mutateCaseExtras(c=>{c.graph ||= {nodes:[],edges:[]};if(c.graph.nodes.length>=40)throw Error('The graph supports up to 40 entities.');const node={id:__lattice_env.caseExtraId(),label};if(type!=='phrase'&&__lattice_env.CASE_ENTITY_TYPES.includes(type))node.type=type;c.graph.nodes.push(node);});});
    __lattice_env.$('[data-case-import-list]')?.addEventListener('submit',e=>{e.preventDefault();const runId=e.currentTarget.elements.runId.value;const run=__lattice_env.savedCaseRuns?.().find(r=>String(r.id)===String(runId))||window.LatticeInsights?.getRuns?.().find(r=>String(r.id)===String(runId));__lattice_env.caseImportState={caseId:__lattice_env.selectedCaseId,runId,items:__lattice_env.caseImportCandidatesFor(run)};__lattice_env.caseExtrasNotice=run?'':'That run is no longer in History.';__lattice_env.render();});
    __lattice_env.$('[data-case-import-cancel]')?.addEventListener('click',()=>{__lattice_env.caseImportState=null;__lattice_env.render();});
    __lattice_env.$('[data-case-import-add]')?.addEventListener('submit',e=>{e.preventDefault();const st=__lattice_env.caseImportState;if(!st)return;const picks=[...e.currentTarget.querySelectorAll('input[name=pick]:checked')].map(x=>st.items[Number(x.value)]).filter(Boolean);if(!picks.length)return;__lattice_env.caseImportState=null;__lattice_env.mutateCaseExtras(c=>{c.graph ||= {nodes:[],edges:[]};const have=new Set(c.graph.nodes.map(n=>(n.type||'phrase')+':'+n.label.toLowerCase()));for(const it of picks){if(have.has(it.type+':'+it.value.toLowerCase()))continue;if(c.graph.nodes.length>=40)throw Error('The graph supports up to 40 entities.');const node={id:__lattice_env.caseExtraId(),label:it.value.slice(0,120)};if(__lattice_env.CASE_ENTITY_TYPES.includes(it.type)&&it.type!=='phrase')node.type=it.type;c.graph.nodes.push(node);}});});
    __lattice_env.mountCaseEntityGraph();
    __lattice_env.$('[data-case-edge-add]')?.addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget, from=f.elements.from.value,to=f.elements.to.value,kind=f.elements.kind.value,label=f.elements.label.value.trim(),note=f.elements.note.value.trim(),runId=f.elements.runId.value;
      __lattice_env.mutateCaseExtras(c=>{const g=__lattice_env.caseExtraGraph(c);if(!g.nodes.some(n=>n.id===from)||!g.nodes.some(n=>n.id===to)||from===to)throw Error('Choose two different existing entities.');if(!['observed','inferred','asserted'].includes(kind)||!label)throw Error('Choose a connection type and relationship.');if(runId&&!c.runIds.includes(runId))throw Error('The selected run is no longer in this case.');if(kind==='observed'&&!note&&!runId)throw Error('Observed connections require a context note or linked run.');if(g.edges.length>=150)throw Error('The graph supports up to 150 connections.');c.graph=g;g.edges.push({id:__lattice_env.caseExtraId(),from,to,kind,label,note,runId});});});
    __lattice_env.$$('[data-case-node-delete]').forEach(b=>b.addEventListener('click',()=>{if(!confirm('Delete this entity and its connections?'))return;__lattice_env.mutateCaseExtras(c=>{const g=__lattice_env.caseExtraGraph(c);g.nodes=g.nodes.filter(n=>n.id!==b.dataset.caseNodeDelete);g.edges=g.edges.filter(x=>x.from!==b.dataset.caseNodeDelete&&x.to!==b.dataset.caseNodeDelete);c.graph=g;});}));
    __lattice_env.$$('[data-case-edge-delete]').forEach(b=>b.addEventListener('click',()=>__lattice_env.mutateCaseExtras(c=>{const g=__lattice_env.caseExtraGraph(c);g.edges=g.edges.filter(x=>x.id!==b.dataset.caseEdgeDelete);c.graph=g;})));
    __lattice_env.$('[data-case-hypothesis-add]')?.addEventListener('submit',e=>{e.preventDefault();const statement=e.currentTarget.elements.statement.value.trim();if(!statement)return;__lattice_env.mutateCaseExtras(c=>{c.hypotheses ||= [];if(c.hypotheses.length>=100)throw Error('A case supports up to 100 hypotheses.');c.hypotheses.push({id:__lattice_env.caseExtraId(),statement,evidence:[]});});});
    __lattice_env.$$('[data-case-hypothesis-edit]').forEach(b=>b.addEventListener('click',()=>{const c=__lattice_env.readCases()?.find(x=>x.id===__lattice_env.selectedCaseId),h=c?.hypotheses?.find(x=>x.id===b.dataset.caseHypothesisEdit);if(!h)return;const value=prompt('Edit hypothesis:',h.statement);if(value===null)return;__lattice_env.mutateCaseExtras(x=>{const target=x.hypotheses?.find(y=>y.id===h.id);if(!target)throw Error('Hypothesis no longer exists.');const clean=value.trim();if(!clean||clean.length>1000)throw Error('Enter a hypothesis of at most 1,000 characters.');target.statement=clean;});}));
    __lattice_env.$$('[data-case-hypothesis-delete]').forEach(b=>b.addEventListener('click',()=>{if(!confirm('Delete this hypothesis and its evidence notes? Saved History runs will not be deleted.'))return;__lattice_env.mutateCaseExtras(c=>{c.hypotheses=(c.hypotheses||[]).filter(h=>h.id!==b.dataset.caseHypothesisDelete);});}));
    __lattice_env.$$('[data-case-evidence-add]').forEach(form=>form.addEventListener('submit',e=>{e.preventDefault();const text=form.elements.evidence.value.trim(),side=form.elements.side.value,runId=form.elements.runId.value,hid=form.dataset.caseEvidenceAdd;if(!text)return;__lattice_env.mutateCaseExtras(c=>{const h=c.hypotheses?.find(x=>x.id===hid);if(!h)throw Error('Hypothesis no longer exists.');if(!['for','against'].includes(side))throw Error('Choose evidence for or against.');if(runId&&!c.runIds.includes(runId))throw Error('The selected run is no longer in this case.');if(h.evidence.length>=100)throw Error('Each hypothesis supports up to 100 evidence notes.');h.evidence.push({id:__lattice_env.caseExtraId(),side,text,runId});});}));
    __lattice_env.$$('[data-case-evidence-delete]').forEach(b=>b.addEventListener('click',()=>__lattice_env.mutateCaseExtras(c=>{const h=c.hypotheses?.find(x=>x.id===b.dataset.hypothesisId);if(!h)throw Error('Hypothesis no longer exists.');h.evidence=h.evidence.filter(x=>x.id!==b.dataset.caseEvidenceDelete);}))); 
  };
    return function initializeSection() {


  // Cases hold explicit annotations and references to saved runs, never result copies.
  // Case annotations are explicit analyst entries, not automatic identity claims.
  // Run references point into History and never copy the underlying result.
  __lattice_env.caseExtrasNotice = "";
  __lattice_env.caseImportState = null;

  __lattice_env.caseExtraId = () => globalThis.crypto?.randomUUID?.() || 'cx-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    };
  });
})(window.__LatticeFrontend);
