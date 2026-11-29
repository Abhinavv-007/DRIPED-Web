/**
 * GET /api/admin/audit
 *
 * Read the hosted Driped Audit event feed for the authenticated administrator.
 */
import { recordAdminEvent } from "./_audit.js";
import { bumpAdmin, jsonResponse, requireAdmin } from "./_lib.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const denied = requireAdmin(request, env);
  if (denied) return denied;

  bumpAdmin();
  const now = Math.floor(Date.now() / 1000);
  recordAdminEvent(env, "admin.audit.read", "admin/audit", {}, context);
  if (!env?.AUDIT_API_BASE || !env?.AUDIT_API_KEY || !env?.AUDIT_LOG_ID) {
    return jsonResponse({
      service: "driped-web",
      generatedAt: now,
      db: "driped-audit-unconfigured",
      events: [],
    });
  }
  try {
    const response = await fetch(
      `${env.AUDIT_API_BASE.replace(/\/+$/, "")}/v1/logs/${encodeURIComponent(env.AUDIT_LOG_ID)}/events?limit=50`,
      { headers: { authorization: `Bearer ${env.AUDIT_API_KEY}` } },
    );
    if (!response.ok) return jsonResponse({ error: "audit_upstream_unavailable" }, { status: 502 });
    const payload = await response.json();
    const rows = Array.isArray(payload.events) ? payload.events : [];
    return jsonResponse({
      service: "driped-web",
      generatedAt: now,
      db: "driped-audit",
      events: rows.slice(0, 50).map((row) => {
        const event = row.event && typeof row.event === "object" ? row.event : row;
        return {
          type: event.action ?? event.type ?? "audit.event",
          ts: typeof event.ts === "number" ? Math.floor(event.ts / 1000) : event.t ?? now,
          details: event.meta ?? event.details ?? {},
        };
      }),
    });
  } catch {
    return jsonResponse({ error: "audit_upstream_unavailable" }, { status: 502 });
  }
}
