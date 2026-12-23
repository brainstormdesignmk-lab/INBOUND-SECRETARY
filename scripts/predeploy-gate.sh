#!/usr/bin/env bash
# THE PRE-DEPLOY GATE — the real TUI frame and PTY checks, separated from the
# phase gate (operator correction, 2026-12-19): a real terminal under the loaded
# batch pool times out without a code defect, so these run alone, on the machine
# that is about to receive the deploy. They still block a deploy: a failure here
# is a release failure.
#
# Usage: npm run gate:predeploy   (or: bash scripts/predeploy-gate.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${LINA_ENV_FILE:-$HOME/.lina/lina.env}"
if [ -z "${SKOPJE_POIS_DB:-}" ] && [ -f "$ENV_FILE" ]; then
  value="$(grep -E '^SKOPJE_POIS_DB=' "$ENV_FILE" | tail -n1 | cut -d= -f2- || true)"
  value="${value%\"}"; value="${value#\"}"; value="${value%\'}"; value="${value#\'}"
  SKOPJE_POIS_DB="$value"
  export SKOPJE_POIS_DB
fi
if [ -z "${SKOPJE_POIS_DB:-}" ] || [ ! -f "${SKOPJE_POIS_DB}" ]; then
  echo "PRE-DEPLOY GATE REFUSED: SKOPJE_POIS_DB is unset or points at no file (${SKOPJE_POIS_DB:-<unset>})." >&2
  echo "The geo tests and the real TUI must not skip: set it to the maps repo's data/skopje-pois.db." >&2
  exit 2
fi
export LINA_REQUIRE_MAP=1

mkdir -p logs
PRE_LOG="${PRE_LOG:-logs/predeploy-gate-local.log}"
: > "$PRE_LOG"
node scripts/test-run.mjs --tier predeploy 2>&1 | tee -a "$PRE_LOG"
status=${PIPESTATUS[0]}
echo "PREDEPLOY_EXIT=$status" | tee -a "$PRE_LOG"
exit "$status"
