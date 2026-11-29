import { describe, expect, it } from "vitest";
import { generateHeaders, parseEnvFile, resolveApiOrigins } from "./headers-config.mjs";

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

  it("parses values from environment files", () => {
    expect(parseEnvFile("NEXT_PUBLIC_RIGHTS_API='https://proof.example'\n# comment\nNO_EQUALS"))
      .toEqual({ NEXT_PUBLIC_RIGHTS_API: "https://proof.example" });
  });
});
