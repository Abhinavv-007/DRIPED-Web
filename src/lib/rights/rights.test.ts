import { beforeEach, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { decodeBase64, decodeHex } from "@driped/proof";
import { messageCommitment, verifyRightsReceipt } from "@driped/rights";
import rightsVector from "../../../spec/vectors/rights.json";
import { composeRightsEmail, rightsSentMessageQuery } from "./compose";
import { findSentMessage } from "./finder";
import { extractRightsDomains, lookupDirectoryForMessages } from "../hooks/use-rights-scan";
import { lookupDirectory } from "./api";
import { exportRightsBackup, importRightsBackup, rightsStore, type LocalRightsRequest } from "./store";

vi.mock("@/lib/firebase", () => ({
  getGmailAccessToken: vi.fn(async () => "read-only-gmail-token"),
}));

vi.mock("./api", () => ({ lookupDirectory: vi.fn(async () => ({ entries: [] })) }));

const TEST_UID = "rights-test-user";

describe("Rights local records", () => {
  beforeEach(async () => {
    await rightsStore.delete(TEST_UID, "local-test");
    await rightsStore.delete(TEST_UID, "backup-test");
  });

  it("persists locally and restores raw message bytes from an encrypted backup", async () => {
    const record: LocalRightsRequest = {
      id: "local-test",
      token: "DPDP-ABCD-EFGH",
      company: "Example",
      type: "access",
      createdAt: 1,
      state: {} as LocalRightsRequest["state"],
      events: [{ event: "sent", at: 2, raw: new Uint8Array([0, 1, 255]), salt: new Uint8Array(32) }],
    };
    await rightsStore.put(TEST_UID, record);
    expect((await rightsStore.get(TEST_UID, record.id))?.company).toBe("Example");
    const backup = await exportRightsBackup(TEST_UID, "twelve characters!");
    await rightsStore.delete(TEST_UID, record.id);
    expect(await importRightsBackup(TEST_UID, backup, "twelve characters!")).toBe(1);
    const restored = await rightsStore.get(TEST_UID, record.id);
    expect(Array.from(restored?.events[0].raw ?? [])).toEqual([0, 1, 255]);
    expect(Array.from(restored?.events[0].salt ?? [])).toEqual(new Array(32).fill(0));
  });

  it("rejects unsupported and unauthenticated backup files", async () => {
    await expect(exportRightsBackup(TEST_UID, "short")).rejects.toThrow("at least 12");
    const backup = await exportRightsBackup(TEST_UID, "twelve characters!");
    await expect(importRightsBackup(TEST_UID, backup, "another wrong passphrase")).rejects.toThrow();
  });

  it("keeps each user's records and backup export in a separate database", async () => {
    const userA = "firebase-user-A";
    const userB = "firebase-user-B";
    const record: LocalRightsRequest = {
      id: "cross-account", token: "DPDP-ABCD-EFGH", company: "Example", type: "access",
      createdAt: 1, state: {} as LocalRightsRequest["state"], events: [],
    };
    await rightsStore.put(userA, record);
    expect(await rightsStore.list(userB)).toEqual([]);
    const backup = await exportRightsBackup(userB, "twelve characters!");
    expect(await importRightsBackup(userB, backup, "twelve characters!")).toBe(0);
    expect((await rightsStore.list(userA)).map((entry) => entry.id)).toEqual(["cross-account"]);
    await rightsStore.delete(userA, record.id);
  });
});

describe("Rights client helpers", () => {
  it("creates a Gmail compose URL without sending mail", () => {
    const result = composeRightsEmail({ to: "privacy@example.invalid", subject: "Rights request", body: "Please help" });
    expect("url" in result).toBe(true);
    if ("url" in result) {
      const url = new URL(result.url);
      expect(url.searchParams.get("to")).toBe("privacy@example.invalid");
      expect(url.searchParams.get("body")).toBe("Please help");
    }
    expect(rightsSentMessageQuery("DPDP-ABCD-EFGH")).toBe('in:sent subject:"DPDP-ABCD-EFGH"');
  });

  it("finds a matching sent Gmail message using read-only fetches", async () => {
    const raw = "From: me@example.invalid\r\nSubject: Access request DPDP-ABCD-EFGH\r\n\r\nSent";
    const encoded = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "message-1", threadId: "thread-1" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "message-1", threadId: "thread-1", raw: encoded }) });
    vi.stubGlobal("fetch", fetchMock);
    const found = await findSentMessage("DPDP-ABCD-EFGH", "sent", "Access request DPDP-ABCD-EFGH");
    expect(found.id).toBe("message-1");
    expect(found.threadId).toBe("thread-1");
    expect(new TextDecoder().decode(found.raw)).toContain("Sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not match the original request as sent grievance evidence", async () => {
    const raw = "From: me@example.invalid\r\nSubject: Access request DPDP-ABCD-EFGH\r\n\r\nOriginal";
    const encoded = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "original", threadId: "thread-1" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "original", threadId: "thread-1", raw: encoded }) });
    vi.stubGlobal("fetch", fetchMock);
    await expect(findSentMessage(
      "DPDP-ABCD-EFGH",
      "grievance_sent",
      "Grievance request DPDP-ABCD-EFGH",
    )).rejects.toThrow("No sent grievance message");
  });

  it("extracts matched merchant domains from sanitized sender data", () => {
    const domains = extractRightsDomains([
      { from: "Netflix <no-reply@netflix.com>", subject: "Verify your email address" },
      { from: "Netflix <no-reply@netflix.com>", subject: "Welcome" },
    ]);
    expect(domains.get("netflix.com")?.count).toBe(2);
  });

  it("looks up only unique sender domains and never sends subjects or addresses", async () => {
    const messages = [
      { from: "Netflix <no-reply@netflix.com>", subject: "Welcome to Netflix" },
      { from: "Netflix <billing@netflix.com>", subject: "Payment for Netflix" },
      { from: "Amazon <no-reply@amazon.com>", subject: "Welcome to Amazon" },
    ];
    await lookupDirectoryForMessages(messages);
    expect(lookupDirectory).toHaveBeenCalledWith(["netflix.com", "amazon.com"]);
    expect(JSON.stringify(vi.mocked(lookupDirectory).mock.calls)).not.toContain("Welcome");
    expect(JSON.stringify(vi.mocked(lookupDirectory).mock.calls)).not.toContain("no-reply");
  });

  it("shows Receipt Locker proof matches by message ID or email hash only", async () => {
    const record: LocalRightsRequest = {
      id: "receipt-match", token: "DPDP-ABCD-EFGH", company: "Example", type: "access",
      createdAt: 1, state: {} as LocalRightsRequest["state"],
      events: [{ event: "sent", at: 2, gmailMessageId: "gmail-1", emailHash: "hash-1", receipt: { v: 1 } }],
    };
    await rightsStore.put(TEST_UID, record);
    expect((await rightsStore.findForReceipt(TEST_UID, "other", "gmail-1"))?.event.receipt).toEqual({ v: 1 });
    expect((await rightsStore.findForReceipt(TEST_UID, "hash-1", null))?.event.receipt).toEqual({ v: 1 });
    expect(await rightsStore.findForReceipt(TEST_UID, "other", "missing")).toBeNull();
  });

  it("reproduces the copied Rights commitment and verifies its receipt vector", () => {
    const zip = unzipSync(decodeBase64(rightsVector.packBase64));
    const raw = zip["messages/01-rights.sent.eml"];
    const receiptFile = zip["receipts/01.json"];
    if (!raw || !receiptFile) throw new Error("Rights vector is missing its message or receipt.");
    const entry = JSON.parse(new TextDecoder().decode(receiptFile)) as { salt: string; receipt: unknown };
    const salt = decodeHex(entry.salt);
    expect(messageCommitment(raw, salt)).toBe(rightsVector.messageCommitment);
    expect(verifyRightsReceipt(raw, salt, entry.receipt as never, rightsVector.logKey).ok).toBe(true);
  });
});
