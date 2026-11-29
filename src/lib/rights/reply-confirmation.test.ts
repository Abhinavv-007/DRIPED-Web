import { describe, expect, it } from "vitest";
import { replyDkimConfirmation } from "./reply-confirmation";

describe("reply confirmation", () => {
  it("shows DKIM failures before asking to record a reply", () => {
    expect(replyDkimConfirmation({ ok: false, reason: "signature mismatch" }, "privacy@example.com"))
      .toBe("DKIM FAILED: signature mismatch Record this company reply from privacy@example.com?");
  });
});
