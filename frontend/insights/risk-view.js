// Lattice Risk Intelligence view. Private shared state is supplied at initialization.
// Same model as the earlier Risk Score (configurable, explainable, matched signals only), redesigned:
// subject brief, category breakdown, scoring profiles, tier thresholds, rule editor and a subject queue.
(function (loader) {
  loader.register("insights", function (__lattice_env) {
    "use strict";

  const TIER_CLASS = { Low: "low", Moderate: "moderate", Elevated: "elevated", High: "high" };
  const tierClass = (level) => TIER_CLASS[level] || "unscored";

  __lattice_env.riskCategoryTotals = function riskCategoryTotals(score) {
    const totals = __lattice_env.RISK_CATEGORIES.map((c) => ({ ...c, points: 0, hits: 0 }));
    (score?.hits || []).forEach((h) => {
      const c = totals.find((x) => x.rules.includes(h.id));
      if (c) { c.points += Number(h.points || 0); c.hits += 1; }
    });
    return totals;
  };

  __lattice_env.riskCoverageCounts = function riskCoverageCounts(r) {
    const c = r?.coverage || {};
    const n = (x) => (__lattice_env.hasNumericValue(x) && Number(x) >= 0 ? Number(x) : 0);
    return { data: n(c.succeeded ?? r?.data), empty: n(c.empty ?? r?.empty), failed: n(c.failed ?? r?.unavailable), notRun: n(c.notRun ?? r?.notChecked) };
  };

  __lattice_env.risk = function risk() {
    const esc = __lattice_env.esc;
    const r = __lattice_env.latest(),
      score = r?.score,
      numeric = score?.scored ? score.score : null,
      level = score?.scored ? score.level : null,
      tiers = __lattice_env.riskTiers || __lattice_env.DEFAULT_TIERS,
      profile = __lattice_env.activeRiskProfile(),
      enabledCount = __lattice_env.RULES.filter((x) => __lattice_env.ruleState(x).enabled).length,
      moduleLabel = r ? __lattice_env.modulesById[r.module]?.label || r.module : "";
    const rawTotal = (score?.hits || []).reduce((s, h) => s + Number(h.points || 0), 0);

    // ---- Subject brief (hero) ----
    const cov = r ? __lattice_env.riskCoverageCounts(r) : null;
    const covTotal = cov ? cov.data + cov.empty + cov.failed + cov.notRun : 0;
    const covBar = cov && covTotal
      ? '<div class="ri-coverage-bar" role="img" aria-label="' + esc(cov.data + " data, " + cov.empty + " empty, " + cov.failed + " unavailable, " + cov.notRun + " not run") + '">' +
        [["data", cov.data], ["empty", cov.empty], ["failed", cov.failed], ["notrun", cov.notRun]]
          .filter((x) => x[1] > 0)
          .map((x) => '<span class="ri-cov-' + x[0] + '" style="flex:' + x[1] + '"></span>').join("") +
        '</div><div class="ri-coverage-legend"><span><i class="ri-cov-data"></i>' + cov.data + ' data</span><span><i class="ri-cov-empty"></i>' + cov.empty + ' empty</span><span><i class="ri-cov-failed"></i>' + cov.failed + ' unavailable</span><span><i class="ri-cov-notrun"></i>' + cov.notRun + ' not run</span></div>'
      : "";
    const dialPct = numeric === null ? 0 : Math.max(0, Math.min(100, numeric));
    const hero =
      '<section class="risk-hero ri-brief ri-tier-' + tierClass(level) + '">' +
        '<div class="ri-dial" style="--ri-pct:' + dialPct + '">' +
          '<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ri-dial-track" cx="60" cy="60" r="52"/><circle class="ri-dial-fill" cx="60" cy="60" r="52" pathLength="100"/></svg>' +
          '<div class="ri-dial-value"><strong>' + (numeric === null ? "—" : numeric) + '</strong><small>/ 100</small></div>' +
        '</div>' +
        '<div class="ri-brief-body">' +
          '<div class="ri-brief-kicker"><span>' + (r ? esc(moduleLabel).toUpperCase() : "NO SUBJECT") + '</span>' +
            (r ? '<span>' + esc(new Date(r.at).toLocaleString()) + '</span>' : "") +
            '<span>Profile: ' + esc(profile.label) + '</span></div>' +
          '<h2' + (r?.query ? ' class="ri-brief-subject" title="' + esc(r.query) + '"' : '') + '>' + esc(r?.query || "Run a module to assess a subject") +
            (r && __lattice_env.viewOnlyResult ? ' <small>· restored pin (view only; no new lookup)</small>' : "") + '</h2>' +
          '<div class="ri-brief-verdict"><span class="ri-tier-chip ri-chip-' + tierClass(level) + '">' + esc(level || (r ? score?.level || "Not scored" : "Waiting")) + '</span>' +
            (score?.scored ? '<span class="ri-brief-hits">' + score.hits.length + ' signal' + (score.hits.length === 1 ? "" : "s") + ' matched · ' + rawTotal + ' raw pts' + (rawTotal > 100 ? " (capped at 100)" : "") + '</span>' : "") +
            // Why? breakdown (shared/score-explain.js): matched rules, the cap, unknown checks.
            (r && score && window.LatticeScoreExplain ? window.LatticeScoreExplain.html(window.LatticeScoreExplain.fromRisk(score, { tiers, profile: profile.label })) : "") + '</div>' +
          '<p>' + (r
            ? score?.scored ? esc(score.reason) : esc((score?.level || "Not scored") + ". " + (score?.reason || ""))
            : "Run Username, Email, Phone, IP / Domain, or Image to create a score.") + '</p>' +
          (r ? '<div class="ri-coverage"><div class="ri-label">Source coverage</div>' + covBar +
            '<p class="risk-coverage"><b>Coverage:</b> ' + esc(__lattice_env.coverage(r)) + '<br><span>Limited checks are not a comprehensive assessment; unavailable and not-run checks remain unknown.</span></p></div>' : "") +
        '</div>' +
      '</section>';

    // ---- Category breakdown ----
    const cats = __lattice_env.riskCategoryTotals(score);
    const catMax = Math.max(1, ...cats.map((c) => c.points));
    const stack = score?.scored && rawTotal > 0
      ? '<div class="ri-stack" role="img" aria-label="Score contribution by category">' +
        cats.filter((c) => c.points > 0).map((c) => '<span class="ri-cat-' + c.id + '" style="flex:' + c.points + '" title="' + esc(c.label + ": " + c.points + " pts") + '"></span>').join("") + '</div>'
      : '<div class="ri-stack is-empty"></div>';
    const breakdown =
      '<div class="insight-panel ri-breakdown"><div class="insight-panel-head"><h2>Signal breakdown</h2><span>By category</span></div><div class="insight-panel-body">' + stack +
      '<div class="ri-cat-rows">' + cats.map((c) =>
        '<div class="ri-cat-row' + (c.points ? "" : " is-zero") + '"><span class="ri-cat-swatch ri-cat-' + c.id + '"></span><span class="ri-cat-name">' + esc(c.label) + '</span>' +
        '<span class="ri-cat-track"><span class="ri-cat-' + c.id + '" style="width:' + Math.round((c.points / catMax) * 100) + '%"></span></span>' +
        '<b>' + c.points + '</b><small>' + c.hits + ' hit' + (c.hits === 1 ? "" : "s") + '</small></div>').join("") +
      '</div></div></div>';

    // ---- Drivers ----
    const maxPts = Math.max(1, ...(score?.drivers || []).map((d) => Number(d.points || 0)));
    const drivers = score?.drivers?.length
      ? '<div class="risk-list">' + score.drivers.map((d) =>
          '<div class="risk-driver' + (d.matchedRule ? "" : " is-context") + '"><div class="ri-driver-copy"><b>' + esc(d.label) + '</b><span>' +
          esc([d.source, d.observation].filter(Boolean).join(" · ")) + '</span>' +
          (d.matchedRule ? '<span class="ri-driver-bar"><span class="ri-cat-' + esc(d.category || __lattice_env.categoryOf(d.ruleId).id) + '" style="width:' + Math.round((Number(d.points || 0) / maxPts) * 100) + '%"></span></span>' : "") +
          '</div><strong>' + (d.matchedRule ? "+" + d.points : "Not scored") + '</strong></div>').join("") + '</div>'
      : __lattice_env.empty(
          score?.scored ? "No matched signals." : esc(score?.level || "Not scored — insufficient data"),
          score?.scored ? "No configured signal matched the current result." : esc(score?.reason || "Unavailable or not-run checks do not imply low risk."),
        );

    // ---- Tier thresholds ----
    const bands = [["Low", 0, tiers.moderate], ["Moderate", tiers.moderate, tiers.elevated], ["Elevated", tiers.elevated, tiers.high], ["High", tiers.high, 100]];
    const tierPanel =
      '<div class="insight-panel ri-tiers"><div class="insight-panel-head"><h2>Tier thresholds</h2><span>0–100</span></div><div class="insight-panel-body">' +
      '<div class="ri-band">' + bands.map((b) => '<span class="ri-band-' + tierClass(b[0]) + '" style="flex:' + Math.max(1, b[2] - b[1]) + '"><em>' + b[0] + '</em></span>').join("") +
        (numeric === null ? "" : '<i class="ri-band-marker" style="left:' + dialPct + '%" aria-label="Current score ' + numeric + '"></i>') + '</div>' +
      '<div class="ri-tier-inputs">' + [["moderate", "Moderate from"], ["elevated", "Elevated from"], ["high", "High from"]].map((t) =>
        '<label><span>' + t[1] + '</span><input type="number" min="1" max="100" step="1" data-risk-tier="' + t[0] + '" value="' + tiers[t[0]] + '"></label>').join("") +
      '</div><p class="insight-footnote">Tiers only label the score; they never change which signals match. Higher means more configured review signals matched, not proof of identity, intent, wrongdoing, or safety.</p></div></div>';

    // ---- Scoring profiles ----
    const profiles =
      '<div class="ri-profiles" role="group" aria-label="Scoring profile">' + __lattice_env.RISK_PROFILES.map((p) =>
        '<button type="button" class="ri-profile' + (p.id === profile.id ? " is-active" : "") + '" data-risk-profile="' + p.id + '" aria-pressed="' + (p.id === profile.id) + '"><b>' + esc(p.label) + '</b><small>' + esc(p.note) + '</small></button>').join("") +
      (profile.id === "custom" ? '<span class="ri-profile is-custom" aria-current="true"><b>Custom</b><small>Your own weights.</small></span>' : "") + '</div>';

    // ---- Rule editor (grouped by module; category tag on each row) ----
    const groups = [...new Set(__lattice_env.RULES.map((x) => x.module))].map((module) => {
      const rs = __lattice_env.RULES.filter((x) => x.module === module),
        label = module === "all" ? "All modules" : __lattice_env.modulesById[module]?.label || module;
      return '<details class="risk-rule-group"><summary>' + esc(label) + ' <span>' + rs.filter((x) => __lattice_env.ruleState(x).enabled).length + ' of ' + rs.length + ' enabled</span></summary><div class="risk-rule-list">' +
        rs.map((x) => {
          const st = __lattice_env.ruleState(x), hit = score?.hits?.some((h) => h.id === x.id), cat = __lattice_env.categoryOf(x.id);
          return '<div class="risk-rule-row ' + (st.enabled ? "" : "is-disabled") + '" data-rule-search="' + esc((x.title + " " + x.condition + " " + cat.label + " " + label).toLowerCase()) + '">' +
            '<input type="checkbox" data-risk-rule-enabled="' + x.id + '" ' + (st.enabled ? "checked" : "") + ' aria-label="Enable ' + esc(x.title) + '">' +
            '<div class="risk-rule-copy"><b>' + esc(x.title) + (hit ? '<span class="risk-rule-hit">matched</span>' : "") + '</b><small>' + esc(x.condition) + '</small>' +
            '<span class="ri-rule-cat"><i class="ri-cat-swatch ri-cat-' + cat.id + '"></i>' + esc(cat.label) + (st.points !== x.points ? ' · default ' + x.points : "") + '</span></div>' +
            '<div class="risk-rule-points"><input type="range" min="0" max="100" step="1" value="' + st.points + '" data-risk-rule-slider="' + x.id + '" aria-label="Weight slider for ' + esc(x.title) + '"' + (st.enabled ? "" : " disabled") + '>' +
            '<input type="number" data-risk-rule-points="' + x.id + '" min="0" max="100" step="1" value="' + st.points + '" aria-label="Points for ' + esc(x.title) + '"><span>pts</span></div></div>';
        }).join("") + '</div></details>';
    }).join("");
    const rulesPanel =
      '<div class="insight-panel risk-rules-panel"><div class="insight-panel-head risk-rules-head"><div><h2>Scoring model</h2><p>' + enabledCount + ' of ' + __lattice_env.RULES.length + ' rules enabled · changes stay on this device</p></div>' +
      '<div class="ri-model-actions"><input type="search" class="ri-rule-search" data-risk-rule-search placeholder="Filter rules" aria-label="Filter rules"><button type="button" class="secondary" data-risk-export>Export model</button><button type="button" class="secondary" data-risk-reset>Reset defaults</button></div></div>' +
      '<div class="insight-panel-body">' + profiles + '<div class="risk-rule-groups">' + groups + '</div>' +
      '<p class="risk-rule-note">Rules inspect structured provider fields and values. Source availability alone never adds points; unavailable and not-run checks are unknown, not low risk. Providers and rules can overlap; the score is not a count of incidents or a probability. ' +
      (__lattice_env.currentRawResult ? "Changes recalculate the current in-memory result; other saved rows retain their recorded score." : "The selected History summary retains its recorded score and matched-rule markers from the lookup; the full original result is unavailable, so changes cannot recalculate it. Controls show current settings, which may differ from the recorded score.") +
      '</p></div></div>';

    // ---- Subject queue: recent subjects ranked by recorded score ----
    const queueRows = __lattice_env.runs.slice(-25).reverse()
      .sort((a, b) => (b.score?.scored ? b.score.score : -1) - (a.score?.scored ? a.score.score : -1));
    const queue = queueRows.length
      ? '<table class="lattice-run-table ri-queue"><thead><tr><th>Subject</th><th>Module</th><th>Score</th><th>Tier</th></tr></thead><tbody>' +
        queueRows.map((x) => {
          const s = x.score?.scored ? x.score.score : null;
          return '<tr' + (x.id === r?.id ? ' class="is-current"' : "") + '><td><button type="button" class="secondary" data-select-run="' + esc(x.id) + '">' + esc(x.query) + '</button></td>' +
            '<td>' + esc(__lattice_env.modulesById[x.module]?.label || x.module) + '</td>' +
            '<td><span class="ri-queue-score"><span class="ri-queue-bar"><span class="ri-fill-' + tierClass(x.score?.level) + '" style="width:' + (s || 0) + '%"></span></span>' + (s === null ? "—" : s) + '</span></td>' +
            '<td><span class="ri-tier-chip ri-chip-' + tierClass(x.score?.scored ? x.score.level : null) + '">' + esc(x.score?.scored ? x.score.level : "Not scored") + '</span></td></tr>';
        }).join("") + '</tbody></table>'
      : __lattice_env.empty("No scores yet.", "Run a lookup to build local history.");

    return (
      __lattice_env.header(
        "Risk Intelligence",
        "Configurable, explainable review priority for each subject, built from matched signals. It is not proof of identity, wrongdoing, or safety.",
      ) +
      hero +
      '<div class="risk-columns ri-grid"><div class="insight-panel ri-drivers"><div class="insight-panel-head"><h2>Score drivers</h2><span>Matched signals only</span></div><div class="insight-panel-body">' + drivers + '</div></div>' +
      breakdown + '</div>' +
      tierPanel +
      rulesPanel +
      '<div class="insight-panel"><div class="insight-panel-head"><h2>Subject queue</h2><span>Recent subjects, highest score first</span></div><div class="insight-panel-body">' + queue +
      '<p class="insight-footnote">Saved rows show the score recorded at lookup time. Run a subject again to score it under the current model.</p></div></div>'
    );
  };

  __lattice_env.recalculateCurrentRun = function recalculateCurrentRun() {
    if (!__lattice_env.currentRawResult || !__lattice_env.currentRun) return;
    __lattice_env.currentRun = { ...__lattice_env.currentRun, score: __lattice_env.scoreRaw(__lattice_env.currentRawResult) };
    if (!__lattice_env.viewOnlyResult && __lattice_env.prefs().saveHistory && __lattice_env.canChangeHistory() && __lattice_env.runs.length && __lattice_env.runs[__lattice_env.runs.length - 1]?.id === __lattice_env.currentRun.id) {
      __lattice_env.runs[__lattice_env.runs.length - 1] = __lattice_env.sanitizeRun(__lattice_env.currentRun, __lattice_env.prefs());
      __lattice_env.save();
    }
  };

  __lattice_env.bindRiskRuleControls = function bindRiskRuleControls() {
    const commit = () => { __lattice_env.saveRiskRules(); __lattice_env.recalculateCurrentRun(); __lattice_env.render(); };
    const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
    __lattice_env.$$("[data-risk-rule-enabled]").forEach((input) =>
      input.addEventListener("change", () => {
        __lattice_env.riskRules[input.dataset.riskRuleEnabled].enabled = input.checked;
        commit();
      }),
    );
    __lattice_env.$$("[data-risk-rule-points]").forEach((input) =>
      input.addEventListener("change", () => {
        const n = Number(input.value);
        if (Number.isFinite(n)) __lattice_env.riskRules[input.dataset.riskRulePoints].points = clamp(n);
        commit();
      }),
    );
    __lattice_env.$$("[data-risk-rule-slider]").forEach((slider) => {
      const id = slider.dataset.riskRuleSlider;
      slider.addEventListener("input", () => {
        const box = __lattice_env.$('[data-risk-rule-points="' + id + '"]');
        if (box) box.value = slider.value;
      });
      slider.addEventListener("change", () => {
        __lattice_env.riskRules[id].points = clamp(Number(slider.value));
        commit();
      });
    });
    __lattice_env.$$("[data-risk-profile]").forEach((b) =>
      b.addEventListener("click", () => { if (__lattice_env.applyRiskProfile(b.dataset.riskProfile)) { __lattice_env.recalculateCurrentRun(); __lattice_env.render(); } }),
    );
    __lattice_env.$$("[data-risk-tier]").forEach((input) =>
      input.addEventListener("change", () => {
        __lattice_env.riskTiers = __lattice_env.normalizeTiers({ ...__lattice_env.riskTiers, [input.dataset.riskTier]: Number(input.value) });
        __lattice_env.saveRiskTiers();
        __lattice_env.recalculateCurrentRun();
        __lattice_env.render();
      }),
    );
    const search = __lattice_env.$("[data-risk-rule-search]");
    if (search)
      search.addEventListener("input", () => {
        const q = search.value.trim().toLowerCase();
        __lattice_env.$$(".risk-rule-group").forEach((g) => {
          let any = false;
          g.querySelectorAll("[data-rule-search]").forEach((row) => {
            const show = !q || row.dataset.ruleSearch.includes(q);
            row.hidden = !show;
            any = any || show;
          });
          g.hidden = !any;
          if (q) g.open = any;
        });
      });
    const exp = __lattice_env.$("[data-risk-export]");
    if (exp)
      exp.addEventListener("click", () => {
        const model = {
          format: "lattice-risk-model", version: 1, exportedAt: new Date().toISOString(),
          tiers: __lattice_env.riskTiers,
          rules: __lattice_env.RULES.map((x) => ({ id: x.id, module: x.module, category: __lattice_env.categoryOf(x.id).id, title: x.title, ...__lattice_env.ruleState(x), defaultPoints: x.points })),
        };
        const blob = new Blob([JSON.stringify(model, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "lattice-risk-model.json";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    const reset = __lattice_env.$("[data-risk-reset]");
    if (reset)
      reset.addEventListener("click", () => {
        __lattice_env.riskRules = {};
        __lattice_env.RULES.forEach((x) => (__lattice_env.riskRules[x.id] = { enabled: true, points: x.points }));
        __lattice_env.riskTiers = { ...__lattice_env.DEFAULT_TIERS };
        __lattice_env.saveRiskRules();
        __lattice_env.saveRiskTiers();
        __lattice_env.recalculateCurrentRun();
        __lattice_env.render();
      });
  };
    return function initializeSection() {

    };
  });
})(window.__LatticeFrontend);
