import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetEnv } from "@next/env";
import { describe, expect, it } from "vitest";
import { generateHeaders, loadNextEnvironment, resolveApiOrigins } from "./headers-config.mjs";

describe("generated CSP API origins", () => {
  it("adds the three configured API origins and renders the build-time template", () => {
    const origins = resolveApiOrigins({
      environment: {
        NEXT_PUBLIC_RIGHTS_API: "https://rights.example/api",
        NEXT_PUBLIC_PROOF_BASE: "https://proof.example/",
        NEXT_PUBLIC_WORKER_URL: "https://dashboard.example/v1",
      },
    });
    const output = generateHeaders(
      "frame https://{{FIREBASE_AUTH_DOMAIN}}; connect 'self' {{API_CONNECT_ORIGINS}}",
      "login.example",
      origins,
    );
    expect(output).toBe("frame https://login.example; connect 'self' https://rights.example https://proof.example https://dashboard.example");
  });

  it("allows localhost HTTP only in development and rejects invalid or insecure URLs", () => {
    expect(resolveApiOrigins({
      environment: {
        NEXT_PUBLIC_RIGHTS_API: "http://localhost:4000",
        NEXT_PUBLIC_PROOF_BASE: "https://proof.example",
        NEXT_PUBLIC_WORKER_URL: "http://localhost:8787",
      },
      nodeEnv: "development",
    })).toEqual(["http://localhost:4000", "https://proof.example", "http://localhost:8787"]);
    expect(() => resolveApiOrigins({
      environment: { NEXT_PUBLIC_RIGHTS_API: "http://api.example" },
    })).toThrow("must use HTTPS");
    expect(() => resolveApiOrigins({
      environment: { NEXT_PUBLIC_RIGHTS_API: "not a URL" },
    })).toThrow("absolute URL");
  });

  it("loads quoted .env.local values with trailing comments using Next's parser", () => {
    const projectDir = mkdtempSync(join(tmpdir(), "driped-env-test-"));
    const key = "DRIPED_NEXT_ENV_PARSER_TEST";
    try {
      writeFileSync(join(projectDir, ".env.local"), `${key}="quoted value" # trailing comment\n`);
      const environment = loadNextEnvironment(projectDir, false, true);
      expect(environment[key]).toBe("quoted value");
    } finally {
      resetEnv();
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
