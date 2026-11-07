# eslint-sh Milestone Plan

Status: M3 and M4 shipped, on the 0.x line (the `1.1.0` target in M4 is historical). M5 formatting and editing are maintained independently in [sh-codemod](https://github.com/mike-north/sh-codemod); this does not claim npm publication. Command harvesting belongs to sh-analysis; #181 records the earlier request. M6 is under way: the corpus soak and its compare mode, and the parser upgrade playbook (`PARSER-UPGRADE-PLAYBOOK.md`), have landed. The rest of M6 remains planned. The launch release is a 0.x minor, not 1.0.0. Historical 1.x targets below do not authorize a major release. Ordering principle: the bridge contract hardens first because everything downstream (rules, formatting/editing consumers, third-party packs, attestation consumers) depends on it; rules land in value order (contract rules before hygiene before compat); performance and packaging polish come after correctness is locked by tests. The riskiest work — sync WASM parse, typedjson contract, multibyte ranges, disable directives, ESLint integration — is **already de-risked by the spike in `spike/`**, which is why M1 is scoped as productization rather than research.

## M0 — Repo bootstrap (small)

Monorepo scaffolding (pnpm workspaces, changesets, TypeScript, CI matrix on Node LTS versions × ESLint 10), the Go toolchain pinned in CI for shim builds, license (mvdan/sh is BSD-3 — compatible, attribution documented), and the spike imported as the seed of `sh-ast`. Exit: `pnpm test` runs a copy of the spike's lint test green in CI.

## M1 — Bridge 1.0: the contract, hardened

The generator (`tools/gen-visitor-keys`): Go program reading the `syntax` package's types, emitting `visitor-keys.js`, `child-type-schema.js`, and TypeScript node typings; kitchen-sink golden fixture exercising every node type (the spike's hand-written table was already bitten by `DeclClause.Variant` — this is the direct fix). Normalizer productized: extra named positions (`OpPos`, `ValuePos`, …) surfaced per ARCHITECTURE.md open question 4; property-based tests for byte↔UTF-16 (random multibyte strings: slice fidelity, boundary throw behavior, nesting invariant). Error taxonomy (`ShParseError` with position). Real-world corpus test (a few hundred scripts from popular repos parse + normalize clean). Exit criteria: contract doc frozen at bridge 1.0.0; mvdan/sh pin documented in changelog.

## M2 — Language plugin 1.0

`ShellLanguage`/`ShellSourceCode` productized from the spike: full traverse, `getParent`/`getAncestors`/`getText`/`lines`, disable directives (all four directive forms + configurable prefix + justification capture), `getInlineConfigNodes`/`applyInlineConfig`, `matchesSelectorClass` with the six launch classes, `validateLanguageOptions` + `normalizeLanguageOptions` (with `toJSON` for cacheability). Performance work lands here because it changes the bridge ABI: linear-memory return path, compact position encoding, TinyGo evaluation (target: ≤30 ms warm/700 lines, wasm ≤1.5 MB; measured baseline 280 ms/4 MB). Selector cookbook doc. Exit: `eslint --fix` on a real repo of shell scripts via published `@eslint-sh/eslint-plugin@1.0.0-beta` with zero rules — the language alone is releasable and useful to third-party rule authors, and shipping it early invites exactly those authors.

## M3 — Rule wave 1: contract rules (the differentiators) — shipped

`no-dynamic-invocation`, `no-eval`, `require-strict-mode`, `require-shebang`, `no-secret-flags`, plus the `DeclarationConvention` interface with the `comment-pragma` reference implementation and `no-undeclared-commands`/`no-unused-declarations` on top. The wrapper-rule factory and `require-network-wrapper`. `recommended` and `agent-authored` configs assembled. Every rule: RuleTester fixtures, docs page, `meta.languages`. Exit: a minor release of `@eslint-sh/eslint-plugin` and `eslint-sh` on the 0.x line — this is the launch release; README written for a reader who has never heard of any specific consumer. The canonical quickstart extends `sh.configs.recommended` and is CI-executed; the shipped rules index covers all eight rules. The Version Packages PR remains for a human to merge. The launch release does not ship without both mitigations for a missing `language: 'sh/sh'` (ARCHITECTURE.md, "Missing `language: 'sh/sh'`"): an **enforcement mechanism** that fails the repository's gate when any registered rule lacks `meta.languages: ["sh/sh"]`, and **user-facing troubleshooting documentation** for both failure modes, the misleading JavaScript `Parsing error` and the `Unexpected key "dialect"` crash, each naming the missing key and the fix.

## M4 — Rule wave 2: hygiene + compat packs — shipped

`quote-expansions`, `require-tty-guard`, `no-unchecked-cd`, `prefer-local`, `max-script-complexity`; the data-driven compat gate table and the bash-3.2 + posix-portable packs with `compat/shebang-matches-dialect`. shellcheck-complementarity doc (run both; who owns what). Exit: 1.1.0.

## M5 — Formatting, editing and harvesting ownership

`format` and `createEditor` are preserved in the independently maintained
[sh-codemod](https://github.com/mike-north/sh-codemod) project, consuming sh-ast's
public parser and printer. Command/dependency harvesting belongs to sh-analysis.
The former in-repo ast-services package and its historical 1.0 target are retired;
no publication or major release follows from this ownership change.

## M6 — Ecosystem hardening (ongoing; the soak and the parser upgrade playbook have shipped)

The real-world corpus soak with a compare mode (`scripts/corpus-soak`) and the mvdan/sh version-bump playbook (`PARSER-UPGRADE-PLAYBOOK.md`: regenerate tables, corpus diff, changelog note) have shipped. Still planned: zsh dialect promoted from experimental if upstream stabilizes; browser/worker story revisited on demand; upstream typedjson-mode proposal to sh-syntax; solicit a second external rule pack to pressure-test the extension points (the boundary test: eslint-sh never changes when a downstream convention does).

## Standing quality gates (every milestone)

Any change to any rule's findings on unchanged input is at least a minor release. Multibyte fixtures run against every fixer: a test enumerates every rule in the registry that declares `fixable` or `hasSuggestions` and fails if it has no fixture with non-ASCII text on both sides of the fix site and a hand-written expected output. Autofixes are also checked against real shells, for stability under a second `--fix`, and for overlapping fixes by the corpus soak's `--fix-checks` mode. The kitchen-sink golden test blocks mvdan/sh bumps until tables regenerate. No consumer-specific concept ever appears in this repo — reviewers check for it explicitly.
