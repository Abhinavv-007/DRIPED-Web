export function prettyProofReport(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, current: unknown) => (typeof current === "bigint" ? current.toString() : current),
    2,
  );
}
