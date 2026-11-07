# eslint-sh

**Shell scripts as a first-class ESLint language.**

eslint-sh makes `.sh` files lintable by ESLint the same way `@eslint/json` and `@eslint/markdown` made JSON and Markdown lintable: a language plugin built on a real parser — [mvdan/sh](https://github.com/mvdan/sh), the parser behind `shfmt` — compiled to WebAssembly, plus a rule set focused on the conventions and contracts of shell scripts, especially scripts that are **written by automation and reviewed by humans**.

```js
// eslint.config.mjs
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin';

export default defineConfig([
  {
    files: ['**/*.sh'],
    plugins: { sh },
    language: 'sh/sh',
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
    extends: [sh.configs.recommended],
  },
]);
```

You get the whole ESLint experience on shell scripts: real AST-based rules you can write with esquery selectors (`CallExpr[args.0.parts.0.value='jq']`), autofix with `--fix`, per-line suppression with `# eslint-disable-next-line sh/some-rule -- reason` (including ESLint's native unused-directive reporting), editor integration, shared configs, and flat-config composition with the rest of your repo's lint setup.

## Why this exists

Teams increasingly have a `scripts/` directory with house rules no tool enforces: every script starts with `set -euo pipefail`; network calls go through the retry wrapper; nothing reads `$DEPLOY_TOKEN` outside the credential helper; scripts must run on macOS's stock bash 3.2. And increasingly those scripts are written by AI agents and merged after human review — which raises a bar general-purpose linters weren't built for: _can a reviewer mechanically trust what this script is able to do?_ A script that invokes `"$cmd" "$@"` has a call graph no static tool can enumerate; eslint-sh's `sh/no-dynamic-invocation` flags exactly that, and its command-usage rules let you require that everything a script calls is declared up front — with the declaration syntax pluggable, because that's your convention, not ours.

## eslint-sh and shellcheck

Run both. They own different layers, and neither replaces the other.

**shellcheck owns correctness.** It is a decade of hard-won heuristics about the gotchas of shell: quoting bugs, word-splitting surprises, expansion mistakes, redirection footguns. eslint-sh does not re-implement that catalog, and parity with it is an explicit **non-goal**: porting ~100 deeply context-entangled checks would be a multi-year effort that produced a worse shellcheck, forced teams to reconcile two diverging interpretations of the same diagnostics, and still wouldn't serve the problem eslint-sh exists for. Where a rule deliberately brushes shellcheck territory (`sh/quote-expansions`, `sh/no-eval`), its docs say so and say why (see `design/RULES.md`).

**eslint-sh owns policy.** The things that are not bugs but _constraints your project imposes_: every script starts with `set -euo pipefail`; network calls go through your wrapper; secrets never appear in argv; the call graph must be statically enumerable. shellcheck cannot express any of this because it is deliberately not extensible — no plugin system, no custom rules, no concept of your project's conventions. eslint-sh is exactly that missing layer: an extensible constraint system on a real AST, with the ESLint ecosystem (shared configs, published rule packs, esquery selectors, editor integration, suppression flow) as the delivery mechanism. Write a rule pack for your org's infrastructure once, share it everywhere.

**Portability is policy too.** shellcheck flags non-POSIX constructs when a script declares `#!/bin/sh`, but it has no way to say "this bash script must also run on the bash 3.2 that ships with macOS." eslint-sh's `bash-3.2` and `posix-portable` configs turn deployment targets into an enforceable config choice, with each finding naming the portable alternative.

**Different execution models.** shellcheck is a standalone Haskell binary with no embeddable API — a separate CI or pre-commit step. eslint-sh runs synchronously inside ESLint's engine, in the same lint+fix loop, config composition, and editor experience as the rest of your repo.

In short: shellcheck is hygiene, eslint-sh is governance — and the governance layer is what makes the agent-authored workflow above reviewable at all.

## What else it is not

It is not primarily a formatter; canonical shfmt-style formatting and AST-aware codemod primitives live in the independent [sh-codemod](https://github.com/mike-north/sh-codemod) project. Command/dependency harvesting belongs to sh-analysis.

## Packages

`@eslint-sh/eslint-plugin` — the ESLint plugin: the `sh` language plus rules and shared configs (`recommended`, `agent-authored`, `bash-3.2`, `posix-portable`). `eslint-sh` — the unscoped umbrella, a thin re-export of the plugin for the short import. `sh-ast` — the parser as a standalone library (synchronous parse, normalized AST, no ESLint dependency), published from its own repository and consumed as a registry dependency. [sh-codemod](https://github.com/mike-north/sh-codemod) independently owns formatting and codemods; sh-analysis owns command harvesting. Neither is an in-repo package.

## Versioning commitment

Some consumers pin linter and ruleset versions as part of cryptographic attestations over reviewed scripts. We practice strict semver accordingly: any change to any rule's findings on unchanged input is at least a minor release, and every release notes the exact mvdan/sh version the parser tracks.

## Status

M3 shipped: eight built-in rules, the `recommended` and `agent-authored` presets, declaration conventions, and the wrapper-rule factory. The launch stays on the 0.x line with a minor release; no 1.0.0 release is authorized. See the [canonical quickstart](../packages/eslint-sh/README.md) and [shipped rules index](../packages/eslint-plugin/docs/rules/README.md).

The language core includes autofix, disable directives, and custom-rule authoring over the standalone `sh-ast` parser. The `bash-3.2` and `posix-portable` packs ship. Formatting and editing have moved to sh-codemod; that repository merge does not claim npm availability. See `design/ARCHITECTURE.md` (bridge contract), `design/PACKAGES.md` (APIs), `design/RULES.md` (full rule catalog), and `design/MILESTONES.md` (plan).
