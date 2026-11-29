import { describe, expect, it } from "vitest";
import { prettyProofReport } from "./pretty";

describe("pretty proof report", () => {
  it("keeps a valid BigInt receipt result visible as passed", () => {
    const report = prettyProofReport({ ok: true, checkpointSize: BigInt(42) });
    expect(report).toContain('"ok": true');
    expect(report).toContain('"checkpointSize": "42"');
  });
});
