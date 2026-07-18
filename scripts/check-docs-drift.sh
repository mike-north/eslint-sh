#!/usr/bin/env bash
# Regenerates the api-documenter markdown under docs/ from current sources,
# then fails if the regenerated output differs from what's committed.
#
# This mirrors the existing api-report drift check (`check:api-report`,
# powered by `api-extractor run`): regenerate, then fail on diff.
set -euo pipefail

pnpm run build:docs

CHANGES="$(git status --porcelain -- docs/)"

if [ -n "$CHANGES" ]; then
  {
    echo ""
    echo "Stale docs/ detected: the committed API reference markdown under docs/"
    echo "does not match the output of 'pnpm build:docs' for the current sources."
    echo ""
    echo "Files that differ:"
    echo "$CHANGES"
    echo ""
    echo "Fix: run 'pnpm build:docs' locally and commit the regenerated docs/ files."
    echo ""
  } >&2
  exit 1
fi
