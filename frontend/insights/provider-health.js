// Lattice insights: provider health. Reads /provider-health from the local
// server (availability, latency, error rate, rate-limit state, volume,
// coverage, freshness and 24 hours of history per provider). Measurements are
// taken by the server for requests it carries; browser-only pages have none.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  const STATE_LABEL = { healthy: "Healthy", degraded: "Degraded", down: "Down", "rate-limited": "Rate-limited", unknown: "No data" };
  const pct = (v) => v == null ? "—" : Math.round(v * 100) + "%";
  const ms = (v) => v == null ? "—" : v < 1000 ? v + " ms" : (v / 1000).toFixed(1) + " s";
  const ago = (t) => { if (!t) return "never"; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + " s ago" : s < 3600 ? Math.round(s / 60) + " min ago" : Math.round(s / 3600) + " h ago"; };

  __lattice_env.healthSpark = function healthSpark(history) {
    const max = Math.max(1, ...history.map((h) => h.requests));
    const w = 120, h = 26, bw = w / history.length;
    return '<svg class="ph-spark" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="Requests per hour, last 24 hours">' + history.map((b, i) => {
      const total = b.requests / max * (h - 2), err = b.errors / max * (h - 2);
      return '<rect x="' + (i * bw + 0.5).toFixed(1) + '" y="' + (h - total).toFixed(1) + '" width="' + Math.max(1, bw - 1).toFixed(1) + '" height="' + total.toFixed(1) + '" class="ph-bar"/>' +
        (err ? '<rect x="' + (i * bw + 0.5).toFixed(1) + '" y="' + (h - err).toFixed(1) + '" width="' + Math.max(1, bw - 1).toFixed(1) + '" height="' + err.toFixed(1) + '" class="ph-bar-err"/>' : "");
    }).join("") + "</svg>";
  };

  __lattice_env.healthRows = function healthRows(data) {
    const esc = __lattice_env.esc;
    if (!data.providers.length) return '<p class="case-note" data-health-empty>No provider requests have gone through the local server since it started. Run a lookup and come back.</p>';
    return '<div class="ph-table-wrap"><table class="ph-table"><thead><tr><th>Provider</th><th>State</th><th>Availability</th><th>Latency p50 / p95</th><th>Error rate</th><th>Rate limit</th><th>Requests 1 h / 24 h</th><th>Coverage</th><th>Last good answer</th><th>Last 24 h</th></tr></thead><tbody>' +
      data.providers.map((p) => {
        const errs = Object.entries(p.errorsByClass || {}).map(([k, v]) => k.replace(/_/g, " ") + " " + v).join(", ");
        return '<tr data-health-provider="' + esc(p.provider) + '"><th scope="row">' + esc(p.provider) + (p.hosts.length ? '<small>' + esc(p.hosts.slice(0, 2).join(", ")) + "</small>" : "") + "</th>" +
          '<td><span class="ph-state ph-' + esc(p.state) + '">' + esc(STATE_LABEL[p.state] || p.state) + "</span>" + (p.circuit && p.circuit.state === "open" ? '<small>Skipped for ' + Math.ceil(p.circuit.retryInMs / 1000) + " s after repeated failures</small>" : "") + "</td>" +
          "<td>" + pct(p.availability) + "</td><td>" + ms(p.latencyMs.p50) + " / " + ms(p.latencyMs.p95) + "</td>" +
          "<td>" + pct(p.errorRate) + (errs ? "<small>" + esc(errs) + "</small>" : "") + "</td>" +
          "<td>" + (p.rateLimit.limited ? "Limited, retry in " + Math.ceil(p.rateLimit.retryInMs / 1000) + " s" : p.rateLimit.hits ? "OK (" + p.rateLimit.hits + " hits)" : "OK") + "</td>" +
          "<td>" + p.volume.lastHour + " / " + p.volume.last24h + "</td>" +
          "<td>" + (p.coverage.answered ? pct(p.coverage.ratio) + "<small>" + p.coverage.withData + " with data, " + p.coverage.empty + " empty</small>" : "—") + "</td>" +
          "<td>" + esc(ago(p.freshness.lastSuccessAt)) + (p.freshness.stale ? "<small>Stale</small>" : "") + "</td>" +
          "<td>" + __lattice_env.healthSpark(p.history) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  };

  __lattice_env.healthView = function healthView() {
    return __lattice_env.header("Provider health", "How each source has behaved since Lattice started: availability, speed, errors, rate limits and how often it returned data.") +
      '<div class="insight-panel"><div class="insight-panel-head"><h2>Sources</h2><span data-health-updated class="is-pulsing">Loading…</span></div><div class="insight-panel-body" data-health-body><p class="case-note">Loading provider health…</p></div>' +
      '<div class="insight-panel-body ph-foot"><button type="button" class="secondary" data-health-refresh>Refresh</button><p class="case-note">A source that is down or rate-limited makes its results unknown, never negative. Lattice retries temporary failures with backoff and briefly skips a source after repeated failures so one provider cannot stall a run.</p></div></div>';
  };

  __lattice_env.bindHealth = function bindHealth() {
    const body = __lattice_env.$("[data-health-body]"), stamp = __lattice_env.$("[data-health-updated]");
    if (!body) return;
    const load = async () => {
      if (!__lattice_env.$("[data-health-body]")) return;
      if (!window.LatticeRuntime?.hasLocalBackend?.(document, location)) {
        body.innerHTML = '<p class="case-note" data-health-empty>Provider health is measured by the local Lattice server. This page is running without it, so requests go straight from the browser and are not measured. Start Lattice with start.bat or start.sh to see it.</p>';
        stamp.classList.remove("is-pulsing"); stamp.textContent = "Not available";
        return;
      }
      try {
        const r = await fetch("/provider-health", { headers: { Accept: "application/json" }, cache: "no-store" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const data = await r.json();
        body.innerHTML = __lattice_env.healthRows(data);
        stamp.classList.remove("is-pulsing"); stamp.textContent = data.providers.length + " sources · updated " + new Date(data.generatedAt).toLocaleTimeString();
      } catch (_) {
        body.innerHTML = '<p class="case-note" data-health-error>Provider health could not be read from the local server. Lookups are not affected.</p>';
        stamp.classList.remove("is-pulsing"); stamp.textContent = "Unavailable";
      }
    };
    __lattice_env.$("[data-health-refresh]")?.addEventListener("click", load);
    load();
    clearInterval(__lattice_env.healthTimer);
    __lattice_env.healthTimer = setInterval(() => { if (__lattice_env.activeView === "health" && !document.hidden) load(); else if (__lattice_env.activeView !== "health") clearInterval(__lattice_env.healthTimer); }, 15000);
  };
    return function initializeSection() {};
  });
})(window.__LatticeFrontend);
