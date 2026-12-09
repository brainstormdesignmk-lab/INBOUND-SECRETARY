#!/usr/bin/env bash
# THE DEPLOY GATE — one command, one exit status, the same checks AGENTS §1
# lists, on the machine that actually serves clients.
#
# It REFUSES TO START without the shipped offline map: every geo lane (distance,
# landmark, where-is, quarters, pins) is skipped when `skopje-pois.db` is
# missing, so a "green" run without it proves nothing about the appliance. The
# map path comes from the real environment, else from `~/.lina/lina.env` (the
# one secrets file; mode 600, never in the repo), which is why this script is
# the gate the CI workflow calls instead of re-listing the commands there.
#
# Usage: npm run gate   (or: bash scripts/release-gate.sh)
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
  echo "GATE REFUSED: SKOPJE_POIS_DB is unset or points at no file (${SKOPJE_POIS_DB:-<unset>})." >&2
  echo "The geo tests must not skip: set it to the maps repo's data/skopje-pois.db." >&2
  exit 2
fi
# Belt and braces: even a test that forgets the helper may not skip quietly.
export LINA_REQUIRE_MAP=1

if [ ! -d node_modules ]; then
  echo "GATE REFUSED: node_modules is missing — run npm ci first." >&2
  exit 2
fi

step() { printf '\n=== %s ===\n' "$1"; }
step "typecheck"; npm run typecheck
step "full suite"; npm test
step "TUI frame"; npx tsx scripts/tui-frame-check.ts
step "TUI pty"; npx tsx scripts/tui-pty-check.ts
step "bank audit"; npm run bank:audit-seeds
step "GATE PASSED"
