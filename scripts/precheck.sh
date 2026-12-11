#!/usr/bin/env bash
# Local pre-submission checks that mirror the blocking parts of the Security CI gate.
# Run with `yarn precheck`; installed as a pre-push hook by `yarn hooks:install`.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
fail=0

echo "==> 1/5 Dynamic code execution (eval / new Function) in source and tests"
if grep -rnE '(^|[^A-Za-z_.])eval\(|new Function\(' src scripts --include=*.ts --include=*.tsx --include=*.js --include=*.mjs \
     | grep -vE '^\S+:[0-9]+:\s*(//|\*)' | grep -v 'scripts/precheck.sh'; then
  echo "BLOCKED: dynamic code execution found (use src/utils/safe-eval.ts)"; fail=1
fi

# Capture each command's output once so a failure is reported without re-running it, and
# keep going afterwards so every problem is listed in one run instead of only the first.
echo "==> 2/5 Unit tests"
if ! out=$(yarn -s test 2>&1); then echo "$out" | tail -30; fail=1; fi

echo "==> 3/5 Type check"
if ! out=$(yarn -s typecheck 2>&1); then echo "$out" | tail -30; fail=1; fi

# Advisory only. CI blocks on CVSS >= 9.0 (threshold set in the shared Security CI workflow),
# but osv-scanner exits non-zero for any finding, so enforcing it here would block pushes that
# CI accepts and push people towards --no-verify. CI stays the gate for this one.
echo "==> 4/5 Dependency vulnerabilities (OSV, advisory: CI blocks at CVSS >= 9.0)"
if command -v osv-scanner >/dev/null; then
  osv-scanner scan --lockfile yarn.lock --format table \
    || echo "WARNING: osv-scanner reported findings. Not blocking the push; CI blocks only at CVSS >= 9.0."
else
  echo "SKIPPED: osv-scanner not installed (https://google.github.io/osv-scanner/installation/)"
fi

echo "==> 5/5 Secrets (commits not yet on the base branch, like CI; older history is not rescanned)"
if command -v gitleaks >/dev/null; then
  base=""
  for ref in "${PRECHECK_BASE:-}" origin/stage origin/master; do
    [ -n "$ref" ] && git rev-parse --verify -q "$ref" >/dev/null && { base="$ref"; break; }
  done
  [ -n "$base" ] || { echo "No base branch found (set PRECHECK_BASE)"; fail=1; }
  [ -z "$base" ] || gitleaks detect --no-banner --redact --gitleaks-ignore-path security/gitleaks-ignore.txt \
    --log-opts="$base..HEAD" || fail=1
else
  echo "SKIPPED: gitleaks not installed"
fi

[ "$fail" -eq 0 ] && echo "All local checks passed." || { echo "Local checks FAILED."; exit 1; }
