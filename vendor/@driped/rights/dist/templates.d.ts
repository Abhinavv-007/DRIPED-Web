export declare const TEMPLATE_VERSION = "1.0.0";
export declare const COMMENCEMENT = "2027-05-13T00:00:00+05:30";
export declare const COMMENCEMENT_UNIX_SECONDS: number;
export type RightType = "access" | "correction" | "erasure" | "withdrawal" | "nomination" | "grievance";
export type TemplateMode = "courtesy" | "statutory";
export type IdentifierKind = "email" | "mobile" | "account_id";
export interface CorrectionField {
    field: string;
    current: string;
    corrected: string;
}
export interface RequestTemplateContext {
    companyName: string;
    identifier: {
        kind: IdentifierKind;
        value: string;
    };
    userName: string;
    userEmail: string;
    token: string;
    sentAt: number;
    replyBy: number;
    mode: TemplateMode;
    corrections?: CorrectionField[];
    nomineeName?: string;
    relationship?: string;
    nomineeContact?: string;
    originalToken?: string;
    originalSentAt?: number;
}
export interface RenderedTemplate {
    subject: string;
    body: string;
}
export declare function templateMode(nowSeconds?: number, commencementSeconds?: number): TemplateMode;
export declare function renderTemplate(type: RightType, context: RequestTemplateContext): RenderedTemplate;
//# sourceMappingURL=templates.d.ts.map