# Candidate gate scaffold validation

Consumer base: `7412616a48428137e16bfe8c61c64be50a7c01fb`.
Worktree: `/Users/mnorth/.codex/worktrees/consumer-candidate-gate/eslint-sh`.
Original consumer checkout and its `.codex` / `.agentmonitors` were preserved.

The compatibility fixture is the normalized sh-ast 0.3.1 build supplied from
`1ec9ac85fa14fe000817844fc1464efc08778cf8`, frozen by copying and extracting its
packed tarball into `scratch/baseline-evidence/`. Its receipt records the sole
untracked source test at capture time, `packages/sh-ast/test/faithful-parse.test.ts`.
This is gate-scaffolding evidence only, not acceptance of a future faithful API.

Tests were written before the validation implementation:

- `pnpm --filter @eslint-sh/eslint-plugin exec vitest run test/candidate-receipt.test.ts`
  initially failed to resolve the absent module; with an explicit unimplemented
  scaffold all 10 specified outcomes failed. After implementation all passed;
  an additional nested-importer resolution fixture also passes.
- `candidate-launcher.test.ts` failed before the dedicated launcher existed;
  it now verifies absence of SH_AST_CANDIDATE_RECEIPT fails before test discovery.
- The configured packaged-install smoke test was run with the new receipt assertion
  before installing a candidate override. Three existing tutorial tests passed,
  but the receipt test failed on the resolved package.json hash. This demonstrates
  the previous registry bypass with a real npm-installed plugin.
- After adding the exact tarball override, all four packaged smoke tests passed,
  including importer-relative hashes and a fresh-process synchronous lint.
- The linked candidate fresh-process test passed with the same frozen receipt.

`pnpm link` changed root package.json, pnpm-workspace.yaml, and pnpm-lock.yaml.
An attempted metadata restore triggered pnpm dependency repair and reset the
linked parser to registry 0.3.0. The candidate test correctly failed on the resolved
path while the other tests passed. Relinking restored the intended candidate.
Local link metadata is retained through acceptance, then restored before commit.

A supplemental direct `tsc -p test/tsconfig.json` exposed existing test-project
rootDir and rule-context type errors outside this change; it is not a repository
script and no clean test-project typecheck is claimed. The repository's package
build and lint checks are the applicable configured checks.

## Completed scaffold checks

- `pnpm build` passed.
- `NX_SKIP_NX_CACHE=true pnpm check` passed, including lint, package types, API
  reports, formatting, dependency checks, and documentation drift.
- `NX_SKIP_NX_CACHE=true pnpm test` passed: plugin 155 tests plus two explicitly
  skipped candidate-only tests, umbrella three tests, and docs-drift regressions.
- Configured `pnpm run test:candidate` passed: plugin 157 tests and umbrella three.
  Both cold probes emitted importer-relative receipt observations.
- Frozen candidate tarball SHA-256: `e273f3173547a63ea0a74569956e4093ab44e808cb72832579038d89d6dd4325`.
- Frozen candidate WASM SHA-256: `f9da2cb772a300e44bd87303f1181f864899d5e3da3c5ec32514808e915258b8`.
- Detailed receipt, frozen package/tarball, and command logs remain under
  `scratch/baseline-evidence/` in the worktree.

Only test infrastructure, scripts, and workflow documentation changed; no package
API or runtime behavior changed, so this slice does not require a changeset.
