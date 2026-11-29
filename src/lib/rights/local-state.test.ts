import { describe, expect, it } from "vitest";
import { applyEvent, initialRightsState } from "@driped/rights";
import { availableRightsActions } from "./available-actions";
import type { LocalRightsRequest } from "./store";
import {
  replyEvidenceIsLate,
  replyLateFromState,
  rightsStateForReplyHandling,
} from "./local-state";

describe("Rights local state replay", () => {
  it("replays an imported sent proof so a reply can become a real transition", () => {
    const createdAt = 1_700_000_000;
    const draft = initialRightsState(createdAt, "access");
    const record: LocalRightsRequest = {
      id: "state-replay",
      token: "DPDP-ABCD-EFGH",
      company: "Example",
      type: "access",
      createdAt,
      state: draft,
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
    const state = rightsStateForReplyHandling(draft, record);

    expect(state.status).toBe("sent");
    expect(applyEvent(state, { type: "reply", at: state.lastEventAt + 1 }).status).toBe("replied");
  });

  it("keeps a pre-deadline Gmail reply on time after the server's no-reply transition", () => {
    const createdAt = 1_700_000_000;
    const sent = applyEvent(initialRightsState(createdAt, "access"), {
      type: "sent",
      at: createdAt + 1,
      replyDays: 7,
    });
    const noReply = applyEvent(sent, { type: "no_reply", at: sent.replyBy! });
    const replyAt = noReply.lastEventAt + 1;
    const serverState = applyEvent(noReply, { type: "reply", at: replyAt });
    const gmailDate = sent.replyBy! - 1;
    const record: LocalRightsRequest = {
      id: "on-time-reply",
      token: "DPDP-ABCD-EFGH",
      company: "Example",
      type: "access",
      createdAt,
      state: serverState,
      events: [
        { event: "sent", at: sent.sentAt!, replyDays: sent.replyDays },
        { event: "reply", at: replyAt, gmailDate },
      ],
    };

    const effective = rightsStateForReplyHandling(serverState, record);
    expect(serverState.late).toBe(true);
    expect(replyEvidenceIsLate(gmailDate, sent.replyBy)).toBe(false);
    expect(effective.late).toBeUndefined();
    expect(availableRightsActions(effective)).not.toContain("start_grievance");
    expect(availableRightsActions(effective)).not.toContain("prepare_board_pack");
  });

  it("prefers server lateness when the event includes receivedAt", () => {
    const createdAt = 1_700_000_000;
    const sent = applyEvent(initialRightsState(createdAt, "access"), {
      type: "sent",
      at: createdAt + 1,
      replyDays: 7,
    });
    const noReply = applyEvent(sent, { type: "no_reply", at: sent.replyBy! });
    const serverState = applyEvent(noReply, {
      type: "reply",
      at: noReply.lastEventAt + 1,
      receivedAt: sent.replyBy!,
    });

    expect(replyLateFromState(serverState, sent.replyBy! + 1, sent.replyBy!)).toBe(false);
  });
});
