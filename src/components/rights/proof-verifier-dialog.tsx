"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, XCircle } from "lucide-react";
import { verifyRightsReceipt } from "@driped/rights";
import { getRightsLogKey } from "@/lib/rights/api";
import type { LocalRightsEvent } from "@/lib/rights/store";

export function ProofVerifierDialog({
  event,
  onClose,
}: {
  event: LocalRightsEvent;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [result, setResult] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    if (!event.raw || !event.salt || !event.receipt) return;
    setBusy(true);
    try {
      const key = process.env.NEXT_PUBLIC_RIGHTS_LOG_KEY || (await getRightsLogKey()).verifierKey;
      setResult(verifyRightsReceipt(event.raw, event.salt, event.receipt as never, key).ok);
    } catch {
      setResult(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] grid place-items-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Verify proof receipt">
      <motion.div initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="brutal-card w-full max-w-md space-y-4 bg-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-xl font-black">Verify local receipt</h2>
          <button className="neo-button-secondary px-3 py-1" onClick={onClose}>Close</button>
        </div>
        <p className="text-sm text-muted-foreground">Origin, signature, inclusion proof and commitment are checked locally against the pinned Rights key.</p>
        {result !== null && (
          <p className={`flex items-center gap-2 font-bold ${result ? "text-emerald-600" : "text-destructive"}`}>
            {result ? <CheckCircle2 className="size-5" /> : <XCircle className="size-5" />}
            {result ? "Receipt verified" : "Verification failed"}
          </p>
        )}
        <button className="neo-button-primary w-full" disabled={busy || !event.receipt} onClick={() => void verify()}>
          {busy ? "Checking…" : "Verify receipt"}
        </button>
      </motion.div>
    </div>
  );
}
