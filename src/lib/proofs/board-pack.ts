import { verifyBoardPack } from "@driped/rights";
import { assertProofZipLimits } from "./zip-limits";

export function verifyBoardPackBytes(bytes: Uint8Array, verifierKey: string) {
  assertProofZipLimits(bytes);
  return verifyBoardPack(bytes, verifierKey);
}
