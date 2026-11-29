export type VerificationKind = "receipt" | "board_pack" | "audit_bundle" | "format";
export type StepName = "origin" | "signature" | "inclusion" | "consistency" | "cosignatures";
export type StepStatus = "pass" | "fail" | "not_applicable" | "pending";

export interface VerificationStep {
  status: StepStatus;
  message?: string;
}

export interface VerificationEvidence {
  ok: boolean;
  checks?: Partial<Record<StepName, boolean>>;
  consistencyProofPresent?: boolean;
  verifiedCosignatures?: number;
  pinnedWitnessKeys?: number;
  failedStep?: StepName;
  error?: string;
}

export const FORMAT_FAILURE_TITLE = "Not a valid receipt, Board pack or audit bundle";

export function formatFailure(detail: string) {
  return { title: FORMAT_FAILURE_TITLE, detail };
}

export function emptyVerificationOutput() {
  return {
    steps: {} as Partial<Record<StepName, VerificationStep>>,
    report: "",
    error: "",
    detail: "",
  };
}

const STEP_NAMES: StepName[] = ["origin", "signature", "inclusion", "consistency", "cosignatures"];

function failureStep(error: string): StepName {
  if (/origin/i.test(error)) return "origin";
  if (/consisten/i.test(error)) return "consistency";
  if (/cosign|witness/i.test(error)) return "cosignatures";
  if (/inclusion|commitment|entry|index|merkle/i.test(error)) return "inclusion";
  return "signature";
}

export function verificationSteps(
  kind: VerificationKind,
  result: VerificationEvidence,
): Record<StepName, VerificationStep> {
  if (kind === "format") {
    return Object.fromEntries(STEP_NAMES.map((name) => [name, { status: "pending" }])) as Record<StepName, VerificationStep>;
  }
  const failed = result.failedStep ?? (result.ok ? undefined : failureStep(result.error ?? ""));
  const steps = {} as Record<StepName, VerificationStep>;

  for (const name of STEP_NAMES) {
    if (name === "consistency") {
      if (failed === name) {
        steps[name] = { status: "fail", message: result.error };
        continue;
      }
      if (kind !== "audit_bundle" || result.consistencyProofPresent === false) {
        steps[name] = { status: "not_applicable" };
        continue;
      }
      if (result.consistencyProofPresent === undefined) {
        steps[name] = { status: "pending" };
        continue;
      }
    }
    if (name === "cosignatures") {
      const verified = result.verifiedCosignatures ?? 0;
      const pinned = result.pinnedWitnessKeys ?? 0;
      steps[name] = verified >= 2 && pinned === 3
        ? { status: "pass" }
        : failed === name
          ? { status: "fail", message: result.error }
          : { status: "pending", message: "Not final yet — fewer than 2 of 3 pinned witnesses have verified." };
      continue;
    }
    const checked = result.checks?.[name];
    steps[name] = checked === true
      ? { status: "pass" }
      : checked === false || failed === name
        ? { status: "fail", message: failed === name ? result.error : undefined }
        : { status: "pending" };
  }

  return steps;
}

export function failedVerificationStep(error: string, stage?: StepName): StepName {
  return stage ?? failureStep(error);
}
