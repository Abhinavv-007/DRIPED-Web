import { describe, expect, it } from "vitest";
import {
  emptyVerificationOutput,
  formatFailure,
  verificationSteps,
  type VerificationEvidence,
} from "./steps";

const passing: VerificationEvidence = {
  ok: true,
  checks: { origin: true, signature: true, inclusion: true, consistency: true },
  consistencyProofPresent: true,
  verifiedCosignatures: 2,
  pinnedWitnessKeys: 3,
};

describe("proof verification step mapping", () => {
  it.each(["receipt", "board_pack", "audit_bundle"] as const)("maps a verified %s", (kind) => {
    const steps = verificationSteps(kind, passing);
    expect(steps.origin.status).toBe("pass");
    expect(steps.signature.status).toBe("pass");
    expect(steps.inclusion.status).toBe("pass");
    expect(steps.consistency.status).toBe(kind === "audit_bundle" ? "pass" : "not_applicable");
    expect(steps.cosignatures.status).toBe("pass");
  });

  it.each(["receipt", "board_pack", "audit_bundle"] as const)("maps a failed %s without inventing passes", (kind) => {
    const steps = verificationSteps(kind, {
      ok: false,
      checks: { origin: true },
      consistencyProofPresent: kind === "audit_bundle",
      failedStep: "signature",
      error: "checkpoint signature is invalid",
    });
    expect(steps.origin.status).toBe("pass");
    expect(steps.signature).toEqual({ status: "fail", message: "checkpoint signature is invalid" });
    expect(steps.inclusion.status).toBe("pending");
    expect(steps.consistency.status).toBe(kind === "audit_bundle" ? "pending" : "not_applicable");
    expect(steps.cosignatures.status).toBe("pending");
  });

  it("keeps fewer than two pinned witness signatures pending", () => {
    expect(verificationSteps("receipt", { ...passing, verifiedCosignatures: 1 }).cosignatures.status).toBe("pending");
  });

  it("marks absent audit consistency proofs not applicable", () => {
    expect(verificationSteps("audit_bundle", { ...passing, consistencyProofPresent: false }).consistency.status)
      .toBe("not_applicable");
  });

  it("shows a failed audit consistency proof with its verifier error", () => {
    expect(verificationSteps("audit_bundle", {
      ok: false,
      consistencyProofPresent: true,
      failedStep: "consistency",
      error: "consistency proof is invalid",
    }).consistency).toEqual({ status: "fail", message: "consistency proof is invalid" });
  });

  it("keeps audit consistency pending when proof presence is unknown", () => {
    expect(verificationSteps("audit_bundle", { ok: false }).consistency.status).toBe("pending");
  });

  it("clears the previous result when a new verification starts", () => {
    expect(emptyVerificationOutput()).toEqual({
      steps: {},
      report: "",
      error: "",
      detail: "",
    });
  });

  it("keeps every step pending for an unparseable or unknown file", () => {
    const steps = verificationSteps("format", {
      ok: false,
      failedStep: "signature",
      error: "Unexpected token in JSON",
    });
    expect(Object.values(steps).map((step) => step.status)).toEqual(Array(5).fill("pending"));
    expect(formatFailure("Unexpected token in JSON")).toEqual({
      title: "Not a valid receipt, Board pack or audit bundle",
      detail: "Unexpected token in JSON",
    });
  });

  it("prefers an explicit verifier stage over the error fallback", () => {
    expect(verificationSteps("receipt", {
      ok: false,
      failedStep: "inclusion",
      error: "checkpoint signature failed",
    }).inclusion.status).toBe("fail");
    expect(verificationSteps("receipt", {
      ok: false,
      failedStep: "inclusion",
      error: "checkpoint signature failed",
    }).signature.status).toBe("pending");
  });
});
