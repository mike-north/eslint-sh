# eslint-sh Roadmap

What eslint-sh does today, what is planned, and the gates every change passes. The project is on the 0.x line: breaking changes ship as minor releases, and no 1.0 is scheduled. Ordering principle: the parser contract hardens first because everything downstream (rules, formatting and editing consumers, third-party packs, attestation consumers) depends on it; rules land in value order (contract rules, then hygiene, then compat); performance and packaging polish come after correctness is locked by tests.

## Shipped

### Parser and language plugin

- A real shell parser, [mvdan/sh](https://github.com/mvdan/sh) compiled to WebAssembly, consumed as the standalone [`sh-ast`](https://github.com/mike-north/sh-ast) package. Its Go shim and generated syntax tables live there. A kitchen-sink golden test parses every node type, and a pinned real-world corpus parses without errors.
- `ShellLanguage` and `ShellSourceCode`: full traversal, `getParent`, `getAncestors`, `getText`, `lines`, disable directives (all four forms, a configurable prefix, justification capture), `getInlineConfigNodes` and `applyInlineConfig`, `matchesSelectorClass` with the six selector classes, and `validateLanguageOptions` and `normalizeLanguageOptions` (with `toJSON` for cacheability). The selector cookbook is in the plugin's docs.
- Byte-to-UTF-16 range conversion with permanent multibyte fixtures, a typed parse-error taxonomy with positions, and a warm parse of a 700-line script in about 30 ms (see ARCHITECTURE.md, "Performance").

### Contract rules

`no-dynamic-invocation`, `no-eval`, `require-strict-mode`, `require-shebang`, `no-secret-flags`, the `DeclarationConvention` interface with the `comment-pragma` reference implementation, `no-undeclared-commands` and `no-unused-declarations` on top of it, and the wrapper-rule factory with `require-network-wrapper`. The `recommended` and `agent-authored` configs assemble them. Every rule has `RuleTester` fixtures, a docs page and `meta.languages`.

A config entry that omits `language: 'sh/sh'` is the most confusing failure path (ARCHITECTURE.md, "Missing `language: 'sh/sh'`"). Two mitigations ship with the rules: a registry-wide check that fails the repository's gate when a registered rule lacks `meta.languages: ["sh/sh"]`, and troubleshooting documentation for both failure modes, the misleading JavaScript `Parsing error` and the `Unexpected key "dialect"` crash, each naming the missing key and the fix.

### Hygiene and compat rules

`quote-expansions`, `require-tty-guard`, `no-unchecked-cd`, `no-masked-exit-status`, `prefer-local` and `max-script-complexity`. The data-driven compat gate table backs the `bash-3.2` and `posix-portable` packs, including `compat/shebang-matches-dialect`. The shellcheck-complementarity doc says who owns what when both tools run.

### Ecosystem tooling

- A real-world corpus soak with a compare mode (`scripts/corpus-soak`), including a `--fix-checks` mode.
- A parser upgrade playbook (`PARSER-UPGRADE-PLAYBOOK.md`): regenerate tables, diff the corpus, write the changelog note.
- Local-candidate validation of `sh-ast` and `sh-analysis` tarballs (`CANDIDATE-VALIDATION.md`).

## Owned elsewhere

Formatting and source-preserving editing (`format` and `createEditor`) live in the independent [sh-codemod](https://github.com/mike-north/sh-codemod) project, which builds on sh-ast's public parser and printer. Command and dependency harvesting belongs to [sh-analysis](https://github.com/mike-north/sh-analysis). Neither is a package in this repository.

## Planned

- Promote the zsh dialect from experimental if upstream stabilizes it.
- Revisit a browser or worker story on demand. Synchronous WASM instantiation is Node-only today.
- A second external rule pack, to pressure-test the extension points. The boundary test is that eslint-sh never changes when a downstream convention does.

## Standing quality gates

Any change to any rule's findings on unchanged input is at least a minor release. Multibyte fixtures run against every fixer: a test enumerates every rule in the registry that declares `fixable` or `hasSuggestions` and fails if it has no fixture with non-ASCII text on both sides of the fix site and a hand-written expected output. Autofixes are also checked against real shells, for stability under a second `--fix`, and for overlapping fixes by the corpus soak's `--fix-checks` mode. The kitchen-sink golden test blocks mvdan/sh bumps until tables regenerate. No consumer-specific concept appears in this repository.
