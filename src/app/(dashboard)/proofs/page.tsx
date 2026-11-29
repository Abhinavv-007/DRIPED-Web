"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, FileCheck2, FileUp, LockKeyhole, XCircle } from "lucide-react";
import { verifyBoardPack, verifyRightsReceipt } from "@driped/rights";
import { decodeBase64, decodeHex, verifyCheckpoint, verifyReceipt } from "@driped/proof";
import { unzipSync } from "fflate";
import { verifyAuditBundleBytes } from "@/lib/proofs/audit-bundle";
import {
  failedVerificationStep,
  verificationSteps,
  type StepName,
  type VerificationEvidence,
  type VerificationKind,
  type VerificationStep,
} from "@/lib/proofs/steps";
import { rightsStore, type LocalRightsRequest } from "@/lib/rights/store";

const STEPS: StepName[] = ["origin", "signature", "inclusion", "consistency", "cosignatures"];
const PINNED_KEY = process.env.NEXT_PUBLIC_RIGHTS_LOG_KEY ?? "";
const WITNESS_KEYS = (process.env.NEXT_PUBLIC_AUDIT_WITNESS_KEYS ?? "").split(",").map((value) => value.trim()).filter(Boolean).slice(0, 3);

function fromRaw(value: unknown): Uint8Array {
  if (typeof value !== "string") throw new Error("Receipt file must include raw message bytes.");
  if (value.startsWith("base64:")) return decodeBase64(value.slice(7));
  return new TextEncoder().encode(value);
}

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function boardPackWitnessCount(bytes: Uint8Array, key: string): number {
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState(PINNED_KEY);
  const [status, setStatus] = useState<"idle" | "checking" | "pass" | "fail">("idle");
  const [steps, setSteps] = useState<Partial<Record<StepName, VerificationStep>>>({});
  const [report, setReport] = useState("");
  const [records, setRecords] = useState<LocalRightsRequest[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    void rightsStore.list().then(setRecords).catch(() => setRecords([]));
  }, []);

  const verifyFile = async (file: File) => {
    setStatus("checking");
    setError("");
    setSteps({});
    let kind: VerificationKind = "receipt";
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (file.name.toLowerCase().endsWith(".zip")) {
        kind = "board_pack";
        if (file.size > 250 * 1024 * 1024) throw new Error("Proof bundle exceeds the 250 MiB limit.");
        const board = verifyBoardPack(bytes, key);
        if (board.ok) {
          const evidence: VerificationEvidence = {
            ok: true,
            checks: { origin: true, signature: true, inclusion: true },
            verifiedCosignatures: boardPackWitnessCount(bytes, key),
            pinnedWitnessKeys: WITNESS_KEYS.length,
          };
          setSteps(verificationSteps("board_pack", evidence));
          setReport(pretty(board));
        } else {
          kind = "audit_bundle";
          const audit = verifyAuditBundleBytes(bytes, key);
          const manifest = JSON.parse(new TextDecoder().decode(unzipSync(bytes)["manifest.json"]!)) as {
            checkpoint: string;
            consistency?: { proof?: unknown[] };
          };
          const checkpoint = verifyCheckpoint(manifest.checkpoint, [key], WITNESS_KEYS);
          const evidence: VerificationEvidence = {
            ok: true, checks: { origin: true, signature: true, inclusion: true, consistency: true },
            consistencyProofPresent: (manifest.consistency?.proof?.length ?? 0) > 0,
            verifiedCosignatures: checkpoint.cosigners.length,
            pinnedWitnessKeys: WITNESS_KEYS.length,
          };
          setSteps(verificationSteps("audit_bundle", evidence));
          setReport(pretty(audit));
        }
      } else {
        const document = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
        if (document.raw !== undefined && document.salt !== undefined && document.receipt !== undefined) {
          const raw = fromRaw(document.raw);
          const salt = typeof document.salt === "string" ? decodeHex(document.salt.replace(/^hex:/, "")) : new Uint8Array(document.salt as number[]);
          const result = verifyRightsReceipt(raw, salt, document.receipt as never, key);
          if (!result.ok) throw new Error(result.reason);
          const witnessResult = verifyReceipt(document.receipt, [key], { cosignerKeys: WITNESS_KEYS });
          setSteps(verificationSteps("receipt", {
            ok: true, checks: { origin: true, signature: true, inclusion: true },
            verifiedCosignatures: witnessResult.ok ? witnessResult.cosigners.length : 0,
            pinnedWitnessKeys: WITNESS_KEYS.length,
          }));
          setReport(pretty(result));
        } else {
          const result = verifyReceipt(document, [key], { expectedOrigin: "proof.driped.in/rights", cosignerKeys: WITNESS_KEYS });
          if (!result.ok) throw new Error(result.reason);
          setSteps(verificationSteps("receipt", {
            ok: true, checks: { origin: true, signature: true, inclusion: true },
            verifiedCosignatures: result.cosigners.length, pinnedWitnessKeys: WITNESS_KEYS.length,
          }));
          setReport(pretty(result));
        }
      }
      setStatus("pass");
    } catch (cause) {
      setStatus("fail");
      const message = cause instanceof Error ? cause.message : "The proof could not be verified.";
      setError(message);
      setSteps(verificationSteps(kind, { ok: false, failedStep: failedVerificationStep(message), error: message }));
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
          <input ref={inputRef} type="file" accept=".json,.zip,application/json,application/zip" className="sr-only" onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void verifyFile(file);
            event.currentTarget.value = "";
          }} />
          <button className="neo-button-primary flex w-full items-center justify-center gap-2 py-4" disabled={!key || status === "checking"} onClick={() => inputRef.current?.click()}>
            <FileUp className="size-5" /> {status === "checking" ? "Verifying locally…" : "Choose proof file"}
          </button>
          <p className="text-xs text-muted-foreground">Files are processed locally. Audit bundles are checked against the selected verifier key, signed checkpoint, entries and event commitments.</p>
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
