import { type Receipt, type VerifyReceiptResult } from "@driped/proof";
export declare const PROOF_HOST = "proof.abhnv.in";
export declare const RIGHTS_ORIGIN = "proof.abhnv.in/rights";
export declare const RIGHTS_ENTRY_KINDS: readonly ["rights.sent", "rights.reply", "rights.grievance", "rights.form", "rights.closed"];
export type RightsEntryKind = (typeof RIGHTS_ENTRY_KINDS)[number];
export declare function messageCommitment(raw: Uint8Array, salt: Uint8Array): string;
export declare function rightsEntry(kind: RightsEntryKind, t: number, c: string): Uint8Array;
export declare function verifyRightsReceipt(raw: Uint8Array, salt: Uint8Array, receipt: Receipt, verifierKey: string): VerifyReceiptResult;
//# sourceMappingURL=receipts.d.ts.map