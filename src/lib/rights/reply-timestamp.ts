export interface ReplyTimestamp {
  at: number;
  gmailDate?: number;
  receivedAt?: number;
}

export function replyTimestamp(
  internalDate: string | undefined,
  lastTransitionAt: number,
  fallbackAt: number,
): ReplyTimestamp {
  const milliseconds = internalDate ? Number(internalDate) : NaN;
  const gmailDate = Number.isSafeInteger(milliseconds) && milliseconds >= 0
    ? Math.floor(milliseconds / 1000)
    : undefined;
  return {
    at: Math.max(gmailDate ?? fallbackAt, lastTransitionAt + 1),
    ...(gmailDate === undefined ? {} : { gmailDate, receivedAt: gmailDate }),
  };
}
