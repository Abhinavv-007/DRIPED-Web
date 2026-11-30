import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nextEnv from "@next/env";

const { loadEnvConfig, resetEnv } = nextEnv;

export function loadNextEnvironment(projectDir, dev = process.env.NODE_ENV === "development", forceReload = false) {
  return loadEnvConfig(projectDir, dev, undefined, forceReload).combinedEnv;
}

export function loadNextEnvFile(filePath, dev = false) {
  const projectDir = mkdtempSync(join(tmpdir(), "driped-env-file-"));
  const environment = { ...process.env };
  try {
    writeFileSync(join(projectDir, ".env.local"), readFileSync(filePath, "utf8"));
    const { loadedEnvFiles } = loadEnvConfig(projectDir, dev, undefined, true);
    return loadedEnvFiles[0]?.env ?? {};
  } finally {
    resetEnv();
    for (const key of Object.keys(process.env)) {
      if (!Object.hasOwn(environment, key)) delete process.env[key];
    }
    Object.assign(process.env, environment);
    rmSync(projectDir, { recursive: true, force: true });
  }
}
export function resolveApiOrigins({ environment = {}, local = {}, example = {}, nodeEnv = "production" } = {}) {
  const value = (name, fallback) => environment[name] || local[name] || example[name] || fallback;
  const configured = [
    ["NEXT_PUBLIC_RIGHTS_API", value("NEXT_PUBLIC_RIGHTS_API", "https://rights-api.abhnv.in")],
    ["NEXT_PUBLIC_PROOF_BASE", value("NEXT_PUBLIC_PROOF_BASE", "https://proof.abhnv.in")],
    [
      "NEXT_PUBLIC_WORKER_URL",
      value(
        "NEXT_PUBLIC_WORKER_URL",
        nodeEnv === "development" ? "http://localhost:8787" : "https://api.driped.in",
      ),
    ],
  ];
  const origins = new Set();
  for (const [name, base] of configured) {
    let url;
    try {
      url = new URL(base);
    } catch {
      throw new Error(`${name} must be an absolute URL.`);
    }
    const isDevelopmentLocal = nodeEnv === "development" && url.protocol === "http:" && url.hostname === "localhost";
    if (
      !url.hostname ||
      url.username ||
      url.password ||
      (url.protocol !== "https:" && !isDevelopmentLocal)
    ) {
      throw new Error(`${name} must use HTTPS${nodeEnv === "development" ? " or http://localhost" : ""}.`);
    }
    origins.add(url.origin);
  }
  return [...origins];
}

export function generateHeaders(template, firebaseAuthDomain, apiOrigins) {
  if (!/^[a-z0-9.-]+$/iu.test(firebaseAuthDomain)) throw new Error("Invalid Firebase auth domain.");
  return template
    .replaceAll("{{FIREBASE_AUTH_DOMAIN}}", firebaseAuthDomain)
    .replaceAll("{{API_CONNECT_ORIGINS}}", apiOrigins.join(" "));
}
