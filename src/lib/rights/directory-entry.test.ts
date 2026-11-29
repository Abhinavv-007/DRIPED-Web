import { describe, expect, it, vi } from "vitest";
import type { RightsDirectoryEntry } from "./types";
import { resolveRightsDirectoryEntry } from "./directory-entry";

describe("Rights directory entry recovery", () => {
  it("fetches a missing directory entry by company ID", async () => {
    const entry = { id: "company-1" } as RightsDirectoryEntry;
    const fetchEntry = vi.fn(async () => entry);
    await expect(resolveRightsDirectoryEntry("company-1", undefined, [], fetchEntry)).resolves.toBe(entry);
    expect(fetchEntry).toHaveBeenCalledWith("company-1");
  });
});
