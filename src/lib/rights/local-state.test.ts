import { describe, expect, it } from "vitest";
import { applyEvent, initialRightsState } from "@driped/rights";
import type { LocalRightsRequest } from "./store";
import { rightsStateForReplyHandling } from "./local-state";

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
});
