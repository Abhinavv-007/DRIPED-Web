import { describe, expect, it } from "vitest";
import { replyDkimConfirmation } from "./reply-confirmation";

describe("reply confirmation", () => {
  it("shows DKIM failures before asking to record a reply", () => {
    expect(replyDkimConfirmation({ ok: false, reason: "signature mismatch" }, "privacy@example.com"))
      .toBe("DKIM FAILED: signature mismatch Record this company reply from privacy@example.com?");
  });

  it("warns when the sender domain has no directory verification", () => {
    expect(replyDkimConfirmation({ ok: true }, "privacy@example.com", false))
      .toBe("WARNING: sender domain is unverified. DKIM passed. Record this company reply from privacy@example.com?");
  });
});
