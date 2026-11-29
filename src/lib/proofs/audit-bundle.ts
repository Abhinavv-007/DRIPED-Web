import { verifyAuditBundleBytes as verifyAuditBundleSource } from "./audit-bundle-source";
import { assertProofZipLimits } from "./zip-limits";

export { MAX_AUDIT_BUNDLE_BYTES } from "./audit-bundle-source";

export function verifyAuditBundleBytes(bytes: Uint8Array, verifierKey: string) {
  assertProofZipLimits(bytes);
  return verifyAuditBundleSource(bytes, verifierKey);
}
