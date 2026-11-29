#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  printf 'Usage: %s <driped-proof-path>\n' "$0" >&2
  exit 2
fi

proof_root="$(cd "$1" && pwd)"
web_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_sha="$(git -C "$proof_root" rev-parse HEAD)"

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

printf '%s\n' "$source_sha" > "$web_root/vendor/@driped/VERSION"
