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
# The gate is the FULL phase gate: typecheck, then the three test tiers in
# order — fast, slow, eval. Every tier is one sharded execution model
# (`scripts/test-run.mjs`, one TAP file per test file), so the gate cannot
# interleave failures; a failed tier stops the gate with its exit status. The
# slow tier carries the bank seed audit; the real TUI frame/PTY checks and the
# PTY tests are the separate PRE-DEPLOY gate (`npm run gate:predeploy`), run on
# the deployment host where a real terminal is not competing with the batch pool.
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

mkdir -p logs
GATE_LOG="${GATE_LOG:-logs/gate-local.log}"
: > "$GATE_LOG"

# Run one step, stream it to the console AND the single gate log, and write the
# legacy `NAME_EXIT=N` marker. The marker is written even when the step fails,
# so the log always explains the gate's final status.
run_step() {
  local name="$1" marker="$2"; shift 2
  printf '\n== %s ==\n' "$name" | tee -a "$GATE_LOG"
  set +e
  "$@" 2>&1 | tee -a "$GATE_LOG"
  local code=${PIPESTATUS[0]}
  set -e
  echo "${marker}=${code}" | tee -a "$GATE_LOG"
  return "$code"
}

run_step "typecheck" "TYPECHECK_EXIT" npm run typecheck
run_step "fast tier" "FAST_EXIT" npm test
run_step "slow tier" "SLOW_EXIT" npm run test:slow
run_step "eval tier" "EVAL_EXIT" npm run test:eval
printf '\nGATE_DONE\n' | tee -a "$GATE_LOG"
