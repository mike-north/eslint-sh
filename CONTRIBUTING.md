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

You need Node 22.14 or later on the 22 line, or Node 24 or later (`.nvmrc` pins 22.14.0), and
pnpm 12.16.1 (`corepack enable` picks the version pinned in `packageManager`). There is no Go
or WebAssembly toolchain here; the parser is the `sh-ast` npm package.

```sh
pnpm install
pnpm build
pnpm check   # format, lint, types, API reports, release checks, docs drift
pnpm test    # unit, integration, and documentation tests
```

Run all four before pushing. `pnpm run fix:format` repairs formatting, and `pnpm run clean`
removes build outputs and the Nx cache; use `pnpm --filter <package> run clean` for one
package. Do not run the formatter over `design/`: those documents are curated prose, and
`.prettierignore` excludes them on purpose.

The base branch moves, so rebase late. If CI reports no checks on your pull request, look
for a merge conflict first: GitHub runs no pull-request CI on a conflicting branch.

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
CI fails when either is out of date. After editing only a doc comment, regenerate with
`NX_SKIP_NX_CACHE=true`: the Nx cache can report no change when the real output changed, so
check the output files themselves.

## Tests

Write the test first, and derive its expected value from the diagnostics and fixes the change
is meant to produce, never from what the code currently outputs. Bug fixes include a regression
test that fails without the fix. Anything touching positions, ranges, or fixes needs multibyte
and CRLF cases. Tests that are known to be slow, such as large fixtures, set an explicit
timeout so they do not flake on small CI runners.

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
