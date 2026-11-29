import { renderTemplate, type RequestTemplateContext, type RightType } from "@driped/rights";

export const WIZARD_REQUEST_TYPES: readonly Exclude<RightType, "grievance">[] = [
  "access",
  "correction",
  "erasure",
  "withdrawal",
  "nomination",
];

export function renderRightsPreview(type: RightType, context: RequestTemplateContext) {
  if (
    type === "nomination" &&
    (!context.nomineeName?.trim() || !context.relationship?.trim() || !context.nomineeContact?.trim())
  ) {
    throw new Error("Nomination requires a nominee name, relationship, and contact.");
  }
  return renderTemplate(type, context);
}

export function rightsTemplateSubject(type: RightType, token: string): string {
  const sentAt = 1;
  const context: RequestTemplateContext = {
    companyName: "Company",
    identifier: { kind: "email", value: "person@example.invalid" },
    userName: "Data Principal",
    userEmail: "person@example.invalid",
    token,
    sentAt,
    replyBy: sentAt + 1,
    mode: "courtesy",
    ...(type === "correction"
      ? { corrections: [{ field: "Field", current: "", corrected: "Value" }] }
      : {}),
    ...(type === "nomination"
      ? { nomineeName: "Nominee", relationship: "Representative", nomineeContact: "nominee@example.invalid" }
      : {}),
    ...(type === "grievance" ? { originalToken: token, originalSentAt: sentAt } : {}),
  };
  return renderRightsPreview(type, context).subject;
}
