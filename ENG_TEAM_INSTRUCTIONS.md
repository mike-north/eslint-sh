# Engineering team instructions

Read [AGENTS.md](AGENTS.md) for the accepted Go, binding, analysis, and ESLint
ownership rules, the maintained-fork policy, and the no-compatibility requirement.

Working agreement for everyone (human or agent) shipping code in this repo. The product
design lives in `design/` — `README.md` (positioning), `ARCHITECTURE.md` (bridge contract),
`PACKAGES.md` (package APIs), `RULES.md` (rule catalog), `MILESTONES.md` (sequencing).
**Specs govern:** if your change makes behavior diverge from `design/`, update the doc in
the same PR.

## Work queue

- GitHub issues are the queue. Before starting one: `gh-queue ground-truth <N>`; if safe,
  claim with `gh-label <N> add "in progress"` + `gh issue comment <N> "<intent>"`.
- Queue config: priority labels are `P1,P2,P3` (set `PLEF_PRIORITY_LABELS="P1,P2,P3"` when
  running `gh-queue`). `backlog` and `needs-decision` mean **not for pickup**.
- Acceptance criteria are the contract — map each criterion to a named test and say so in
  the PR ("criterion N covered by test X"). Wrong/unachievable criterion? Comment on the
  issue before building around it.
- Reference issues with `Refs #N`, never `Closes #N`. Implementers **stop at PR-open**:
  open the PR, comment its link on the issue, stop. The orchestrator runs review and merge.
- **Copilot code review IS available on this repo and MUST be requested on every PR** (via the
  GitHub API / `request_copilot_review`) — `gh pr create --reviewer copilot-pull-request-reviewer`
  may silently no-op, so verify the review was actually requested rather than trusting the flag.
- Blocked or descoping? Comment why and release the claim. Never go silent on a claim.
- Main moves under you — that's normal. Branch as late as possible; expect to rebase any
  in-flight PR touching the same package whenever something lands on main. GitHub runs NO
  `pull_request` CI on a conflicting PR, so treat "no checks reported" as "check
  mergeability first," not as pending.

## Building

- Toolchain: Node 22 (`.nvmrc` pins 22.14), pnpm 12.16.1 (from `packageManager`);
  `engine-strict` is on. No Go/WASM in this repo — the parser is the external `sh-ast` npm dependency
  (published from `mike-north/sh-ast`); this repo just consumes it.
- Commands: `pnpm install` → `pnpm build` → `pnpm check` → `pnpm test` (root, Nx-cached).
  All three must be green before every push. Run the formatter before pushing — a prettier
  slip fails CI fast and masks whether tests passed.
- New packages copy the existing conventions exactly (see `packages/eslint-sh` as the
  template): `@eslint-sh/<name>` under `packages/<name>`, `type: module`, `files: ["dist"]`,
  exports → `dist/<name>.d.ts` + `dist/index.js`; tsconfig extends `../../tsconfig.base.json`
  with `references` to workspace deps **and** an entry in root `tsconfig.json` references;
  the standard script set (build=tsc, check trio, `api-extractor` report, vitest test, and
  `clean` = `rimraf --glob dist "temp/*" "*.tsbuildinfo"`); `api-extractor.json` with the
  three filenames swapped; commit `api-report/<name>.api.md`.
- **Never use `rm`/`rm -rf` on build outputs.** Use the clean scripts: `pnpm run clean`
  (workspace-wide, includes the Nx cache) or `pnpm --filter <pkg> run clean` (one package).
  Hand-rolled `rm` risks half-cleaned state (stale outputs elsewhere) and requires per-call
  human approval; the clean scripts are the approved, complete path. Note the bare form
  `pnpm --filter <pkg> clean` errors — include `run`.
- Public-surface changes: regenerate the API report (`pnpm --filter <pkg> fix:api-report`)
  and commit it. Also run `pnpm build:docs` and commit the regenerated `docs/` — no CI gate
  covers committed docs, so a new package or API change silently ships stale docs otherwise.
  Same applies when adding a package.
- Changesets required for any published-package behavior or public-type change (not docs/CI).
  All packages stay in the 0.x series until the owner declares the shape stable.
  `pnpm check:release-series` rejects major changesets and stable public versions
  (including the next Changesets plan); there is no override flag.
- Commit author: `Mike North <michael.l.north@gmail.com>` (`--author` on every commit).
  No AI-attribution trailers.
- Never `prettier --write` the `design/` specs — they are curated prose whose tables prettier
  corrupts; `design/` is prettier-ignored on purpose.
- Known-heavy tests (WASM warm-up, large fixtures) get an explicit vitest timeout — the 5s
  default passes on dev machines and flakes on 2-core CI runners.
- One writer per worktree path: never operate git in another agent's implementer worktree;
  spawn your own.
- A coverage gate derived from the same source as the thing it checks certifies its own
  blind spots (a generator that under-discovers types produces a coverage test that passes
  vacuously). Reviewers verify the source independently — diff generated artifacts against
  the upstream ground truth, not just against the test.

## Release pipeline

- Merging changesets to `main` triggers `.github/workflows/release.yml`, which opens/updates
  a changesets "Version Packages" PR. A human reviews and merges that PR.
- Merging the Version PR re-triggers the workflow, which now finds no pending changesets and
  instead runs `pnpm release` to publish to npm through the `npm-publish` GitHub environment
  (provenance-enabled, scoped packages public).

## Standing quality gates (from design/MILESTONES.md)

- Any change to any rule's findings on unchanged input is at least a **minor** release.
- Multibyte fixtures (emoji, CJK, combining marks) are mandatory for anything touching
  ranges, positions, or fixers — a range bug silently corrupts autofix output.
- No consumer-specific concept ever appears in this repo (no downstream org's conventions,
  wrapper names, or tool names baked in — generic extension points only).
- Never touch release/Version PRs; releases happen only through the CI pipeline.
