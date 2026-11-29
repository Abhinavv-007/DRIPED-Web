export type DkimStatus = "pass" | "fail" | "none" | "temperror" | "permerror";
export type DkimCanonicalization = "simple" | "relaxed";
export interface DkimTxtResult {
    records: string[];
    ad: boolean;
}
export interface DkimVerificationOptions {
    resolveTxt: (name: string) => Promise<DkimTxtResult>;
    now?: number;
    partialBody?: boolean;
}
export interface DkimVerificationResult {
    result: DkimStatus;
    domain?: string;
    selector?: string;
    algorithm?: string;
    reason?: string;
    dnssec?: boolean;
    warnings?: string[];
}
export declare function canonicalizeDkimBody(body: Uint8Array, mode: DkimCanonicalization): Uint8Array;
export declare function canonicalizeDkimHeaders(raw: Uint8Array, names: readonly string[], mode: DkimCanonicalization): Uint8Array;
export declare function verifyDkim(raw: Uint8Array, options: DkimVerificationOptions): Promise<DkimVerificationResult>;
export declare function dohResolveTxt(name: string, fetchImpl?: typeof fetch): Promise<DkimTxtResult>;
export declare function dkimBase64(bytes: Uint8Array): string;
export declare function dkimUtf8(value: string): Uint8Array;
//# sourceMappingURL=dkim.d.ts.map