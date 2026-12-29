#!/usr/bin/env bash
# Usage: check-core.sh <hash file> <command>
# Stops an app build whose core was built from other sources; <command> rebuilds it.
# WZ_ALLOW_OLD_CORE=1 only warns.
set -euo pipefail

[[ "$(cat "$1" 2>/dev/null)" == "$("$(dirname "$0")/core-hash.sh")" ]] && exit 0

if [[ "${WZ_ALLOW_OLD_CORE:-}" == 1 ]]; then
  echo "warning: building with an old core"
  exit 0
fi
echo "error: the built core doesn't match crates/. Run \`$2\`, or set WZ_ALLOW_OLD_CORE=1 to build with the old one." >&2
exit 1
