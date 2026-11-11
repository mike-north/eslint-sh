# Validate local syntax and analysis candidates

A change that spans `sh-ast`, `sh-analysis` and this repository is validated
against locally built tarballs of those packages, not merely package version
strings. Their source commits, tarball hashes, complete packaged
code/declaration inventories, and the selected Go/WASM identity belong in the
pull request description. Metadata rewritten for a prospective local version
is recorded explicitly; it is never a registry publication claim.

## Receipt contract

Each producer supplies an absolute JSON receipt path with `schemaVersion: 1`,
`packageDir`, `tarballPath`, `tarballSha256`, full `sourceCommit`,
`sourcePatchSha256`, `sourceUntrackedFiles` and `files`. `files` maps relative
packaged asset paths to SHA-256 digests; untracked source paths are likewise
mapped to their digests. The syntax receipt includes every `dist/` and generated
code/declaration asset, `package.json`, `shim/sh-ast.wasm`, and
`shim/wasm_exec.js`. The analysis receipt includes `package.json` and every
`dist/` asset, including `dist/index.js` and `dist/index.d.ts`.

The receipt reader verifies tarball bytes before installation. Installed package
checks independently enumerate assets and reject omitted, changed, extra or
symlinked code files. Source provenance does not itself prove a reproducible
build; record the build and comparison evidence separately.

## Run the gate

Build the exact clean source candidates, pack them in isolated directories, and
record any prospective metadata rewrite. Temporarily install those tarballs
through local overrides, keeping the real registry ranges in the package
manifests. Then build the ESLint workspace and run:

```sh
SH_AST_CANDIDATE_RECEIPT=/absolute/syntax-receipt.json \
SH_ANALYSIS_CANDIDATE_RECEIPT=/absolute/analysis-receipt.json \
pnpm test:candidate
```

The dedicated candidate launcher refuses missing receipts. Ordinary test runs
may use published dependencies; a skipped candidate test is not candidate proof.
Both the plugin and umbrella are packed and installed into disposable projects.
Those installations may use only the explicitly supplied producer receipts as
local dependency overrides. A custom rule importing raw APIs declares `sh-ast`
and `sh-analysis` directly. ESLint-only rules can use the view helpers supplied
by their source instance.

Identity checks resolve from the actual consuming module. Import-only analysis
exports use Node's ESM resolver with the real parent URL; a nested-package test
keeps this from accidentally becoming a cwd or hoisting check. Analysis and the
plugin must resolve the same selected syntax package, and installed files must
match their respective receipts.

Cold subprocesses import the real plugin or umbrella, then complete the first
real `Linter.verify` parse and `getCommandInventory` helper call before a queued
microtask runs. Setup performs no parsing or WASM initialization. Projection
uses its bulk position snapshot; analysis may separately observe syntax
positions to order its command inventory. The probe edits a syntax copy,
prints a fix, independently reparses the output, and verifies a stable second
lint while preserving original source/view identities. Its operation log
separates the measured edit path from that independent verification parse.

## Registry acceptance

The plugin declares `sh-ast` and `sh-analysis` by registry range in its
package manifest. Prospective local artifacts can establish composition
behavior before the versions a change needs are released. Acceptance as an
ordinary registry installation still requires those releases, an ordinary
lockfile refresh against them, and passing CI on the exact head. Never commit
local dependency paths or invented registry integrity values.
