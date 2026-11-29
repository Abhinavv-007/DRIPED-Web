export function parseEnvFile(text) {
  const values = {};
  for (const line of text.split(/\r?\n/u)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

export function resolveApiOrigins({ environment = {}, local = {}, example = {}, nodeEnv = "production" } = {}) {
  const value = (name, fallback) => environment[name] || local[name] || example[name] || fallback;
  const configured = [
    ["NEXT_PUBLIC_RIGHTS_API", value("NEXT_PUBLIC_RIGHTS_API", "https://proof.driped.in")],
    ["NEXT_PUBLIC_PROOF_BASE", value("NEXT_PUBLIC_PROOF_BASE", "https://proof.driped.in")],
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
