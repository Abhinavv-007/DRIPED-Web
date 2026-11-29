import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateHeaders, parseEnvFile, resolveApiOrigins } from "./headers-config.mjs";

const root = process.cwd();
const example = parseEnvFile(readFileSync(resolve(root, ".env.example"), "utf8"));
const local = existsSync(resolve(root, ".env.local"))
  ? parseEnvFile(readFileSync(resolve(root, ".env.local"), "utf8"))
  : {};
const domain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
  local.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
  example.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
  "driped-login.firebaseapp.com";
const template = readFileSync(resolve(root, "public/_headers.template"), "utf8");
const apiOrigins = resolveApiOrigins({
  environment: process.env,
  local,
  example,
  nodeEnv: process.env.NODE_ENV ?? "production",
});
writeFileSync(resolve(root, "public/_headers"), generateHeaders(template, domain, apiOrigins));
