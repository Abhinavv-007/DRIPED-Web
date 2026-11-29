import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("vendored Audit verifier provenance", () => {
  it("matches the source hash recorded in VERSION", () => {
    const verifier = readFileSync(resolve(process.cwd(), "src/lib/proofs/audit-bundle-source.ts"), "utf8");
    const version = readFileSync(resolve(process.cwd(), "vendor/@driped/VERSION"), "utf8");
    const expected = version.match(/^audit-bundle-source\.ts sha256:([0-9a-f]{64})$/m)?.[1];
    const body = verifier.replace(/^\/\/ Generated from .*?\n/u, "").replaceAll("BigInt(0)", "0n");
    expect(expected).toBeTruthy();
    expect(createHash("sha256").update(body).digest("hex")).toBe(expected);
  });
});
