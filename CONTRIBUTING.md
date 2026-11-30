# Contributing to eslint-sh

Thank you for helping. eslint-sh is an ESLint plugin and language for shell scripts: it
parses `.sh` files and lints them with rules about the conventions and contracts a script
is held to. It reads shell source; it never runs it. [AGENTS.md](AGENTS.md) describes what
this repository is and is not responsible for, and applies to every contributor. Report
security vulnerabilities as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Propose a change

Open an issue before starting anything non-trivial (a new rule, a change to what an existing
rule reports, or a public API change). Small fixes, documentation corrections, and tests can
go straight to a pull request.

Shell parsing belongs in [sh-ast](https://github.com/mike-north/sh-ast), and facts about a
script such as word and command resolution belong in
[sh-analysis](https://github.com/mike-north/sh-analysis). If a fix is really a parsing or
analysis fix, it goes to that repository; this one turns their output into lint diagnostics.

## Set up

You need Node 22.22.1 or later on the 22 line, Node 24, or Node 26 or later (`.nvmrc` pins 22.22.1), and
pnpm 12.16.1 (`corepack enable` picks the version pinned in `packageManager`). There is no Go
or WebAssembly toolchain here; the parser is the `sh-ast` npm package. Published packages support
a wider Node range, checked by CI on a consumer install.

```sh
pnpm install
pnpm build
pnpm check   # format, lint, types, API reports, release checks, docs drift
pnpm test    # unit, integration, and documentation tests
```

Run all four before pushing. `pnpm run fix:format` repairs formatting, and `pnpm run clean`
removes build outputs and the Nx cache. Workspace TypeScript lint explicitly selects the root
ESLint config so the tutorial’s runnable shell config does not replace it.

If fixture temp directories inherit project markers (for example, `TMPDIR` inside a checkout),
or ambient color or Nx settings interfere, run `pnpm run check:isolated-gate`. It runs the full
gate on a clean copy of committed HEAD with its own temp directory and a normalized environment.
The copy parent defaults to the caller's temp directory. If it is under a project tree, reset
`TMPDIR` or choose a clean parent with `--parent` (or `ISOLATED_GATE_PARENT`), for example:

```sh
pnpm run check:isolated-gate --parent /tmp
```

The parent and its ancestors must not contain project resolution markers. The copy is removed
when the run ends, whether it passed or failed, or was interrupted; use `--keep` to retain it for
inspection. A run that is killed outright (for example with `SIGKILL`) cannot clean up, so each
run also removes copies in the parent that an earlier gate run created there more than a week ago
and did not keep, and empty gate directories older than a week. A run suspended, stopped or stuck
for longer than a week can therefore lose its copy and fail. Non-empty copies without an owner
record, such as those from older gate versions, are reported and left for you to delete. Uncommitted changes are excluded.

The base branch moves, so rebase late. If CI reports no checks on your pull request, look
for a merge conflict first: GitHub runs no pull-request CI on a conflicting branch.

Procedures for parser upgrades and for validating `sh-ast` and `sh-analysis` candidates before a
cross-package change are in [`docs/maintaining/`](docs/maintaining/).

## Adding a rule

A built-in rule needs:

- the rule module, registered in `packages/eslint-plugin/src/rules/index.ts`;
- a docs page at `packages/eslint-plugin/docs/rules/<rule-name>.md`, copied from
  [`_template.md`](packages/eslint-plugin/docs/rules/_template.md). Its `sh` examples are
  executed by the test suite: every `Incorrect` example must report and every `Correct` one
  must not;
- a row in the [rules index](packages/eslint-plugin/docs/rules/README.md);
- a row in the catalog table in `design/RULES.md`, whose Configs column decides which presets
  enable the rule;
- tests, including the positions of reports and fixes on multibyte and CRLF input.

To write a rule for your own project rather than for this plugin, start from the
[custom-rule tutorial](packages/eslint-plugin/docs/custom-rule-tutorial.md).

## Public API and generated docs

If you change the public surface, regenerate and commit the API report
(`pnpm --filter <package> run fix:api-report`) and the generated docs (`pnpm build:docs`).
CI fails when either is out of date. The generated reference is `docs/api/`; do not edit it by hand.

## Tests

Write the test first, and derive its expected value from the diagnostics and fixes the change
is meant to produce, never from what the code currently outputs. Bug fixes include a regression
test that fails without the fix. Anything touching positions, ranges, or fixes needs multibyte
and CRLF cases.

## Changesets and releases

A change to a published package's behavior or types needs a changeset:

```sh
pnpm changeset
```

Pick `patch` for fixes and `minor` for new rules or any change to what a rule reports. The
project stays on 0.x until the maintainer declares the shape stable; `pnpm check:release-series`
rejects anything else. Releases are cut by the release workflow; do not edit the generated
"Version Packages" pull request.

## Pull requests

- Describe what changed and why, and link the issue with `Refs #N`.
- Say which tests cover the change.
- Every pull request needs an approving code review before it can be merged. Reply to each
  review comment; the reviewer resolves the thread.
- Keep generated documentation changes in their own commit when they are large.
