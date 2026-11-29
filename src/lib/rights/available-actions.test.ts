import { describe, expect, it } from "vitest";
import { availableRightsActions } from "./available-actions";

describe("Rights timeline actions", () => {
  it("offers late replies and grievance answers in their accepting states", () => {
    expect(availableRightsActions({ status: "no_reply" } as never)).toContain("check_replies");
    expect(availableRightsActions({ status: "grievance_sent" } as never)).toContain("check_replies");
    expect(availableRightsActions({ status: "grievance_overdue" } as never)).toContain("check_replies");
  });

  it("offers Board pack preparation only after an unsatisfactory answer or overdue grievance", () => {
    expect(availableRightsActions({ status: "grievance_answered", unsatisfactory: false } as never))
      .not.toContain("prepare_board_pack");
    expect(availableRightsActions({ status: "grievance_answered", unsatisfactory: true } as never))
      .toContain("prepare_board_pack");
    expect(availableRightsActions({ status: "grievance_overdue" } as never))
      .toContain("prepare_board_pack");
  });
});
