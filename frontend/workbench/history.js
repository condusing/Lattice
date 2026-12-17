// Lattice workbench section: the History list. Private shared state is
// supplied at initialization.
// Saved lookups are shown as a timeline grouped by day. Each row carries the
// module (icon and label), the query, the result summary (returned and
// unknown counts), its status and time, and the actions Open, Rerun, Pin
// and Delete. Pinned lookups are listed first. A segmented control filters
// by module; the search field and status menu filter further.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

  const PIN_KEY = "lattice.historyPins.v1";
  const RERUN = ["username", "email", "phone", "ip", "crypto"];
  const store = () => window.LatticeStore || window.localStorage;
  __lattice_env.historyModule = "";

  __lattice_env.historyRows = function historyRows() {
    return (window.LatticeInsights?.getRuns?.() || []).slice().reverse();
  };

  __lattice_env.historyPins = function historyPins() {
    try {
      const v = JSON.parse(store().getItem(PIN_KEY) || "[]");
      return Array.isArray(v) ? v.map(String) : [];
    } catch (_) { return []; }
  };
  __lattice_env.toggleHistoryPin = function toggleHistoryPin(id) {
    const key = String(id), pins = __lattice_env.historyPins(), on = !pins.includes(key);
    const known = new Set(__lattice_env.historyRows().map((r) => String(r.id)));
    const next = (on ? [key].concat(pins) : pins.filter((x) => x !== key)).filter((x) => known.has(x)).slice(0, 200);
    try { if (next.length) store().setItem(PIN_KEY, JSON.stringify(next)); else store().removeItem(PIN_KEY); } catch (_) { window.LatticeUI?.toast?.("Could not save the pin.", true); }
    return on;
  };

  const count = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
  const when = (r) => { const t = Number(r?.at); return Number.isFinite(t) && t > 0 ? new Date(t) : null; };
  const dayKey = (d) => (d ? d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate() : "unknown");
  function dayLabel(d) {
    if (!d) return "Date unknown";
    const today = new Date(), y = new Date(); y.setDate(today.getDate() - 1);
    if (dayKey(d) === dayKey(today)) return "Today";
    if (dayKey(d) === dayKey(y)) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
  }
  const timeLabel = (d) => (d ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "—");
  const modLabel = (id) => __lattice_env.mods.find((x) => x.id === id)?.label || id || "Lookup";

  function moduleChip(id) {
    const chip = __lattice_env.node("span", "ht-mod ht-mod-" + (id || "unknown"));
    if (__lattice_env.icons?.[id]) {
      const ico = __lattice_env.svg(id);
      ico.className = "ht-ico";
      chip.append(ico);
    }
    chip.append(__lattice_env.node("span", null, modLabel(id)));
    return chip;
  }

  function renderSeg(all) {
    const seg = __lattice_env.$("history-module-seg");
    if (!seg) return;
    const counts = {};
    all.forEach((r) => { counts[r.module] = (counts[r.module] || 0) + 1; });
    const ids = __lattice_env.mods.map((m) => m.id).filter((id) => counts[id]);
    if (__lattice_env.historyModule && !ids.includes(__lattice_env.historyModule)) __lattice_env.historyModule = "";
    seg.replaceChildren();
    seg.hidden = ids.length < 2;
    [""].concat(ids).forEach((id) => {
      const b = __lattice_env.node("button", "ht-seg-btn");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.historyModule = id;
      const on = __lattice_env.historyModule === id;
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      if (id && __lattice_env.icons?.[id]) { const ico = __lattice_env.svg(id); ico.className = "ht-ico"; b.append(ico); }
      b.append(__lattice_env.node("span", null, id ? modLabel(id) : "All"), __lattice_env.node("small", null, String(id ? counts[id] : all.length)));
      b.addEventListener("click", () => { __lattice_env.historyModule = id; __lattice_env.renderHistory(); document.querySelector('#history-module-seg [aria-checked="true"]')?.focus?.(); });
      b.addEventListener("keydown", (e) => {
        if (!["ArrowRight", "ArrowLeft"].includes(e.key)) return;
        e.preventDefault();
        const all2 = [...seg.querySelectorAll("button")], i = all2.indexOf(b);
        const next = all2[(i + (e.key === "ArrowRight" ? 1 : all2.length - 1)) % all2.length];
        next.click(); seg.querySelector('[aria-checked="true"]')?.focus();
      });
      seg.append(b);
    });
  }

  function historyRow(r, pinned) {
    const d = when(r), label = String(r.query || modLabel(r.module));
    const item = __lattice_env.node("article", "history-row ht-row" + (pinned ? " ht-pinned" : ""));
    item.dataset.runId = String(r.id || "");
    const time = __lattice_env.node("time", "ht-time", timeLabel(d));
    if (d) { time.dateTime = d.toISOString(); time.title = d.toLocaleString(); }
    const dot = __lattice_env.node("span", "ht-dot");
    dot.setAttribute("aria-hidden", "true");
    const card = __lattice_env.node("div", "ht-card");
    const main = __lattice_env.node("div", "ht-main");
    const top = __lattice_env.node("div", "ht-top");
    const query = __lattice_env.node("strong", "ht-query", label);
    query.title = label;
    top.append(moduleChip(r.module), query);
    const meta = __lattice_env.node("div", "ht-meta");
    const found = count(r.data), unknown = count(r.unavailable);
    const stat = (n, word, cls) => __lattice_env.node("span", "ht-count " + cls, n === null ? "? " + word : n + " " + word);
    meta.append(
      stat(found, "returned", "ht-found" + (found ? " is-some" : "")),
      stat(unknown, "unknown", "ht-unknown" + (unknown ? " is-some" : "")),
      __lattice_env.node("span", "ht-meta-time", d ? d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Time unknown"),
    );
    main.append(top, meta);
    const statusText = String(r.status || "unknown").replace(/_/g, " ").toLowerCase();
    const status = __lattice_env.node("span", "history-status" + (["partial", "unavailable", "invalid", "cancelled"].includes(statusText) ? " warning" : ""), statusText);

    const actions = __lattice_env.node("div", "history-row-actions ht-actions");
    const btn = (text, cls, aria) => { const b = __lattice_env.node("button", "ht-btn " + cls, text); b.type = "button"; if (aria) b.setAttribute("aria-label", aria); return b; };
    const open = btn("Open", "ht-open", "Review findings for " + label);
    open.disabled = !r.id;
    open.addEventListener("click", () => window.LatticeInsights?.selectSavedRun?.(r.id, "findings"));
    const canRerun = RERUN.includes(r.module) && !!r.query && !/…$/.test(String(r.query));
    const rerun = btn("Rerun", "ht-rerun", "Run " + label + " again in " + modLabel(r.module));
    rerun.disabled = !canRerun;
    if (!canRerun) rerun.title = "Rerun needs the original input; open the module and paste it.";
    rerun.addEventListener("click", () => {
      if (window.LatticeWorkbench?.isRunning?.()) { window.LatticeUI?.toast?.("Wait for the current lookup to finish.", true); return; }
      window.LatticeUI?.pivotTo?.(r.module, String(r.query), { run: true });
    });
    const pin = btn(pinned ? "Unpin" : "Pin", "ht-pin", (pinned ? "Unpin " : "Pin ") + label);
    pin.setAttribute("aria-pressed", pinned ? "true" : "false");
    pin.disabled = !r.id;
    pin.addEventListener("click", () => { __lattice_env.toggleHistoryPin(r.id); __lattice_env.renderHistory(); });
    const del = btn("Delete", "ht-delete", "Delete " + label + " from history");
    del.addEventListener("click", () => {
      if (!confirm("Delete this history entry? This does not clear API keys.")) return;
      window.LatticeInsights?.deleteHistoryEntry?.(r);
      __lattice_env.renderHistory();
    });
    actions.append(open, rerun, pin, del);
    card.append(main, status, actions);
    item.append(time, dot, card);
    return item;
  }

  function group(title, sub, rows, cls) {
    const sec = __lattice_env.node("section", "ht-day" + (cls ? " " + cls : ""));
    const h = __lattice_env.node("h3", "ht-day-title", title);
    h.append(__lattice_env.node("span", null, sub));
    const list = __lattice_env.node("div", "ht-list");
    rows.forEach((x) => list.append(x));
    sec.append(h, list);
    return sec;
  }

  __lattice_env.renderHistory = function renderHistory() {
    const summary = __lattice_env.$("history-summary"),
      list = __lattice_env.$("history-list");
    if (!summary || !list) return;
    const all = __lattice_env.historyRows();
    renderSeg(all);
    const fq = (__lattice_env.$("history-filter")?.value || "").trim().toLowerCase(),
      fm = __lattice_env.historyModule || "",
      fs = __lattice_env.$("history-status-filter")?.value || "";
    const rows = all.filter((r) => (!fq || String(r.query || "").toLowerCase().includes(fq)) && (!fm || r.module === fm) && (!fs || String(r.status || "").toLowerCase() === fs));
    const pins = __lattice_env.historyPins();
    summary.textContent = all.length
      ? `${all.length} lookup${all.length === 1 ? "" : "s"} saved on this device` + (pins.length ? ` · ${pins.filter((id) => all.some((r) => String(r.id) === id)).length} pinned` : "") + (rows.length !== all.length ? ` · showing ${rows.length}` : "")
      : "No searches saved yet. Run a lookup and it will appear here.";
    list.replaceChildren();
    if (!rows.length && all.length) {
      list.append(__lattice_env.node("div", "history-empty", "No saved searches match these filters."));
      return;
    }
    if (!rows.length) {
      list.append(__lattice_env.node("div", "history-empty", "Your search history starts here."));
      return;
    }
    const pinnedRows = rows.filter((r) => r.id && pins.includes(String(r.id)));
    if (pinnedRows.length) list.append(group("Pinned", pinnedRows.length + "", pinnedRows.map((r) => historyRow(r, true)), "ht-day-pinned"));
    const days = new Map();
    rows.filter((r) => !pinnedRows.includes(r)).forEach((r) => {
      const d = when(r), k = dayKey(d);
      if (!days.has(k)) days.set(k, { label: dayLabel(d), rows: [] });
      days.get(k).rows.push(r);
    });
    days.forEach((g) => list.append(group(g.label, g.rows.length + " lookup" + (g.rows.length === 1 ? "" : "s"), g.rows.map((r) => historyRow(r, false)))));
  };
    return function initializeSection() {
    for (const id of ["history-filter", "history-status-filter"]) {
      const el = __lattice_env.$(id);
      if (el) el.addEventListener(id === "history-filter" ? "input" : "change", () => __lattice_env.renderHistory());
    }

  __lattice_env.nice = (s) =>
    String(s)
      .replace(/([a-z\d])([A-Z])/g, "$1 $2")
      .replace(/[_-]/g, " ")
      .replace(/^./, (c) => c.toUpperCase());

  window.LatticeHistory = window.LatticeHistory || {};

  window.LatticeHistory.render = __lattice_env.renderHistory;
    };
  });
})(window.__LatticeFrontend);
