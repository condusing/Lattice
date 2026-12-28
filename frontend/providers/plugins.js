// Lattice engine section: enabled plugins as lookup sources.
// Plugins run on the local server only (server/plugins.cjs), in a sandbox,
// and only after the user enabled each one in Settings > Plugins. Each
// plugin answer is one source record; a failure is unavailable (unknown,
// never a negative) and nothing a plugin returns is treated as identity.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  const MODULES = { username: "username", email: "email", phone: "phone", crypto: "crypto" };

  // The manifest module a lookup maps to, and the target sent to it.
  function target(ctx) {
    if (typeof ctx.query !== "string" || !ctx.query) return null;
    if (MODULES[ctx.module]) return { module: MODULES[ctx.module], query: ctx.query };
    if (ctx.module === "ip") {
      try { const n = __lattice_env.parseNetwork(ctx.query); return { module: n.type === "ip" ? "network" : "domain", query: n.host }; }
      catch (_) { return null; }
    }
    return null;
  }

  async function api(method, path, body, signal) {
    const token = document.querySelector('meta[name="lattice-api-token"]')?.content;
    const r = await fetch(path, { method, credentials: "same-origin", signal, headers: Object.assign(token ? { "X-Lattice-Token": token } : {}, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(Error((d && d.error) || "Plugin request failed (HTTP " + r.status + ")"), { status: r.status });
    return d;
  }

  __lattice_env.pluginLookups = async function pluginLookups(ctx) {
    if (!__lattice_env.isLocalPage || ctx.options?.localOnly || ctx.signal?.aborted) return;
    const t = target(ctx);
    if (!t) return;
    let listed;
    try { listed = await api("GET", "/plugins", null, ctx.signal); } catch (_) { return; }
    const plugins = (listed?.plugins || []).filter((p) => p && p.valid && p.enabled && Array.isArray(p.modules) && p.modules.includes(t.module));
    if (!plugins.length) return;
    ctx.log?.("Asking " + plugins.length + " enabled plugin" + (plugins.length === 1 ? "" : "s") + "…");
    await Promise.all(plugins.map(async (p) => {
      const rec = { name: String(p.name || p.id) + " (plugin)", status: "pending", requestedAt: __lattice_env.stamp(), data: null, plugin: { id: p.id, version: p.version, source: p.source }, unverifiedCode: true, identityConfirmed: false };
      ctx.sources.push(rec);
      try {
        const out = await api("POST", "/plugins/run", { id: p.id, module: t.module, query: t.query }, ctx.signal);
        // Only the known source fields are copied; identity can never be confirmed.
        for (const k of ["status", "message", "data", "requestedAt", "completedAt", "durationMs", "code", "limitations", "hosts"]) if (out && out[k] !== undefined) rec[k] = out[k];
        rec.identityConfirmed = false;
        if (!["ok", "not_found", "unavailable", "rate_limited", "not_configured", "cancelled"].includes(rec.status)) { rec.status = "unavailable"; rec.data = null; rec.message = "The plugin answer could not be read. Treated as unknown, not a negative."; }
      } catch (e) {
        rec.status = ctx.signal?.aborted ? "cancelled" : "unavailable";
        rec.message = ctx.signal?.aborted ? "Cancelled" : String(e.message || "Plugin unavailable").slice(0, 200) + " Treated as unknown, not a negative.";
      } finally {
        rec.completedAt = rec.completedAt || __lattice_env.stamp();
        try { ctx.options?.log?.({ name: rec.name, status: rec.status }); } catch (_) {}
      }
    }));
  };

    return function initializeSection() {};
  });
})(window.__LatticeFrontend);
