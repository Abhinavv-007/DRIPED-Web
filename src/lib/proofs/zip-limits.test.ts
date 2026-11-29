import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { verifyAuditBundleBytes } from "./audit-bundle";
import { verifyBoardPackBytes } from "./board-pack";
import {
  assertProofZipLimits,
  MAX_PROOF_ENTRY_BYTES,
} from "./zip-limits";

function zipWithClaimedEntrySize(size: number): Uint8Array {
  const bytes = zipSync({ "claim.json": new Uint8Array([1]) });
  const centralDirectory = Array.from(bytes).findIndex((byte, index) =>
    byte === 0x50 && bytes[index + 1] === 0x4b && bytes[index + 2] === 0x01 && bytes[index + 3] === 0x02);
  if (centralDirectory < 0) throw new Error("ZIP central directory not found.");
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(centralDirectory + 24, size, true);
  return bytes;
}

describe("proof ZIP limits", () => {
  it("rejects a central-directory entry claiming a huge expanded size before verification", () => {
    const bytes = zipWithClaimedEntrySize(MAX_PROOF_ENTRY_BYTES + 1);
    expect(() => assertProofZipLimits(bytes)).toThrow("25 MiB");
    expect(() => verifyBoardPackBytes(bytes, "unused")).toThrow("25 MiB");
    expect(() => verifyAuditBundleBytes(bytes, "unused")).toThrow("25 MiB");
  });

  it("accepts a small well-formed archive", () => {
    expect(() => assertProofZipLimits(zipSync({ "proof.json": new Uint8Array([1]) }))).not.toThrow();
  });
});
