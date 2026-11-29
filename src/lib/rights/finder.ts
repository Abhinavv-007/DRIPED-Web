import { dkimUtf8, verifyDkim, dohResolveTxt } from "@driped/rights";
import { getGmailAccessToken } from "@/lib/firebase";
import { rightsSentMessageQuery } from "./compose";

const GMAIL_API = "https://www.googleapis.com/gmail/v1/users/me";

export interface FoundMessage {
  id: string;
  threadId: string;
  raw: Uint8Array;
  internalDate?: string;
}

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

export async function findSentMessage(token: string): Promise<FoundMessage> {
  const access = await accessToken();
  const query = encodeURIComponent(rightsSentMessageQuery(token));
  const result = await gmail<{ messages?: Array<{ id: string; threadId: string }> }>(
    `/messages?q=${query}&maxResults=10`,
    access,
  );
  if (!result.messages?.length) throw new Error("No sent message with this request token was found.");
  for (const candidate of result.messages) {
    const message = await gmail<{ id: string; threadId: string; raw: string; internalDate?: string }>(
      `/messages/${encodeURIComponent(candidate.id)}?format=raw`,
      access,
    );
    if (new TextDecoder().decode(decodeBase64Url(message.raw)).includes(token)) {
      return { id: message.id, threadId: message.threadId, raw: decodeBase64Url(message.raw), internalDate: message.internalDate };
    }
  }
  throw new Error("The matching sent message could not be read.");
}

export async function findThreadReplies(threadId: string, sentMessageId: string) {
  const access = await accessToken();
  const thread = await gmail<{ messages?: Array<{ id: string; threadId: string; raw?: string; internalDate?: string }> }>(
    `/threads/${encodeURIComponent(threadId)}?format=full`,
    access,
  );
  const replies: FoundMessage[] = [];
  for (const message of thread.messages ?? []) {
    if (message.id === sentMessageId) continue;
    const rawMessage = message.raw
      ? message
      : await gmail<{ id: string; threadId: string; raw: string; internalDate?: string }>(
          `/messages/${encodeURIComponent(message.id)}?format=raw`,
          access,
        );
    if (rawMessage.raw) {
      replies.push({
        id: message.id,
        threadId: message.threadId,
        raw: decodeBase64Url(rawMessage.raw),
        internalDate: message.internalDate,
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
