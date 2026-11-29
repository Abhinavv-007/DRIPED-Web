"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, FileCheck2, FileUp, LockKeyhole, XCircle } from "lucide-react";
import { verifyRightsReceipt } from "@driped/rights";
import { decodeBase64, decodeHex, verifyCheckpoint, verifyReceipt } from "@driped/proof";
import { unzipSync } from "fflate";
import { verifyAuditBundleBytes } from "@/lib/proofs/audit-bundle";
import { verifyBoardPackBytes } from "@/lib/proofs/board-pack";
import { assertProofZipLimits, MAX_PROOF_ARCHIVE_BYTES } from "@/lib/proofs/zip-limits";
import { prettyProofReport } from "@/lib/proofs/pretty";
import {
  emptyVerificationOutput,
  formatFailure,
  failedVerificationStep,
  verificationSteps,
  type StepName,
  type VerificationEvidence,
  type VerificationKind,
  type VerificationStep,
} from "@/lib/proofs/steps";
import { rightsStore, type LocalRightsRequest } from "@/lib/rights/store";
import { useAuthStore } from "@/lib/stores/auth-store";

const STEPS: StepName[] = ["origin", "signature", "inclusion", "consistency", "cosignatures"];
const PINNED_KEY = process.env.NEXT_PUBLIC_RIGHTS_LOG_KEY ?? "";
const WITNESS_KEYS = (process.env.NEXT_PUBLIC_PROOF_WITNESS_KEYS ?? "").split(",").map((value) => value.trim()).filter(Boolean).slice(0, 3);

class ProofFormatError extends Error {}

class ProofVerifierError extends Error {
  constructor(message: string, readonly stage?: StepName) {
    super(message);
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : "The file could not be parsed.";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function verifierStage(value: unknown): StepName | undefined {
  if (!isRecord(value)) return undefined;
  const stage = value.stage ?? value.step ?? value.failedStep;
  return typeof stage === "string" && STEPS.includes(stage as StepName) ? stage as StepName : undefined;
}

function parseJson(bytes: Uint8Array, label: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch (cause) {
    throw new ProofFormatError(`${label}: ${messageOf(cause)}`);
  }
}

function parseJsonLines(bytes: Uint8Array, label: string): void {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text) return;
    const lines = text.endsWith("\n") ? text.slice(0, -1).split("\n") : text.split("\n");
    if (lines.some((line) => line.length === 0)) throw new Error("Empty JSONL line");
    lines.forEach((line) => JSON.parse(line) as unknown);
  } catch (cause) {
    throw new ProofFormatError(`${label}: ${messageOf(cause)}`);
  }
}

function isReceipt(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return Object.keys(value).sort().join(",") === "checkpoint,entry,index,origin,proof,v" &&
    value.v === 1 &&
    typeof value.origin === "string" &&
    Number.isSafeInteger(value.index) &&
    typeof value.entry === "string" &&
    typeof value.checkpoint === "string" &&
    Array.isArray(value.proof) &&
    value.proof.every((hash) => typeof hash === "string");
}

function isReceiptFile(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  if (isReceipt(value)) return true;
  const salt = value.salt;
  return typeof value.raw === "string" &&
    (typeof salt === "string" || (Array.isArray(salt) && salt.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255))) &&
    isReceipt(value.receipt);
}

function decodeReceiptSalt(value: unknown): Uint8Array {
  try {
    const salt = typeof value === "string"
      ? decodeHex(value.replace(/^hex:/, ""))
      : new Uint8Array(value as number[]);
    if (salt.length !== 32) throw new Error("Receipt salt must be 32 bytes.");
    return salt;
  } catch (cause) {
    throw new ProofFormatError(messageOf(cause));
  }
}

function detectZipKind(bytes: Uint8Array): "board_pack" | "audit_bundle" {
  assertProofZipLimits(bytes);
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch (cause) {
    throw new ProofFormatError(messageOf(cause));
  }
  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) throw new ProofFormatError("ZIP archive is missing manifest.json.");
  const manifest = parseJson(manifestBytes, "manifest.json");
  if (!isRecord(manifest) || !isRecord(manifest.files)) {
    throw new ProofFormatError("manifest.json does not describe a supported proof bundle.");
  }
  if (
    manifest.format === "driped-audit-export-v2" &&
    typeof manifest.checkpoint === "string" &&
    files["entries.jsonl"] &&
    files["VERIFY.md"]
  ) {
    parseJsonLines(files["entries.jsonl"], "entries.jsonl");
    for (const [name, content] of Object.entries(files)) {
      if (/^parts\/part-[0-9]+\.jsonl$/u.test(name)) parseJsonLines(content, name);
    }
    return "audit_bundle";
  }
  if (manifest.v === 1 && files["timeline.json"] && files["VERIFY.md"]) {
    parseJson(files["timeline.json"], "timeline.json");
    for (const [name, content] of Object.entries(files)) {
      if (/^receipts\/.+\.json$/u.test(name)) parseJson(content, name);
    }
    return "board_pack";
  }
  throw new ProofFormatError("ZIP manifest does not identify a Board pack or Audit bundle.");
}

function fromRaw(value: unknown): Uint8Array {
  if (typeof value !== "string") throw new ProofFormatError("Receipt file must include raw message bytes.");
  if (value.startsWith("base64:")) {
    try {
      return decodeBase64(value.slice(7));
    } catch (cause) {
      throw new ProofFormatError(messageOf(cause));
    }
  }
  return new TextEncoder().encode(value);
}

function boardPackWitnessCount(bytes: Uint8Array, key: string): number {
  assertProofZipLimits(bytes);
  const receipts = Object.entries(unzipSync(bytes)).filter(([name]) => /^receipts\/[0-9]+\.json$/u.test(name));
  if (!receipts.length) return 0;
  return Math.min(...receipts.map(([, contents]) => {
    const record = JSON.parse(new TextDecoder().decode(contents)) as { receipt?: unknown };
    const verified = verifyReceipt(record.receipt, [key], { cosignerKeys: WITNESS_KEYS });
    return verified.ok ? verified.cosigners.length : 0;
  }));
}

export default function ProofsPage() {
  const reduceMotion = useReducedMotion();
  const user = useAuthStore((state) => state.user);
  const authLoading = useAuthStore((state) => state.isLoading);
  const inputRef = useRef<HTMLInputElement>(null);
  const uid = user?.id;
  const [key, setKey] = useState(PINNED_KEY);
  const [status, setStatus] = useState<"idle" | "checking" | "pass" | "fail">("idle");
  const [steps, setSteps] = useState<Partial<Record<StepName, VerificationStep>>>({});
  const [report, setReport] = useState("");
  const [recordSnapshot, setRecordSnapshot] = useState<{ uid: string; records: LocalRightsRequest[] } | null>(null);
  const records = !authLoading && uid && recordSnapshot?.uid === uid ? recordSnapshot.records : [];
  const [error, setError] = useState("");
  const [errorDetail, setErrorDetail] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (authLoading || !uid) return;
    let live = true;
    void rightsStore.list(uid)
      .then((result) => { if (live) setRecordSnapshot({ uid, records: result }); })
      .catch(() => { if (live) setRecordSnapshot({ uid, records: [] }); });
    return () => { live = false; };
  }, [authLoading, uid]);

  const verifyFile = async (file: File) => {
    setStatus("checking");
    const empty = emptyVerificationOutput();
    setError(empty.error);
    setErrorDetail(empty.detail);
    setSteps(empty.steps);
    setReport(empty.report);
    let kind: VerificationKind = "format";
    try {
      if (file.size > MAX_PROOF_ARCHIVE_BYTES) throw new ProofFormatError("Proof file exceeds the 25 MiB limit.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (file.name.toLowerCase().endsWith(".zip")) {
        kind = detectZipKind(bytes);
        if (kind === "board_pack") {
          let board;
          try {
            board = verifyBoardPackBytes(bytes, key);
          } catch (cause) {
            throw new ProofVerifierError(messageOf(cause), verifierStage(cause));
          }
          if (!board.ok) throw new ProofVerifierError(board.reason ?? "Board pack verification failed.", verifierStage(board));
          const evidence: VerificationEvidence = {
            ok: true,
            checks: { origin: true, signature: true, inclusion: true },
            verifiedCosignatures: boardPackWitnessCount(bytes, key),
            pinnedWitnessKeys: WITNESS_KEYS.length,
          };
          setSteps(verificationSteps("board_pack", evidence));
          setReport(prettyProofReport(board));
        } else {
          const manifest = parseJson(unzipSync(bytes)["manifest.json"]!, "manifest.json") as {
            checkpoint: string;
            consistency?: { proof?: unknown[] };
          };
          let audit: unknown;
          let checkpoint: ReturnType<typeof verifyCheckpoint>;
          try {
            audit = verifyAuditBundleBytes(bytes, key);
            checkpoint = verifyCheckpoint(manifest.checkpoint, [key], WITNESS_KEYS);
          } catch (cause) {
            throw new ProofVerifierError(messageOf(cause), verifierStage(cause));
          }
          const evidence: VerificationEvidence = {
            ok: true, checks: { origin: true, signature: true, inclusion: true, consistency: true },
            consistencyProofPresent: (manifest.consistency?.proof?.length ?? 0) > 0,
            verifiedCosignatures: checkpoint.cosigners.length,
            pinnedWitnessKeys: WITNESS_KEYS.length,
          };
          setSteps(verificationSteps("audit_bundle", evidence));
          setReport(prettyProofReport(audit));
        }
      } else if (file.name.toLowerCase().endsWith(".json")) {
        const document = parseJson(bytes, "Receipt JSON");
        if (!isReceiptFile(document)) throw new ProofFormatError("JSON does not contain a supported receipt.");
        kind = "receipt";
        if (isRecord(document) && document.raw !== undefined && document.salt !== undefined && document.receipt !== undefined) {
          const raw = fromRaw(document.raw);
          const salt = decodeReceiptSalt(document.salt);
          let result: ReturnType<typeof verifyRightsReceipt>;
          let witnessResult: ReturnType<typeof verifyReceipt>;
          try {
            result = verifyRightsReceipt(raw, salt, document.receipt as never, key);
            if (!result.ok) throw new ProofVerifierError(result.reason, verifierStage(result));
            witnessResult = verifyReceipt(document.receipt, [key], { cosignerKeys: WITNESS_KEYS });
          } catch (cause) {
            if (cause instanceof ProofVerifierError) throw cause;
            throw new ProofVerifierError(messageOf(cause), verifierStage(cause));
          }
          setSteps(verificationSteps("receipt", {
            ok: true, checks: { origin: true, signature: true, inclusion: true },
            verifiedCosignatures: witnessResult.ok ? witnessResult.cosigners.length : 0,
            pinnedWitnessKeys: WITNESS_KEYS.length,
          }));
          setReport(prettyProofReport(result));
        } else {
          let result: ReturnType<typeof verifyReceipt>;
          try {
            result = verifyReceipt(document, [key], { expectedOrigin: "proof.driped.in/rights", cosignerKeys: WITNESS_KEYS });
          } catch (cause) {
            throw new ProofVerifierError(messageOf(cause), verifierStage(cause));
          }
          if (!result.ok) throw new ProofVerifierError(result.reason, verifierStage(result));
          setSteps(verificationSteps("receipt", {
            ok: true, checks: { origin: true, signature: true, inclusion: true },
            verifiedCosignatures: result.cosigners.length, pinnedWitnessKeys: WITNESS_KEYS.length,
          }));
          setReport(prettyProofReport(result));
        }
      } else {
        throw new ProofFormatError("Choose a .json receipt or .zip proof bundle.");
      }
      setStatus("pass");
    } catch (cause) {
      setStatus("fail");
      if (cause instanceof ProofVerifierError) {
        setError(cause.message);
        setSteps(verificationSteps(kind, {
          ok: false,
          failedStep: failedVerificationStep(cause.message, cause.stage),
          error: cause.message,
        }));
      } else {
        const failure = formatFailure(messageOf(cause));
        setError(failure.title);
        setErrorDetail(failure.detail);
        setSteps(verificationSteps("format", { ok: false }));
      }
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-28 md:p-8">
      <header>
        <p className="font-heading text-xs font-black uppercase tracking-[0.2em] text-[color:var(--neo-gold)]">Cryptographic receipts</p>
        <h1 className="mt-2 font-heading text-3xl font-black md:text-4xl">Proofs</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Verify signed receipts, Rights Board packs and Driped Audit bundles in this browser. Verification uses public keys and never uploads proof files.
        </p>
      </header>

      <section className="brutal-card grid gap-6 p-5 md:grid-cols-[1.1fr_0.9fr] md:p-7">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg border-2 border-foreground/70 bg-primary/15 p-2"><FileCheck2 className="size-5 text-primary" /></div>
            <div><h2 className="font-heading text-xl font-black">Verify a proof file</h2><p className="text-sm text-muted-foreground">Receipt JSON · Board-pack ZIP · Audit bundle ZIP</p></div>
          </div>
          <label className="block text-sm font-bold">Verifier key
            <input value={key} onChange={(event) => setKey(event.target.value.trim())} className="mt-2 w-full rounded-lg border-2 border-foreground/40 bg-background p-3 font-mono text-xs" placeholder="Enter the pinned log verifier key" />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {key === PINNED_KEY ? <span className="font-bold text-emerald-700">Pinned Driped Rights key</span> : <span role="status" className="font-bold text-amber-700">Custom key: this only proves the file was signed by this key</span>}
            <button type="button" className="font-bold underline disabled:opacity-50" disabled={key === PINNED_KEY} onClick={() => setKey(PINNED_KEY)}>Reset to pinned</button>
          </div>
          <div
            role="group"
            aria-label="Choose a proof file or drop it here"
            onDragEnter={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              event.preventDefault();
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
            }}
            onDrop={async (event) => {
              event.preventDefault();
              setIsDragging(false);
              const file = event.dataTransfer.files[0];
              if (file && key && status !== "checking") await verifyFile(file);
            }}
            className={`rounded-xl border-2 border-dashed p-3 transition-colors ${isDragging ? "border-primary bg-primary/10" : "border-transparent"}`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".json,.zip,application/json,application/zip"
              className="sr-only"
              onChange={async (event) => {
                const input = event.currentTarget;
                try {
                  const file = input.files?.[0];
                  if (file) await verifyFile(file);
                } finally {
                  input.value = "";
                }
              }}
            />
            <button className="neo-button-primary flex w-full items-center justify-center gap-2 py-4" disabled={!key || status === "checking"} onClick={() => inputRef.current?.click()}>
              <FileUp className="size-5" /> {status === "checking" ? "Verifying locally…" : "Choose proof file"}
            </button>
            <p className="mt-3 text-center text-xs text-muted-foreground">Drop a proof file here, or choose one. Files are processed locally; Audit bundles are checked against the selected verifier key, signed checkpoint, entries and event commitments.</p>
          </div>
        </div>
        <div className="space-y-3 rounded-xl border-2 border-foreground/20 bg-background/50 p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-heading font-black">Verification steps</h3>
            {status === "pass" ? <CheckCircle2 className="size-5 text-emerald-500" /> : status === "fail" ? <XCircle className="size-5 text-destructive" /> : <LockKeyhole className="size-5 text-muted-foreground" />}
          </div>
          <ol className="space-y-2">
            {STEPS.map((step, index) => (
              <motion.li
                key={step}
                initial={reduceMotion ? false : { opacity: 0, x: 8 }}
                animate={{ opacity: status === "idle" ? 0.5 : 1, x: 0 }}
                transition={{ delay: reduceMotion ? 0 : index * 0.08 }}
                className="flex items-center gap-3 rounded-lg border border-foreground/15 px-3 py-2 text-sm"
              >
                <span className={`grid size-6 place-items-center rounded-full border ${steps[step]?.status === "pass" ? "border-emerald-600 bg-emerald-500/15 text-emerald-700" : steps[step]?.status === "fail" ? "border-destructive bg-destructive/10 text-destructive" : steps[step]?.status === "not_applicable" ? "border-foreground/25 bg-muted text-muted-foreground" : "border-amber-600 bg-amber-500/10 text-amber-700"}`}>
                  {steps[step]?.status === "pass" ? <CheckCircle2 className="size-4" /> : steps[step]?.status === "fail" ? <XCircle className="size-4" /> : steps[step]?.status === "not_applicable" ? "—" : index + 1}
                </span>
                <span className="font-semibold capitalize">{step}</span>
                <span className="ml-auto text-xs text-muted-foreground">{steps[step]?.status === "pass" ? "Pass" : steps[step]?.status === "fail" ? "Fail" : steps[step]?.status === "not_applicable" ? "N/A" : steps[step]?.status === "pending" ? "Pending" : "Waiting"}</span>
                {steps[step]?.message && <span className="basis-full text-xs text-destructive">{steps[step].message}</span>}
              </motion.li>
            ))}
          </ol>
          {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
          {errorDetail && <p className="text-xs text-destructive">{errorDetail}</p>}
          {report && <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted/60 p-3 text-[10px]">{report}</pre>}
        </div>
      </section>

      <section className="brutal-card space-y-4 p-5">
        <div className="flex items-center gap-2"><LockKeyhole className="size-4 text-primary" /><h2 className="font-heading text-lg font-black">Device-local proof receipts</h2></div>
        {records.length === 0 ? <p className="text-sm text-muted-foreground">No local proof receipts yet. Your Rights proofs appear here after a sent message is found.</p> : (
          <div className="grid gap-3 md:grid-cols-2">
            {records.flatMap((record) => record.events.filter((event) => event.receipt).map((event) => (
              <div key={`${record.id}-${event.event}-${event.at}`} className="brutal-card-flat flex items-center justify-between gap-3 p-3">
                <div><p className="font-bold">{record.company} · {event.event.replaceAll("_", " ")}</p><p className="font-mono text-xs text-muted-foreground">{record.token} · {new Date(event.at * 1000).toLocaleDateString()}</p></div>
                <span className="rounded-full bg-primary/15 px-2 py-1 text-[10px] font-black uppercase">Local</span>
              </div>
            )))}
          </div>
        )}
      </section>
    </div>
  );
}
