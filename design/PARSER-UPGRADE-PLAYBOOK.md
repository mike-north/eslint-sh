# Parser upgrade playbook

How an mvdan/sh upgrade, or a Go toolchain upgrade, travels from `mike-north/sh-ast` into `mike-north/eslint-sh`. It exists because a parser change can silently change findings on input nobody touched, and the standing gate in `MILESTONES.md` treats any change to any rule's findings on unchanged input as **at least a minor release**. A Go toolchain upgrade counts as a parser upgrade: it rebuilds the WASM that every consumer runs (see golang/go#80472 for a toolchain change that altered generated code).

Run the steps in order. Each says what to run and what passing looks like. Stop at the first step that does not pass.

## Who owns what

| Repo                                                          | Owns                                                                                                                                                    | Does not own                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [mike-north/sh-ast](https://github.com/mike-north/sh-ast)     | The mvdan/sh pin, the Go toolchain pin, the generated tables, the committed WASM, the reproducible build, the `sh-ast` release and its version number. | Any rule, any finding, any lint-level changelog.                  |
| [mike-north/eslint-sh](https://github.com/mike-north/eslint-sh) | The `sh-ast` dependency range, the rule tests, the corpus and the soak, the finding-level verdict, the changelog note and the bump level.              | The parser's Go code, the generated tables, the WASM build.       |

The line between them: sh-ast proves the _parser_ is faithful to the new mvdan/sh; eslint-sh proves the _findings_ are unchanged, or says exactly how they changed. Neither repo copies the other's files. The sh-ast files named below are linked, not reproduced, so they cannot go stale here.

## Part 1: in sh-ast

Reference files (read them there, in the version you are upgrading):

- [`packages/sh-ast/shim/go.mod`](https://github.com/mike-north/sh-ast/blob/main/packages/sh-ast/shim/go.mod): the mvdan/sh pin and the Go toolchain version the canonical binary is built with.
- [`tools/gen-visitor-keys/go.mod`](https://github.com/mike-north/sh-ast/blob/main/tools/gen-visitor-keys/go.mod): the generator's matching mvdan/sh pin.
- [`tools/gen-visitor-keys/README.md`](https://github.com/mike-north/sh-ast/blob/main/tools/gen-visitor-keys/README.md): how the tables are generated.
- [`.github/workflows/wasm-reproducibility.yml`](https://github.com/mike-north/sh-ast/blob/main/.github/workflows/wasm-reproducibility.yml): the CI that builds the canonical binary and compares a fresh rebuild with the committed one.
- [`packages/sh-ast/README.md`](https://github.com/mike-north/sh-ast/blob/main/packages/sh-ast/README.md), "Generated model" and "The WASM shim".

1. **Change both pins together.** Set the new mvdan/sh version in `packages/sh-ast/shim/go.mod` and in `tools/gen-visitor-keys/go.mod`, and run `go mod tidy` in each directory. Passing: both files name the same mvdan/sh version and `go mod tidy` leaves no further diff.
2. **Change the Go toolchain floor if the upgrade needs it.** The `go` and `toolchain` lines in `packages/sh-ast/shim/go.mod` are the toolchain the canonical binary is built with. A new mvdan/sh may require a newer `go` line; a toolchain-only upgrade changes just these lines. Passing: `go build ./...` succeeds in `packages/sh-ast/shim` with that toolchain, and the workflow in `wasm-reproducibility.yml` builds with the same version.
3. **Regenerate the tables.** From the sh-ast root run `pnpm run generate:sh-ast-schema`. Passing: the command exits 0 and `git diff` shows only the changes the new mvdan/sh explains (new or renamed node types and fields, new constants). Read that diff: a renamed field is a breaking change for every consumer that reads it.
4. **Run the kitchen-sink golden test.** From `packages/sh-ast` run `pnpm test`. The kitchen-sink golden test parses a fixture exercising every node type and blocks the bump until the tables match the parser. Passing: the whole suite is green, including the golden test, the Go reflection fidelity tests and the type tests. A failing golden test means a node or field is missing from the tables; fix the tables, never the fixture to match a wrong table.
5. **Rebuild and match the committed binary.** Build the WASM in CI (Linux/amd64, the pinned Go and Binaryen versions), commit the CI-produced `sh-ast.wasm`, then require the reproducibility workflow to rebuild it and compare byte for byte. Local builds are for experiments only. Passing: the `wasm-reproducibility` job is green on the PR.
6. **Release sh-ast.** Follow sh-ast's own changeset flow. The release notes must name the exact mvdan/sh version and Go toolchain version. Choose the sh-ast bump from what the diff in step 3 shows: renamed or removed nodes or fields are breaking for sh-ast's own consumers. Passing: the new `sh-ast` version is on the npm registry and `npm view sh-ast version` prints it.

## Part 2: in eslint-sh

Do these on a new branch off `origin/main`, with the published sh-ast, never a link to a local checkout.

7. **Take the new sh-ast.** Change the `sh-ast` range in both `packages/eslint-plugin/package.json` and `packages/ast-services/package.json` (they must agree), then `pnpm install`. Passing: `pnpm install` exits 0, `pnpm-lock.yaml` changes only for `sh-ast`, and `pnpm run check:syncpack` passes.
8. **Run the standing gates.** `NX_SKIP_NX_CACHE=true pnpm build && pnpm check && pnpm test`. Passing: all three exit 0. A red rule test here is already a finding change on a hand-written fixture; keep it for the verdict in step 10, do not edit the expectation to hide it.
9. **Soak the corpus before and after.** The corpus is **pinned**: `scripts/corpus-soak/manifest.json` fixes every project to one commit, so two runs differ only if the parser or the rules differ. Take the baseline from the _old_ sh-ast and the candidate from the _new_ one, in the same checkout, with the same corpus directory and `--no-fetch` on the second:

   ```sh
   # on origin/main, with the old sh-ast installed
   NX_SKIP_NX_CACHE=true pnpm build
   pnpm soak:corpus -- --corpus "$CORPUS" --out "$OUT/before"

   # on the upgrade branch
   NX_SKIP_NX_CACHE=true pnpm build
   pnpm soak:corpus -- --corpus "$CORPUS" --out "$OUT/after" --no-fetch

   pnpm soak:corpus compare "$OUT/before/results.json" "$OUT/after/results.json"
   ```

   `$CORPUS` and `$OUT` are directories outside the repository. Passing for the soak itself: both runs exit 0 (no crash, fix-safety failure or CRLF mismatch). Passing for the compare: it prints `the runs match` and exits 0. It exits 1 when anything differs and 2 when a results file cannot be read.

   **Reading the compare.** Output is grouped as `[config] <what> for <rule>: +added -removed`, then one line per record with `file:line`. Paths are relative to the corpus, so reports are comparable across machines and ordering never matters.
   - `corpus differs` at the top: the manifest or file selection changed between the runs, so the comparison says nothing about the parser. Redo the runs on one manifest.
   - `findings … +N -M`: the parser changed what a rule sees. Open each location. A removed finding that was a false positive and an added finding that is a true positive are improvements; a lost true positive is a regression. All of them are finding changes, and every one is at least a minor release.
   - `parse failures`: a script started or stopped parsing. A new failure on a script that parsed before is a parser regression until upstream says the syntax was never valid; report it in sh-ast.
   - `crashes`, `fix-safety failures`, `CRLF mismatches`: any addition is a blocker, whatever the findings do. A parser-runtime crash points at the WASM build; go back to step 5.

10. **Write the changelog note and choose the bump.** Add a changeset for each published package whose findings or behavior changed (`pnpm changeset`).
    - Findings differ on the corpus, or a rule fixture changed: **minor** at least. List the rules affected, say whether findings were added or removed, and name the new mvdan/sh version and Go version the parser tracks.
    - Findings identical and no rule test changed: still a **patch** changeset naming the new mvdan/sh version, so the parser a release tracks stays visible to consumers who pin versions.
    - Never `major` without an issue that authorizes it.
11. **Open one pull request** against `main` with the compare output pasted in its body, including `the runs match` when that is the result. Do not merge it before a human has read the added and removed findings.

## Refreshing the corpus pins

The corpus is pinned so that a parser upgrade is the only variable. Refresh the pins in a **separate** change, never in the same PR as a parser upgrade, and never between the two runs of step 9:

1. Change the commits in `scripts/corpus-soak/manifest.json` (and the projects, if any are added or dropped) and nothing else.
2. Take a baseline with the _current_ parser on the _old_ pins and a second run with the same parser on the _new_ pins, and read the compare as in step 9. The `corpus differs` section lists every project whose commit or file count moved; the findings are the real-world drift.
3. Update the numbers in `work-records/` only if the refresh is meant to replace the recorded soak.

Refresh when a rule change needs fresher scripts to exercise it, or on a regular cadence, so the corpus does not age into irrelevance. Do not refresh to make a red compare green.

## Rollback

Prefer rolling forward when the fix is small. To back out:

- **Before the eslint-sh PR merges:** close it. Nothing shipped.
- **After merge, before release:** revert the merge commit on `main` (a revert commit, never a force-push) and delete the changeset it added. `sh-ast` stays published; the dependency range returns to the previous version.
- **After eslint-sh released:** a published npm version cannot be removed. Revert the dependency range in a new commit, add a changeset that restores the previous findings (at least a minor release, since findings change again), and release. Then deprecate the bad release with `npm deprecate` and a message naming the fixed version.
- **The sh-ast side:** publish a new sh-ast version that restores the previous pins from git history. Do not unpublish; eslint-sh's `^` range already excludes it once the dependency is reverted to the previous minor.
