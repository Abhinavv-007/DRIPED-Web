"use client";

import { format } from "date-fns";
import { Receipt, Mail } from "lucide-react";
import { useReceipts, type ReceiptRef } from "@/lib/hooks/use-receipts";
import { Skeleton } from "@/components/ui/skeleton";
import { CurrencyUtil } from "@/lib/utils/currency";
import { useEffect, useMemo, useState } from "react";
import { rightsStore, type LocalRightsEvent } from "@/lib/rights/store";
import { ProofVerifierDialog } from "@/components/rights/proof-verifier-dialog";
import { useAuthStore } from "@/lib/stores/auth-store";

/**
 * Renders the per-subscription receipt-locker card: a chronological list of
 * email receipts that Gmail scanner has attached to this subscription.
 */
export function ReceiptLocker({ subscriptionId }: { subscriptionId: string }) {
  const { data, isLoading } = useReceipts(subscriptionId);
  const user = useAuthStore((state) => state.user);
  const authLoading = useAuthStore((state) => state.isLoading);
  const uid = user?.id;
  const [proofSnapshot, setProofSnapshot] = useState<{ uid: string; proofs: Record<string, LocalRightsEvent | null> } | null>(null);
  const [activeProofSnapshot, setActiveProofSnapshot] = useState<{ uid: string; event: LocalRightsEvent } | null>(null);
  const receipts = useMemo(() => data ?? [], [data]);
  const proofs = !authLoading && uid && proofSnapshot?.uid === uid ? proofSnapshot.proofs : {};
  const activeProof = !authLoading && uid && activeProofSnapshot?.uid === uid ? activeProofSnapshot.event : null;

  useEffect(() => {
    if (authLoading || !uid) return;
    let live = true;
    void Promise.all(receipts.map(async (receipt: ReceiptRef) => {
      const match = await rightsStore.findForReceipt(uid, receipt.email_hash, receipt.gmail_message_id);
      return [receipt.id, match?.event ?? null] as const;
    })).then((matches) => {
      if (live) setProofSnapshot({ uid, proofs: Object.fromEntries(matches) });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [authLoading, receipts, uid]);

  if (isLoading) {
    return (
      <section className="brutal-card p-5">
        <Skeleton className="h-6 w-40" />
        <div className="mt-4 space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 rounded-lg" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="brutal-card space-y-3 p-5">
      <div className="flex items-center gap-2">
        <Receipt className="size-4 text-muted-foreground" />
        <h2 className="font-heading text-[10px] font-black uppercase tracking-widest text-muted-foreground">
          Receipt Locker
        </h2>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {receipts.length} stored
        </span>
      </div>

      {receipts.length === 0 ? (
        <div className="py-4 text-center">
          <Mail className="mx-auto size-6 text-muted-foreground/40" />
          <p className="mt-2 text-sm text-muted-foreground">
            No receipts yet. Run a Gmail scan to populate this locker.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {receipts.map((r) => (
            <div key={r.id} className="brutal-card-flat flex items-start gap-3 p-3">
              <Mail className="mt-0.5 size-4 shrink-0 text-[color:var(--neo-gold)]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">
                  {r.subject || "(no subject)"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {r.sender ?? "—"}
                </p>
                {r.snippet && (
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground/80">
                    {r.snippet}
                  </p>
                )}
              </div>
              <div className="text-right">
                {Boolean(proofs[r.id]?.receipt) && (
                  <div className="mb-1 flex items-center justify-end gap-2">
                    <span className="rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">Proof</span>
                    <button className="text-xs font-bold underline" onClick={() => {
                      const event = proofs[r.id];
                      if (uid && event) setActiveProofSnapshot({ uid, event });
                    }}>Verify</button>
                  </div>
                )}
                {r.amount != null && (
                  <p className="text-sm font-black tabular-nums">
                    {CurrencyUtil.formatAmount(r.amount, r.currency ?? "INR")}
                  </p>
                )}
                {r.charged_at && (
                  <p className="text-xs text-muted-foreground">
                    {format(new Date(r.charged_at), "d MMM yyyy")}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {activeProof && <ProofVerifierDialog event={activeProof} onClose={() => setActiveProofSnapshot(null)} />}
    </section>
  );
}
