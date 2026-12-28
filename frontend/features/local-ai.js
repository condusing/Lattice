// Local AI summaries in the app: Settings > Local AI, "Summarize with local
// AI" on a lookup result, "Summarize case" in Cases and "Summarize what
// changed" on a Watchlist check. The local server (server/local-ai.cjs) talks
// to the model; this file builds redacted findings with
// LatticeLocalAIGrounding and shows the checked reply with its label and the
// findings it cites. Off by default.
(function () {
  "use strict";
  const G = window.LatticeLocalAIGrounding;
  const token = document.querySelector('meta[name="lattice-api-token"]')?.content;
  const local = !!document.querySelector('meta[name="lattice-local-backend"]') && !!token && !!G;
  const PROVIDER_TEXT = { ollama: "Ollama", openai: "OpenAI-compatible" };
  const LABEL = G ? G.LABEL : "AI-generated from the findings below, may be wrong";
  let cfg = null, cfgError = null, outSeq = 0;
  const caseSummaries = new Map(); // caseId -> { result, include }
  const watchSummaries = new Map(); // watchId|changeAt -> result
  const listeners = new Set();

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  async function api(method, path, body, signal) {
    const res = await fetch(path, { method, credentials: "same-origin", signal, headers: Object.assign({ "X-Lattice-Token": token }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch (_) {}
    if (!res.ok) throw Object.assign(new Error((data && data.error) || "Request failed (" + res.status + ")"), { code: data && data.code });
    return data;
  }
  function dots(cls) { const d = el("span", cls || "pulse-indicator"); d.setAttribute("aria-hidden", "true"); d.append(el("i"), el("i"), el("i")); return d; }
  const isEnabled = () => !!(cfg && cfg.enabled && cfg.model);
  function notify() {
    listeners.forEach((fn) => { try { fn(cfg); } catch (_) {} });
    try { window.dispatchEvent(new CustomEvent("lattice-local-ai-change")); } catch (_) {}
  }
  async function loadConfig() {
    if (!local) return null;
    try { cfg = await api("GET", "/local-ai"); cfgError = null; } catch (e) { cfgError = e.message; }
    notify();
    return cfg;
  }
  function openSettings() {
    const btn = document.getElementById("settings-btn");
    if (!btn) return;
    btn.click();
    setTimeout(() => document.getElementById("settings-tab-local-ai")?.click(), 0);
  }

  /* ------------------------------ Settings ------------------------------ */
  const root = document.getElementById("settings-local-ai");
  let found = []; // models from Find models
  function switchRow(id, title, help, checked) {
    const row = el("label", "st-row settings-switch"); row.htmlFor = id;
    const text = el("span", "st-row-text"); text.append(el("b", null, title), el("small", null, help));
    const input = el("input"); input.type = "checkbox"; input.id = id; input.setAttribute("role", "switch"); input.checked = !!checked;
    const track = el("span", "switch-track"); track.setAttribute("aria-hidden", "true");
    row.append(text, input, track);
    return { row, input };
  }
  function infoRow(title, help) { const row = el("div", "st-row"), t = el("span", "st-row-text"); t.append(el("b", null, title)); if (help) t.append(el("small", null, help)); row.append(t); return row; }
  let chain = Promise.resolve();
  function save(patch, note) {
    chain = chain.then(async () => {
      try { cfg = await api("POST", "/local-ai", patch); cfgError = null; renderSettings(note || "Saved"); notify(); }
      catch (e) { renderSettings(null, e.message); }
    });
    return chain;
  }
  function renderSettings(saved, error) {
    if (!root) return;
    root.replaceChildren();
    if (!cfg) { const g0 = el("div", "st-group"); g0.append(infoRow("Local AI summaries", error || cfgError || "Could not read the local AI settings from the local server.")); root.append(g0); return; }
    root.dataset.state = cfg.enabled ? "on" : "off";
    const g = el("div", "st-group");
    const on = switchRow("settings-lai-enabled", "Use a local AI model for summaries", "Summaries are written by a model on this computer or your private network, from redacted findings only. Off by default.", cfg.enabled);
    on.input.addEventListener("change", () => save({ enabled: on.input.checked }, on.input.checked ? "Local AI on" : "Local AI off"));
    g.append(on.row);

    const typeRow = el("div", "st-row st-row-wrap");
    const tt = el("span", "st-row-text"); tt.append(el("b", null, "Provider"), el("small", null, cfg.provider === "ollama" ? "Ollama's chat API (/api/chat). Install Ollama, then pull a model, such as ollama pull llama3.2." : "Any server with the OpenAI chat completions API, such as LM Studio's local server (/v1/chat/completions)."));
    const seg = el("div", "settings-radio st-seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Local AI provider");
    for (const p of ["ollama", "openai"]) {
      const lab = el("label"), r = el("input"); r.type = "radio"; r.name = "settings-lai-provider"; r.value = p; r.checked = cfg.provider === p;
      r.addEventListener("change", () => { if (r.checked) { found = []; save({ provider: p, model: "" }, PROVIDER_TEXT[p]); } });
      lab.append(r, el("span", null, PROVIDER_TEXT[p])); seg.append(lab);
    }
    typeRow.append(tt, seg); g.append(typeRow);

    const urlRow = el("div", "st-row st-row-wrap lai-field-row");
    const ut = el("span", "st-row-text"); ut.append(el("b", null, "Base URL"), el("small", null, "This computer (127.0.0.1, localhost, ::1) or a private LAN address (10.x, 172.16–31.x, 192.168.x). Public hosts are refused, with or without anonymity, and local AI never goes through Tor."));
    const uf = el("div", "st-anon-fields lai-fields");
    const url = el("input"); url.type = "text"; url.id = "settings-lai-url"; url.value = cfg.baseUrl; url.placeholder = cfg.providers?.[cfg.provider]?.defaultUrl || ""; url.setAttribute("aria-label", "Local AI base URL"); url.autocomplete = "off"; url.spellcheck = false;
    uf.append(url); urlRow.append(ut, uf); g.append(urlRow);

    const modelRow = el("div", "st-row st-row-wrap lai-field-row");
    const mt = el("span", "st-row-text"); mt.append(el("b", null, "Model"), el("small", null, "The model name as your server lists it. Find models asks the server for its list."));
    const mf = el("div", "st-anon-fields lai-fields");
    const model = el("input"); model.type = "text"; model.id = "settings-lai-model"; model.value = cfg.model || ""; model.placeholder = cfg.provider === "ollama" ? "llama3.2" : "model id"; model.setAttribute("aria-label", "Local AI model"); model.autocomplete = "off"; model.spellcheck = false;
    const dl = el("datalist"); dl.id = "settings-lai-models"; model.setAttribute("list", dl.id);
    found.forEach((m) => { const o = el("option"); o.value = m; dl.append(o); });
    const find = el("button", "byok-btn byok-test-btn", "Find models"); find.type = "button"; find.id = "settings-lai-find";
    const saveBtn = el("button", "byok-btn", "Save"); saveBtn.type = "button"; saveBtn.id = "settings-lai-save";
    const test = el("button", "byok-btn byok-test-btn", "Test"); test.type = "button"; test.id = "settings-lai-test";
    mf.append(model, dl, find, saveBtn, test);
    const chips = el("div", "lai-model-chips"); chips.id = "settings-lai-chips";
    found.slice(0, 24).forEach((m) => { const c = el("button", "lai-chip", m); c.type = "button"; c.setAttribute("aria-pressed", String(m === model.value)); c.addEventListener("click", () => { model.value = m; chips.querySelectorAll(".lai-chip").forEach((x) => x.setAttribute("aria-pressed", String(x === c))); }); chips.append(c); });
    const result = el("p", "byok-test st-anon-result"); result.id = "settings-lai-result"; result.setAttribute("role", "status"); result.setAttribute("aria-live", "polite");
    modelRow.append(mt, mf, chips, result); g.append(modelRow);

    const busy = (b, label) => { b.disabled = true; result.dataset.state = ""; result.replaceChildren(dots("byok-dots"), document.createTextNode(label)); };
    saveBtn.addEventListener("click", () => save({ baseUrl: url.value, model: model.value }, "Saved"));
    find.addEventListener("click", async () => {
      busy(find, "Asking " + (url.value || "the server") + "…");
      try {
        const d = await api("POST", "/local-ai/models", { provider: cfg.provider, baseUrl: url.value });
        found = d.models || [];
        renderSettings();
        const r2 = document.getElementById("settings-lai-result");
        if (r2) { r2.dataset.state = found.length ? "valid" : "unreachable"; r2.replaceChildren(el("b", null, found.length ? found.length + " model" + (found.length === 1 ? "" : "s") : "No models"), document.createTextNode(found.length ? " · pick one, then Save" : " · the server answered but lists no models. Pull or load one first.")); }
        const u2 = document.getElementById("settings-lai-url"); if (u2) u2.value = url.value;
        const m2 = document.getElementById("settings-lai-model"); if (m2) m2.value = model.value;
      } catch (e) { result.dataset.state = "invalid"; result.replaceChildren(el("b", null, "Could not list models"), document.createTextNode(" · " + e.message)); }
      finally { find.disabled = false; }
    });
    test.addEventListener("click", async () => {
      busy(test, "Testing…");
      try {
        const d = await api("POST", "/local-ai/models", { provider: cfg.provider, baseUrl: url.value, model: model.value });
        const ok = d.modelFound !== false && (d.models || []).length > 0;
        result.dataset.state = ok ? "valid" : "invalid";
        result.replaceChildren(el("b", null, d.modelFound === false ? "Model not found" : (d.models || []).length ? "Connected" : "No models"), document.createTextNode(" · " + d.baseUrl + " · " + (d.models || []).length + " model" + ((d.models || []).length === 1 ? "" : "s") + (d.model ? (d.modelFound ? " · " + d.model + " is available" : " · " + d.model + " is not on this server") : " · choose a model")));
      } catch (e) { result.dataset.state = e.code === "LOCAL_AI_PUBLIC_HOST" ? "invalid" : "unreachable"; result.replaceChildren(el("b", null, e.code === "LOCAL_AI_PUBLIC_HOST" ? "Refused" : "Couldn't reach"), document.createTextNode(" · " + e.message)); }
      finally { test.disabled = false; }
    });

    const status = el("p", "st-group-help st-anon-status"); status.id = "settings-lai-status"; status.setAttribute("role", "status");
    status.textContent = error ? error : (cfg.enabled ? (cfg.model ? "On · " + PROVIDER_TEXT[cfg.provider] + " · " + cfg.model + " at " + cfg.baseUrl : "On, but no model is chosen yet. Summaries need a model.") : "Off · no summary is written and nothing is sent to a model.") + (saved && !error ? " · " + saved : "");
    if (error) status.dataset.state = "error";

    const g2 = el("div", "st-group");
    g2.append(
      infoRow("What the model gets", "Structured findings with IDs, redacted first: no passwords, hashes, cookies, tokens or API keys, breach metadata only, no image coordinates. Unavailable sources are sent as unknown."),
      infoRow("How the reply is checked", "It must cite finding IDs. Citations to findings that do not exist are dropped, and sentences that state identity or ownership as fact, or call an unknown source negative, are removed and listed."),
      infoRow("Label", "Every summary says: " + LABEL + "."),
    );
    root.append(g, status, el("h4", "st-group-title", "Grounding"), g2);
  }
  if (root && local) {
    loadConfig().then(() => renderSettings());
    // Re-read only when the first read failed, so typing in the pane is never overwritten.
    document.getElementById("settings-tab-local-ai")?.addEventListener("click", () => { if (!cfg) loadConfig().then(() => renderSettings()); });
  } else if (local) loadConfig();

  /* ------------------------------ Output ------------------------------ */
  function renderResult(out, res) {
    const n = ++outSeq, idOf = (fid) => "lai-" + n + "-" + fid;
    const wrap = el("div", "lai-out"); wrap.dataset.laiResult = "1";
    const label = el("p", "lai-label");
    const b = el("b", null, LABEL); b.dataset.laiLabel = "1";
    label.append(b, el("span", null, " · " + (res.model || "local model") + " · " + (PROVIDER_TEXT[res.provider] || "local") + (res.generatedAt ? " · " + new Date(res.generatedAt).toLocaleString() : "")));
    wrap.append(label);
    const findings = el("details", "lai-findings");
    const sum = el("div", "lai-summary");
    for (const block of res.blocks || []) {
      if (block.type === "heading") { sum.append(el("h4", null, block.text)); continue; }
      const p = el("p");
      for (const s of block.sentences || []) {
        const span = el("span", s.uncited ? "lai-sentence lai-uncited" : "lai-sentence", s.text);
        if (s.uncited) span.title = "No finding cited for this sentence";
        p.append(span);
        if (s.cites && s.cites.length) {
          const cites = el("span", "lai-cites");
          s.cites.forEach((fid) => { const a = el("a", "lai-cite", fid); a.href = "#" + idOf(fid); a.dataset.laiCite = fid; a.addEventListener("click", (e) => { e.preventDefault(); findings.open = true; const t = document.getElementById(idOf(fid)); if (t) { t.scrollIntoView({ block: "nearest" }); t.classList.add("is-target"); setTimeout(() => t.classList.remove("is-target"), 1600); } }); cites.append(a); });
          p.append(cites);
        } else if (s.uncited) p.append(el("span", "lai-nocite", "no citation"));
        p.append(document.createTextNode(" "));
      }
      sum.append(p);
    }
    if (!sum.childNodes.length) sum.append(el("p", "lai-note", "Nothing in the reply passed the checks."));
    wrap.append(sum);
    const notes = [];
    if (res.truncated) notes.push("Only the first " + (res.findings || []).length + " findings fitted in the request.");
    if ((res.invalidCites || []).length) notes.push("Citations to findings that do not exist were removed: " + res.invalidCites.slice(0, 12).join(", ") + ".");
    if (notes.length) wrap.append(el("p", "lai-note", notes.join(" ")));
    if ((res.removed || []).length) {
      const d = el("details", "lai-removed");
      d.append(el("summary", null, res.removed.length + " sentence" + (res.removed.length === 1 ? " was" : "s were") + " removed by the grounding checks"));
      const ul = el("ul");
      res.removed.forEach((x) => { const li = el("li"); li.append(el("b", null, x.reason + ": "), el("q", null, x.text)); ul.append(li); });
      d.append(ul); wrap.append(d);
    }
    findings.append(el("summary", null, "Findings below · " + (res.findings || []).length + " sent to the model"));
    const ol = el("ol", "lai-finding-list");
    for (const f of res.findings || []) {
      const li = el("li"); li.id = idOf(f.id); li.dataset.kind = f.kind;
      const head = el("span", "lai-f-head"); head.append(el("b", null, f.id), el("span", "lai-kind lai-kind-" + f.kind, (G && G.KINDS[f.kind]) || f.kind), el("span", "lai-src", f.source));
      li.append(head, el("span", "lai-f-detail", f.detail));
      ol.append(li);
    }
    findings.append(ol);
    wrap.append(findings);
    out.replaceChildren(wrap);
    return wrap;
  }
  function showError(out, e) {
    const p = el("p", "lai-error", e.name === "AbortError" || e.code === "ABORT_ERR" ? "Cancelled; nothing was summarized." : e.message || "The local AI request failed.");
    out.replaceChildren(p);
    if (e.code === "LOCAL_AI_OFF" || e.code === "LOCAL_AI_NO_MODEL") { const a = el("button", "secondary lai-open-settings", "Open Settings > Local AI"); a.type = "button"; a.addEventListener("click", openSettings); out.append(a); }
  }
  /* Run one summary: pulsing dots, Cancel, then the checked result. */
  async function run(payload, out, button) {
    if (!local) { showError(out, new Error("Local AI needs the local server. Start Lattice with start.bat, start.sh or node launch.cjs.")); return null; }
    if (!payload.findings.length) { showError(out, new Error("There are no findings to summarize yet.")); return null; }
    const ac = new AbortController();
    const wait = el("div", "lai-wait"); wait.setAttribute("role", "status");
    const cancel = el("button", "secondary lai-cancel", "Cancel"); cancel.type = "button"; cancel.addEventListener("click", () => ac.abort());
    wait.append(dots(), el("span", null, "Your local model is writing the summary…"), cancel);
    out.replaceChildren(wait);
    if (button) button.disabled = true;
    const timer = setTimeout(() => ac.abort(), 150000);
    try { const res = await api("POST", "/local-ai/summary", payload, ac.signal); renderResult(out, res); return res; }
    catch (e) { showError(out, e); return null; }
    finally { clearTimeout(timer); if (button) button.disabled = false; }
  }

  function intro(text) {
    const p = el("p", "lai-intro");
    p.append(document.createTextNode(text + " "));
    const st = el("span", "lai-state");
    const paint = () => {
      if (st.dataset.mounted && !st.isConnected) { listeners.delete(paint); return; }
      if (st.isConnected) st.dataset.mounted = "1";
      st.textContent = !local ? "Needs the local server." : isEnabled() ? "On · " + cfg.model + "." : cfg && cfg.enabled ? "Choose a model in Settings > Local AI." : "Off · turn it on in Settings > Local AI."; };
    paint(); listeners.add(paint);
    p.append(st);
    return p;
  }

  /* "Summarize with local AI" on a lookup result. */
  function attachToResult(resultsRoot, r) {
    const sec = el("section", "result-section lai-section"); sec.dataset.laiSection = "result";
    sec.append(el("h3", null, "Local AI summary"));
    const box = el("div", "lai-panel");
    box.append(intro("A plain-English summary by a model on this computer or your network, from the redacted findings of this result. It cites finding IDs."));
    const actions = el("div", "lai-actions");
    const btn = el("button", "secondary", "Summarize with local AI"); btn.type = "button"; btn.dataset.laiSummarize = "result";
    const settingsBtn = el("button", "secondary lai-settings-link", "Local AI settings"); settingsBtn.type = "button"; settingsBtn.addEventListener("click", openSettings);
    actions.append(btn, settingsBtn);
    const out = el("div", "lai-output"); out.setAttribute("aria-live", "polite");
    btn.addEventListener("click", () => { const p = G.fromRun(r); run({ kind: "result", subject: p.subject, findings: p.findings }, out, btn); });
    box.append(actions, out); sec.append(box);
    resultsRoot.append(sec);
    return sec;
  }

  /* Cases: "Summarize case" and the optional report section. */
  function caseInput(caseId) {
    const I = window.LatticeInsights;
    const cases = I && I.getCases ? I.getCases() : null, c = cases && cases.find((x) => x.id === caseId);
    if (!c) return null;
    const all = I.getRuns ? I.getRuns() : [];
    return { caseRecord: c, runs: c.runIds.map((id) => all.find((x) => String(x.id) === String(id))).filter(Boolean) };
  }
  function mountCase(section, caseId) {
    if (!section) return;
    section.replaceChildren(el("h3", null, "AI summary"));
    section.append(intro("A plain-English summary of this case by your local model, from the redacted findings of its saved runs, with finding IDs."));
    const actions = el("div", "lai-actions");
    const btn = el("button", "secondary", "Summarize case"); btn.type = "button"; btn.dataset.laiSummarize = "case";
    actions.append(btn);
    const inc = el("label", "lai-include"); const cb = el("input"); cb.type = "checkbox"; cb.id = "lai-case-include"; inc.append(cb, el("span", null, "Include in the case report"));
    const out = el("div", "lai-output"); out.setAttribute("aria-live", "polite");
    const prev = caseSummaries.get(caseId);
    const syncInclude = () => { const s = caseSummaries.get(caseId); inc.hidden = !s; cb.checked = !!(s && s.include); };
    cb.addEventListener("change", () => { const s = caseSummaries.get(caseId); if (s) s.include = cb.checked; });
    btn.addEventListener("click", async () => {
      const input = caseInput(caseId);
      if (!input) { showError(out, new Error("That case could not be read.")); return; }
      const p = G.fromCase(input.caseRecord, input.runs);
      const res = await run({ kind: "case", subject: p.subject, findings: p.findings }, out, btn);
      if (res) caseSummaries.set(caseId, { result: res, include: true });
      syncInclude();
    });
    if (prev) renderResult(out, prev.result);
    actions.append(inc);
    section.append(actions, out);
    syncInclude();
  }
  function reportSummary(caseId) { const s = caseSummaries.get(caseId); return s && s.include ? s.result : null; }

  /* Watchlist: "Summarize what changed" for the latest check. */
  function summarizeWatch(watch, out, button) {
    const ch = watch && watch.lastChange;
    if (!ch || ch.baseline) { showError(out, new Error("There is no change to summarize yet.")); return Promise.resolve(null); }
    const p = G.fromWatchChange(watch, ch);
    return run({ kind: "watch", subject: p.subject, findings: p.findings }, out, button).then((res) => { if (res) watchSummaries.set(watch.id + "|" + ch.at, res); return res; });
  }
  function restoreWatch(out, watch) {
    const res = watch && watch.lastChange ? watchSummaries.get(watch.id + "|" + watch.lastChange.at) : null;
    if (res) renderResult(out, res);
  }

  window.LatticeLocalAI = Object.freeze({
    LABEL,
    available: () => local,
    isEnabled,
    config: () => (cfg ? { ...cfg } : null),
    reload: loadConfig,
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    attachToResult,
    mountCase,
    reportSummary,
    summarizeWatch,
    restoreWatch,
    renderResult,
    openSettings,
  });
})();
