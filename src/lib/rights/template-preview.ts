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
