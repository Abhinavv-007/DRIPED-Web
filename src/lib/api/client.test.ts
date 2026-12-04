import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";

vi.mock("@/lib/firebase", () => ({
  getIdToken: vi.fn(async () => "api-test-token"),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api.get", () => {
  it("uses fetch cache control and only sends API-allowlisted headers", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ success: true }),
    } as Response);
    vi.stubGlobal("fetch", fetchMock);

    await api.get("/subscriptions");

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.cache).toBe("no-store");

    const allowedHeaders = new Set([
      "content-type",
      "authorization",
      "x-device-id",
      "x-client-platform",
    ]);
    const headers = Object.keys(
      (init?.headers ?? {}) as Record<string, unknown>,
    ).map((key) => key.toLowerCase());

    expect(headers).not.toContain("cache-control");
    expect(headers.every((key) => allowedHeaders.has(key))).toBe(true);
  });
});
