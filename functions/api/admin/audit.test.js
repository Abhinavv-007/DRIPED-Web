import { afterEach, describe, expect, it, vi } from "vitest";
import { recordAdminEvent } from "./_audit.js";
import { onRequestGet } from "./audit.js";

afterEach(() => vi.unstubAllGlobals());

function requestContext(env) {
  const waits = [];
  return {
    request: new Request("https://driped.in/api/admin/audit", {
      headers: { "x-admin-secret": "admin-test-secret" },
    }),
    env,
    waits,
    waitUntil(promise) {
      waits.push(promise);
    },
  };
}

describe("admin Audit endpoint", () => {
  it("returns the configured fallback when Audit credentials are absent", async () => {
    const context = requestContext({ DRIPED_ADMIN_SECRET: "admin-test-secret" });
    const response = await onRequestGet(context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ db: "driped-audit-unconfigured", events: [] });
    expect(context.waits).toHaveLength(0);
  });

  it("reads and maps events from Driped Audit without exposing credentials", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
      if (init?.method === "POST") return { ok: true, json: async () => ({}) };
      return {
        ok: true,
        json: async () => ({ events: [{ event: { action: "admin.health.read", ts: 123000, meta: { route: "health" } } }] }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    const context = requestContext({
      DRIPED_ADMIN_SECRET: "admin-test-secret",
      AUDIT_API_BASE: "https://audit.example.invalid/",
      AUDIT_API_KEY: "server-only-key",
      AUDIT_LOG_ID: "admin-log",
    });
    const response = await onRequestGet(context);
    await Promise.all(context.waits);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      db: "driped-audit",
      events: [{ type: "admin.health.read", ts: 123, details: { route: "health" } }],
    });
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe("Bearer server-only-key");
  });

  it("records events without a sequence and never propagates or awaits delivery failures", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const waitUntil = vi.fn();
    const env = { AUDIT_API_BASE: "https://audit.example.invalid", AUDIT_API_KEY: "key", AUDIT_LOG_ID: "admin-log" };
    let result;
    expect(() => {
      result = recordAdminEvent(env, "admin.test", "admin/test", {}, { waitUntil });
    }).not.toThrow();
    expect(result).toBeUndefined();
    expect(waitUntil).toHaveBeenCalledOnce();
    const task = waitUntil.mock.calls[0][0];
    await expect(task).resolves.toBeUndefined();
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.events[0]).not.toHaveProperty("seq");
  });

  it("returns a detail-free 502 for an Audit upstream failure", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
      if (init?.method === "POST") return { ok: true, json: async () => ({}) };
      return { ok: false, status: 500, text: async () => "secret upstream response" };
    });
    vi.stubGlobal("fetch", fetchMock);
    const context = requestContext({
      DRIPED_ADMIN_SECRET: "admin-test-secret",
      AUDIT_API_BASE: "https://audit.example.invalid",
      AUDIT_API_KEY: "server-only-key",
      AUDIT_LOG_ID: "admin-log",
    });
    const response = await onRequestGet(context);
    await Promise.all(context.waits);
    expect(response.status).toBe(502);
    const body = JSON.stringify(await response.json());
    expect(body).toBe('{"error":"audit_upstream_unavailable"}');
    expect(body).not.toContain("secret upstream response");
  });
});
