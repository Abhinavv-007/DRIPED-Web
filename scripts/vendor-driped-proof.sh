#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  printf 'Usage: %s <driped-proof-path>\n' "$0" >&2
  exit 2
fi

proof_root="$(cd "$1" && pwd)"
web_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_sha="$(git -C "$proof_root" rev-parse HEAD)"
audit_source="$proof_root/packages/verify-cli/src/audit-bundle.ts"
web_audit_source() {
  sed \
    -e '/^import { MAX_AUDIT_EXPORT_BYTES } from "@driped\/audit";$/d' \
    -e 's/^export const MAX_AUDIT_BUNDLE_BYTES = MAX_AUDIT_EXPORT_BYTES;$/export const MAX_AUDIT_BUNDLE_BYTES = 250 * 1024 * 1024;/' \
    "$audit_source"
}
audit_hash="$(web_audit_source | sha256sum | cut -d ' ' -f 1)"

(
  cd "$proof_root"
  pnpm --filter @driped/proof build
  pnpm --filter @driped/rights build
)

for package in proof rights; do
  source_dist="$proof_root/packages/$package/dist"
  target_dist="$web_root/vendor/@driped/$package/dist"
  if [[ ! -d "$source_dist" ]]; then
    printf 'Missing build output: %s\n' "$source_dist" >&2
    exit 1
  fi
  mkdir -p "$target_dist"
  find "$source_dist" -maxdepth 1 -type f \( -name '*.js' -o -name '*.d.ts' \) \
    -exec cp {} "$target_dist/" \;
done

{
  printf '// Generated from packages/verify-cli/src/audit-bundle.ts; source sha256: %s\n' "$audit_hash"
  web_audit_source | sed 's/0n/BigInt(0)/g'
} > "$web_root/src/lib/proofs/audit-bundle-source.ts"
printf '%s\naudit-bundle-source.ts sha256:%s\n' "$source_sha" "$audit_hash" > "$web_root/vendor/@driped/VERSION"
