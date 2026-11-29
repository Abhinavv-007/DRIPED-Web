export interface GmailComposeInput {
    to: string;
    subject: string;
    body: string;
}
export type GmailComposeResult = {
    url: string;
} | {
    tooLong: true;
};
export declare function gmailComposeUrl(input: GmailComposeInput): GmailComposeResult;
export declare function sentMessageQuery(token: string): string;
//# sourceMappingURL=gmail.d.ts.map