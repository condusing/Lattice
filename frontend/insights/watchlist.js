// Lattice insights: Watchlist.
// Subjects Lattice re-checks while the app is open. A check is an ordinary
// lookup through the workbench pipeline (Settings > Search, anonymity and the
// kill switch all apply, one check at a time, never alongside a lookup from
// the form), saved to History like any other run, then compared with the
// watch's baseline (frontend/insights/watchlist-model.js). Nothing runs when
// Lattice is closed; there are no system or email notifications.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  const esc = (v) => __lattice_env.esc(v);
  const WM = () => window.LatticeWatchlistModel;
  const store = () => window.LatticeStore || window.localStorage;
  const TICK_MS = 60 * 1000;
  const CLS_PILL = { observed: "wl-cls-observed", "provider-reported": "wl-cls-provider", inferred: "wl-cls-inferred", candidate: "wl-cls-candidate" };
  const KIND_TITLE = { breach: "Breaches (metadata only)", account: "Accounts and profiles", identifier: "Identifiers" };
  const moduleLabel = (m) => WM()?.MODULES?.[m] || __lattice_env.modulesById?.[m]?.label || m;
  const when = (t) => { const n = Number(t); return Number.isFinite(n) && n > 0 ? new Date(n) : null; };
  const stamp = (t) => { const d = when(t); return d ? d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Not yet"; };

  /* ------------------------------ storage ------------------------------ */
  __lattice_env.readWatchlist = function readWatchlist() {
    const M = WM();
    if (!M) return { ok: false, error: "The watchlist did not load." };
    let raw;
    try { raw = store().getItem(M.KEY); } catch (_) { return { ok: false, error: "Storage is unavailable; the watchlist could not be read." }; }
    return M.parse(raw);
  };
  // Read-modify-write, verified by reading back. Only the window holding the
  // History editing lock changes the watchlist.
  __lattice_env.writeWatchlist = function writeWatchlist(transform) {
    const M = WM();
    if (!M || __lattice_env.historyLockState !== "held") return false;
    const cur = __lattice_env.readWatchlist();
    if (!cur.ok) return false;
    let original;
    try {
      original = store().getItem(M.KEY);
      const next = transform(cur.data);
      if (!next) return false;
      const value = M.serialize(next);
      store().setItem(M.KEY, value);
      if (store().getItem(M.KEY) !== value) throw Error("Watchlist write was not verified");
      return true;
    } catch (_) {
      try { if (original === null || original === undefined) store().removeItem(M.KEY); else store().setItem(M.KEY, original); } catch (_) {}
      return false;
    }
  };
  const updateWatch = (id, fn) => __lattice_env.writeWatchlist((d) => {
    const w = d.watches.find((x) => x.id === id);
    if (!w) return null;
    fn(w);
    return d;
  });

  /* ----------------------------- snapshots ----------------------------- */
  // What a completed check reported, reduced to what the comparison needs:
  // each source's status group, and the breaches (metadata only), accounts
  // and identifiers with the sources that reported them.
  __lattice_env.watchSnapshot = function watchSnapshot(r) {
    const sources = {}, items = new Map();
    (Array.isArray(r?.sourceStatus) ? r.sourceStatus : []).forEach((s) => { if (s && s.name) sources[s.name] = s.group || "unknown"; });
    const cov = r?.findings?.coverage?.catalogChecks;
    if (r?.module === "username" && cov && Number(cov.urlStatusCompleted) > 0 && !sources["Username URL-status catalog"]) sources["Username URL-status catalog"] = "empty";
    const rank = { observed: 3, "provider-reported": 2, inferred: 1, candidate: 0 };
    const add = (x, source) => {
      const have = items.get(x.key);
      if (!have) { items.set(x.key, { ...x, sources: source ? [source] : [] }); return; }
      if (source && !have.sources.includes(source)) have.sources.push(source);
      if (rank[x.cls] > rank[have.cls]) have.cls = x.cls;
    };
    const q = String(r?.query || "").trim().toLowerCase().replace(/^@+/, "");
    const CAT_CLS = { observed: "observed", exposure: "provider-reported", candidates: "candidate" };
    ["observed", "exposure", "candidates"].forEach((cat) => (Array.isArray(r?.findings?.[cat]) ? r.findings[cat] : []).forEach((f) => {
      if (!f || typeof f !== "object") return;
      const source = String(f.source || "").slice(0, 160);
      // A finding source that is not a single provider record (a group such
      // as "Public profile APIs") counts as answered when it reported.
      if (source && !sources[source]) sources[source] = "data";
      const base = /^local /i.test(source) && cat === "exposure" ? "observed" : CAT_CLS[cat];
      __lattice_env.runEntitiesWithProvenance({ findings: { [cat]: [f] } }).forEach((e) => {
        if (String(e.value || "").trim().toLowerCase().replace(/^@+/, "") === q) return;
        add({ key: e.key, kind: "identifier", type: e.type, value: e.value, label: e.label, cls: e.guess ? "candidate" : base }, source);
      });
      if (cat !== "exposure") (Array.isArray(f.links) ? f.links : []).forEach((l) => {
        const url = __lattice_env.safeFindingLink(l?.url);
        if (!url) return;
        add({ key: "account:" + url.toLowerCase().replace(/\/+$/, ""), kind: "account", value: url, url, label: String(l.label || "").slice(0, 120), cls: base }, source);
      });
    }));
    (Array.isArray(r?.breaches) ? r.breaches : []).forEach((b) => {
      if (!b || !b.name) return;
      const srcs = (b.sources && b.sources.length ? b.sources : b.providers || []).slice(0, 10);
      srcs.forEach((s) => { if (!sources[s]) sources[s] = "data"; });
      const x = { key: "breach:" + String(b.name).toLowerCase(), kind: "breach", value: b.name, label: (b.providers || []).join(", "), date: b.date || null, categories: b.categories || [], cls: "provider-reported" };
      if (!srcs.length) add(x, null); else srcs.forEach((s) => add(x, s));
    });
    return WM().cleanSnapshot({ at: Number(r?.at) || Date.now(), status: String(r?.status || "").toLowerCase(), sources, items: [...items.values()] });
  };

  /* ------------------------------- checks ------------------------------ */
  __lattice_env.watchState = { running: null, queue: [], fresh: new Set(), timer: null, notice: "" };
  const busy = () => !!(__lattice_env.watchState.running || window.LatticeWorkbench?.isRunning?.() || window.LatticeWorkbench?.isBackgroundRunning?.());

  __lattice_env.checkWatch = async function checkWatch(id) {
    const M = WM(), S = __lattice_env.watchState;
    const wl = __lattice_env.readWatchlist();
    const w = wl.ok ? wl.data.watches.find((x) => x.id === id) : null;
    if (!w || !M || __lattice_env.historyLockState !== "held" || typeof window.LatticeWorkbench?.runBackground !== "function") return { ok: false };
    if (busy()) { if (!S.queue.includes(id)) S.queue.push(id); return { ok: false, queued: true }; }
    S.running = id;
    updateWatch(id, (x) => { x.lastAttemptAt = Date.now(); });
    __lattice_env.renderWatchlistIfOpen();
    let outcome = { ok: false };
    try {
      const res = await window.LatticeWorkbench.runBackground(w.module, w.query);
      const raw = res && res.result;
      if (!res || !res.ok || !raw || raw.status === "cancelled") {
        updateWatch(id, (x) => { x.lastStatus = res && res.reason === "busy" ? "waiting" : "interrupted"; });
        if (res && res.reason === "busy" && !S.queue.includes(id)) S.queue.push(id);
        return outcome;
      }
      const rec = __lattice_env.recordBackground(raw) || { run: null, saved: false };
      const full = __lattice_env.runFromRaw(raw);
      const snap = __lattice_env.watchSnapshot(full);
      // Identifier changes come from Changes' diffRuns when both saved runs
      // carry finding details and the baseline has nothing carried over.
      let diff = null;
      const prevRun = w.lastRunId ? __lattice_env.runs.find((x) => String(x.id) === w.lastRunId) : null;
      if (rec.saved && prevRun && rec.run && prevRun.findingDetailsSaved === true && rec.run.findingDetailsSaved === true && w.baseline && !(w.baseline.carried || []).length) {
        try { diff = __lattice_env.diffRuns(prevRun, rec.run); } catch (_) { diff = null; }
      }
      const summary = M.summarize(w.baseline, snap, { diff });
      const news = M.hasNews(summary);
      updateWatch(id, (x) => {
        x.baseline = M.mergeBaseline(x.baseline, snap);
        x.lastCheckedAt = Date.now();
        x.lastStatus = String(raw.status || "unknown");
        x.lastRunId = String(raw.id || "");
        x.lastChange = summary;
        if (news || summary.removed.length) x.lastChangeAt = x.lastCheckedAt;
        if (news) { x.lastNews = summary; x.unread = Math.min(999, (x.unread || 0) + 1); }
      });
      if (news) {
        S.fresh.add(id);
        const c = M.countKinds(summary.added), parts = [];
        if (c.breach) parts.push(c.breach + " breach" + (c.breach === 1 ? "" : "es"));
        if (c.account) parts.push(c.account + " account" + (c.account === 1 ? "" : "s"));
        if (c.identifier) parts.push(c.identifier + " identifier" + (c.identifier === 1 ? "" : "s"));
        window.LatticeUI?.toast?.("Watchlist: new for " + w.query + " — " + parts.join(", "));
      }
      outcome = { ok: true, summary };
      return outcome;
    } finally {
      S.running = null;
      __lattice_env.updateWatchBadge();
      __lattice_env.renderWatchlistIfOpen();
      // The next due or queued check starts shortly after, one at a time.
      __lattice_env.scheduleWatchTick(4000);
    }
  };

  __lattice_env.watchTick = function watchTick() {
    const M = WM(), S = __lattice_env.watchState;
    if (!M || __lattice_env.historyLockState !== "held" || busy()) return;
    const wl = __lattice_env.readWatchlist();
    if (!wl.ok) return;
    let id = null;
    while (S.queue.length && !id) { const q = S.queue.shift(); if (wl.data.watches.some((w) => w.id === q)) id = q; }
    if (!id) { const due = M.dueWatches(wl.data.watches, Date.now()); if (due.length) id = due[0].id; }
    if (id) __lattice_env.checkWatch(id);
  };
  __lattice_env.scheduleWatchTick = function scheduleWatchTick(ms) {
    const S = __lattice_env.watchState;
    clearTimeout(S.timer);
    S.timer = setTimeout(() => { __lattice_env.watchTick(); __lattice_env.scheduleWatchTick(TICK_MS); }, Math.max(0, ms));
  };

  /* ------------------------------ actions ------------------------------ */
  __lattice_env.addWatch = function addWatch(module, query, raw, interval) {
    const M = WM();
    if (!M || !M.watchable(module)) return { ok: false, reason: "This kind of lookup cannot be watched." };
    const q = String(query || "").trim();
    if (!q) return { ok: false, reason: "Enter something to watch." };
    if (__lattice_env.historyLockState !== "held") return { ok: false, reason: "Another Lattice window holds the editing lock; the watch was not added." };
    const key = M.subjectKey(module, q);
    let made = null, exists = false;
    const ok = __lattice_env.writeWatchlist((d) => {
      if (d.watches.some((w) => M.subjectKey(w.module, w.query) === key)) { exists = true; return null; }
      if (d.watches.length >= M.MAX_WATCHES) return null;
      const id = globalThis.crypto?.randomUUID ? crypto.randomUUID() : "watch-" + Date.now() + "-" + Math.random().toString(36).slice(2);
      made = { id, module, query: q, interval: M.INTERVALS[interval] !== undefined ? interval : "weekly", createdAt: Date.now() };
      // Watching a result on screen: that result is the starting point.
      if (raw && raw.id && raw.status !== "cancelled") {
        const full = __lattice_env.runFromRaw(raw);
        const snap = __lattice_env.watchSnapshot(full);
        made.baseline = M.mergeBaseline(null, snap);
        made.lastCheckedAt = Date.parse(raw.completedAt) || Date.now();
        made.lastStatus = String(raw.status || "unknown");
        made.lastRunId = String(raw.id);
        made.lastChange = M.summarize(null, snap);
      }
      d.watches.push(made);
      return d;
    });
    if (exists) return { ok: false, exists: true, reason: "Already on your watchlist." };
    if (!ok || !made) return { ok: false, reason: "The watch could not be saved." };
    __lattice_env.renderWatchlistIfOpen();
    __lattice_env.scheduleWatchTick(1500);
    return { ok: true, id: made.id };
  };
  __lattice_env.findWatch = function findWatch(module, query) {
    const M = WM(), wl = __lattice_env.readWatchlist();
    if (!M || !wl.ok) return null;
    const key = M.subjectKey(module, query);
    return wl.data.watches.find((w) => M.subjectKey(w.module, w.query) === key) || null;
  };

  __lattice_env.updateWatchBadge = function updateWatchBadge() {
    const M = WM(), wl = __lattice_env.readWatchlist();
    const n = M && wl.ok ? M.unreadCount(wl.data.watches) : 0;
    document.querySelectorAll("[data-watchlist-badge]").forEach((b) => {
      b.hidden = !n;
      b.textContent = n ? String(n > 99 ? "99+" : n) : "";
      b.setAttribute("aria-label", n ? n + " watched subject" + (n === 1 ? "" : "s") + " with new findings" : "");
    });
  };
  __lattice_env.renderWatchlistIfOpen = function renderWatchlistIfOpen() {
    if (__lattice_env.activeView !== "watchlist") return;
    // Keep typing in the add form undisturbed.
    const active = document.activeElement;
    if (active && active.closest && active.closest("[data-watch-add]") && /^(INPUT|SELECT)$/.test(active.tagName)) return;
    __lattice_env.render();
  };

  /* -------------------------------- view ------------------------------- */
  const pill = (cls) => '<span class="wl-cls ' + (CLS_PILL[cls] || "") + '">' + esc(WM().CLASS_LABEL[cls] || cls) + "</span>";
  const itemRow = (x) => {
    const val = x.kind === "account" ? (x.label ? x.label + " · " : "") + x.value : x.value;
    const meta = [];
    if (x.kind === "breach") { if (x.date) meta.push("Breach date " + x.date); if (x.categories && x.categories.length) meta.push("Data categories: " + x.categories.slice(0, 8).join(", ")); }
    if (x.sources && x.sources.length) meta.push("Source" + (x.sources.length === 1 ? "" : "s") + ": " + x.sources.slice(0, 4).join(", ") + (x.sources.length > 4 ? " +" + (x.sources.length - 4) : ""));
    return '<li class="wl-item">' + pill(x.cls) + '<span class="wl-item-main"><b title="' + esc(x.value) + '">' + esc(val) + "</b>" + (meta.length ? "<small>" + esc(meta.join(" · ")) + "</small>" : "") + "</span></li>";
  };
  const grouped = (list) => ["breach", "account", "identifier"].map((k) => {
    const rows = list.filter((x) => x.kind === k);
    if (!rows.length) return "";
    return '<div class="wl-group"><h4>' + KIND_TITLE[k] + " <span>" + rows.length + '</span></h4><ul class="wl-items">' + rows.slice(0, 30).map(itemRow).join("") + (rows.length > 30 ? '<li class="wl-more">and ' + (rows.length - 30) + " more</li>" : "") + "</ul></div>";
  }).join("");

  __lattice_env.watchCard = function watchCard(w, now) {
    const M = WM(), S = __lattice_env.watchState;
    const running = S.running === w.id, queued = S.queue.includes(w.id);
    const due = M.nextDue(w);
    const next = w.interval === "manual" ? "Manual checks only" : !w.lastCheckedAt ? "Due now" : due <= now ? (M.isOverdue(w, now) ? "Overdue, checks when Lattice is free" : "Due now") : "Next check " + stamp(due);
    const ch = w.lastChange, newsSummary = w.lastNews && (!ch || ch.at === w.lastNews.at) ? ch : null;
    const fresh = S.fresh.has(w.id) || w.unread > 0;
    const status = running ? '<span class="wl-running" role="status"><span class="pulse-indicator" aria-hidden="true"><i></i><i></i><i></i></span>Checking now</span>'
      : queued ? '<span class="wl-running" role="status">Waiting for the current lookup to finish</span>'
      : w.lastStatus === "interrupted" ? '<span class="wl-note">Last check was interrupted; it is retried later.</span>' : "";
    let body = "";
    if (ch && !ch.baseline) {
      body += '<p class="wl-change' + (M.hasNews(ch) ? " has-news" : "") + '">' + (fresh && M.hasNews(ch) ? '<span class="wl-new">New</span>' : "") + esc(ch.text) + "</p>";
      if (newsSummary && newsSummary.added.length) body += '<section class="wl-whatsnew" aria-label="What\u2019s new since last check"><h3>What\u2019s new since last check</h3>' + grouped(newsSummary.added) + "</section>";
      if (ch.removed.length) body += '<section class="wl-removed"><h3>No longer returned by sources</h3><p class="wl-hint">Every source that reported these answered again without them. That is what the sources returned, not proof anything was deleted.</p>' + grouped(ch.removed) + "</section>";
      const notes = [];
      if (ch.unknownNow) notes.push(ch.unknownNow + " earlier item" + (ch.unknownNow === 1 ? " was" : "s were") + " not confirmed this time because a source was unavailable; " + (ch.unknownNow === 1 ? "it stays" : "they stay") + " unknown, not removed.");
      if (ch.cameBack) notes.push(ch.cameBack + " item" + (ch.cameBack === 1 ? "" : "s") + " came from sources that were unavailable last time, so " + (ch.cameBack === 1 ? "it is" : "they are") + " not counted as new.");
      if (notes.length) body += '<p class="wl-hint">' + esc(notes.join(" ")) + "</p>";
      if (!M.hasNews(ch) && w.lastNews && w.lastNews.at) body += '<p class="wl-hint">Last new finding: ' + esc(stamp(w.lastNews.at)) + ". " + esc(w.lastNews.text) + "</p>";
      if (window.LatticeLocalAI?.isEnabled?.()) body += '<div class="wl-ai"><div class="lai-actions"><button type="button" class="secondary" data-watch-ai="' + esc(w.id) + '">Summarize what changed</button></div><div class="lai-output" aria-live="polite" data-watch-ai-out="' + esc(w.id) + '"></div></div>';
    } else if (ch && ch.baseline) body += '<p class="wl-change">' + esc(ch.text) + "</p>";
    else body += '<p class="wl-change">Not checked yet. ' + (w.interval === "manual" ? "Choose Check now to run the first check." : "The first check runs shortly while Lattice is open.") + "</p>";
    const run = w.lastRunId ? __lattice_env.runs.find((r) => String(r.id) === w.lastRunId) : null;
    const opts = ["daily", "weekly", "manual"].map((v) => '<option value="' + v + '"' + (w.interval === v ? " selected" : "") + ">" + ({ daily: "Daily", weekly: "Weekly", manual: "Manual" })[v] + "</option>").join("");
    return '<article class="wl-card' + (fresh ? " is-fresh" : "") + '" data-watch-id="' + esc(w.id) + '">' +
      '<header class="wl-card-head"><div class="wl-subject"><span class="cx-subj-mod">' + esc(moduleLabel(w.module)) + '</span><h3 title="' + esc(w.query) + '">' + esc(w.query) + "</h3></div>" +
        '<div class="wl-actions"><label class="wl-interval"><span class="sr-only">Check interval for ' + esc(w.query) + '</span><select data-watch-interval="' + esc(w.id) + '">' + opts + "</select></label>" +
        '<button type="button" class="secondary" data-watch-check="' + esc(w.id) + '"' + (running ? " disabled" : "") + ">Check now</button>" +
        '<button type="button" class="secondary" data-watch-remove="' + esc(w.id) + '" aria-label="Stop watching ' + esc(w.query) + '">Remove</button></div></header>' +
      '<p class="wl-meta"><span>Last checked ' + esc(stamp(w.lastCheckedAt)) + "</span><span>" + esc(next) + "</span>" + (w.lastChangeAt ? "<span>Last change " + esc(stamp(w.lastChangeAt)) + "</span>" : "") + "</p>" + status + body +
      '<div class="wl-links">' + (run ? '<button type="button" class="lx-btn" data-select-run="' + esc(run.id) + '">Review latest findings</button>' : "") +
        '<button type="button" class="lx-btn" data-watch-changes="' + esc(w.id) + '">Compare in Changes</button></div>' +
      "</article>";
  };

  __lattice_env.watchlistView = function watchlistView() {
    const M = WM();
    const head = __lattice_env.header("Watchlist", "Subjects Lattice re-checks for you, with what is new since the last check. Checks run while Lattice is open.");
    if (!M) return head + __lattice_env.empty("The watchlist did not load.", "Reload Lattice to try again.");
    const wl = __lattice_env.readWatchlist(), now = Date.now();
    const editable = wl.ok && __lattice_env.historyLockState === "held";
    const dis = editable ? "" : " disabled";
    const watches = wl.ok ? wl.data.watches.slice().sort((a, b) => (b.unread > 0) - (a.unread > 0) || (Number(b.lastChangeAt) || 0) - (Number(a.lastChangeAt) || 0) || a.createdAt - b.createdAt) : [];
    const modOpts = Object.keys(M.MODULES).map((m) => '<option value="' + m + '">' + esc(M.MODULES[m]) + "</option>").join("");
    const form = '<form class="wl-add" data-watch-add><div class="wl-field"><label for="wl-module">Lookup</label><select id="wl-module"' + dis + ">" + modOpts + '</select></div>' +
      '<div class="wl-field wl-field-grow"><label for="wl-query">Subject</label><input id="wl-query" maxlength="400" autocomplete="off" spellcheck="false" placeholder="name@example.com, a username, a domain…" required' + dis + "></div>" +
      '<div class="wl-field"><label for="wl-interval-new">Check</label><select id="wl-interval-new"' + dis + '><option value="daily">Daily</option><option value="weekly" selected>Weekly</option><option value="manual">Manual</option></select></div>' +
      '<button type="submit" class="primary"' + dis + ">Watch</button></form>";
    const notice = '<p class="wl-notice"><b>Checks run while Lattice is open.</b> Each check is a normal lookup through the same sources, saved to History, one at a time and never alongside a lookup you start. Your Search settings, anonymity and the kill switch apply. Nothing runs while Lattice is closed, and there are no system or email notifications. Unavailable sources stay unknown; candidates stay candidates.</p>';
    const list = !wl.ok ? '<p class="case-note">' + esc(wl.error) + "</p>"
      : watches.length ? '<div class="wl-list">' + watches.map((w) => __lattice_env.watchCard(w, now)).join("") + "</div>"
      : __lattice_env.empty("Nothing watched yet.", "Add a subject above, or choose Watch on a lookup result. Lattice re-checks it on the schedule you pick and shows what is new.");
    const lock = editable ? "" : '<p class="case-note">' + (wl.ok ? "Another Lattice window holds the editing lock, so watches are shown read-only and checks run in that window." : "") + "</p>";
    return head + notice + lock +
      '<section class="insight-panel"><div class="insight-panel-head"><h2>Watch a subject</h2><span>' + watches.length + " watched</span></div><div class=\"insight-panel-body\">" + form + "</div></section>" +
      list +
      '<div class="wl-io"><button type="button" class="secondary" data-watch-export' + (wl.ok && watches.length ? "" : " disabled") + '>Export watchlist</button><label class="secondary wl-import"' + (editable ? "" : ' aria-disabled="true"') + '>Import watchlist<input type="file" accept="application/json,.json" data-watch-import class="sr-only"' + dis + "></label>" +
      '<small>The export holds watched subjects, schedules and their last comparison, not full results. Import adds subjects you are not already watching.</small></div>';
  };

  __lattice_env.bindWatchlist = function bindWatchlist() {
    const M = WM();
    const form = __lattice_env.$("[data-watch-add]");
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const module = __lattice_env.$("#wl-module").value, query = __lattice_env.$("#wl-query").value.trim(), interval = __lattice_env.$("#wl-interval-new").value;
      const r = __lattice_env.addWatch(module, query, null, interval);
      window.LatticeUI?.toast?.(r.ok ? "Watching " + query + ". Checks run while Lattice is open." : r.reason, !r.ok);
      if (r.ok) { __lattice_env.$("#wl-query").value = ""; __lattice_env.render(); }
    });
    __lattice_env.$$("[data-watch-interval]").forEach((s) => s.addEventListener("change", () => {
      const v = s.value;
      updateWatch(s.dataset.watchInterval, (w) => { w.interval = M.INTERVALS[v] !== undefined ? v : w.interval; });
      __lattice_env.render();
      __lattice_env.scheduleWatchTick(1500);
    }));
    __lattice_env.$$("[data-watch-check]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.watchCheck;
      const p = __lattice_env.checkWatch(id);
      __lattice_env.render();
      p.then((r) => { if (r && r.queued) { window.LatticeUI?.toast?.("A lookup is running; the check starts when it finishes."); __lattice_env.render(); } });
    }));
    __lattice_env.$$("[data-watch-remove]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.watchRemove;
      if (!confirm("Stop watching this subject? Its saved History runs are kept.")) return;
      __lattice_env.writeWatchlist((d) => ({ ...d, watches: d.watches.filter((w) => w.id !== id) }));
      __lattice_env.watchState.queue = __lattice_env.watchState.queue.filter((x) => x !== id);
      __lattice_env.updateWatchBadge();
      __lattice_env.render();
    }));
    // Local AI "what changed" summary for the latest check (frontend/features/local-ai.js).
    __lattice_env.$$("[data-watch-ai-out]").forEach((out) => {
      const wl = __lattice_env.readWatchlist(), w = wl.ok ? wl.data.watches.find((x) => x.id === out.dataset.watchAiOut) : null;
      if (w) window.LatticeLocalAI?.restoreWatch?.(out, w);
    });
    __lattice_env.$$("[data-watch-ai]").forEach((b) => b.addEventListener("click", () => {
      const wl = __lattice_env.readWatchlist(), w = wl.ok ? wl.data.watches.find((x) => x.id === b.dataset.watchAi) : null;
      const out = __lattice_env.$$("[data-watch-ai-out]").find((o) => o.dataset.watchAiOut === b.dataset.watchAi);
      if (w && out) window.LatticeLocalAI?.summarizeWatch?.(w, out, b);
    }));
    __lattice_env.$$("[data-watch-changes]").forEach((b) => b.addEventListener("click", () => {
      const wl = __lattice_env.readWatchlist(), w = wl.ok ? wl.data.watches.find((x) => x.id === b.dataset.watchChanges) : null;
      if (!w) return;
      __lattice_env.changeSubject = w.module + "|" + String(w.query).trim().toLowerCase();
      __lattice_env.changeFrom = null; __lattice_env.changeTo = null;
      __lattice_env.setView("changes");
    }));
    __lattice_env.$("[data-watch-export]")?.addEventListener("click", () => {
      let raw = null;
      try { raw = store().getItem(M.KEY); } catch (_) {}
      const blob = new Blob([M.exportFile(raw, Date.now())], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "lattice-watchlist-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
      window.LatticeUI?.toast?.("Watchlist exported");
    });
    __lattice_env.$("[data-watch-import]")?.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) { window.LatticeUI?.toast?.("That file is too large to be a watchlist export.", true); return; }
      file.text().then((text) => {
        let res = null;
        const ok = __lattice_env.writeWatchlist((d) => { res = M.mergeImport(d, text); return res.ok ? res.data : null; });
        window.LatticeUI?.toast?.(ok && res ? "Imported " + res.added + " watch" + (res.added === 1 ? "" : "es") + (res.skipped ? "; " + res.skipped + " already watched" : "") : (res && res.error) || "The watchlist could not be imported.", !ok);
        __lattice_env.render();
        __lattice_env.scheduleWatchTick(1500);
      });
    });
    // Opening the Watchlist marks its news as read; "New" labels stay for
    // this session. News found while it is open keeps its badge until the
    // Watchlist is opened again.
    if (!__lattice_env.watchOpenPending) return;
    __lattice_env.watchOpenPending = false;
    const wl = __lattice_env.readWatchlist();
    if (wl.ok && wl.data.watches.some((w) => w.unread > 0) && __lattice_env.historyLockState === "held") {
      wl.data.watches.forEach((w) => { if (w.unread > 0) __lattice_env.watchState.fresh.add(w.id); });
      __lattice_env.writeWatchlist((d) => { d.watches.forEach((w) => { w.unread = 0; }); return d; });
      __lattice_env.updateWatchBadge();
    }
  };

    return function initializeSection() {
      window.LatticeWatchlist = Object.freeze({
        key: () => WM()?.KEY,
        list: () => { const wl = __lattice_env.readWatchlist(); return wl.ok ? wl.data.watches : []; },
        isWatched: (module, query) => !!__lattice_env.findWatch(module, query),
        add: (module, query, raw, interval) => __lattice_env.addWatch(module, query, raw, interval),
        checkNow: (id) => __lattice_env.checkWatch(id),
        open: () => __lattice_env.setView("watchlist"),
        unread: () => { const wl = __lattice_env.readWatchlist(); return wl.ok && WM() ? WM().unreadCount(wl.data.watches) : 0; },
        isChecking: () => !!__lattice_env.watchState.running,
      });
      // Checks start on load (once this window holds the History lock) and
      // then on a one-minute timer, while Lattice is open.
      __lattice_env.scheduleWatchTick(3000);
      // The Summarize button follows Settings > Local AI.
      window.addEventListener("lattice-local-ai-change", () => __lattice_env.renderWatchlistIfOpen());
      setTimeout(() => __lattice_env.updateWatchBadge(), 0);
    };
  });
})(window.__LatticeFrontend);
