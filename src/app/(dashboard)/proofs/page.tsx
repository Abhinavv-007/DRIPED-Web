"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, FileCheck2, FileUp, LockKeyhole, XCircle } from "lucide-react";
import { verifyBoardPack, verifyRightsReceipt } from "@driped/rights";
import { decodeBase64, decodeHex, verifyReceipt } from "@driped/proof";
import { verifyAuditBundleBytes } from "@/lib/proofs/audit-bundle";
import { rightsStore, type LocalRightsRequest } from "@/lib/rights/store";

type StepName = "origin" | "signature" | "inclusion" | "consistency" | "cosignatures";
const STEPS: StepName[] = ["origin", "signature", "inclusion", "consistency", "cosignatures"];

function fromRaw(value: unknown): Uint8Array {
  if (typeof value !== "string") throw new Error("Receipt file must include raw message bytes.");
  if (value.startsWith("base64:")) return decodeBase64(value.slice(7));
  return new TextEncoder().encode(value);
}

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2);
}

export default function ProofsPage() {
  const reduceMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState(process.env.NEXT_PUBLIC_RIGHTS_LOG_KEY ?? "");
  const [status, setStatus] = useState<"idle" | "checking" | "pass" | "fail">("idle");
  const [steps, setSteps] = useState<Partial<Record<StepName, boolean>>>({});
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
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (file.name.toLowerCase().endsWith(".zip")) {
        if (file.size > 250 * 1024 * 1024) throw new Error("Proof bundle exceeds the 250 MiB limit.");
        const board = verifyBoardPack(bytes, key);
        if (board.ok) {
          const result = board;
          setSteps({ origin: true, signature: true, inclusion: true, consistency: true, cosignatures: true });
          setReport(pretty(result));
        } else {
          const audit = verifyAuditBundleBytes(bytes, key);
          setSteps({ origin: true, signature: true, inclusion: true, consistency: true, cosignatures: true });
          setReport(pretty(audit));
        }
      } else {
        const document = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
        if (document.raw !== undefined && document.salt !== undefined && document.receipt !== undefined) {
          const raw = fromRaw(document.raw);
          const salt = typeof document.salt === "string" ? decodeHex(document.salt.replace(/^hex:/, "")) : new Uint8Array(document.salt as number[]);
          const result = verifyRightsReceipt(raw, salt, document.receipt as never, key);
          if (!result.ok) throw new Error(result.reason);
          setSteps({ origin: true, signature: true, inclusion: true, consistency: true, cosignatures: true });
          setReport(pretty(result));
        } else {
          const result = verifyReceipt(document, [key], { expectedOrigin: "proof.driped.in/rights" });
          if (!result.ok) throw new Error(result.reason);
          setSteps({ origin: true, signature: true, inclusion: true, consistency: true, cosignatures: result.cosigners.length > 0 });
          setReport(pretty(result));
        }
      }
      setStatus("pass");
    } catch (cause) {
      setStatus("fail");
      setError(cause instanceof Error ? cause.message : "The proof could not be verified.");
      setSteps({ origin: false, signature: false, inclusion: false, consistency: false, cosignatures: false });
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
                <span className={`grid size-6 place-items-center rounded-full border ${steps[step] === true ? "border-emerald-600 bg-emerald-500/15 text-emerald-700" : steps[step] === false ? "border-destructive bg-destructive/10 text-destructive" : "border-foreground/30 text-muted-foreground"}`}>
                  {steps[step] === true ? <CheckCircle2 className="size-4" /> : steps[step] === false ? <XCircle className="size-4" /> : index + 1}
                </span>
                <span className="font-semibold capitalize">{step}</span>
                <span className="ml-auto text-xs text-muted-foreground">{steps[step] === true ? "Pass" : steps[step] === false ? "Fail" : "Waiting"}</span>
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
