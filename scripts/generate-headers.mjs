import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateHeaders, loadNextEnvFile, loadNextEnvironment, resolveApiOrigins } from "./headers-config.mjs";

const root = process.cwd();
process.env.NODE_ENV ??= "production";
const environment = loadNextEnvironment(root, false);
const example = loadNextEnvFile(resolve(root, ".env.example"));
const domain = environment.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
  example.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
  "driped-login.firebaseapp.com";
const template = readFileSync(resolve(root, "public/_headers.template"), "utf8");
const apiOrigins = resolveApiOrigins({
  environment,
  example,
  nodeEnv: process.env.NODE_ENV ?? "production",
});
writeFileSync(resolve(root, "public/_headers"), generateHeaders(template, domain, apiOrigins));
