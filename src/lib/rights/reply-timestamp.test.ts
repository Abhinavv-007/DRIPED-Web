import { describe, expect, it } from "vitest";
import { replyTimestamp } from "./reply-timestamp";

describe("reply event timestamps", () => {
  it("keeps the Gmail date while advancing a reply beyond the last state transition", () => {
    expect(replyTimestamp("1000000", 2000, 3000)).toEqual({
      at: 2001,
      gmailDate: 1000,
      receivedAt: 1000,
    });
  });
});
