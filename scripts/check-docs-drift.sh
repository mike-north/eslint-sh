#!/usr/bin/env bash
# Regenerates the api-documenter markdown under docs/api/ from current sources,
# then fails if regeneration differs from the index (the checked-out commit in CI,
# or the staged API docs being validated before a local commit).
#
# This mirrors the existing api-report drift check (`check:api-report`,
# powered by `api-extractor run`): regenerate, then fail on diff.
#
# Only docs/api/ is generated; the hand-written docs/README.md and docs/maintaining/
# are outside the comparison.
#
# NX_SKIP_NX_CACHE=true is required: a warm Nx cache can restore an older
# `uplevel-api-reports` output (stale API JSON) as a cache hit and rewrite the
# committed pages back to pre-change text, producing false stale-docs
# failures. Cache-disabled generation is deterministic against the sources.
set -euo pipefail

NX_SKIP_NX_CACHE=true pnpm run build:docs

CHANGES="$(git diff --name-only -- docs/api/; git ls-files --others --exclude-standard -- docs/api/)"

if [ -n "$CHANGES" ]; then
  {
    echo ""
    echo "Stale docs/api/ detected: the committed API reference markdown under docs/api/"
    echo "does not match the output of 'pnpm build:docs' for the current sources."
    echo ""
    echo "Files that differ:"
    echo "$CHANGES"
    echo ""
    echo "Fix: run 'pnpm build:docs' locally and commit the regenerated docs/api/ files."
    echo ""
  } >&2
  exit 1
fi
