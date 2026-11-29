import { dkimUtf8, verifyDkim, dohResolveTxt } from "@driped/rights";
import { getGmailAccessToken } from "@/lib/firebase";
import { rightsSentMessageQuery } from "./compose";

const GMAIL_API = "https://www.googleapis.com/gmail/v1/users/me";

export interface FoundMessage {
  id: string;
  threadId: string;
  raw: Uint8Array;
  internalDate?: string;
  sender?: string;
  domainVerified?: boolean;
}

export type SentEventKind = "sent" | "grievance_sent";

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function gmail<T>(path: string, accessToken: string): Promise<T> {
  const response = await fetch(`${GMAIL_API}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`Gmail request failed (${response.status}).`);
  return response.json() as Promise<T>;
}

async function accessToken(): Promise<string> {
  const token = await getGmailAccessToken();
  if (!token) throw new Error("Reconnect Google and grant read-only Gmail access.");
  return token;
}

function rawHeader(raw: Uint8Array, name: string): string | null {
  const headerBlock = new TextDecoder().decode(raw).split(/\r?\n\r?\n/u, 1)[0] ?? "";
  let currentName = "";
  let currentValue = "";
  const finish = () => currentName.toLowerCase() === name.toLowerCase() ? currentValue.trim() : null;
  for (const line of headerBlock.split(/\r?\n/u)) {
    if (/^[ \t]/u.test(line) && currentName) {
      currentValue += ` ${line.trim()}`;
      continue;
    }
    const previous = finish();
    if (previous !== null) return previous;
    const separator = line.indexOf(":");
    currentName = separator < 0 ? "" : line.slice(0, separator);
    currentValue = separator < 0 ? "" : line.slice(separator + 1).trim();
  }
  return finish();
}

function normalizedSubject(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

export async function findSentMessage(
  token: string,
  expectedKind: SentEventKind,
  expectedSubject: string,
  userEmail: string,
  previouslyRecordedIds: readonly string[] = [],
): Promise<FoundMessage> {
  const access = await accessToken();
  const query = encodeURIComponent(rightsSentMessageQuery(token));
  const result = await gmail<{ messages?: Array<{ id: string; threadId: string }> }>(
    `/messages?q=${query}&maxResults=10`,
    access,
  );
  if (!result.messages?.length) throw new Error("No sent message with this request token was found.");
  const excluded = new Set(previouslyRecordedIds);
  const normalizedToken = normalizedSubject(token);
  const normalizedExpected = normalizedSubject(expectedSubject);
  const expectedTitle = normalizedExpected.replace(normalizedToken, "").trim();
  const ownAddress = userEmail.trim().toLowerCase();
  const matches: FoundMessage[] = [];
  for (const candidate of result.messages) {
    if (excluded.has(candidate.id)) continue;
    const message = await gmail<{
      id: string;
      threadId: string;
      raw: string;
      internalDate?: string;
      labelIds?: string[];
    }>(
      `/messages/${encodeURIComponent(candidate.id)}?format=raw`,
      access,
    );
    const raw = decodeBase64Url(message.raw);
    const subject = normalizedSubject(rawHeader(raw, "subject") ?? "");
    const from = rawHeader(raw, "from") ?? "";
    const sender = (from.match(/<([^<>]+)>/u)?.[1] ?? from).trim().toLowerCase();
    const originalRequestGrievance = expectedKind === "sent" && subject.includes("grievance request");
    const forwardedOrReply = /^(?:fwd?|re)\s*:/u.test(subject);
    if (
      message.labelIds?.includes("SENT") &&
      ownAddress.length > 0 &&
      sender === ownAddress &&
      subject.includes(normalizedToken) &&
      expectedTitle.length > 0 &&
      subject.includes(expectedTitle) &&
      !originalRequestGrievance &&
      !forwardedOrReply
    ) {
      matches.push({ id: message.id, threadId: message.threadId, raw, internalDate: message.internalDate });
    }
  }
  matches.sort((left, right) => {
    const leftDate = Number(left.internalDate);
    const rightDate = Number(right.internalDate);
    return (Number.isFinite(leftDate) ? leftDate : Number.POSITIVE_INFINITY) -
      (Number.isFinite(rightDate) ? rightDate : Number.POSITIVE_INFINITY);
  });
  if (matches[0]) return matches[0];
  const label = expectedKind === "grievance_sent" ? "grievance" : "request";
  throw new Error(`No sent ${label} message with the expected subject was found.`);
}

export async function findThreadReplies(
  threadId: string,
  sentMessageId: string,
  userEmail: string,
  companyDomains: readonly string[],
) {
  const access = await accessToken();
  const thread = await gmail<{ messages?: Array<{ id: string; threadId: string; raw?: string; internalDate?: string; labelIds?: string[] }> }>(
    `/threads/${encodeURIComponent(threadId)}?format=full`,
    access,
  );
  const ownAddress = userEmail.trim().toLowerCase();
  const domains = companyDomains.map((domain) => domain.trim().toLowerCase()).filter(Boolean);
  const hasDirectoryDomains = domains.length > 0;
  const replies: FoundMessage[] = [];
  for (const message of thread.messages ?? []) {
    if (message.id === sentMessageId || message.labelIds?.includes("SENT")) continue;
    const rawMessage = message.raw
      ? message
      : await gmail<{ id: string; threadId: string; raw: string; internalDate?: string }>(
          `/messages/${encodeURIComponent(message.id)}?format=raw`,
          access,
        );
    if (rawMessage.raw) {
      const raw = decodeBase64Url(rawMessage.raw);
      const from = rawHeader(raw, "from") ?? "";
      const address = (from.match(/<([^<>]+)>/u)?.[1] ?? from).trim().toLowerCase();
      const separator = address.lastIndexOf("@");
      const senderDomain = separator < 0 ? "" : address.slice(separator + 1);
      const companySender = domains.some((domain) => senderDomain === domain || senderDomain.endsWith(`.${domain}`));
      if ((hasDirectoryDomains && !companySender) || (ownAddress && address === ownAddress)) continue;
      replies.push({
        id: message.id,
        threadId: message.threadId,
        raw,
        internalDate: message.internalDate,
        sender: address,
        domainVerified: hasDirectoryDomains && companySender,
      });
    }
  }
  return replies;
}

export async function verifyReplyDkim(raw: Uint8Array) {
  return verifyDkim(raw, { resolveTxt: (name) => dohResolveTxt(name) });
}

export { dkimUtf8 };

export function stripControls(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
}
