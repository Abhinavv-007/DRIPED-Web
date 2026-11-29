export interface ReplyDkimSummary {
  ok?: boolean;
  result?: string;
  reason?: string;
}

export function replyDkimConfirmation(summary: ReplyDkimSummary, sender: string | undefined): string {
  const senderText = sender ? ` from ${sender}` : "";
  const status = summary.ok
    ? "DKIM passed."
    : `DKIM FAILED${summary.reason ? `: ${summary.reason}` : summary.result ? ` (${summary.result})` : "."}`;
  return `${status} Record this company reply${senderText}?`;
}
