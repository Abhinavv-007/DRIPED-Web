export interface ReplyDkimSummary {
  ok?: boolean;
  result?: string;
  reason?: string;
}

export function replyDkimConfirmation(
  summary: ReplyDkimSummary,
  sender: string | undefined,
  domainVerified = true,
): string {
  const senderText = sender ? ` from ${sender}` : "";
  const domainWarning = domainVerified ? "" : "WARNING: sender domain is unverified. ";
  const status = summary.ok
    ? "DKIM passed."
    : `DKIM FAILED${summary.reason ? `: ${summary.reason}` : summary.result ? ` (${summary.result})` : "."}`;
  return `${domainWarning}${status} Record this company reply${senderText}?`;
}
