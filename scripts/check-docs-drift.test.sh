#!/usr/bin/env bash
# Regression test for scripts/check-docs-drift.sh.
#
# Exercises the drift-check script in an isolated fixture repo (its own git
# root, its own `build:docs` script) so the test is fast, deterministic, and
# doesn't depend on — or mutate — this repo's real api-extractor/
# api-documenter output. Asserts:
#   1. In-sync docs -> the check exits 0.
#   2. A source change without regeneration (mirrors a JSDoc edit landing
#      without `pnpm build:docs`) -> the check exits nonzero, and its output
#      names the stale file plus the `pnpm build:docs` fix command.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

mkdir -p "$TMP_DIR/docs" "$TMP_DIR/scripts"
cp "$SCRIPT_DIR/check-docs-drift.sh" "$TMP_DIR/scripts/check-docs-drift.sh"

cat >"$TMP_DIR/package.json" <<'JSON'
{
  "name": "docs-drift-test-fixture",
  "private": true,
  "scripts": {
    "build:docs": "node generate-docs.js"
  }
}
JSON

cat >"$TMP_DIR/generate-docs.js" <<'JS'
const fs = require('fs');
fs.writeFileSync('docs/example.md', '# Example\n\nGenerated content.\n');
JS

cd "$TMP_DIR"
git init -q
git -c user.email=test@example.com -c user.name=test add -A
node generate-docs.js
git -c user.email=test@example.com -c user.name=test add -A
git -c user.email=test@example.com -c user.name=test -c commit.gpgsign=false commit -q -m "initial in-sync docs"

# Scenario 1: docs are in sync with the generator -> exit 0.
if ! bash scripts/check-docs-drift.sh >"$TMP_DIR/out.log" 2>&1; then
  cat "$TMP_DIR/out.log" >&2
  fail "expected exit 0 for in-sync docs"
fi
echo "PASS: in-sync docs -> check-docs-drift.sh exits 0"

# Scenario 2: change the generator's source (mirrors an unregenerated JSDoc
# edit) without running build:docs -> the check must regenerate, detect the
# stale committed docs, exit nonzero, and name the stale file + fix command.
cat >"$TMP_DIR/generate-docs.js" <<'JS'
const fs = require('fs');
fs.writeFileSync(
  'docs/example.md',
  '# Example\n\nGenerated content that changed after a source edit.\n',
);
JS
git -c user.email=test@example.com -c user.name=test add generate-docs.js
git -c user.email=test@example.com -c user.name=test -c commit.gpgsign=false commit -q -m "source change without regeneration"

set +e
OUTPUT="$(bash scripts/check-docs-drift.sh 2>&1)"
STATUS=$?
set -e

if [ "$STATUS" -eq 0 ]; then
  echo "$OUTPUT" >&2
  fail "expected nonzero exit for stale docs"
fi

if ! grep -q "docs/example.md" <<<"$OUTPUT"; then
  echo "$OUTPUT" >&2
  fail "expected output to name the stale file docs/example.md"
fi

if ! grep -q "pnpm build:docs" <<<"$OUTPUT"; then
  echo "$OUTPUT" >&2
  fail "expected output to include the fix command 'pnpm build:docs'"
fi

echo "PASS: stale docs -> check-docs-drift.sh exits nonzero with actionable message"
