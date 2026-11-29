export const MAX_PROOF_ARCHIVE_BYTES = 25 * 1024 * 1024;
export const MAX_PROOF_ARCHIVE_ENTRIES = 2_000;
export const MAX_PROOF_ENTRY_BYTES = 25 * 1024 * 1024;
export const MAX_PROOF_EXPANDED_BYTES = 100 * 1024 * 1024;

export function assertProofZipLimits(bytes: Uint8Array): void {
  if (bytes.length > MAX_PROOF_ARCHIVE_BYTES) throw new Error("ZIP archive exceeds the 25 MiB limit.");

  const lowerBound = Math.max(0, bytes.length - 65_557);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= lowerBound; offset -= 1) {
    if (
      bytes[offset] === 0x50 &&
      bytes[offset + 1] === 0x4b &&
      bytes[offset + 2] === 0x05 &&
      bytes[offset + 3] === 0x06
    ) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0 || eocd + 22 > bytes.length) throw new Error("Invalid ZIP central directory.");

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const commentLength = view.getUint16(eocd + 20, true);
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskEntries = view.getUint16(eocd + 8, true);
  const entryCount = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  const centralEnd = centralOffset + centralSize;
  if (
    eocd + 22 + commentLength !== bytes.length ||
    disk !== 0 ||
    centralDisk !== 0 ||
    diskEntries !== entryCount ||
    entryCount === 0xffff ||
    entryCount > MAX_PROOF_ARCHIVE_ENTRIES ||
    centralEnd > eocd
  ) {
    throw new Error("ZIP central directory exceeds supported limits.");
  }

  let offset = centralOffset;
  let expandedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > centralEnd || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("Invalid ZIP central directory entry.");
    }
    const compressedBytes = view.getUint32(offset + 20, true);
    const entryBytes = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const entryCommentLength = view.getUint16(offset + 32, true);
    const next = offset + 46 + nameLength + extraLength + entryCommentLength;
    if (next > centralEnd || compressedBytes === 0xffffffff || entryBytes === 0xffffffff) {
      throw new Error("ZIP64 or malformed ZIP entries are not supported.");
    }
    if (entryBytes > MAX_PROOF_ENTRY_BYTES) throw new Error("ZIP entry exceeds the 25 MiB limit.");
    expandedBytes += entryBytes;
    if (expandedBytes > MAX_PROOF_EXPANDED_BYTES) throw new Error("ZIP expands beyond the 100 MiB limit.");
    offset = next;
  }
  if (offset !== centralEnd) throw new Error("ZIP central directory size mismatch.");
}
