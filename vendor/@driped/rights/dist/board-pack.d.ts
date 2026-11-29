import type { Receipt } from "@driped/proof";
export interface BoardPackMessage {
    name: string;
    raw: Uint8Array;
    salt: Uint8Array;
    receipt: Receipt;
}
export interface BuildBoardPackInput {
    request: unknown;
    timeline: unknown;
    messages: readonly BoardPackMessage[];
    verifierKey: string;
}
export interface BoardPackFileResult {
    path: string;
    ok: boolean;
    reason?: string;
}
export interface BoardPackMessageResult {
    name: string;
    path: string;
    kind?: string;
    ok: boolean;
    reason?: string;
}
export interface BoardPackVerification {
    ok: boolean;
    files: BoardPackFileResult[];
    messages: BoardPackMessageResult[];
    reason?: string;
}
export declare function buildBoardPack(input: BuildBoardPackInput): Uint8Array;
export declare function verifyBoardPack(zipBytes: Uint8Array, verifierKey: string): BoardPackVerification;
//# sourceMappingURL=board-pack.d.ts.map