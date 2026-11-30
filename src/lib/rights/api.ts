import { getIdToken } from "@/lib/firebase";
import type {
  RightsDirectoryEntry,
  RightsEvent,
  RightsRequest,
  RightsState,
} from "./types";

export class RightsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "RightsApiError";
  }
}

const baseUrl = () =>
  (process.env.NEXT_PUBLIC_RIGHTS_API || "https://rights-api.abhnv.in").replace(/\/+$/, "");

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getIdToken();
  const response = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const code = typeof data.error === "string" ? data.error : "request_failed";
    const message =
      response.status === 401
        ? "Sign in again to continue."
        : response.status === 409
          ? "This request changed in another tab. Refresh and try again."
          : response.status === 429
            ? "Too many requests. Please wait a moment and try again."
            : code === "not_found"
              ? "This Rights request could not be found."
              : "The Rights service could not complete this request.";
    throw new RightsApiError(message, response.status, code);
  }
  return data as T;
}

export async function lookupDirectory(domains: string[]) {
  return request<{ entries: RightsDirectoryEntry[] }>("/v1/directory/lookup", {
    method: "POST",
    body: JSON.stringify({ domains: [...new Set(domains)] }),
  });
}

export async function getDirectoryEntry(id: string) {
  const { entries } = await request<{ entries: RightsDirectoryEntry[] }>("/v1/directory/export");
  return entries.find((entry) => entry.id === id) ?? null;
}

export async function listRightsRequests() {
  return request<{ requests: RightsRequest[] }>("/v1/requests");
}

export async function createRightsRequest(input: {
  companyId: string;
  type: RightsRequest["type"];
  token: string;
}) {
  return request<{ request: RightsRequest }>("/v1/requests", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function addRightsEvent(
  id: string,
  event: string,
  at: number,
  extra: Record<string, unknown> = {},
) {
  return request<{
    state: RightsState;
    receipt: unknown | null;
    logIndex: number | null;
    receivedAt?: number;
    duplicate?: boolean;
  }>(`/v1/requests/${encodeURIComponent(id)}/events`, {
    method: "POST",
    body: JSON.stringify({ event, at, ...extra }),
  });
}

export async function deleteRightsRequest(id: string) {
  return request<{ ok: boolean }>(`/v1/requests/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function getRightsLogKey() {
  return request<{ origin: string; verifierKey: string }>("/v1/log/key");
}

export async function addRightsPushSubscription(subscription: PushSubscription) {
  const json = subscription.toJSON();
  return request<{ ok: boolean }>("/v1/push/subscriptions", {
    method: "POST",
    body: JSON.stringify({
      endpoint: subscription.endpoint,
      keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
    }),
  });
}

export type { RightsEvent };
