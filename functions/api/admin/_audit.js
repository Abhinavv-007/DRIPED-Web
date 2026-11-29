export function recordAdminEvent(env, action, resource, meta, context) {
  if (!env?.AUDIT_API_BASE || !env?.AUDIT_API_KEY || !env?.AUDIT_LOG_ID) return;
  try {
    const now = Date.now();
    const endpoint = `${env.AUDIT_API_BASE.replace(/\/+$/, "")}/v1/logs/${encodeURIComponent(env.AUDIT_LOG_ID)}/events`;
    const task = Promise.resolve().then(() => fetch(endpoint, {
      method: "POST",
      headers: { authorization: `Bearer ${env.AUDIT_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ events: [{
        id: crypto.randomUUID(), actor: "admin", action, resource,
        source: "driped-web-admin", ts: now, meta: meta && typeof meta === "object" ? meta : {},
      }] }),
    })).catch(() => undefined);
    if (context?.waitUntil) context.waitUntil(task);
  } catch {
    return;
  }
}
