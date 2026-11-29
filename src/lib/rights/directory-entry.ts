import type { RightsDirectoryEntry } from "./types";

export async function resolveRightsDirectoryEntry(
  companyId: string,
  local: RightsDirectoryEntry | undefined,
  scanned: readonly { directory: RightsDirectoryEntry | null }[],
  fetchEntry: (id: string) => Promise<RightsDirectoryEntry | null>,
): Promise<RightsDirectoryEntry | null> {
  return local ?? scanned.find((item) => item.directory?.id === companyId)?.directory ?? fetchEntry(companyId);
}
