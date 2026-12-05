# @eslint-sh/eslint-plugin

Shell script linting for ESLint: enforce project conventions and contracts with built-in rules,
shared presets, and custom rules over a typed shell AST. This is the underlying plugin behind
the `eslint-sh` umbrella package. It provides the
`ShellLanguage` / `ShellSourceCode` core that lets ESLint parse and traverse `.sh`/`.bash` files,
backed by `sh-ast`.

For installation, the config example, the `languageOptions` reference table, the shellcheck
positioning, and troubleshooting, see the [`eslint-sh` package's README](https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-sh/README.md) —
that's the canonical quickstart for this project, and applies whether you install `eslint-sh` or
this package directly.

## Status

`ShellLanguage`/`ShellSourceCode` core, plus the six launch esquery selector classes — see the
[selector cookbook](./docs/selectors.md) (shipped with this package) for ready-made selector
recipes. Four shared configs ship, each supplying `plugins: { sh }` and `language: 'sh/sh'`:
`configs.recommended` enables the convention-free rules (`sh/require-strict-mode`,
`sh/require-shebang`, `sh/no-eval`, `sh/no-unchecked-cd`, `sh/shebang-matches-dialect` at `error`; `sh/no-secret-flags`, `sh/quote-expansions` at `warn`), and
`configs['agent-authored']` adds the contract rules (`sh/no-dynamic-invocation`,
`sh/no-secret-env-reads`, `sh/no-undeclared-commands`, `sh/no-unused-declarations`,
`sh/require-network-wrapper`, `sh/require-tty-guard`, `sh/prefer-local`, `sh/no-masked-exit-status`) and
`sh/max-script-complexity`, with every rule at `error`. Its convention and wrapper rules report nothing until you bind a declaration
convention or a wrapper. The [rules index](./docs/rules/README.md) lists all forty built-in rules,
their presets, and
autofix availability. The version-gated rules `sh/compat/no-append-all-redirect`, `sh/compat/no-associative-arrays`, `sh/compat/no-brace-sequence-padding-step`, `sh/compat/no-case-attributes`, `sh/compat/no-case-fallthrough`, `sh/compat/no-case-modification`, `sh/compat/no-coproc`, `sh/compat/no-declare-g`, `sh/compat/no-epoch-variables`, `sh/compat/no-fd-variable`, `sh/compat/no-globstar`, `sh/compat/no-lastpipe-semantics`, `sh/compat/no-mapfile`, `sh/compat/no-nameref`, `sh/compat/no-negative-array-index`, `sh/compat/no-nounset-empty-array`, `sh/compat/no-parameter-transformation`, `sh/compat/no-pipe-all`, `sh/compat/no-printf-time-format`, `sh/compat/no-test-v`, `sh/compat/no-unicode-escape` and `sh/compat/no-wait-n`, report features the minimum Bash version your scripts must support lacks; `configs['bash-3.2']` (`minBashVersion: '3.2'`) and `configs['posix-portable']` (`dialect: 'posix'`, with
`sh/require-strict-mode` as `set -eu`) enable them for those targets, except that
`sh/compat/no-nounset-empty-array` is an explicit opt-in for `bash-3.2`. Enable it for scripts
that use `set -u` on Bash below 4.4 and have arrays that can really be empty. `configs['posix-portable']` also reports `[[`, `let` and `source`, which fail on dash (`sh/compat/no-double-bracket`, `sh/compat/no-let`, `sh/compat/no-source`), but not `local`, `echo -e` or the other constructs it leaves to shellcheck, so a clean run does not prove a script runs under every POSIX `sh`; see [version compatibility](./docs/compat.md). Run shellcheck alongside eslint-sh: shellcheck catches shell correctness
problems; eslint-sh enforces project policy. [Running eslint-sh beside shellcheck](./docs/shellcheck.md)
covers who owns what and the rules that overlap it deliberately (see also the
[design rationale](https://github.com/mike-north/eslint-sh/blob/main/design/README.md#eslint-sh-and-shellcheck)).

Disable directives / inline config are implemented and live: all four
`# eslint-disable*` comment forms, unused-directive detection, and `linterOptions.noInlineConfig`
interplay work through ESLint's native machinery. The rule id below is illustrative; the
directives suppress built-in rules and your own custom rules alike: for a rule you've configured as `sh/your-rule`,
`# eslint-disable-next-line sh/your-rule -- justification` suppresses it on the following line.
A script can therefore switch any rule off for itself. When the scripts you lint come from someone
who doesn't own the policy, see [linting code you don't control](./docs/untrusted-code.md): a
config that ignores those comments, and how to run ESLint from outside the checkout under review,
so that it can't supply the config, ESLint, the plugin, or anything else ESLint looks for in the
directory it runs in.

## CommonJS config

In a package without `"type": "module"` (the ESLint default), `eslint.config.js` is CommonJS, as
is `eslint.config.cjs` in any package. `require('@eslint-sh/eslint-plugin')` returns the plugin object
directly. Named helpers such as `commentPragma` are properties of that same object;
`require('@eslint-sh/eslint-plugin').default` also returns it. These helper/default properties are
non-enumerable, so they do not change ESLint's plugin or config serialization.
Both packages remain ESM-only and use Node's synchronous `require(ESM)` support
(Node 22.14+ on the 22.x line, or Node 24+). ESM default and named imports are unchanged.

For TypeScript CommonJS consumers, use `import sh = require('@eslint-sh/eslint-plugin')` with
`module: "node20"` and `moduleResolution: "node16"`, or `module: "nodenext"` and
`moduleResolution: "nodenext"`. `module: "node16"` models Node without `require(ESM)`
and rejects this ESM-only package; `skipLibCheck` is not a remedy.

```js
// eslint.config.js (CommonJS package) or eslint.config.cjs
const { defineConfig } = require('eslint/config');
const sh = require('@eslint-sh/eslint-plugin');
// Named exports need no `.default`.
const { commentPragma } = require('@eslint-sh/eslint-plugin');

module.exports = defineConfig([
  {
    files: ['**/*.sh'],
    extends: [sh.configs.recommended],
    settings: { sh: { declarationConvention: commentPragma } },
    rules: { 'sh/no-undeclared-commands': 'error' },
  },
]);
```

## Public API

- `module.exports` — Node's quoted interop export makes plain `require()` return the plugin
  with its hidden default and named helpers. ESM consumers use the ordinary exports below.

- `plugin` (default export) — `{ meta: { name, version, namespace: "sh" }, languages: { sh:
ShellLanguage }, rules, configs: { recommended, 'agent-authored', 'bash-3.2', 'posix-portable' } }`. `meta.version` always
  matches this package's `package.json`. Each config is a single config object with no `files`
  key (`bash-3.2` and `posix-portable` also set `languageOptions`); extend it under your own `files`:
  `defineConfig({ files: ['**/*.sh'], extends: [sh.configs.recommended] })`.
- `ShellLanguage` — type-only annotation for `plugin.languages.sh`, the registered runtime
  language. Select it through `language: 'sh/sh'`; construction is internal. The `@eslint/core`
  `Language` implementation has `fileType: "text"`,
  `lineStart`/`columnStart: 1`, `nodeTypeKey: "type"`, the consumer's schema-derived `visitorKeys`,
  `validateLanguageOptions`/`normalizeLanguageOptions` for the
  `{dialect, minBashVersion, directivePrefix}` schema, `parse`/`createSourceCode`, and
  `matchesSelectorClass` for the six launch esquery selector classes (`:command`, `:loop`,
  `:conditional`, `:expansion`, `:quoted`, `:function` — see the
  [selector cookbook](./docs/selectors.md)).
- `ShellSourceCode` — type-only annotation for the instance ESLint supplies as
  `context.sourceCode`; construction belongs to the language pipeline. It extends `@eslint/plugin-kit`'s `TextSourceCodeBase`; implements `traverse()`
  (driven by the consumer's `visitorKeys`, yielding two-phase `VisitNodeStep`s), `getParent()`, and
  the disable-directive surface (`getDisableDirectives()`, `getInlineConfigNodes()`,
  `applyInlineConfig()`). Rule authors get helpers that delegate to `sh-analysis`, so every rule
  gets the same answer: `resolveWord(word, options?)` (the full `WordResolution`) and
  `resolveWordText(word, options?)` (exactly its static text, or `null`). Both use grammar-position
  defaults: command-argument context for `CallExpr.args`, conservative tilde handling elsewhere;
  explicit options override those context defaults. Word and command analysis use the parsed dialect. Helpers also include `getCommandName(callExpr)` (the static command word,
  without following wrappers), and `resolveInvokedCommand(callExpr, { transparentWrappers? })` (the
  full `Argv0Resolution` once wrappers such as `env`, `sudo`, and `exec` are followed, including the
  wrapper `chain` and the `effective` command or the reason it is unknowable). The `dialect` and
  `minBashVersion` accessors return the file's normalized language options.
- `ShellLanguageOptions` / `NormalizedShellLanguageOptions` / `ShellLanguageOptionsJSON` — the
  `languageOptions` types (`dialect`, `minBashVersion`, `directivePrefix`). `directivePrefix` is the
  prefix directive/inline-config comments must start with — e.g. the default `"eslint"` recognizes
  `# eslint-disable-next-line ...`; consumers who already overload `# eslint-*` comments for
  something else can configure a different prefix (e.g. `directivePrefix: 'shellcheck-sh'`).
- `ShellNode` / `ShellFile` / `ShellComment` / `ShellPosition` — the plugin's lint view: lowercase
  fields, UTF-16 ranges, and one-based UTF-16 locations, independent of the raw parser syntax.
  Locations come from one parse-time position snapshot and remain bound to that original source;
  projecting the view does not run live bounds operations on every syntax subtree. `ShellNode` is
  the union of every node type, so narrowing on `node.type` gives that node's fields, typed, with
  no cast. See [Reading nodes](./docs/reading-nodes.md).
- `ShellNodeOf` / `ShellNodeType` / `ShellNodeMap` / `ShellNodeField` — the types behind the union.
  `ShellNodeOf<'Stmt'>` is one node type by name, `ShellNodeType` is every name, and
  `ShellNodeMap` maps one to the other. They are computed from `sh-ast`'s generated typings, so
  they follow the pinned mvdan/sh version. `ShellNodeField<T>` is the type of one node field
  (`ShellNodeField<ShellNodeOf<'Stmt'>['cmd']>`), for a helper that takes or returns field values.
- `ShellCommandInventory` / `ShellCommandUncertainty` — represented commands and explicit
  opaque execution boundaries from `getCommandInventory()`. Each uncertainty carries its reason,
  original view node, and structural context. The inventory is frozen and cached per file.
- `ShellCommandSite` / `CommandContext` / `ResolveArgv0Options` — one command in a file as `getCommandInventory().commands` reports it:
  its `CallExpr` node (`node`), the `context` path of enclosing constructs from the file root
  (each frame a `CommandContext`, discriminated by `kind`: `and`, `or`, `pipeline`, `subshell`,
  `cmdSubst`, …), its `argv0` and `argv` as `WordResolution`s, and `resolveInvokedCommand()`,
  which follows wrappers. `ResolveArgv0Options` is that method's option bag (and
  `ShellSourceCode.resolveInvokedCommand`'s): `transparentWrappers` replaces the wrapper table
  followed.
- `WordFacts` — facts for each word in a site's `argvFacts` array, in the same order as `argv`.
  Each entry includes the resolution, field-count bounds, expansion features, known prefix and
  suffix, known basename, and whether the word is quoted or escaped.
- `WordResolution` — what `ShellSourceCode.resolveWord` and a site's `argv` words report: `{ static: true, text }`
  when the word's value is known without running the script, or `{ static: false, reason }` when
  it is not (`reason` is `'expansion'`, `'tilde'`, `'glob'`, `'brace'`, `'locale'` or
  `'unsupported'`; a new reason can appear in a minor release, so keep a `default` branch). Check
  `static` before reading `text`.
- `ShellDialect` — the `dialect` language option's values: `'bash'`, `'posix'`, `'mksh'`,
  `'bats'` and `'zsh'`.
- `Argv0Resolution` — the type `ShellSourceCode.resolveInvokedCommand` returns, re-exported from
  `sh-analysis`.
- `DeclarationConvention` / `DeclaredCommand` / `commentPragma` — the extension point for how a
  project declares the external commands its scripts use, bound with
  `settings: { sh: { declarationConvention } }`. `commentPragma` is the reference convention,
  reading `# uses: jq curl` header comments. See [declaration
  conventions](./docs/declaration-conventions.md).
- `ScriptDeclaredCommand` / `FileDeclaredCommand` / `DescribedDeclaredCommand` / `LintedFile` — the
  three kinds of `DeclaredCommand`, by where a declaration lives (in the script, in another file
  such as a sidecar, or in a source described in words, such as a config list or a registry
  snapshot), and the
  linted file a convention is told about so it can find a per-script sidecar. See [declarations
  outside the script](./docs/declaration-conventions.md#declarations-outside-the-script).
- `getDeclaredCommands` — reads validated declarations for the linted file using
  `settings.sh.declarationConvention` only. Returns `null` when no convention is bound and `[]`
  when a bound convention declares nothing. See [reading
  the convention in your own
  rule](./docs/declaration-conventions.md#reading-the-convention-in-your-own-rule).
- `createDisableJustificationProcessor` — configures the opt-in processor that requires reasons on ESLint
  disable directives. See [disable justification](./docs/disable-justification.md).
- `defineShellRule` / `ShellRule` / `ShellRuleSpec` / `ShellRuleMeta` / `ShellRuleContext` /
  `ShellRuleVisitor` / `ShellListener` / `ShellTypedListeners` — the rule-authoring helper and its types. `defineShellRule({ meta, create })`
  returns an ordinary ESLint rule with `meta.languages: ['sh/sh']` set, so ESLint refuses to run it
  on another language; `context.sourceCode` is typed `ShellSourceCode`, a listener keyed by a node
  type (`CallExpr`, `Word:exit`) receives that node type, and any other selector's listener receives
  `ShellNode`. Writing `meta.languages` yourself is a type error. The built-in rules are made with
  it too. `ShellListener<Node>` is the type of one listener, so a helper that builds listeners for
  several rules can name its return type; `ShellTypedListeners` is the node-type-keyed half of
  `ShellRuleVisitor`. See [Writing your own rules](#writing-your-own-rules).
- `resolveDeclarationConvention` — resolves the convention in
  `settings.sh.declarationConvention`, or `null` when absent. It accepts `{ settings }` and checks
  the convention's hooks for rules that need `removeDeclaration` or another hook. Read
  declarations through `getDeclaredCommands` so their output is validated too. See [declaration
  conventions](./docs/declaration-conventions.md#reading-the-convention-in-your-own-rule).
- `resolveTransparentWrappers` / `TransparentWrappersBindingContext` — resolves project wrapper
  facts from `settings: { sh: { transparentWrappers: ['with-retry'] } }` and the shared network
  wrapper, composed with a rule's built-in scope. Every wrapper-following built-in uses it;
  rule packs can use the same validation, precedence and path matching. See
  [shared transparent wrappers](./docs/transparent-wrappers.md).
- `createWrapperRule` / `WrapperRuleConfig` / `WrapperRuleSubcommands` / `WrapperSpec` — the
  factory for "command X must be run through wrapper Y" rules a rule pack
  binds to its own commands and wrapper. `sh/require-network-wrapper` is the built-in rule made
  with it. See [wrapper rules](./docs/wrapper-rules.md).
- `WrapperRuleLocalInvocation` / `WrapperRuleLocalOperand` — the `localInvocations` entry of a
  `createWrapperRule` config: invocations of a listed command that only act locally and are not
  reported, such as `curl --version` or `git clone ./x`. See
  [wrapper rules](./docs/wrapper-rules.md#local-only-invocations).

## Faithful syntax: `sh-ast`

The plugin root owns ESLint view types, source helpers and rule policy. For raw syntax
operations and types, install and import `sh-ast` directly. For reusable word and command
observations, install and import `sh-analysis` directly:

```js
import { defineShellRule } from '@eslint-sh/eslint-plugin';
import { parseSync, printSync, walk } from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS, enumerateCommands } from 'sh-analysis';
```

The supported dependency ranges are `sh-ast@^0.13.0` and `sh-analysis@^0.4.0`.
The plugin has no syntax forwarding subpaths. Raw `resolveWord` from `sh-analysis` accepts
faithful syntax records; `context.sourceCode.resolveWord` maps an ESLint Word view to its
original syntax and applies grammar-position defaults.

`context.sourceCode.getCommandInventory()` returns `{ commands, uncertainties }`, with
both command sites and opaque execution boundaries mapped to original ESLint nodes. Known
command policies may inspect `commands`. An inventory with uncertainties cannot establish
complete execution knowledge: a Zsh subscript preserved as raw text may contain executable
code even when no nested command node exists. The helper never reparses that text.

Syntax failures surface as fatal lint messages at mvdan/sh's reported byte offset, converted to
the source's UTF-16 location. Failures without a valid syntax position use a 1:1 fallback. A
failure of the parser runtime itself (an abort, or a failure of the bridge to it) is not a
syntax error, and the file may be perfectly valid. It is reported at 1:1 as
`Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): <detail>`.
ESLint adds the `Parsing error: ` prefix to every message a language returns from `parse`, and a
language cannot remove it, so look for the marker text `eslint-sh parser runtime failure` to tell
this apart from a real syntax error, which has no marker and sits at the offending position. Linting
the file again, or in a fresh process, usually gets past a runtime failure.

### Known parser gaps

The parser is the upstream `sh-ast`, and it rejects two valid Bash forms. Each is reported as a
syntax error. Until the parser accepts them, write the workaround in the right-hand column.

| Valid Bash form          | Workaround                 |
| ------------------------ | -------------------------- |
| `x=$((a \|\| b) \| c)`   | `x=$( (a \|\| b) \| c )`   |
| `declare -A m=([a.b]=1)` | `declare -A m=(["a.b"]=1)` |

- `x=$((a || b) | c)`: the parser reads `$((` as the start of arithmetic. A space after `$(` makes
  it a command substitution containing a subshell.
- An associative-array subscript containing a `.` that is not quoted: the parser reads the
  subscript as arithmetic and rejects the dot ("floating point arithmetic is a zsh feature"). The
  gap is wider than the `declare` form above. It also rejects `m[a.b]=1` and `${m[a.b]}`, which
  parse once quoted: `m["a.b"]=1` and `${m["a.b"]}`.

## Writing your own rules

Start with [Rules about commands](./docs/rules-about-commands.md) for a runnable example
that recognizes quoted, escaped, path-qualified, and wrapped invocations. Use the
[selector cookbook](./docs/selectors.md) for rules about syntax.

```js
import { defineShellRule } from '@eslint-sh/eslint-plugin';

export default defineShellRule({
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { match: 'This script invokes sample-tool.' },
  },
  create(context) {
    return {
      File() {
        const { commands } = context.sourceCode.getCommandInventory();
        for (const site of commands) {
          const { effective, chainIndices } = site.resolveInvokedCommand();
          const index = chainIndices.at(-1);
          if (index === undefined || (!effective.static && chainIndices.length > 1)) continue;

          const facts = site.argvFacts.at(index);
          if (facts?.resolution !== effective) continue;

          const text = effective.static ? effective.text : undefined;
          const name = facts.basename.known
            ? facts.basename.text
            : text?.slice(text.lastIndexOf('/') + 1);
          const word = site.node.args.at(index);
          if (name === 'sample-tool' && word) {
            context.report({ node: word, messageId: 'match' });
          }
        }
      },
    };
  },
});
```

`defineShellRule` sets `meta.languages: ['sh/sh']`, the declaration that makes ESLint refuse to
run the rule on a file of another language (usually because a config entry is missing
`language: 'sh/sh'`) instead of letting it silently match nothing. In TypeScript,
`context.sourceCode` is `ShellSourceCode`, a listener keyed by a node type receives that node type
(`CallExpr(node)` reads `node.args` with no check), and `context.report`
accepts only the message ids in `meta.messages`, with no `@eslint/core` import of your own.

[Reading nodes](./docs/reading-nodes.md) is the field reference for the nodes your listeners
receive: narrow a `ShellNode` on `type` and read its fields, typed, with one worked rule.

The [custom-rule tutorial](./docs/custom-rule-tutorial.md) is a complete, CI-tested walkthrough: a
minimal flat config for one local rule, a full rule with `context.report`, fixes, and a
TypeScript rule. `docs/` ships with this package (see `package.json#files`), so the
tutorial and its example files (`docs/examples/`) are available in every installed copy — not just
on GitHub.

See the [error-code reference](docs/error-codes.md) for stable failure identities and dependency boundaries.
