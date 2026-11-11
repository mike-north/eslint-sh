# Parser upgrade playbook

How an mvdan/sh upgrade, or a Go toolchain upgrade, travels from `mike-north/sh-ast` into `mike-north/eslint-sh`. It exists because a parser change can silently change findings on input nobody touched, and the standing gate in [`ROADMAP.md`](../../design/ROADMAP.md#standing-quality-gates) treats any change to any rule's findings on unchanged input as **at least a minor release**. A Go toolchain upgrade counts as a parser upgrade: it rebuilds the WASM that every consumer runs (see golang/go#80472 for a toolchain change that altered generated code).

Run the steps in order. Each says what to run and what passing looks like. Stop at the first step that does not pass.

## Who owns what

| Repo                                                          | Owns                                                                                                                                                    | Does not own                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [mike-north/sh-ast](https://github.com/mike-north/sh-ast)     | The mvdan/sh pin, the Go toolchain pin, the generated tables, the committed WASM, the reproducible build, the `sh-ast` release and its version number. | Any rule, any finding, any lint-level changelog.                  |
| [mike-north/eslint-sh](https://github.com/mike-north/eslint-sh) | The `sh-ast` dependency range, the rule tests, the corpus and the soak, the finding-level verdict, the changelog note and the bump level.              | The parser's Go code, the generated tables, the WASM build.       |

The line between them: sh-ast proves the _parser_ is faithful to the new mvdan/sh; eslint-sh proves the _findings_ are unchanged, or says exactly how they changed. Neither repo copies the other's files. The sh-ast files named below are linked, not reproduced, so they cannot go stale here.

## Part 1: in sh-ast

Reference files in [mike-north/sh-ast](https://github.com/mike-north/sh-ast), read in the version you are upgrading:

- [`packages/sh-ast/shim/go.mod`](https://github.com/mike-north/sh-ast/blob/main/packages/sh-ast/shim/go.mod) and [`tools/gen-visitor-keys/go.mod`](https://github.com/mike-north/sh-ast/blob/main/tools/gen-visitor-keys/go.mod): the mvdan/sh pin (`mvdan.cc/sh/v3`) and the Go version (`go` directive) of the shim and of the generator. Neither has a `toolchain` line; CI reads the `go` directive through `go-version-file`.
- [`tools/gen-visitor-keys/README.md`](https://github.com/mike-north/sh-ast/blob/main/tools/gen-visitor-keys/README.md): how the tables are generated and validated.
- [`.github/workflows/gen-visitor-keys.yml`](https://github.com/mike-north/sh-ast/blob/main/.github/workflows/gen-visitor-keys.yml): the schema drift gate.
- [`.github/workflows/wasm-reproducibility.yml`](https://github.com/mike-north/sh-ast/blob/main/.github/workflows/wasm-reproducibility.yml): the `rebuild-match` job and the pinned Binaryen version.
- [`packages/sh-ast/README.md`](https://github.com/mike-north/sh-ast/blob/main/packages/sh-ast/README.md), "Generated model" and "The WASM shim".
- [`packages/sh-ast/test/kitchen-sink.test.ts`](https://github.com/mike-north/sh-ast/blob/main/packages/sh-ast/test/kitchen-sink.test.ts) and [`packages/sh-ast/test/go-toolchain-floor.test.ts`](https://github.com/mike-north/sh-ast/blob/main/packages/sh-ast/test/go-toolchain-floor.test.ts).

1. **Change both mvdan/sh pins together.** Set the new version of `mvdan.cc/sh/v3` in `packages/sh-ast/shim/go.mod` and in `tools/gen-visitor-keys/go.mod`, then run `go -C packages/sh-ast/shim mod tidy` and `go -C tools/gen-visitor-keys mod tidy`. Passing: both files name the same version. `gen-visitor-keys.yml` fails the PR if they differ, and you can run its check yourself: `grep -o 'mvdan\.cc/sh/v3 v[0-9.]*' packages/sh-ast/shim/go.mod tools/gen-visitor-keys/go.mod` prints the same version twice.
2. **Raise the Go floor if the upgrade needs it.** The only Go version in either `go.mod` is the `go` directive, and both must be raised together. A new mvdan/sh may require a newer `go`; a toolchain-only upgrade changes just these two lines (golang/go#80472 is the example: fixed in 1.26.6 and 1.27.0, so a 1.26 pin below `.6` ships a WASM that can abort). `packages/sh-ast/test/go-toolchain-floor.test.ts` fails when either file is below a known-bad floor; extend it when a new Go release fixes a runtime bug that matters. Passing: `go -C packages/sh-ast/shim test ./...` exits 0 with the new Go (this is what CI runs), and `pnpm --filter sh-ast exec vitest run test/go-toolchain-floor.test.ts` is green.
3. **Regenerate the tables.** From the sh-ast root run `pnpm run generate:sh-ast-schema`, then `go -C tools/gen-visitor-keys test ./...` (the independent fidelity check of the pinned structs). Passing: both exit 0 and `git diff -- packages/sh-ast/generated` shows only changes the new mvdan/sh explains (new or renamed node types and fields, new constants). CI's drift gate, `regenerate-match` in `gen-visitor-keys.yml`, reruns the generation and requires `git diff --exit-code -- packages/sh-ast/generated`, so commit the regenerated files. Read the diff: a renamed or removed field is a breaking change for every consumer that reads it.
4. **Run the kitchen-sink golden test and the Go tests.** From `packages/sh-ast` run `pnpm test` (vitest and tsd; it includes `test/kitchen-sink.test.ts`), and `go -C packages/sh-ast/shim test ./...` for the Go side, which `pnpm test` does not run. The kitchen-sink test parses fixtures that exercise every parser-reachable upstream node against a list of node types transcribed by hand from the pinned `syntax/nodes.go`, so when the new version adds a node, add it to that list and to the fixtures. Passing: both commands exit 0. A failing kitchen-sink test means a node or field is missing from the tables or the fixtures; fix those, never loosen the test to match a wrong table.
5. **Get the canonical WASM from CI and commit it.** The committed `packages/sh-ast/shim/sh-ast.wasm` must be the binary Linux/amd64 CI builds, with the Go version from step 2 and the Binaryen release pinned in `wasm-reproducibility.yml`. sh-ast's README ("The WASM shim") says to commit the CI-produced artifact and to use local builds only for experiments. So:
   1. Push the sh-ast branch with the steps above. The `WASM reproducibility` workflow's `rebuild-match` job rebuilds the shim and, because the source changed, will fail the final comparison against the stale committed binary. That first failure is expected.
   2. The job's "Upload canonical Linux WASM" step still publishes the fresh binary as the workflow artifact `sh-ast-linux-amd64-wasm`. Download it from that run (the run's page, or `gh run download <run-id> -n sh-ast-linux-amd64-wasm`) and copy it over `packages/sh-ast/shim/sh-ast.wasm`.
   3. Commit and push it. The job rebuilds again and compares with `cmp`.

   Passing: the `rebuild-match` job is green on the pushed commit, meaning a fresh CI rebuild is byte-for-byte equal to the committed binary. A binary built on another OS, architecture or Binaryen version can differ and is not canonical. For an experiment, you can reproduce the job locally on Linux/amd64 with the commands from the workflow's "Rebuild the WASM shim" step (`GOOS=js GOARCH=wasm go build ...` followed by `wasm-opt -Oz ...`, in `packages/sh-ast/shim`) and the pinned Binaryen; never commit that output in place of the CI artifact.
6. **Release sh-ast.** Add a changeset (`pnpm changeset`) that names the exact mvdan/sh and Go versions; sh-ast's rule is that any change to output on unchanged input is at least a minor release, and renamed or removed nodes or fields are breaking. Releases go only through `release.yml` (the changesets action on `main`); never edit the Version PR; only the sh-ast maintainer merges it. Passing: the new version is on the registry, `npm view sh-ast version` prints it, and `npm view sh-ast@<new> dist.tarball` resolves.

## Part 2: in eslint-sh

Do these on a new branch off `origin/main`, with the published sh-ast, never a link to a local checkout.

7. **Take the new sh-ast.** Change the `sh-ast` range in `packages/eslint-plugin/package.json` and the root development dependency (they must agree), then `pnpm install`. Passing: `pnpm install` exits 0, `pnpm-lock.yaml` changes only for `sh-ast`, and `pnpm run check:syncpack` passes.
   Independently maintained consumers such as [sh-codemod](https://github.com/mike-north/sh-codemod) manage their own parser dependency upgrades.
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
    - Never `major`: the project stays on 0.x until the maintainer declares the shape stable, and `pnpm check:release-series` rejects a major bump.

    Passing: `pnpm exec changeset status --since=origin/main` lists every package you changed at the level you chose, under "minor" or "patch" and never under "major", and the changeset text names the mvdan/sh version and, when the compare was not a match, each affected rule.
11. **Open one pull request** against `main`. Passing: the PR body contains the compare output (or `the runs match`), every `+` and `-` line in it is classified in the body as an improvement, a regression to fix, or an accepted change with the reason, CI is green, and a maintainer has reviewed that classification. Merge only after that review.

## Refreshing the corpus pins

The corpus is pinned so that a parser upgrade is the only variable. Refresh the pins in a **separate** change, never in the same PR as a parser upgrade, and never between the two runs of step 9:

1. Change the commits in `scripts/corpus-soak/manifest.json` (and the projects, if any are added or dropped) and nothing else.
2. Take a baseline with the _current_ parser on the _old_ pins and a second run with the same parser on the _new_ pins, and read the compare as in step 9. The `corpus differs` section lists every project whose commit or file count moved; the findings are the real-world drift.
3. Put the before and after compare output in the pull request description, so the change that moves the pins shows the drift it caused.

Refresh when a rule change needs fresher scripts to exercise it, or on a regular cadence, so the corpus does not age into irrelevance. Do not refresh to make a red compare green.

## Rollback

Published eslint-sh packages depend on sh-ast by range (`^0.7.0` admits every 0.7.x patch), and a consumer's install resolves that range afresh, so reverting this repo's lockfile does not change what consumers get. Choose by where the upgrade stopped:

- **Before the eslint-sh PR merges:** close it. Nothing shipped.
- **After merge, before release:** revert the merge commit on `main` (a revert commit, never a force-push) and delete the changeset it added. `pnpm-lock.yaml` returns to the previous sh-ast, and `pnpm install --frozen-lockfile` plus the standing gates confirm it.
- **After an eslint-sh release, a bad sh-ast is a new minor (for example 0.8.0):** the old `^0.7.0` range does not admit it, so a revert of the range is enough. Revert the dependency change in a new commit, add a changeset that restores the previous findings (at least a minor, since findings change again), and release.
- **After an eslint-sh release, a bad sh-ast is a patch (for example 0.7.1):** `^0.7.0` keeps admitting it. Pin the previous version exactly (`"sh-ast": "0.7.0"`) in `packages/eslint-plugin/package.json` and the root development dependency, run `pnpm install`, add a changeset, and release; or have the sh-ast maintainer publish a fixed patch and widen back afterwards. A published npm version cannot be unpublished from here.
- **On the sh-ast side, which only its maintainer can do:** run `npm deprecate sh-ast@<bad> "<reason; use <good>>"` so installs warn, and publish a fixed version that restores the previous pins (`go.mod`, regenerated tables, rebuilt WASM) from git history. After the fixed sh-ast is out, run `npm deprecate` on any eslint-sh release that shipped against the bad one, naming the fixed eslint-sh version.
