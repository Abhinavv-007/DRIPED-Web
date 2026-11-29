export type RequestTokenRandom = (length: number) => Uint8Array;
export declare function newRequestToken(rng?: RequestTokenRandom): string;
export declare function parseRequestToken(value: string): string;
//# sourceMappingURL=tokens.d.ts.map