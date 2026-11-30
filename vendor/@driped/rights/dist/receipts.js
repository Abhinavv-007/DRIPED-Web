import { encodeHex, encodeEntry, verifyReceipt } from "@driped/proof";
import { sha256 } from "@noble/hashes/sha2.js";
import { RightsError } from "./errors.js";
export const PROOF_HOST = "proof.abhnv.in";
export const RIGHTS_ORIGIN = `${PROOF_HOST}/rights`;
export const RIGHTS_ENTRY_KINDS = [
    "rights.sent",
    "rights.reply",
    "rights.grievance",
    "rights.form",
    "rights.closed"
];
export function messageCommitment(raw, salt) {
    if (!(raw instanceof Uint8Array) || !(salt instanceof Uint8Array) || salt.length !== 32) {
        throw new RightsError("A message commitment needs raw bytes and a 32-byte salt", "COMMITMENT_INPUT_INVALID");
    }
    const input = new Uint8Array(salt.length + raw.length);
    input.set(salt);
    input.set(raw, salt.length);
    return encodeHex(sha256(input));
}
export function rightsEntry(kind, t, c) {
    if (!RIGHTS_ENTRY_KINDS.includes(kind)) {
        throw new RightsError("Unknown rights log entry kind", "ENTRY_KIND_INVALID");
    }
    return encodeEntry({ v: 1, kind, t, c });
}
export function verifyRightsReceipt(raw, salt, receipt, verifierKey) {
    const expectedCommitment = messageCommitment(raw, salt);
    const result = verifyReceipt(receipt, [verifierKey], {
        expectedOrigin: RIGHTS_ORIGIN,
        expectedCommitment
    });
    if (result.ok && !RIGHTS_ENTRY_KINDS.includes(result.entry.kind)) {
        return { ok: false, reason: "Receipt is not for a rights entry" };
    }
    return result;
}
//# sourceMappingURL=receipts.js.map