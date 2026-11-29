import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const example = readFileSync(resolve(root, ".env.example"), "utf8");
const local = existsSync(resolve(root, ".env.local")) ? readFileSync(resolve(root, ".env.local"), "utf8") : "";
const envDefault = example.match(/^NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=(.+)$/m)?.[1]?.trim();
const localDomain = local.match(/^NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=(.+)$/m)?.[1]?.trim();
const domain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || localDomain || envDefault || "driped-login.firebaseapp.com";
if (!/^[a-z0-9.-]+$/i.test(domain)) throw new Error("Invalid Firebase auth domain.");
const template = readFileSync(resolve(root, "public/_headers.template"), "utf8");
writeFileSync(resolve(root, "public/_headers"), template.replaceAll("{{FIREBASE_AUTH_DOMAIN}}", domain));
