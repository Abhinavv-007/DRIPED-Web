"use client";

import { useCallback, useRef, useState } from "react";
import { getGmailAccessToken } from "@/lib/firebase";
import { lookupDirectory } from "@/lib/rights/api";
import type { RightsDirectoryEntry } from "@/lib/rights/types";
import { matchMerchant } from "@/lib/scan/merchant_match";
import { domainFromHeaders, parseFromAddress } from "@/lib/scan/email_parse";

const GMAIL_API = "https://www.googleapis.com/gmail/v1/users/me";
const SIGNUP_QUERY =
  '(subject:(welcome OR verify OR verification OR signup OR "sign up" OR "account created" OR "account-created" OR OTP OR code) OR (verification OR "one time password" OR "security code"))';

export interface RightsScanCompany {
  company: string;
  domains: string[];
  directory: RightsDirectoryEntry | null;
  status: "verified" | "unverified" | "not_listed";
  evidenceCount: number;
}

export interface RightsScanState {
  status: "idle" | "scanning" | "done" | "error";
  phase: string;
  progress: string;
  emailsScanned: number;
  companies: RightsScanCompany[];
  error: string | null;
}

const initialState: RightsScanState = {
  status: "idle",
  phase: "",
  progress: "",
  emailsScanned: 0,
  companies: [],
  error: null,
};

function clean(value: string) {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, 400);
}

export function extractRightsDomains(messages: Array<{ from?: string; subject?: string; headers?: Record<string, string> }>) {
  const counts = new Map<string, { name: string; count: number }>();
  for (const message of messages) {
    const sender = parseFromAddress(message.from ?? "");
    const headerDomain = domainFromHeaders(message.headers);
    if (!sender.domain) continue;
    const match = matchMerchant({
      senderDomain: sender.domain,
      headerDomain,
      subject: clean(message.subject ?? ""),
      body: "",
    });
    if (!match) continue;
    const domain = sender.domain.toLowerCase();
    const current = counts.get(domain);
    counts.set(domain, { name: match.name, count: (current?.count ?? 0) + 1 });
  }
  return counts;
}

export async function lookupDirectoryForMessages(messages: Array<{ from?: string; subject?: string; headers?: Record<string, string> }>) {
  const domains = [...extractRightsDomains(messages).keys()];
  const entries: RightsDirectoryEntry[] = [];
  for (let index = 0; index < domains.length; index += 200) {
    const response = await lookupDirectory(domains.slice(index, index + 200));
    entries.push(...response.entries);
  }
  return { domains, entries };
}

export function useRightsScan() {
  const [state, setState] = useState(initialState);
  const abortRef = useRef(false);

  const startScan = useCallback(async () => {
    abortRef.current = false;
    setState({ ...initialState, status: "scanning", phase: "searching", progress: "Searching five years of signup and verification mail…" });
    try {
      const access = await getGmailAccessToken();
      if (!access) throw new Error("Reconnect Google and grant read-only Gmail access.");
      const headers = { Authorization: `Bearer ${access}` };
      const all: Array<{ from?: string; subject?: string; headers?: Record<string, string> }> = [];
      let pageToken = "";
      const cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - 5);
      const after = `${cutoff.getFullYear()}/${String(cutoff.getMonth() + 1).padStart(2, "0")}/${String(cutoff.getDate()).padStart(2, "0")}`;
      while (all.length < 500 && !abortRef.current) {
        const query = new URLSearchParams({ q: `after:${after} ${SIGNUP_QUERY}`, maxResults: "500" });
        if (pageToken) query.set("pageToken", pageToken);
        const response = await fetch(`${GMAIL_API}/messages?${query}`, { headers });
        if (!response.ok) throw new Error(`Gmail search failed (${response.status}).`);
        const page = (await response.json()) as { messages?: Array<{ id: string }>; nextPageToken?: string };
        const messages = (page.messages ?? []).slice(0, 500 - all.length);
        const records = await Promise.all(
          messages.map(async ({ id }) => {
            const detail = await fetch(
              `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=DKIM-Signature`,
              { headers },
            );
            if (!detail.ok) return null;
            const result = (await detail.json()) as {
              payload?: { headers?: Array<{ name?: string; value?: string }> };
            };
            const map: Record<string, string> = {};
            for (const header of result.payload?.headers ?? []) {
              if (header.name) map[header.name.toLowerCase()] = clean(header.value ?? "");
            }
            return { from: map.from, subject: map.subject, headers: map };
          }),
        );
        all.push(...records.filter((record): record is NonNullable<typeof record> => record !== null));
        setState((current) => ({
          ...current,
          phase: "matching",
          progress: `Matching ${all.length} of up to 500 messages…`,
          emailsScanned: all.length,
        }));
        pageToken = page.nextPageToken ?? "";
        if (!pageToken || messages.length === 0) break;
      }
      const domains = extractRightsDomains(all);
      const { entries } = await lookupDirectoryForMessages(all);
      const companies: RightsScanCompany[] = [];
      for (const [domain, evidence] of domains) {
        const directory =
          entries.find((entry) => entry.domains.some((entryDomain) => domain === entryDomain || domain.endsWith(`.${entryDomain}`))) ??
          null;
        companies.push({
          company: directory?.company ?? evidence.name,
          domains: [domain],
          directory,
          status: directory?.status === "verified" ? "verified" : directory ? "unverified" : "not_listed",
          evidenceCount: evidence.count,
        });
      }
      companies.sort((a, b) => a.company.localeCompare(b.company));
      setState({
        status: "done",
        phase: "done",
        progress: `${companies.length} companies matched from ${all.length} messages`,
        emailsScanned: all.length,
        companies,
        error: null,
      });
    } catch (error) {
      setState({
        ...initialState,
        status: "error",
        error: error instanceof Error ? error.message : "Gmail scan failed.",
      });
    }
  }, []);

  const reset = useCallback(() => {
    abortRef.current = true;
    setState(initialState);
  }, []);

  return { ...state, startScan, reset };
}
