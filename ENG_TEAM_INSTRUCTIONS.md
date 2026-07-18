# Engineering team instructions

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
- **Copilot review is currently unavailable on this repo** — requesting it 404s (no reviewer
  configured), so no review will ever land here. Do NOT spend cycles requesting/re-requesting
  it; use a documented manual substantive review from the start (trace the change against the
  issue's criteria, verify claimed fixes are present _and correct_ in the diff). If the
  maintainer later enables Copilot in repo settings, revisit this. (Merges route to the
  human/Reviewer since gh-merge's Copilot-review guard can't be satisfied here.)
- Blocked or descoping? Comment why and release the claim. Never go silent on a claim.
- Main moves under you — that's normal. Branch as late as possible; expect to rebase any
  in-flight PR touching the same package whenever something lands on main. GitHub runs NO
  `pull_request` CI on a conflicting PR, so treat "no checks reported" as "check
  mergeability first," not as pending.

## Building

- Toolchain: Node 22 (`.nvmrc` pins 22.13 — pnpm 11.12 requires Node ≥22.13; `engine-strict`
  is on). Go ≥1.25 for the WASM shim (`packages/bridge/shim/go.mod` pins mvdan/sh v3.13.1).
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
  Never a `major` bump without an issue explicitly authorizing it.
- Commit author: `Mike North <michael.l.north@gmail.com>` (`--author` on every commit).
  No AI-attribution trailers.
- Committed build artifacts must be byte-reproducible in CI. For Go/WASM that means building
  with `-buildvcs=false -trimpath -ldflags="-s -w -buildid="` — `-buildvcs=auto` stamps the
  VCS revision, and PR CI builds from a synthesized merge commit, so it can never match.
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
