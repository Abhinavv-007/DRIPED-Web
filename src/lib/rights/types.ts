import type { RightType, RightsState } from "@driped/rights";

export type { RightType, RightsState };

export interface RightsDirectoryEntry {
  id: string;
  company: string;
  domains: string[];
  channel: { type: "email" | "web_form" | "in_app"; value: string };
  identifier: { kind: "email" | "mobile" | "account_id"; hint: string };
  sourceUrl: string;
  lastChecked: string;
  status: "unverified" | "verified" | "needs_recheck";
}

export interface RightsEvent {
  id: string;
  event: string;
  at: number;
  receivedAt?: number;
  c: string | null;
  logIndex: number | null;
  receipt: unknown | null;
}

export interface RightsRequest {
  id: string;
  userId: string;
  companyId: string;
  type: RightType;
  token: string;
  state: RightsState;
  createdAt: number;
  updatedAt: number;
  version: number;
  events?: RightsEvent[];
}
