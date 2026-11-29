export interface ReplyProcessingResult {
  posted: number;
  supplementary: number;
}

export async function processRepliesSequentially<T, Prepared>(
  replies: readonly T[],
  canPost: () => boolean,
  prepare: (reply: T) => Promise<Prepared>,
  post: (reply: T, prepared: Prepared) => Promise<void>,
  keepSupplementary: (reply: T, prepared: Prepared) => Promise<void>,
  persist: () => Promise<void>,
): Promise<ReplyProcessingResult> {
  const result: ReplyProcessingResult = { posted: 0, supplementary: 0 };
  for (const reply of replies) {
    const prepared = await prepare(reply);
    if (canPost()) {
      await post(reply, prepared);
      result.posted += 1;
    } else {
      await keepSupplementary(reply, prepared);
      result.supplementary += 1;
    }
    await persist();
  }
  return result;
}
