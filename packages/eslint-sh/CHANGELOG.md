# eslint-sh

## 0.5.0

### Minor Changes

- Require sh-ast 0.5 so the parser resolved by shell rules supplies public traversal with documented ordinary-array mutation limits and current-tree printing. Validate printed fixes through the real ESLint adapter while retaining the original lint tree, source-position snapshot and traversal cache.

### Patch Changes

- Updated dependencies []:
  - @eslint-sh/eslint-plugin@0.5.0

## 0.4.0

### Minor Changes

- [#104](https://github.com/mike-north/eslint-sh/pull/104) [`7974a51`](https://github.com/mike-north/eslint-sh/commit/7974a517c10063993517af968a3e80a923457740) Thanks [@mike-north](https://github.com/mike-north)! - Adapt the faithful sh-ast 0.4 syntax API into an ESLint-owned view with lowercase fields, UTF-16 ranges and locations, comment traversal, and selector support. Export ShellNode, ShellFile, ShellComment, ShellPosition, and ShellDialect view types; resolveWord now uses the original parsed Word associated with a lint view. Empty and comment-only files remain valid lint inputs, and syntax diagnostics and fixes retain multibyte source coordinates.

  Derive lint locations from one immutable parse-time position snapshot, avoiding repeated whole-subtree position operations while keeping live parser positions responsive to syntax edits.

- [#70](https://github.com/mike-north/eslint-sh/pull/70) [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb) Thanks [@mike-north](https://github.com/mike-north)! - Fix `eslint --fix` leaving a stray whitespace-only line when it removes a disable-directive
  comment that occupies an entire line by itself (e.g. a `# eslint-disable-next-line ...`
  comment on its own line, with nothing else before or after it). The comment's line is now
  removed entirely instead of collapsing to a line containing a single leftover space.

### Patch Changes

- [#70](https://github.com/mike-north/eslint-sh/pull/70) [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb) Thanks [@mike-north](https://github.com/mike-north)! - Documentation polish: name the `eslint@^10` peer requirement explicitly in Installation, state
  the `Sh<TypeName>Node` TypeScript-interface ↔ bare selector/`node.type`-name correspondence in
  the selector cookbook, note that `languageOptions` is optional (defaults to `dialect: 'bash'`)
  and reconcile the quickstart config with the custom-rule tutorial's config, document that an
  unknown rule id in a disable directive is a lint-time error, and document (with an upstream
  issue filed and linked) that the invalid-`language`-id error is thrown by ESLint core before
  this plugin's own code runs. Also removes every unshipped `design/*.md` citation from JSDoc
  comments that end up in the published `.d.ts` files. Repoints the two dialect-enforcement
  caveat links in the README from the now-merged `sh-ast` pull request to the durable `sh-ast`
  README section it introduced.
- Updated dependencies [[`7974a51`](https://github.com/mike-north/eslint-sh/commit/7974a517c10063993517af968a3e80a923457740), [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb), [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb)]:
  - @eslint-sh/eslint-plugin@0.4.0

## 0.3.0

### Minor Changes

- [#66](https://github.com/mike-north/eslint-sh/pull/66) [`6d2ba00`](https://github.com/mike-north/eslint-sh/commit/6d2ba00cc90b6431ec749020e45f5b46fc878a1f) Thanks [@mike-north](https://github.com/mike-north)! - Fix the custom-rule tutorial's example rule so it actually works when copied into a real
  project. The shipped example file is now named `no-rm-rf-rule.mjs` instead of `.js`, so it
  still loads correctly in a default new project (which treats `.js` files as CommonJS and would
  otherwise crash on the example's `import` statement). The example also now imports
  `resolveWord` directly from `@eslint-sh/eslint-plugin`, which now re-exports it, so following
  the tutorial no longer requires installing `sh-ast` separately.

### Patch Changes

- [#65](https://github.com/mike-north/eslint-sh/pull/65) [`25d03fd`](https://github.com/mike-north/eslint-sh/commit/25d03fd409aa18d8fbdab0962105ac94f12d961e) Thanks [@mike-north](https://github.com/mike-north)! - Fix two inaccurate examples in the README's Troubleshooting section: the dialect example now
  shows a construct that genuinely fails under `dialect: 'posix'` (a bash array literal) with its
  real error message, and the missing-`language` entry now documents both real failure modes you
  can hit (a silent fallback to JS parsing, or a hard crash) along with their exact error text and
  the one-line fix.
- Updated dependencies [[`6d2ba00`](https://github.com/mike-north/eslint-sh/commit/6d2ba00cc90b6431ec749020e45f5b46fc878a1f), [`25d03fd`](https://github.com/mike-north/eslint-sh/commit/25d03fd409aa18d8fbdab0962105ac94f12d961e)]:
  - @eslint-sh/eslint-plugin@0.3.0

## 0.2.0

### Minor Changes

- [#58](https://github.com/mike-north/eslint-sh/pull/58) [`a07289b`](https://github.com/mike-north/eslint-sh/commit/a07289bfd212d029c02e7290cbbc050c838f48f0) Thanks [@mike-north](https://github.com/mike-north)! - Upgrade the underlying `sh-ast` shell parser to version 0.3.0. Parsing and linting behavior is
  unchanged; this just picks up the parser's latest release.

### Patch Changes

- Updated dependencies [[`a07289b`](https://github.com/mike-north/eslint-sh/commit/a07289bfd212d029c02e7290cbbc050c838f48f0)]:
  - @eslint-sh/eslint-plugin@0.2.0

## 0.1.1

### Patch Changes

- [#53](https://github.com/mike-north/eslint-sh/pull/53) [`5a7b84c`](https://github.com/mike-north/eslint-sh/commit/5a7b84c756b682250912d8aa19b831771d43310a) Thanks [@mike-north](https://github.com/mike-north)! - Consolidated the install steps, config example, `languageOptions` reference table, and
  capability note into a single quickstart in the `eslint-sh` package's README, added a new
  troubleshooting section there, and trimmed the `@eslint-sh/eslint-plugin` README down to a
  one-line pointer plus its plugin-specific API reference and rule-authoring content, so the
  same setup steps aren't repeated (and don't drift) across multiple READMEs. Removed leftover
  "not yet published" placeholder language now that publishing is imminent.
- Updated dependencies [[`5a7b84c`](https://github.com/mike-north/eslint-sh/commit/5a7b84c756b682250912d8aa19b831771d43310a)]:
  - @eslint-sh/eslint-plugin@0.1.1

## 0.1.0

### Minor Changes

- [#29](https://github.com/mike-north/eslint-sh/pull/29) [`bdd55b3`](https://github.com/mike-north/eslint-sh/commit/bdd55b339540fe765ac9ee62abd55d19236fe7d3) Thanks [@mike-north](https://github.com/mike-north)! - `ShellSourceCode` now implements the suppression and inline-config surface: `getDisableDirectives()`
  recognizes all four disable-comment forms (`# eslint-disable`, `# eslint-enable`,
  `# eslint-disable-line`, `# eslint-disable-next-line`) with rule lists and `-- justification`
  capture, and `getInlineConfigNodes()`/`applyInlineConfig()` support whole-file inline rule config
  (`# eslint rule-a: "error"`). `languageOptions.directivePrefix` lets consumers configure a
  non-default directive prefix (default `"eslint"`). `linterOptions.reportUnusedDisableDirectives`
  now reports unused directives with no plugin-side special-casing, matching `@eslint/json`'s
  `JSONSourceCode` precedent.

- [#24](https://github.com/mike-north/eslint-sh/pull/24) [`53b5c37`](https://github.com/mike-north/eslint-sh/commit/53b5c373407d9a77d3e4a2295b1c262956b3e4ba) Thanks [@mike-north](https://github.com/mike-north)! - Add `@eslint-sh/eslint-plugin`: the `ShellLanguage`/`ShellSourceCode` core that lets ESLint 10
  parse and traverse shell scripts via `language: "sh/sh"`, backed by `sh-ast`. Parse
  failures surface as fatal lint messages at mvdan/sh's real reported position; `languageOptions`
  supports `dialect` (`bash`/`posix`/`mksh`/`bats`/`zsh`) and `shellVersion`. `plugin.rules` is
  empty at this milestone — rules and shared configs land in a later milestone. The `eslint-sh`
  umbrella now re-exports this plugin object as its default export (replacing the placeholder).

- [#7](https://github.com/mike-north/eslint-sh/pull/7) [`9fd7e29`](https://github.com/mike-north/eslint-sh/commit/9fd7e29e564f00577e7f80bc74533e27e127d849) Thanks [@mike-north](https://github.com/mike-north)! - Remove the dependency on the now-deleted core placeholder workspace package and replace it with a
  minimal placeholder export of `eslint-sh`'s own. `eslint-sh` is unpublished, so this is not a
  breaking release; it will eventually re-export the `@eslint-sh/eslint-plugin` plugin object per
  `design/PACKAGES.md`.

- [#28](https://github.com/mike-north/eslint-sh/pull/28) [`ef91168`](https://github.com/mike-north/eslint-sh/commit/ef91168876a4971df6fc6b96f5b28e2f5bb652fe) Thanks [@mike-north](https://github.com/mike-north)! - `ShellLanguage` now implements `matchesSelectorClass`, adding the six launch esquery selector
  classes for selector-first rule authoring against shell trees: `:command` (`CallExpr`), `:loop`
  (`ForClause`/`WhileClause`), `:conditional` (`IfClause`/`CaseClause`), `:expansion` (`ParamExp`/
  `CmdSubst`/`ArithmExp`/`ProcSubst`), `:quoted` (`SglQuoted`/`DblQuoted`), and `:function`
  (`FuncDecl`). A copy-paste selector cookbook ships alongside it at
  `packages/eslint-plugin/docs/selectors.md`.

- [#31](https://github.com/mike-north/eslint-sh/pull/31) [`8d21f54`](https://github.com/mike-north/eslint-sh/commit/8d21f54249abba17ec4e61fa1752945ed293f076) Thanks [@mike-north](https://github.com/mike-north)! - The plugin now parses shell scripts via the `sh-ast` registry dependency (a standalone,
  mvdan/sh-backed parser package) instead of an in-repo parser. `sh-ast@0.1.0` carries normalizer
  fixes not present in the previous in-repo copy — most notably, loop bodies (`for`/`while`) are
  now correctly populated and traversed, so rules that visit inside a loop body will now see those
  nodes. The public `ShellLanguage`/`ShellSourceCode` surface, node type names, and normalized AST
  shape are unchanged.

- [#40](https://github.com/mike-north/eslint-sh/pull/40) [`bdaf168`](https://github.com/mike-north/eslint-sh/commit/bdaf168f3bb0b5013348024ab16ac868a09e1e91) Thanks [@mike-north](https://github.com/mike-north)! - `languageOptions.shellVersion` is now validated to a `MAJOR[.MINOR]` numeric shape. Previously any
  string — including `''` and `'not-a-version'` — was silently accepted; invalid values now throw a
  `TypeError` naming the option, the received value, and the accepted shape, matching the existing
  `dialect` validator's style. This is a behavior change for configs that were relying on invalid
  `shellVersion` values being silently ignored, so it ships as a minor release per this project's 0.x
  semver policy (breaking changes ship as minor, never major, before 1.0).

### Patch Changes

- [#46](https://github.com/mike-north/eslint-sh/pull/46) [`1052e44`](https://github.com/mike-north/eslint-sh/commit/1052e44f17295316103548073445b433aace7b23) Thanks [@mike-north](https://github.com/mike-north)! - Documented the `languageOptions` schema (`dialect`, `shellVersion`, `directivePrefix`) in a
  reference table in both READMEs, listing the allowed values, default, and effect of each option.
  Added a plain-language note above the usage example clarifying that this release reports shell
  syntax (parse) errors only, so a "0 problems" result means the script parsed, not that it is
  free of problems. Shipped the selector cookbook with `@eslint-sh/eslint-plugin`, changed README
  references to package-relative links that resolve for registry users, and removed internal design
  and milestone terminology from the published README prose.

- [#48](https://github.com/mike-north/eslint-sh/pull/48) [`5cefa3d`](https://github.com/mike-north/eslint-sh/commit/5cefa3d78a9cde8f7138a1354e48586d161b9fec) Thanks [@mike-north](https://github.com/mike-north)! - Updated the npm description and README taglines to describe what ships today: shell script
  parsing and syntax-error reporting for ESLint, with custom-rule authoring over a typed shell
  AST. Previously the tagline read "Lint your shell scripts with ESLint", which could be misread
  as promising built-in lint rules that are not implemented yet. Added a short Roadmap note to
  each README indicating that built-in lint rules and shared configs are planned.

- [#45](https://github.com/mike-north/eslint-sh/pull/45) [`4879c20`](https://github.com/mike-north/eslint-sh/commit/4879c207d29af54131d4942ae824cdab1d9248bb) Thanks [@mike-north](https://github.com/mike-north)! - Add a step-by-step tutorial for writing your own lint rules, showing how to turn a selector from
  the cookbook into a complete, working rule and wire it into your ESLint config. The tutorial and
  its runnable example files now ship with the package itself, and are linked from the selector
  cookbook and the package README.

- [#43](https://github.com/mike-north/eslint-sh/pull/43) [`3b93b4b`](https://github.com/mike-north/eslint-sh/commit/3b93b4b72a6077ac22fa07e84d649ce214a7bde4) Thanks [@mike-north](https://github.com/mike-north)! - Fixed the `eslint-sh` and `@eslint-sh/eslint-plugin` READMEs' Status sections, which falsely
  claimed disable directives / inline config were out of scope for this milestone — that surface
  (`getDisableDirectives()`, `getInlineConfigNodes()`, `applyInlineConfig()`, all four
  `# eslint-disable*` forms, `noInlineConfig` interplay) is implemented and works through ESLint's
  native machinery. Also documented the previously-undocumented
  `languageOptions.directivePrefix` option and aligned the `validateLanguageOptions` doc comment
  with `validateShellLanguageOptions`'s option list.

- [#41](https://github.com/mike-north/eslint-sh/pull/41) [`0ac38ae`](https://github.com/mike-north/eslint-sh/commit/0ac38ae594bd4c552dbd684b712a7a3fd6e91785) Thanks [@mike-north](https://github.com/mike-north)! - Renamed the quick-start config example in the `eslint-sh` and `@eslint-sh/eslint-plugin`
  READMEs from `eslint.config.js` to `eslint.config.mjs`. The documented `import`-based example
  crashed with `SyntaxError: Cannot use import statement outside a module` in the common case of a
  fresh CommonJS project (`npm init -y`); `.mjs` is always parsed as ESM regardless of the
  project's `"type"` field, so the copy-paste example now works without also requiring
  `"type": "module"`.

- [#42](https://github.com/mike-north/eslint-sh/pull/42) [`8184ebb`](https://github.com/mike-north/eslint-sh/commit/8184ebb58e0c4f04a4ecd401e51d17107d09e69d) Thanks [@mike-north](https://github.com/mike-north)! - Fatal parse-error lint messages no longer embed a duplicated `path:line:col:` prefix in the
  message text. mvdan/sh's formatted error string already carries that prefix, but ESLint separately
  renders the same position from the lint message's `line`/`column` fields — the prefix was
  appearing twice and, for absolute file paths, exposing the sandbox-absolute path a second time
  inside the message body. The reported `line`/`column` are unchanged; only the message text is
  cleaned up.
- Updated dependencies [[`1052e44`](https://github.com/mike-north/eslint-sh/commit/1052e44f17295316103548073445b433aace7b23), [`5cefa3d`](https://github.com/mike-north/eslint-sh/commit/5cefa3d78a9cde8f7138a1354e48586d161b9fec), [`4879c20`](https://github.com/mike-north/eslint-sh/commit/4879c207d29af54131d4942ae824cdab1d9248bb), [`bdd55b3`](https://github.com/mike-north/eslint-sh/commit/bdd55b339540fe765ac9ee62abd55d19236fe7d3), [`53b5c37`](https://github.com/mike-north/eslint-sh/commit/53b5c373407d9a77d3e4a2295b1c262956b3e4ba), [`3b93b4b`](https://github.com/mike-north/eslint-sh/commit/3b93b4b72a6077ac22fa07e84d649ce214a7bde4), [`0ac38ae`](https://github.com/mike-north/eslint-sh/commit/0ac38ae594bd4c552dbd684b712a7a3fd6e91785), [`ef91168`](https://github.com/mike-north/eslint-sh/commit/ef91168876a4971df6fc6b96f5b28e2f5bb652fe), [`8184ebb`](https://github.com/mike-north/eslint-sh/commit/8184ebb58e0c4f04a4ecd401e51d17107d09e69d), [`8d21f54`](https://github.com/mike-north/eslint-sh/commit/8d21f54249abba17ec4e61fa1752945ed293f076), [`bdaf168`](https://github.com/mike-north/eslint-sh/commit/bdaf168f3bb0b5013348024ab16ac868a09e1e91)]:
  - @eslint-sh/eslint-plugin@0.1.0
