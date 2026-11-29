import { describe, expect, it } from "vitest";
import { newRequestToken } from "@driped/rights";
import { WIZARD_REQUEST_TYPES, renderRightsPreview, rightsTemplateSubject } from "./template-preview";

const token = newRequestToken();
const context = {
  companyName: "Example",
  identifier: { kind: "email" as const, value: "person@example.invalid" },
  userName: "Example Person",
  userEmail: "person@example.invalid",
  token,
  sentAt: 1_800_000_000,
  replyBy: 1_802_592_000,
  mode: "statutory" as const,
};

describe("Rights template previews", () => {
  it("collects nomination fields before rendering the preview", () => {
    expect(() => renderRightsPreview("nomination", context)).toThrow("nominee name");
    const rendered = renderRightsPreview("nomination", {
      ...context,
      nomineeName: "Nominee",
      relationship: "Sibling",
      nomineeContact: "nominee@example.invalid",
    });
    expect(rendered.body).toContain("Nominee: Nominee");
    expect(rendered.body).toContain("Relationship: Sibling");
  });

  it("does not offer a standalone grievance request", () => {
    expect(WIZARD_REQUEST_TYPES).not.toContain("grievance");
    expect(() => renderRightsPreview("grievance", context)).toThrow("reference the original request");
    expect(renderRightsPreview("grievance", {
      ...context,
      originalToken: context.token,
      originalSentAt: context.sentAt,
    }).body).toContain(`Original request token: ${context.token}`);
    expect(rightsTemplateSubject("grievance", context.token)).toBe(
      renderRightsPreview("grievance", {
        ...context,
        originalToken: context.token,
        originalSentAt: context.sentAt,
      }).subject,
    );
  });
});
