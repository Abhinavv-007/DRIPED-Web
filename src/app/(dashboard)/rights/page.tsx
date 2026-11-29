"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowUpRight,
  Clock3,
  Download,
  FileCheck2,
  LoaderCircle,
  Mail,
  ScanSearch,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  buildBoardPack,
  messageCommitment,
  newRequestToken,
  templateMode,
  verifyRightsReceipt,
  type RightType,
} from "@driped/rights";
import { addRightsEvent, createRightsRequest, deleteRightsRequest, getDirectoryEntry, getRightsLogKey, listRightsRequests } from "@/lib/rights/api";
import { composeRightsEmail } from "@/lib/rights/compose";
import { findSentMessage, findThreadReplies, verifyReplyDkim } from "@/lib/rights/finder";
import { exportRightsBackup, importRightsBackup, rightsStore, type LocalRightsEvent, type LocalRightsRequest } from "@/lib/rights/store";
import type { RightsRequest } from "@/lib/rights/types";
import { useRightsScan, type RightsScanCompany } from "@/lib/hooks/use-rights-scan";
import { useAuthStore } from "@/lib/stores/auth-store";
import { usePush } from "@/lib/hooks/use-push";
import { addRightsPushSubscription } from "@/lib/rights/api";
import { renderRightsPreview, rightsTemplateSubject } from "@/lib/rights/template-preview";
import { processRepliesSequentially } from "@/lib/rights/reply-processing";
import { replyTimestamp } from "@/lib/rights/reply-timestamp";
import { replyLateFromState, rightsStateForReplyHandling } from "@/lib/rights/local-state";
import { resolveRightsDirectoryEntry } from "@/lib/rights/directory-entry";
import { availableRightsActions } from "@/lib/rights/available-actions";
import { replyDkimConfirmation } from "@/lib/rights/reply-confirmation";

const RIGHT_TYPES: Array<{ type: Exclude<RightType, "grievance">; label: string; hint: string }> = [
  { type: "access", label: "Access", hint: "Request a copy of your personal data." },
  { type: "correction", label: "Correction", hint: "Correct inaccurate or incomplete data." },
  { type: "erasure", label: "Erasure", hint: "Request deletion where the law permits." },
  { type: "withdrawal", label: "Withdraw consent", hint: "Withdraw consent for processing." },
  { type: "nomination", label: "Nomination", hint: "Nominate someone to act for you." },
];

const cleanText = (value: string) => value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();
const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const unixNow = () => Math.floor(Date.now() / 1000);
const sha256 = async (bytes: Uint8Array) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer)));

export default function RightsPage() {
  const reduceMotion = useReducedMotion();
  const user = useAuthStore((state) => state.user);
  const authLoading = useAuthStore((state) => state.isLoading);
  const uid = user?.id;
  const scan = useRightsScan();
  const push = usePush();
  const [requestSnapshot, setRequestSnapshot] = useState<{ uid: string; requests: RightsRequest[] } | null>(null);
  const [localSnapshot, setLocalSnapshot] = useState<{ uid: string; records: LocalRightsRequest[] } | null>(null);
  const requests = !authLoading && uid && requestSnapshot?.uid === uid ? requestSnapshot.requests : [];
  const localRecords = !authLoading && uid && localSnapshot?.uid === uid ? localSnapshot.records : [];
  const [selectedCompany, setSelectedCompany] = useState<RightsScanCompany | null>(null);
  const [selectedType, setSelectedType] = useState<RightType>("access");
  const [draftRequest, setDraftRequest] = useState<RightsRequest | null>(null);
  const [draftPreview, setDraftPreview] = useState<ReturnType<typeof renderRightsPreview> | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [correction, setCorrection] = useState("");
  const [nomineeName, setNomineeName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [nomineeContact, setNomineeContact] = useState("");
  const [templateError, setTemplateError] = useState("");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [grievanceOpen, setGrievanceOpen] = useState<string | null>(null);
  const [boardReadyOpen, setBoardReadyOpen] = useState<string | null>(null);
  const [boardReadyAcknowledged, setBoardReadyAcknowledged] = useState(false);
  const [penaltyAcknowledged, setPenaltyAcknowledged] = useState(false);
  const [grievanceComposeOpened, setGrievanceComposeOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [verified, setVerified] = useState<Record<string, boolean | null>>({});
  const [nowSeconds, setNowSeconds] = useState(0);
  const backupInput = useRef<HTMLInputElement>(null);

  const currentUid = () => {
    if (authLoading || !user?.id) throw new Error("Sign in before using Rights records.");
    return user.id;
  };

  const refresh = useCallback(async () => {
    if (authLoading || !uid) return;
    const [remote, local] = await Promise.all([listRightsRequests(), rightsStore.list(uid)]);
    setRequestSnapshot({ uid, requests: remote.requests });
    setLocalSnapshot({ uid, records: local });
  }, [authLoading, uid]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowSeconds(Math.floor(Date.now() / 1000)), 60_000);
    const initial = window.setTimeout(() => setNowSeconds(Math.floor(Date.now() / 1000)), 0);
    void Promise.resolve().then(refresh).catch(() => setMessage("Rights requests are unavailable right now."));
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(initial);
    };
  }, [refresh]);

  const currentMode = useMemo(() => templateMode(nowSeconds), [nowSeconds]);
  const canUseChannel =
    selectedCompany?.directory?.status === "verified" &&
    selectedCompany.directory.channel.type === "email" &&
    !!selectedCompany.directory.channel.value;

  const startWizard = async (company: RightsScanCompany) => {
    setSelectedCompany(company);
    setIdentifier("");
    setCorrection("");
    setNomineeName("");
    setRelationship("");
    setNomineeContact("");
    setSelectedType("access");
    setDraftRequest(null);
    setDraftPreview(null);
    setTemplateError("");
    setWizardOpen(true);
    if (company.directory?.status === "verified" && company.directory.channel.type === "email" && company.directory.identifier.kind === "email" && user?.email) setIdentifier(user.email);
  };

  const ensureLocalRecord = async (request: RightsRequest, company: string, directory?: RightsScanCompany["directory"]) => {
    const uid = currentUid();
    let local = await rightsStore.get(uid, request.id);
    if (!local) {
      local = {
        id: request.id,
        token: request.token,
        company,
        type: request.type,
        createdAt: request.createdAt,
        state: request.state,
        events: [],
        ...(directory ? { directory } : {}),
      };
      await rightsStore.put(uid, local);
    } else if (directory && !local.directory) {
      local.directory = directory;
      await rightsStore.put(uid, local);
    }
    return local;
  };

  const template = (request: Pick<RightsRequest, "token" | "type">, company: string, sentAt = nowSeconds) =>
    renderRightsPreview(request.type, {
      companyName: cleanText(company),
      identifier: {
        kind: selectedCompany?.directory?.identifier.kind ?? "email",
        value: cleanText(identifier),
      },
      userName: cleanText(user?.full_name || user?.email || "Data Principal"),
      userEmail: cleanText(user?.email ?? ""),
      token: request.token,
      sentAt,
      replyBy: sentAt + 30 * 86400,
      mode: templateMode(sentAt),
      ...(request.type === "correction"
        ? { corrections: [{ field: "Personal data", current: "As currently recorded", corrected: cleanText(correction) }] }
        : {}),
      ...(request.type === "nomination"
        ? { nomineeName: cleanText(nomineeName), relationship: cleanText(relationship), nomineeContact: cleanText(nomineeContact) }
        : {}),
    });

  const openCompose = async (
    request: Pick<RightsRequest, "token" | "type">,
    company: string,
    preview?: ReturnType<typeof renderRightsPreview>,
  ) => {
    if (!canUseChannel) return;
    const rendered = preview ?? template(request, company);
    const result = composeRightsEmail({
      to: selectedCompany?.directory?.channel.value ?? "",
      subject: rendered.subject,
      body: rendered.body,
    });
    if ("tooLong" in result) {
      setMessage("This request is too long to open in Gmail. Shorten the correction details.");
      return;
    }
    window.open(result.url, "_blank", "noopener,noreferrer");
  };

  const createRequest = async () => {
    if (
      !selectedCompany?.directory ||
      !identifier.trim() ||
      (selectedType === "correction" && !correction.trim()) ||
      (selectedType === "nomination" && (!nomineeName.trim() || !relationship.trim() || !nomineeContact.trim()))
    ) return;
    const token = newRequestToken();
    let rendered: ReturnType<typeof renderRightsPreview>;
    try {
      rendered = template({ token, type: selectedType }, selectedCompany.company);
      setTemplateError("");
    } catch (error) {
      setTemplateError(error instanceof Error ? error.message : "Could not render the request preview.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const created = await createRightsRequest({
        companyId: selectedCompany.directory.id,
        type: selectedType,
        token,
      });
      const local = await ensureLocalRecord(created.request, selectedCompany.company, selectedCompany.directory);
      const uid = currentUid();
      setLocalSnapshot((snapshot) => ({
        uid,
        records: [local, ...(snapshot?.uid === uid ? snapshot.records : []).filter((item) => item.id !== local.id)],
      }));
      setDraftRequest(created.request);
      setDraftPreview(rendered);
      setMessage("Review the generated request before opening Gmail.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the request.");
    } finally {
      setBusy(false);
    }
  };

  const localFor = (requestId: string) => localRecords.find((record) => record.id === requestId);

  const verifyStoredEvent = async (request: RightsRequest, event: LocalRightsEvent) => {
    if (!event.raw || !event.salt || !event.receipt) return false;
    const pinned = process.env.NEXT_PUBLIC_RIGHTS_LOG_KEY || (await getRightsLogKey()).verifierKey;
    const result = verifyRightsReceipt(event.raw, event.salt, event.receipt as never, pinned);
    const ok = !!result.ok;
    setVerified((items) => ({ ...items, [`${request.id}:${event.event}:${event.at}`]: ok }));
    return ok;
  };

  const confirmSent = async (request: RightsRequest) => {
    setBusy(true);
    setMessage("");
    try {
      const knownLocal = localFor(request.id);
      const directory = await resolveRightsDirectoryEntry(
        request.companyId,
        knownLocal?.directory,
        scan.companies,
        (id) => getDirectoryEntry(id).catch(() => null),
      );
      const found = await findSentMessage(
        request.token,
        "sent",
        rightsTemplateSubject(request.type, request.token),
        knownLocal?.events.flatMap((event) => event.gmailMessageId ? [event.gmailMessageId] : []) ?? [],
      );
      const salt = crypto.getRandomValues(new Uint8Array(32));
      const commitment = messageCommitment(found.raw, salt);
      const at = found.internalDate ? Math.floor(Number(found.internalDate) / 1000) : unixNow();
      const result = await addRightsEvent(request.id, "sent", at, { c: commitment });
      const local = await ensureLocalRecord(
        request,
        knownLocal?.company ?? selectedCompany?.company ?? request.companyId,
        directory ?? undefined,
      );
      const event: LocalRightsEvent = {
        event: "sent",
        at,
        raw: found.raw,
        salt,
        receipt: result.receipt,
        replyDays: result.state.replyDays,
        gmailMessageId: found.id,
        threadId: found.threadId,
        emailHash: await sha256(found.raw),
      };
      local.events.push(event);
      local.state = result.state;
      await rightsStore.put(currentUid(), local);
      const ok = result.receipt ? await verifyStoredEvent(request, event) : false;
      setMessage(ok ? "Sent message found. Its signed Rights receipt verifies." : "Sent message found; receipt verification failed.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not locate the sent message.");
    } finally {
      setBusy(false);
    }
  };

  const checkReplies = async (request: RightsRequest) => {
    const local = localFor(request.id);
    const directory = local ? await resolveRightsDirectoryEntry(
      request.companyId,
      local.directory,
      scan.companies,
      (id) => getDirectoryEntry(id).catch(() => null),
    ) : null;
    if (local && directory && !local.directory) {
      local.directory = directory;
      await rightsStore.put(currentUid(), local);
    }
    const initialState = local ? rightsStateForReplyHandling(request.state, local) : request.state;
    let replyState = initialState;
    const grievanceAnswer = initialState.status === "grievance_sent" || initialState.status === "grievance_overdue";
    const sent = local?.events.find((event) => event.event === (grievanceAnswer ? "grievance_sent" : "sent") && event.gmailMessageId);
    if (!local || !sent?.gmailMessageId) {
      setMessage(grievanceAnswer
        ? "Verify the grievance message first so Driped can find its reply thread."
        : "Verify the sent message first so Driped can find its thread.");
      return;
    }
    setBusy(true);
    try {
      const replies = await findThreadReplies(
        sent.threadId ?? "",
        sent.gmailMessageId,
        user?.email ?? "",
        directory?.status === "verified" ? directory.domains : [],
      );
      if (!replies.length) {
        setMessage("No company reply found in the sent-message thread yet.");
        return;
      }
      const confirmedReplies: Array<{
        reply: (typeof replies)[number];
        dkimResult: Awaited<ReturnType<typeof verifyReplyDkim>>;
      }> = [];
      for (const reply of replies) {
        const dkimResult = await verifyReplyDkim(reply.raw);
        const prompt = replyDkimConfirmation(dkimResult, reply.sender, reply.domainVerified !== false);
        setMessage(prompt);
        if (window.confirm(prompt)) confirmedReplies.push({ reply, dkimResult });
      }
      if (!confirmedReplies.length) {
        setMessage("No replies were recorded because none were confirmed.");
        return;
      }
      const result = await processRepliesSequentially(
        confirmedReplies,
        () =>
          replyState.status === "sent" ||
          replyState.status === "no_reply" ||
          replyState.status === "grievance_sent" ||
          replyState.status === "grievance_overdue",
        async ({ reply, dkimResult }) => {
          const salt = crypto.getRandomValues(new Uint8Array(32));
          const timestamp = replyTimestamp(reply.internalDate, replyState.lastEventAt, unixNow());
          return {
            dkimResult,
            salt,
            commitment: messageCommitment(reply.raw, salt),
            ...timestamp,
            emailHash: await sha256(reply.raw),
          };
        },
        async ({ reply }, prepared) => {
          const unsatisfactory = grievanceAnswer
            ? !window.confirm("Was the grievance response satisfactory? Choose OK for yes, Cancel for no.")
            : undefined;
          const eventKind = grievanceAnswer ? "grievance_answered" : "reply";
          const result = await addRightsEvent(request.id, eventKind, prepared.at, {
            c: prepared.commitment,
            ...(prepared.receivedAt === undefined ? {} : { receivedAt: prepared.receivedAt }),
            ...(grievanceAnswer ? { unsatisfactory } : {}),
          });
          local.events.push({
            id: reply.id,
            event: eventKind,
            at: prepared.at,
            ...(prepared.receivedAt === undefined ? {} : { receivedAt: prepared.receivedAt }),
            ...(prepared.gmailDate === undefined ? {} : { gmailDate: prepared.gmailDate }),
            raw: reply.raw,
            salt: prepared.salt,
            commitment: prepared.commitment,
            receipt: result.receipt,
            ...(grievanceAnswer ? { unsatisfactory } : {}),
            dkimResult: prepared.dkimResult,
            gmailMessageId: reply.id,
            threadId: reply.threadId,
            emailHash: prepared.emailHash,
          });
          local.state = result.state;
          replyState = result.state;
        },
        async ({ reply }, prepared) => {
          local.events.push({
            id: reply.id,
            event: grievanceAnswer ? "grievance_answer_supplement" : "reply_supplement",
            at: prepared.at,
            ...(prepared.gmailDate === undefined ? {} : { gmailDate: prepared.gmailDate }),
            raw: reply.raw,
            salt: prepared.salt,
            commitment: prepared.commitment,
            dkimResult: prepared.dkimResult,
            gmailMessageId: reply.id,
            threadId: reply.threadId,
            emailHash: prepared.emailHash,
          });
        },
        () => rightsStore.put(currentUid(), local).then(() => undefined),
      );
      setMessage(`Recorded ${result.posted} server reply event${result.posted === 1 ? "" : "s"} and kept ${result.supplementary} additional message${result.supplementary === 1 ? "" : "s"} as local evidence.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not check the reply thread.");
    } finally {
      setBusy(false);
    }
  };

  const sendGrievance = async (request: RightsRequest) => {
    if (!penaltyAcknowledged) return;
    const local = localFor(request.id);
    if (!local) return;
    setBusy(true);
    try {
      const found = await findSentMessage(
        request.token,
        "grievance_sent",
        rightsTemplateSubject("grievance", request.token),
        local.events.flatMap((event) => event.gmailMessageId ? [event.gmailMessageId] : []),
      );
      const salt = crypto.getRandomValues(new Uint8Array(32));
      const c = messageCommitment(found.raw, salt);
      const at = unixNow();
      const result = await addRightsEvent(request.id, "grievance_sent", at, {
        c,
        penaltyAcknowledged: true,
      });
      local.events.push({
        event: "grievance_sent",
        at,
        raw: found.raw,
        salt,
        receipt: result.receipt,
        penaltyAcknowledged: true,
        gmailMessageId: found.id,
        threadId: found.threadId,
        emailHash: await sha256(found.raw),
      });
      local.state = result.state;
      await rightsStore.put(currentUid(), local);
      setGrievanceOpen(null);
      setPenaltyAcknowledged(false);
      setMessage("Grievance event recorded with its local proof.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not record grievance.");
    } finally {
      setBusy(false);
    }
  };

  const openGrievance = (request: RightsRequest) => {
    const local = localFor(request.id);
    const directory = local?.directory ?? scan.companies.find((item) => item.directory?.id === request.companyId)?.directory;
    if (!directory || directory.status !== "verified" || directory.channel.type !== "email") {
      setMessage("We couldn't verify this company's channel — check their privacy policy");
      return;
    }
    const now = unixNow();
    try {
      const draft = renderRightsPreview("grievance", {
        companyName: cleanText(local?.company ?? request.companyId),
        identifier: { kind: directory.identifier.kind, value: cleanText(user?.email ?? identifier) },
        userName: cleanText(user?.full_name || user?.email || "Data Principal"),
        userEmail: cleanText(user?.email ?? ""),
        token: request.token,
        originalToken: request.token,
        originalSentAt: request.state.sentAt ?? now,
        sentAt: now,
        replyBy: now + 30 * 86400,
        mode: templateMode(now),
      });
      const result = composeRightsEmail({
        to: directory.channel.value,
        subject: draft.subject,
        body: draft.body,
      });
      if ("tooLong" in result) {
        setTemplateError("The grievance draft is too long to open in Gmail.");
        return;
      }
      setTemplateError("");
      window.open(result.url, "_blank", "noopener,noreferrer");
      setGrievanceComposeOpened(true);
    } catch (error) {
      setTemplateError(error instanceof Error ? error.message : "Could not render the grievance draft.");
    }
  };

  const markBoardReady = async (request: RightsRequest) => {
    if (!boardReadyAcknowledged) return;
    setBusy(true);
    try {
      await addRightsEvent(request.id, "board_ready", unixNow(), { penaltyAcknowledged: true });
      setBoardReadyOpen(null);
      setBoardReadyAcknowledged(false);
      await refresh();
      setMessage("The request is eligible for its Board pack.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not prepare the Board pack.");
    } finally {
      setBusy(false);
    }
  };

  const closeRequest = async (request: RightsRequest) => {
    const local = localFor(request.id);
    if (!local) return;
    setBusy(true);
    try {
      const at = unixNow();
      const raw = new TextEncoder().encode(JSON.stringify({ closed: true, request: request.id, at }));
      const salt = crypto.getRandomValues(new Uint8Array(32));
      const result = await addRightsEvent(request.id, "closed", at, { c: messageCommitment(raw, salt) });
      local.events.push({ event: "closed", at, raw, salt, receipt: result.receipt });
      local.state = result.state;
      await rightsStore.put(currentUid(), local);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not close this request.");
    } finally {
      setBusy(false);
    }
  };

  const removeRequest = async (request: RightsRequest) => {
    if (!window.confirm(`Delete the local proof and server record for ${request.companyId}?`)) return;
    await deleteRightsRequest(request.id);
    await rightsStore.delete(currentUid(), request.id);
    await refresh();
  };

  const downloadBoardPack = async (request: RightsRequest) => {
    const local = localFor(request.id);
    if (!local) return;
    const effectiveRequest = {
      ...request,
      state: rightsStateForReplyHandling(request.state, local),
    };
    const verifierKey = process.env.NEXT_PUBLIC_RIGHTS_LOG_KEY || (await getRightsLogKey()).verifierKey;
    const messages = local.events
      .filter((event) => event.raw && event.salt && event.receipt)
      .map((event, index) => ({
        name: `${String(index + 1).padStart(2, "0")}-${event.event}.eml`,
        raw: event.raw!,
        salt: event.salt!,
        receipt: event.receipt as never,
      }));
    const zip = buildBoardPack({ request: effectiveRequest, timeline: request.events ?? [], messages, verifierKey });
    const url = URL.createObjectURL(new Blob([zip.slice().buffer as ArrayBuffer], { type: "application/zip" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${request.token}-board-pack.zip`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const enableRightsReminders = async () => {
    await push.enable();
    const subscription = await navigator.serviceWorker.ready.then((registration) => registration.pushManager.getSubscription());
    if (subscription) {
      try {
        await addRightsPushSubscription(subscription);
        setMessage("Rights reminders are enabled on this device.");
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not register Rights reminders.");
      }
    }
  };

  const exportBackup = async () => {
    const passphrase = window.prompt("Choose a backup passphrase (at least 12 characters).");
    if (!passphrase) return;
    try {
      const file = await exportRightsBackup(currentUid(), passphrase);
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "driped-rights-backup.json";
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage("Encrypted Rights backup downloaded.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not export backup.");
    }
  };

  const importBackupFile = async (file: File) => {
    const passphrase = window.prompt("Enter the backup passphrase.");
    if (!passphrase) return;
    try {
      const result = await importRightsBackup(currentUid(), file, passphrase);
      await refresh();
      setMessage(
        `Imported ${result.importedRecords} record${result.importedRecords === 1 ? "" : "s"}, added ${result.importedEvents} event${result.importedEvents === 1 ? "" : "s"}, and kept ${result.conflicts} local conflict${result.conflicts === 1 ? "" : "s"}.`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not import backup.");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-28 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-heading text-xs font-black uppercase tracking-[0.2em] text-[color:var(--neo-gold)]">Your data, your rights</p>
          <h1 className="mt-2 font-heading text-3xl font-black tracking-tight md:text-4xl">Rights requests</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Create one request at a time, keep its original email on this device, and verify every receipt independently.
          </p>
        </div>
        <button className="neo-button-secondary flex items-center gap-2" onClick={() => void enableRightsReminders()}>
          <ShieldCheck className="size-4" /> {push.state.subscribed ? "Reminders on" : "Enable reminders"}
        </button>
      </header>

      {currentMode === "courtesy" && (
        <div className="brutal-card border-[color:var(--neo-gold)] bg-[color:var(--neo-gold)]/10 p-4">
          <p className="font-bold">Courtesy mode until 13 May 2027 (IST)</p>
          <p className="mt-1 text-sm text-muted-foreground">You can send a clear request now. Statutory timelines begin at commencement.</p>
        </div>
      )}

      <section className="brutal-card space-y-4 p-5 md:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="rounded-lg border-2 border-foreground/70 bg-primary/15 p-2"><ScanSearch className="size-5 text-primary" /></div>
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-xl font-black">Find companies in your inbox</h2>
              <p className="text-sm text-muted-foreground">Searches up to 500 signup, verification and OTP messages from the last five years. Only matched domains go to the Rights directory.</p>
            </div>
          </div>
          <button className="neo-button-primary flex w-full items-center justify-center gap-2 sm:w-auto" disabled={scan.status === "scanning"} onClick={() => void scan.startScan()}>
            {scan.status === "scanning" ? <LoaderCircle className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
            {scan.status === "scanning" ? "Scanning…" : "Scan Gmail"}
          </button>
        </div>
        {scan.progress && <p role="status" className="text-sm text-muted-foreground">{scan.progress}</p>}
        {scan.error && <p role="alert" className="text-sm text-destructive">{scan.error}</p>}
        {scan.companies.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2">
            {scan.companies.map((company) => {
              const verifiedChannel = company.directory?.status === "verified" && company.directory.channel.type === "email";
              return (
                <article key={company.domains[0]} className="brutal-card-flat flex flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold">{company.company}</h3>
                      <p className="text-xs text-muted-foreground">{company.domains[0]} · {company.evidenceCount} messages</p>
                    </div>
                    <span className="rounded-full border border-foreground/30 px-2 py-1 text-[10px] font-black uppercase">{company.status.replace("_", " ")}</span>
                  </div>
                  {company.directory ? (
                    <p className="text-xs text-muted-foreground">
                      {company.directory.channel.type} · identifier {company.directory.identifier.kind} ({company.directory.identifier.hint})
                    </p>
                  ) : <p className="text-xs text-muted-foreground">No directory entry yet. Confirm the channel on the company privacy page.</p>}
                  {!verifiedChannel && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">We couldn&apos;t verify this company&apos;s channel — check their privacy policy</p>}
                  <button className="neo-button-secondary mt-auto self-start" onClick={() => void startWizard(company)} disabled={!company.directory}>
                    Start one request
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="flex flex-wrap items-center gap-2">
        <input ref={backupInput} type="file" accept=".json,application/json" className="sr-only" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importBackupFile(file);
          event.currentTarget.value = "";
        }} />
        <button className="neo-button-secondary text-xs" onClick={() => void exportBackup()}>Export encrypted backup</button>
        <button className="neo-button-secondary text-xs" onClick={() => backupInput.current?.click()}>Import encrypted backup</button>
        <span className="text-xs text-muted-foreground">AES-GCM · PBKDF2-SHA256 · 600,000 iterations</span>
      </section>

      <section className="brutal-card space-y-4 p-5 md:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl font-black">Your request timeline</h2>
            <p className="text-sm text-muted-foreground">Proof bytes, salts and receipts stay in this browser&apos;s IndexedDB.</p>
          </div>
          <button className="neo-button-secondary text-xs" onClick={() => void refresh()}>Refresh</button>
        </div>
        {requests.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-foreground/20 p-8 text-center">
            <FileCheck2 className="mx-auto size-8 text-muted-foreground/50" />
            <p className="mt-3 font-bold">No Rights requests yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Scan your inbox to begin with one company.</p>
          </div>
        ) : requests.map((request, index) => {
          const local = localFor(request.id);
          const state = local ? rightsStateForReplyHandling(request.state, local) : request.state;
          const events = request.events ?? [];
          const deadlinePassed = nowSeconds > 0 && state.replyBy !== undefined && nowSeconds > state.replyBy;
          const actions = availableRightsActions(state);
          const grievanceDeadlinePassed = nowSeconds > 0 && state.grievanceSentAt !== undefined && nowSeconds >= state.grievanceSentAt + 90 * 86400;
          return (
            <motion.article
              key={request.id}
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduceMotion ? 0 : Math.min(index * 0.06, 0.3) }}
              className="brutal-card-flat space-y-4 p-4 md:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-heading text-lg font-black">{local?.company ?? request.companyId}</h3>
                    <span className="rounded-full bg-primary/15 px-2 py-1 text-[10px] font-black uppercase">{request.type}</span>
                    <span className="rounded-full border border-foreground/25 px-2 py-1 text-[10px] font-black uppercase">{state.status.replace("_", " ")}</span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">Token {request.token} · reply by {state.replyBy ? new Date(state.replyBy * 1000).toLocaleDateString() : "not sent"}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {actions.includes("confirm_sent") && <button className="neo-button-primary text-xs" disabled={busy} onClick={() => void confirmSent(request)}>I&apos;ve sent it</button>}
                  {actions.includes("check_replies") && <button className="neo-button-secondary text-xs" disabled={busy} onClick={() => void checkReplies(request)}>Check replies</button>}
                  {actions.includes("prepare_board_pack") && <button className="neo-button-primary text-xs" onClick={() => {
                    setBoardReadyAcknowledged(false);
                    setBoardReadyOpen(request.id);
                  }}>Prepare Board pack</button>}
                  {actions.includes("download_board_pack") && <button className="neo-button-secondary flex items-center gap-1 text-xs" onClick={() => void downloadBoardPack(request)}><Download className="size-3" /> Board pack</button>}
                  {actions.includes("close") && <button className="neo-button-secondary text-xs" disabled={busy} onClick={() => void closeRequest(request)}>Close</button>}
                  <button aria-label="Delete request" className="neo-button-secondary p-2 text-destructive" disabled={busy} onClick={() => void removeRequest(request)}><Trash2 className="size-4" /></button>
                </div>
              </div>
              <div className="space-y-2 border-l-2 border-foreground/20 pl-4">
                {events.map((event) => {
                  const saved = local?.events.find((item) => item.event === event.event && item.at === event.at);
                  const evidenceLate = event.event === "reply"
                    ? replyLateFromState(
                        state,
                        saved?.gmailDate,
                        event.receivedAt ?? saved?.receivedAt,
                      )
                    : false;
                  const key = `${request.id}:${event.event}:${event.at}`;
                  return (
                    <motion.div key={event.id} initial={reduceMotion ? false : { opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="relative flex flex-wrap items-center gap-2 text-sm">
                      <span className="absolute -left-[1.36rem] size-2 rounded-full border border-foreground bg-[color:var(--neo-gold)]" />
                      <span className="font-bold capitalize">{evidenceLate ? "late reply" : event.event.replaceAll("_", " ")}</span>
                      <span className="text-xs text-muted-foreground">{new Date(event.at * 1000).toLocaleString()}</span>
                      {saved?.gmailDate !== undefined && <span className="text-xs text-muted-foreground">Gmail date: {new Date(saved.gmailDate * 1000).toLocaleString()}</span>}
                      {Boolean(event.receipt) && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">Receipt</span>}
                      <button className="ml-auto text-xs font-bold underline" disabled={!saved?.raw || !saved.salt || !saved.receipt} onClick={() => saved && void verifyStoredEvent(request, saved)}>
                        {verified[key] === true ? "Verified" : verified[key] === false ? "Failed" : "Verify"}
                      </button>
                      {saved && saved.dkimResult ? (() => {
                        const result = saved.dkimResult as { ok?: boolean; result?: string; reason?: string };
                        return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${result.ok ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-destructive/10 text-destructive"}`} title={cleanText(result.reason ?? "")}>DKIM: {result.ok ? "pass" : result.result ?? "fail"}</span>;
                      })() : null}
                    </motion.div>
                  );
                })}
              </div>
              {deadlinePassed && state.status === "sent" && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                  <p className="text-sm font-bold">The response deadline has passed. Refresh after the Rights service records the no-reply transition.</p>
                  <button className="mt-2 neo-button-secondary text-xs" onClick={() => void refresh()}>Refresh status</button>
                </div>
              )}
              {actions.includes("start_grievance") && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                  <p className="text-sm font-bold">The response deadline has passed.</p>
                  <button className="mt-2 neo-button-secondary text-xs" onClick={() => {
                    setPenaltyAcknowledged(false);
                    setGrievanceComposeOpened(false);
                    setTemplateError("");
                    setGrievanceOpen(request.id);
                  }}>Start grievance</button>
                </div>
              )}
              {state.status === "grievance_sent" && grievanceDeadlinePassed && <p className="text-sm text-muted-foreground">The grievance response period has passed. Refresh while the Rights service records its overdue transition.</p>}
            </motion.article>
          );
        })}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-2"><Clock3 className="size-4" /> No bulk send. Each company request is reviewed and opened separately.</span>
        <a className="flex items-center gap-1 font-bold underline" href="https://www.meity.gov.in/data-protection-framework" target="_blank" rel="noreferrer">DPDP Act overview <ArrowUpRight className="size-3" /></a>
      </section>
      {message && <p role="status" className="fixed bottom-24 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-lg border-2 border-foreground bg-card px-4 py-3 text-sm font-semibold shadow-xl md:bottom-6">{message}</p>}

      <AnimatePresence>
        {wizardOpen && selectedCompany && (
          <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="rights-wizard-title">
            <motion.div initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }} className="brutal-card max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto bg-card p-5 md:p-7">
              <div className="flex items-start justify-between">
                <div><p className="text-xs font-black uppercase tracking-widest text-primary">{draftRequest ? "Step 2 · Preview" : "Step 1 · Prepare"}</p><h2 id="rights-wizard-title" className="mt-1 font-heading text-2xl font-black">{selectedCompany.company}</h2></div>
                <button className="neo-button-secondary px-3 py-1" onClick={() => setWizardOpen(false)}>Close</button>
              </div>
              {!draftRequest ? <>
              <label className="block text-sm font-bold">Right to exercise
                <select value={selectedType} onChange={(event) => setSelectedType(event.target.value as RightType)} className="mt-2 w-full rounded-lg border-2 border-foreground/40 bg-background p-3">
                  {RIGHT_TYPES.map((right) => <option key={right.type} value={right.type}>{right.label} — {right.hint}</option>)}
                </select>
              </label>
              <label className="block text-sm font-bold">Identifier ({selectedCompany.directory?.identifier.kind})
                <p className="mt-1 text-xs font-normal text-muted-foreground">Hint: {selectedCompany.directory?.identifier.hint}</p>
                <input value={identifier} onChange={(event) => setIdentifier(cleanText(event.target.value))} className="mt-2 w-full rounded-lg border-2 border-foreground/40 bg-background p-3" placeholder="Enter the identifier you use with this company" />
              </label>
              {selectedType === "correction" && <label className="block text-sm font-bold">What should be corrected?
                <textarea required value={correction} onChange={(event) => setCorrection(cleanText(event.target.value))} className="mt-2 min-h-24 w-full rounded-lg border-2 border-foreground/40 bg-background p-3" />
              </label>}
              {selectedType === "nomination" && <>
                <label className="block text-sm font-bold">Nominee name
                  <input required value={nomineeName} onChange={(event) => setNomineeName(cleanText(event.target.value))} className="mt-2 w-full rounded-lg border-2 border-foreground/40 bg-background p-3" />
                </label>
                <label className="block text-sm font-bold">Relationship
                  <input required value={relationship} onChange={(event) => setRelationship(cleanText(event.target.value))} className="mt-2 w-full rounded-lg border-2 border-foreground/40 bg-background p-3" />
                </label>
                <label className="block text-sm font-bold">Nominee contact
                  <input required value={nomineeContact} onChange={(event) => setNomineeContact(cleanText(event.target.value))} className="mt-2 w-full rounded-lg border-2 border-foreground/40 bg-background p-3" />
                </label>
              </>}
              {selectedCompany.directory?.status !== "verified" || selectedCompany.directory.channel.type !== "email" ? (
                <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">We couldn&apos;t verify this company&apos;s channel — check their privacy policy</p>
              ) : <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">Verified channel: {selectedCompany.directory.channel.value}. The email address is used only for this request draft.</div>}
              {templateError && <p role="alert" className="text-sm font-semibold text-destructive">{templateError}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button className="neo-button-secondary" onClick={() => setWizardOpen(false)}>Cancel</button>
                <button className="neo-button-primary flex items-center gap-2" disabled={busy || !identifier.trim() || (selectedType === "correction" && !correction.trim()) || (selectedType === "nomination" && (!nomineeName.trim() || !relationship.trim() || !nomineeContact.trim())) || !selectedCompany.directory || !canUseChannel} onClick={() => void createRequest()}>
                  {busy ? <LoaderCircle className="size-4 animate-spin" /> : <FileCheck2 className="size-4" />} Create preview
                </button>
              </div>
              </> : <div className="space-y-4">
                <h3 className="font-bold">Subject: {draftPreview?.subject}</h3>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border-2 border-foreground/20 bg-background p-4 text-sm">{draftPreview?.body}</pre>
                <p className="text-xs text-muted-foreground">Driped does not send mail. Review the draft in Gmail and send it yourself.</p>
                <div className="flex justify-end gap-2">
                  <button className="neo-button-secondary" onClick={() => setWizardOpen(false)}>Close</button>
                  <button className="neo-button-primary flex items-center gap-2" disabled={!canUseChannel} onClick={() => {
                    void openCompose(draftRequest, selectedCompany.company, draftPreview ?? undefined);
                    setWizardOpen(false);
                    setMessage("Send the draft from Gmail, then choose “I’ve sent it” in the timeline.");
                  }}><Mail className="size-4" /> Open in Gmail</button>
                </div>
              </div>}
            </motion.div>
          </div>
        )}
        {grievanceOpen && (
          <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <motion.div initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="brutal-card w-full max-w-lg space-y-4 bg-card p-6">
              <h2 className="font-heading text-xl font-black">Grievance wizard</h2>
              <p className="text-sm text-muted-foreground">Before proceeding, acknowledge the s.15 penalty of ₹10,000 for a knowingly false grievance.</p>
              <label className="flex gap-3 text-sm"><input type="checkbox" checked={penaltyAcknowledged} onChange={(event) => setPenaltyAcknowledged(event.target.checked)} /> I understand and acknowledge this declaration.</label>
              {templateError && <p role="alert" className="text-sm font-semibold text-destructive">{templateError}</p>}
              <div className="flex justify-end gap-2">
                <button className="neo-button-secondary" onClick={() => setGrievanceOpen(null)}>Cancel</button>
                <button className="neo-button-secondary" disabled={!penaltyAcknowledged || busy} onClick={() => {
                  const request = requests.find((item) => item.id === grievanceOpen);
                  if (request) openGrievance(request);
                }}>Open grievance in Gmail</button>
                <button className="neo-button-primary" disabled={!penaltyAcknowledged || !grievanceComposeOpened || busy} onClick={() => {
                  const request = requests.find((item) => item.id === grievanceOpen);
                  if (request) void sendGrievance(request);
                }}>I&apos;ve sent it</button>
              </div>
            </motion.div>
          </div>
        )}
        {boardReadyOpen && (
          <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <motion.div initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="brutal-card w-full max-w-lg space-y-4 bg-card p-6">
              <h2 className="font-heading text-xl font-black">Board-pack eligibility</h2>
              <p className="text-sm text-muted-foreground">Acknowledge the s.15 penalty of ₹10,000 for a knowingly false grievance before preparing a Board pack.</p>
              <label className="flex gap-3 text-sm"><input type="checkbox" checked={boardReadyAcknowledged} onChange={(event) => setBoardReadyAcknowledged(event.target.checked)} /> I understand and acknowledge this declaration.</label>
              <div className="flex justify-end gap-2">
                <button className="neo-button-secondary" onClick={() => setBoardReadyOpen(null)}>Cancel</button>
                <button className="neo-button-primary" disabled={!boardReadyAcknowledged || busy} onClick={() => {
                  const request = requests.find((item) => item.id === boardReadyOpen);
                  if (request) void markBoardReady(request);
                }}>Acknowledge & prepare</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
