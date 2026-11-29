import { beforeEach, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { decodeBase64, decodeHex } from "@driped/proof";
import { applyEvent, initialRightsState, messageCommitment, verifyRightsReceipt } from "@driped/rights";
import rightsVector from "../../../spec/vectors/rights.json";
import { composeRightsEmail, rightsSentMessageQuery } from "./compose";
import { findSentMessage, findThreadReplies } from "./finder";
import { extractRightsDomains, lookupDirectoryForMessages } from "../hooks/use-rights-scan";
import { lookupDirectory } from "./api";
import { exportRightsBackup, importRightsBackup, rightsStore, type LocalRightsRequest } from "./store";
import { rightsStateForReplyHandling } from "./local-state";

vi.mock("@/lib/firebase", () => ({
  getGmailAccessToken: vi.fn(async () => "read-only-gmail-token"),
}));

vi.mock("./api", () => ({
  lookupDirectory: vi.fn(async () => ({ entries: [] })),
  getDirectoryEntry: vi.fn(async () => null),
}));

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
    expect(await importRightsBackup(TEST_UID, backup, "twelve characters!")).toMatchObject({
      importedRecords: 1, importedEvents: 1, conflicts: 0,
    });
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
    expect(await importRightsBackup(userB, backup, "twelve characters!")).toMatchObject({
      importedRecords: 0, importedEvents: 0, conflicts: 0,
    });
    expect((await rightsStore.list(userA)).map((entry) => entry.id)).toEqual(["cross-account"]);
    await rightsStore.delete(userA, record.id);
  });

  it("merges backup events without replacing newer local proof material", async () => {
    const backupUser = "backup-source";
    const localUser = "backup-target";
    const older: LocalRightsRequest = {
      id: "backup-merge", token: "DPDP-ABCD-EFGH", company: "Old name", type: "access",
      createdAt: 1, state: { status: "sent" } as LocalRightsRequest["state"],
      events: [
        { id: "event-1", event: "sent", at: 2, raw: new Uint8Array([1]), salt: new Uint8Array(32).fill(1), receipt: { old: true } },
        { id: "event-2", event: "reply", at: 3, raw: new Uint8Array([3]), salt: new Uint8Array(32).fill(3), receipt: { added: true } },
      ],
    };
    const newer: LocalRightsRequest = {
      ...older,
      company: "New name",
      state: applyEvent(
        applyEvent(initialRightsState(1, "access"), { type: "sent", at: 2 }),
        { type: "reply", at: 4 },
      ),
      events: [{ id: "event-1", event: "sent", at: 4, raw: new Uint8Array([2]), salt: new Uint8Array(32).fill(2), receipt: { newer: true } }],
    };
    await rightsStore.put(backupUser, older);
    await rightsStore.put(localUser, newer);
    const storedLocal = await rightsStore.get(localUser, "backup-merge");
    expect(Array.from(storedLocal?.events[0].raw ?? [])).toEqual([2]);
    expect(storedLocal?.events[0].salt).toHaveLength(32);
    const backup = await exportRightsBackup(backupUser, "twelve characters!");
    const result = await importRightsBackup(localUser, backup, "twelve characters!");
    const restored = await rightsStore.get(localUser, "backup-merge");
    expect(result).toMatchObject({ importedRecords: 0, importedEvents: 1, conflicts: 1 });
    expect(restored?.company).toBe("New name");
    expect(restored?.state.status).toBe("replied");
    expect(Array.from(restored?.events[0].raw ?? [])).toEqual([2]);
    expect(restored?.events[0].receipt).toEqual({ newer: true });
    expect(restored?.events.map((event) => event.id)).toEqual(["event-1", "event-2"]);
    await rightsStore.delete(backupUser, "backup-merge");
    await rightsStore.delete(localUser, "backup-merge");
  });

  it("recomputes status after importing a sent proof onto a draft record", async () => {
    const sourceUid = "state-backup-source";
    const targetUid = "state-backup-target";
    const createdAt = 1_700_000_000;
    const draftState = initialRightsState(createdAt, "access");
    const record: LocalRightsRequest = {
      id: "state-replay",
      token: "DPDP-ABCD-EFGH",
      company: "Example",
      type: "access",
      createdAt,
      state: draftState,
      events: [{
        id: "sent-message",
        event: "sent",
        at: createdAt + 10,
        replyDays: 30,
        raw: new Uint8Array([1]),
        salt: new Uint8Array(32),
        receipt: { verified: true },
        gmailMessageId: "sent-message",
        threadId: "thread-1",
      }],
    };
    await rightsStore.put(sourceUid, record);
    await rightsStore.put(targetUid, { ...record, events: [] });
    const backup = await exportRightsBackup(sourceUid, "twelve characters!");
    await importRightsBackup(targetUid, backup, "twelve characters!");
    const restored = await rightsStore.get(targetUid, record.id);
    if (!restored) throw new Error("Imported record is missing.");
    expect(restored.state.status).toBe("sent");
    const effective = rightsStateForReplyHandling(draftState, restored);
    expect(applyEvent(effective, { type: "reply", at: effective.lastEventAt + 1 }).status).toBe("replied");
    await rightsStore.delete(sourceUid, record.id);
    await rightsStore.delete(targetUid, record.id);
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
    const raw = "From: me@example.invalid\r\nSubject: ACCESS   request - DPDP-ABCD-EFGH (updated)\r\n\r\nSent";
    const encoded = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "message-1", threadId: "thread-1" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "message-1", threadId: "thread-1", raw: encoded, internalDate: "1000", labelIds: ["SENT"] }) });
    vi.stubGlobal("fetch", fetchMock);
    const found = await findSentMessage("DPDP-ABCD-EFGH", "sent", "Access request DPDP-ABCD-EFGH");
    expect(found.id).toBe("message-1");
    expect(found.threadId).toBe("thread-1");
    expect(new TextDecoder().decode(found.raw)).toContain("Sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("skips a forwarded copy returned first and selects the original sent message", async () => {
    const encode = (value: string) => btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const forwarded = encode("From: me@example.invalid\r\nSubject: Fwd: Access request DPDP-ABCD-EFGH\r\n\r\nForwarded");
    const original = encode("From: me@example.invalid\r\nSubject: Access request DPDP-ABCD-EFGH\r\n\r\nOriginal");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [
        { id: "forwarded", threadId: "thread-1" },
        { id: "original", threadId: "thread-1" },
      ] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        id: "forwarded", threadId: "thread-1", raw: forwarded, internalDate: "2000", labelIds: ["SENT"],
      }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        id: "original", threadId: "thread-1", raw: original, internalDate: "1000", labelIds: ["SENT"],
      }) });
    vi.stubGlobal("fetch", fetchMock);

    const found = await findSentMessage(
      "DPDP-ABCD-EFGH",
      "sent",
      "Access request DPDP-ABCD-EFGH",
    );

    expect(found.id).toBe("original");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("excludes Gmail message IDs already recorded locally", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: "message-1", threadId: "thread-1" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(findSentMessage(
      "DPDP-ABCD-EFGH",
      "sent",
      "Access request DPDP-ABCD-EFGH",
      ["message-1"],
    )).rejects.toThrow("No sent request message");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("excludes outgoing, own-address, and non-company thread messages", async () => {
    const encode = (value: string) => btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const messages = [
      { id: "original", threadId: "thread-1", raw: encode("From: me@example.invalid\r\nSubject: Original\r\n\r\nSent") },
      { id: "outgoing-labelled", threadId: "thread-1", labelIds: ["SENT"], raw: encode("From: me@example.invalid\r\n\r\nFollow-up") },
      { id: "outgoing-own", threadId: "thread-1", raw: encode("From: me@example.invalid\r\n\r\nFollow-up") },
      { id: "unrelated", threadId: "thread-1", raw: encode("From: person@other.invalid\r\n\r\nNot company") },
      { id: "company", threadId: "thread-1", raw: encode("From: Privacy Team <privacy@mail.example.com>\r\n\r\nCompany reply") },
    ];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const replies = await findThreadReplies("thread-1", "original", "me@example.invalid", ["example.com"]);
    expect(replies.map((reply) => reply.id)).toEqual(["company"]);
    expect(replies[0].sender).toBe("privacy@mail.example.com");
    expect(replies[0].domainVerified).toBe(true);
  });

  it("accepts a SENT-labelled original sent from a Gmail alias", async () => {
    const raw = "From: Rights Alias <rights-alias@example.invalid>\r\nSubject: Access request DPDP-ABCD-EFGH\r\n\r\nSent";
    const encoded = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "alias-original", threadId: "thread-1" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        id: "alias-original",
        threadId: "thread-1",
        raw: encoded,
        internalDate: "1000",
        labelIds: ["SENT"],
      }) });
    vi.stubGlobal("fetch", fetchMock);

    const found = await findSentMessage(
      "DPDP-ABCD-EFGH",
      "sent",
      "Access request DPDP-ABCD-EFGH",
    );

    expect(found.id).toBe("alias-original");
  });

  it("excludes alias-sent follow-ups by their SENT label", async () => {
    const encode = (value: string) => btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const messages = [
      {
        id: "alias-follow-up",
        threadId: "thread-1",
        labelIds: ["SENT"],
        raw: encode("From: Rights Alias <rights-alias@example.invalid>\r\n\r\nFollow-up"),
      },
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages }),
    }));

    const replies = await findThreadReplies("thread-1", "original", "me@example.invalid", ["example.invalid"]);

    expect(replies).toEqual([]);
  });

  it("returns non-self non-SENT replies with unverified domains when the directory is unavailable", async () => {
    const encode = (value: string) => btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const messages = [
      { id: "original", threadId: "thread-1", raw: encode("From: me@example.invalid\r\n\r\nSent") },
      { id: "outgoing", threadId: "thread-1", labelIds: ["SENT"], raw: encode("From: me@example.invalid\r\n\r\nFollow-up") },
      { id: "own", threadId: "thread-1", raw: encode("From: me@example.invalid\r\n\r\nSelf reply") },
      { id: "external", threadId: "thread-1", raw: encode("From: Privacy <privacy@unknown.example>\r\n\r\nReply") },
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages }),
    }));
    const replies = await findThreadReplies("thread-1", "original", "me@example.invalid", []);
    expect(replies.map((reply) => reply.id)).toEqual(["external"]);
    expect(replies[0].domainVerified).toBe(false);
  });

  it("does not match the original request as sent grievance evidence", async () => {
    const raw = "From: me@example.invalid\r\nSubject: Access request DPDP-ABCD-EFGH\r\n\r\nOriginal";
    const encoded = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "original", threadId: "thread-1" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "original", threadId: "thread-1", raw: encoded, labelIds: ["SENT"] }) });
    vi.stubGlobal("fetch", fetchMock);
    await expect(findSentMessage(
      "DPDP-ABCD-EFGH",
      "grievance_sent",
      "Grievance request DPDP-ABCD-EFGH",
    )).rejects.toThrow("No sent grievance message");
  });

  it("does not match grievance-titled mail as an original request", async () => {
    const raw = "From: me@example.invalid\r\nSubject: Re: Grievance request DPDP-ABCD-EFGH\r\n\r\nGrievance";
    const encoded = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [{ id: "grievance", threadId: "thread-1" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "grievance", threadId: "thread-1", raw: encoded, labelIds: ["SENT"] }) });
    vi.stubGlobal("fetch", fetchMock);
    await expect(findSentMessage(
      "DPDP-ABCD-EFGH",
      "sent",
      "Access request DPDP-ABCD-EFGH",
    )).rejects.toThrow("No sent request message");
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
