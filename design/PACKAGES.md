# eslint-sh Packages and Public APIs

Status: draft v0.1 · 2026-07-15

## Layout decision

The brief proposed three packages (`@eslint-sh/language`, `@eslint-sh/rules`, `@eslint-sh/ast-services`). After studying the ecosystem precedents (`@eslint/json`, `@eslint/markdown`, `@eslint/css`, `@html-eslint/eslint-plugin` all ship **language + rules in one plugin package**), the layout is amended: users configure one plugin object carrying both `languages` and `rules`; splitting them forces every consumer to install and version-match two packages for zero benefit, and ESLint's `meta.namespace` machinery assumes plugin-granularity anyway. The parser, however, _was_ worth its own package: `ast-services` needs it without any ESLint dependency, and attestation-minded consumers want to pin the parser contract independently of rule findings. That parser now ships as its own standalone project — **`sh-ast`** (github.com/mike-north/sh-ast, published to npm as `sh-ast`) — rather than an in-repo package here, so other consumers outside the eslint-sh ecosystem can depend on it directly.

```
eslint-sh/                        # monorepo (pnpm workspaces + changesets)
├── packages/
│   ├── eslint-plugin/            # @eslint-sh/eslint-plugin — THE plugin: language + rules + configs
│   │   ├── src/language/         #   ShellLanguage, ShellSourceCode, directives, selectors
│   │   ├── src/rules/            #   one file per rule + colocated fixtures
│   │   └── src/configs/          #   recommended, agent-authored, bash-3.2, posix-portable
│   └── ast-services/             # @eslint-sh/ast-services — format, harvest, codemod
└── docs/
```

The parser (`sh-ast`, github.com/mike-north/sh-ast) is a separate repository/package, consumed as a registry dependency — its Go/WASM shim and syntax-schema generator live there, not in this monorepo.

Naming (decided 2026-07-16): the plugin publishes as **`@eslint-sh/eslint-plugin`**, the scoped conventional form (à la `@typescript-eslint/eslint-plugin`). The unscoped `eslint-plugin-sh` was rejected: npm's name-similarity rules put a new publish at risk of rejection against the existing `eslint-plugin-shell`, and discovering that at first-publish time is unacceptable given the versioning/attestation commitments. The already-reserved unscoped **`eslint-sh`** ships as a thin umbrella that re-exports the plugin (`import sh from "eslint-sh"` and `import sh from "@eslint-sh/eslint-plugin"` are equivalent); changesets that touch the plugin must include the umbrella. Namespace is `sh` regardless, so configs read `language: "sh/sh"` and rules read `sh/no-dynamic-invocation`.

## `sh-ast`

The parser as a library, published from its own repository (github.com/mike-north/sh-ast) as the npm package `sh-ast`. No ESLint imports anywhere; `@eslint-sh/eslint-plugin` depends on it as an ordinary registry dependency.

The 0.4 line supplies faithful upstream-shaped records: `Type` discriminators, original field spellings, explicit nil/default values, and upstream position values. `parseSync` accepts source text or bytes and the upstream-named `Filename`, `KeepComments`, `Variant`, `StopAt`, and `RecoverErrors` options. `nodePos` and `nodeEnd` observe the current syntax tree. Position offsets and columns remain byte-based; the parser does not provide ESLint ranges or locations.

The plugin owns the separate `ShellNode` / `ShellFile` / `ShellComment` / `ShellPosition` view types. They retain the existing `type`, lowercase fields, UTF-16 `range`, and one-based UTF-16 `loc` conventions. A WeakMap associates real view nodes with their unmodified parser records. Auxiliary records have explicit synthetic view nodes for selector reachability, but do not become upstream Nodes. The plugin derives its visitor relationships from the parser's complete `SYNTAX_SCHEMA`; this consumer traversal does not claim upstream Walk behavior.

The plugin uses `parseWithPositionsSync`, explicitly requests `KeepComments: true`, maps its string dialect configuration to exported upstream constants, and converts byte offsets against the original source. It consumes the returned `PositionSnapshot` once per real node, so deriving ESLint locations does not retransmit every descendant subtree. These immutable bounds are observations of the original parse; the source view is built before any raw edits, and missing node observations are rejected. `resolveWord` accepts parsed lint Word views and delegates to `sh-ast/analyze` using the associated raw Word. Fabricated views are rejected because they lack an authoritative syntax association.

Versioning note: the parser's minor bumps identify changes to the pinned mvdan/sh version or syntax contract. The plugin's lint-view contract is independently public, so changes to it require a consumer changeset. Candidate acceptance verifies both local linking and an installed tarball against exact byte receipts; see `CANDIDATE-VALIDATION.md`.

## `@eslint-sh/eslint-plugin`

```js
// eslint.config.mjs — what a user writes
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin'; // or the umbrella: import sh from "eslint-sh"

export default defineConfig([
  {
    files: ['**/*.sh', '**/*.bash'],
    languageOptions: { dialect: 'bash', shellVersion: '3.2' },
    extends: [sh.configs.recommended, sh.configs['bash-3.2']],
  },
]);
```

The presets supply `plugins: { sh }` and `language: 'sh/sh'`, so the user's entry carries neither. Writing them anyway is harmless: `plugins: { sh }` registers the identical object.

Plugin object:

```ts
declare const plugin: {
  meta: { name: '@eslint-sh/eslint-plugin'; version: string; namespace: 'sh' };
  languages: { sh: ShellLanguage };
  rules: Record<string, RuleModule>; // each rule declares meta.languages: ["sh/sh"]
  configs: {
    recommended: Config; // safe defaults, no project conventions assumed
    'agent-authored': Config; // strict pack for machine-written / human-reviewed scripts
    'bash-3.2': Config; // macOS stock bash compatibility
    'posix-portable': Config; // strict POSIX subset
  };
};
export default plugin;
```

### Shared config shape (decided 2026-10-30)

Every entry in `configs` is a **single config object with no `files` key** (also no `ignores`). `recommended` and `agent-authored` carry no `languageOptions`; the deployment-target packs `bash-3.2` (`dialect: 'bash'`, `shellVersion: '3.2'`) and `posix-portable` (`dialect: 'posix'`) do, because the target they name is their meaning. `recommended` ships as:

```js
{ name: 'sh/recommended', plugins: { sh }, language: 'sh/sh', rules: { /* rule membership */ } }
```

where `plugins.sh` is the plugin's own default export. Users place it under their own `files`, either through `extends: [sh.configs.recommended]` or by spreading it: `{ ...sh.configs.recommended, files: ['**/*.sh'] }`. Configs compose: `extends: [sh.configs.recommended, sh.configs['bash-3.2']]`. There is no config factory.

Why files-less:

- **It removes the worst failure.** A config without `language: 'sh/sh'` makes ESLint parse shell as JavaScript and report a misleading `Parsing error`. None of this plugin's code runs then, so the plugin can't explain it. The preset carries the key, so a user who extends it never has to write it.
- **No intersection trap.** ESLint intersects an extended config's `files` with the extending entry's `files`. A preset carrying `files: ['**/*.sh']` under `{ files: ['scripts/**'], extends: [preset] }` would leave `scripts/deploy` unlinted, silently. A files-less preset inherits the user's globs exactly: `files: ['scripts/?*']` lints the extensionless `scripts/deploy`, and `files: ['**/*.bash']` lints `x.bash`.
- **Shell paths are the user's knowledge.** Extensionless scripts can only be matched by globs the user writes, and `bin/*` / `bin/**` don't match them (`bin/?*` does). No built-in glob list could cover them.
- **Ecosystem-consistent.** `@eslint/js`, `@eslint/json` and `@eslint/css` ship `configs.recommended` without `files`. This preset adds `plugins` and `language` to that shape.
- **Plugin key, not namespace.** `language: 'sh/sh'` resolves against the config's plugin key, not `meta.namespace`, so the preset registers the plugin under `sh` itself. A user's extra alias (`plugins: { shell: sh }`) coexists with it, and a user's own `plugins: { sh }` is the same object, so ESLint raises no "Cannot redefine plugin" error.

Used bare (`export default [sh.configs.recommended]`), a files-less preset applies the shell parser to every file ESLint lints, including JavaScript. That misuse is loud (every JS file reports a parse error), not silent.

`ShellSourceCode` public surface for rule authors (beyond the SourceCode contract). `sh-ast/analyze` is the source of truth for every answer below: each helper maps the lint view node back to its original syntax and delegates, and none reinterprets words itself. "Is this word statically the string `jq`" is the question every command-level rule asks, and delegating is what makes it answered identically everywhere. A word is static **iff** `sh-ast/analyze` `resolveWord` reports `static: true`. Non-static reasons are `expansion`, `tilde`, `glob`, `brace`, `locale`, and `unsupported`; this package does not restate or narrow that definition.

```ts
class ShellSourceCode {
  /** Literal text when `resolveWord` reports the word static, else null. */
  resolveWordText(word: ShellNode, options?: ResolveWordOptions): string | null;
  /** Static argv0 text of the `enumerateCommands` site; wrappers are not followed. */
  getCommandName(callExpr: ShellNode): string | null;
  /** `resolveArgv0`'s full result; null for a CallExpr with no command site. */
  resolveInvokedCommand(callExpr: ShellNode, options?: ResolveArgv0Options): Argv0Resolution | null;
  /** Normalized `languageOptions.dialect` (default `"bash"`). */
  get dialect(): ShellDialect;
  /** Configured `languageOptions.shellVersion`, or undefined. */
  get shellVersion(): string | undefined;
}
```

- `resolveWordText` forwards `options` to `resolveWord` unchanged. When `options` is omitted, a word in `CallExpr.args` resolves with `{ context: 'command-argument' }`, the context `enumerateCommands` uses for argv, so `resolveWordText(callExpr.args[0])` equals `getCommandName(callExpr)`. Every other word uses `resolveWord`'s conservative default, which also tilde-expands after an unquoted `:` as assignment values do.
- `getCommandName` and `resolveInvokedCommand` read one per-file index: `enumerateCommands(originalFile)`, keyed by the raw `CallExpr` object each `CommandSite.node` is, built lazily the first time either helper is called and at most once per file. An assignment-only statement (`FOO=1`) has no argv0 and no `CommandSite`, and yields `null` from both.
- `resolveInvokedCommand` passes `options` to `resolveArgv0` unchanged and returns its `Argv0Resolution` (re-exported from this package), so rules can read `effective.reason` (for example `embedded-command` vs `expansion`) and the wrapper `chain`. Read the effective name as `res.effective.static ? res.effective.text : null`. `transparentWrappers` replaces `DEFAULT_TRANSPARENT_WRAPPERS`; spread the defaults to extend them.
- Depth guard: if the file's nesting exceeds `enumerateCommands`'s recursion guard, its `ShAnalyzeMaxDepthError` propagates from the command helpers unchanged and ESLint reports the rule crash for that file. That fails closed rather than returning a fabricated resolution or a partial index. Files whose rules never call a command helper are never enumerated.
- Non-view inputs (fabricated nodes, or a node of the wrong type) throw `TypeError`.
- `getComments(node)` is planned and not yet implemented.

The package-root `resolveWord` adapts a parsed lint Word to the original syntax before calling `sh-ast/analyze` (`import { resolveWord } from '@eslint-sh/eslint-plugin'`), so a project that installs only this package can resolve static shell words in custom rules without a separate `sh-ast` install. It returns the full `WordResolution` (including the `reason` for a dynamic word); `ShellSourceCode.resolveWordText` is the `string | null` convenience over the same analysis.

### Rule-authoring helper

The public way to build a shell rule, built-in or third-party. One implementation owns `meta.languages`, so a rule built with it cannot omit the declaration (see ARCHITECTURE.md, "Missing `language: 'sh/sh'`"), and its types give rule authors the shell-typed context without a direct `@eslint/core` dependency.

```ts
type ShellRuleVisitor = Record<string, ((node: ShellNode, parent: ShellNode | undefined) => void) | undefined>;
type ShellRuleContext<RuleOptions extends unknown[] = [], MessageIds extends string = string> =
  RuleContext<{ LangOptions: ShellLanguageOptions; Code: ShellSourceCode; RuleOptions; Node: ShellNode; MessageIds }>;
type ShellRuleMeta<RuleOptions, MessageIds> = Omit<RulesMeta<MessageIds, RuleOptions>, 'languages' | 'language'> & {
  readonly languages?: never; // owned by the helper
  readonly language?: never;
};
interface ShellRuleSpec<RuleOptions, MessageIds> {
  readonly meta: ShellRuleMeta<RuleOptions, MessageIds>;
  readonly create: (context: ShellRuleContext<RuleOptions, MessageIds>) => ShellRuleVisitor;
}
type ShellRule<RuleOptions, MessageIds> = RuleDefinition<{ /* shell-specialized */ }> & {
  readonly meta: RulesMeta<MessageIds, RuleOptions> & { languages: ['sh/sh'] };
};
function defineShellRule<RuleOptions extends unknown[] = [], MessageIds extends string = string>(
  spec: ShellRuleSpec<RuleOptions, MessageIds>,
): ShellRule<RuleOptions, MessageIds>;
```

`defineShellRule` returns the author's `meta` and `create` unchanged except that `meta.languages` is exactly `["sh/sh"]`, written last (and a stray deprecated `meta.language` dropped), so an untyped caller cannot override it. An untyped caller that omits `meta`, which ESLint allows, is treated as `meta: {}`. In TypeScript, writing either language field is a compile error, and a hand-written object without `meta.languages: ["sh/sh"]` is not a `ShellRule`. `meta.docs.url` belongs to the author. Message ids are inferred from `meta.messages` unless given as a type argument.

The built-in rules use the same helper: the internal `createRule` only adds the built-in docs URL (derived from the rule name) and calls `defineShellRule`. A test requires every registered rule to be a value `defineShellRule` returned.

Naming: names describe what the author holds. `defineShellRule` follows ESLint's `defineConfig` (the `define*` helper for an object you write); `ShellRuleSpec` is what the author writes and `ShellRule` is what they get back and register in `rules` (the input is deliberately not called a definition: in `@eslint/core`, `RuleDefinition` is the finished rule, which is `ShellRule` here); `ShellRuleContext`, `ShellRuleMeta` and `ShellRuleVisitor` name the parts of a rule by their ESLint names. There is no separate rule-authoring package.

### Pluggable declaration-convention interface

The generic extension point that downstream rule packs (including Toolsmith's) bind. eslint-sh defines the interface and ships one reference implementation, `commentPragma`, which reads `# uses: jq curl` header comments (a `#`-word ends a pragma's name list, so `# uses: jq # for json` declares only `jq`). Consumers supply their own convention through the shared setting `settings.sh.declarationConvention`:

```ts
import type { RuleTextEdit, RuleTextEditor } from '@eslint/core';

export interface DeclaredCommand {
  readonly name: string;
  /** UTF-16 [start, end) offsets into sourceCode.text, covering just this declaration. */
  readonly range: readonly [number, number];
}

export interface DeclarationConvention {
  /** Every command the script declares, in source order. */
  declaredCommands(sourceCode: ShellSourceCode): DeclaredCommand[];
  /** Optional edit hook: the fix that deletes one stale declaration, or null. */
  removeDeclaration?(
    sourceCode: ShellSourceCode,
    declared: DeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null;
}
// settings: { sh: { declarationConvention: myConvention } }
```

`settings.sh.declarationConvention` is the binding that works in practice. ESLint flat config copies every rule's options with `structuredClone`, which cannot copy functions: a convention passed as a rule option is rejected by ESLint ("could not be cloned"), and a class instance arrives with its methods stripped. The resolver consuming rules share, `resolveDeclarationConvention(context)`, is public so a rule pack can write its own consumer with the same precedence, validation and error text; it checks a rule's `declarationConvention` option before the setting, then returns `null`. A configured value without a `declaredCommands` method is a configuration error that names the offending setting. Conventions should be plain objects bound in one config entry, because ESLint merges `settings` from several matching entries property by property.

Rules `sh/no-undeclared-commands` and `sh/no-unused-declarations` consume it; they are inert unless a convention is configured (recommended config leaves them off). A pack's own consumer calls the same resolver and is inert on `null` the same way.

### Wrapper-rule factory

The generic extension point for "command X must be run through wrapper Y" policies. A rule pack binds its own commands and wrapper; eslint-sh ships no wrapper name.

```ts
// The command's options before the subcommand reuse WrapperSpec's flag fields.
interface WrapperRuleSubcommands
  extends Pick<WrapperSpec, 'noArgFlags' | 'argFlags' | 'stopsChainFlags'> {
  readonly names: readonly string[]; // subcommands that make an invocation count
}
interface WrapperRuleConfig {
  readonly commands: readonly string[];
  readonly wrapper: string | WrapperSpec; // WrapperSpec re-exported from sh-ast/analyze
  readonly subcommands?: Readonly<Record<string, WrapperRuleSubcommands>>;
  readonly docs?: { readonly url?: string; readonly description?: string }; // meta.docs overrides
}
function createWrapperRule(config: WrapperRuleConfig): ShellRule<[], 'unwrappedCommand'>;
```

The returned rule is built with `defineShellRule` (through the internal `createRule`, which adds its docs URL), so it declares `meta.languages: ["sh/sh"]`; it takes no options. Its return type is the public `ShellRule`, so a pack's emitted declarations name only this plugin, never `@eslint/core`. Its `meta.docs.url` defaults to `docs/wrapper-rules.md` and its `meta.docs.description` to a sentence naming the policy; a pack's `docs` overrides either, so the link in a lint report can lead to the pack's own documentation. A static command word containing a slash matches a configured name by its basename, for listed commands and for every wrapper followed (`/usr/bin/curl` is `curl`; `/usr/local/bin/retry curl x` is wrapped), so a path cannot bypass the policy. A wrapper run by path is followed by re-resolving the site with that path added to the wrapper table under the named wrapper's spec. It reports `unwrappedCommand` on a listed command whose `resolveArgv0` chain (default transparent wrappers, plus the bound wrapper, plus each subcommand-restricted command modeled as a wrapper whose "wrapped word" is its subcommand) has no wrapper name before it. Nothing unknowable is guessed: a chain that stops at a dynamic word or an undeclared flag before a listed command, or a non-static subcommand, does not report. `sh/require-network-wrapper` is the built-in instance: its options (`wrapper`, `commands`, `alsoTreatAsNetwork`) produce a factory config per file, and with no `wrapper` it registers no listeners. Its `wrapper` option also accepts the JSON-expressible `WrapperSpec` fields, so a wrapper's flag shape can be declared in config.

## `@eslint-sh/ast-services`

Same `sh-ast` parser, non-lint jobs. ESLint's fix model is text-range patches; whole-file reprinting and harvest jobs fight that grain, so they live here.

```ts
// Formatting — thin wrapper over mvdan's printer, exposed through our shim (M3).
// Decision: re-expose the printer ourselves rather than delegate to prettier-plugin-sh;
// we already ship the WASM, delegation would add a prettier dependency for no capability,
// and print options then version-lock to our pinned mvdan/sh. Document parity/differences
// with prettier-plugin-sh in the README instead.
// FormatOptions = sh-ast's PrintOptions plus the parse `Variant` and `Filename`. A syntax error
// throws FormatSyntaxError (UTF-16 offset/line/column); formatting never returns partial output.
export function format(text: string, options?: FormatOptions): string;

// Command/dependency harvest — the library behind command-usage rules, exposed directly
// because CI systems want the inventory itself, not lint findings about it. One usage per use
// (repeats included, tree order), every word of each invocation's wrapper chain, minus the
// dialect's builtins and the file's functions. A dynamic word is a nameless usage (name: null)
// that ends its chain. The plugin's no-undeclared-commands / no-unused-declarations do not call
// harvestFileCommands: they consume harvestEnumeratedCommands from the internal subpath (below)
// over the parse they lint (dropping dynamic usages, keeping first uses), so the dependency runs
// plugin → ast-services → sh-ast and ast-services never imports ESLint.
// The field set below is documented as stable in the package README.
export type CommandUsage =
  | { dynamic: false; name: string; /* …CommandUsageBase */ }
  | { dynamic: true; name: null; reason: WordResolutionReason | Argv0UnresolvedReason };
interface CommandUsageBase {
  node: Word | CallExpr; // sh-ast's own record (UTF-8 byte positions via nodePos/nodeEnd)
  site: CommandSite; // sh-ast/analyze's invocation, with argv and context
  viaWrapper?: string; // the wrapper word directly in front; absent for an invocation's first word
  argv0Chain: string[]; // static chain words, outermost first, through this usage
}
// Variant (HarvestVariant: LangBash | LangPOSIX | LangMirBSDKorn | LangBats | LangZsh, as numbers;
// anything else, LangAuto, a bigint such as 8n, a string or null included, throws RangeError from
// every entry point before parsing) selects parse
// dialect, builtins and default wrappers; transparentWrappers replaces
// defaultHarvestWrappers(Variant) (sh-ast's defaults, plus bats `run` under LangBats).
export function harvestCommands(
  text: string,
  options?: { Variant?: HarvestVariant; Filename?; transparentWrappers?: WrapperSpec[] },
): CommandUsage[];
export function harvestFileCommands(
  file: File,
  options?: { Variant?: HarvestVariant; transparentWrappers?: WrapperSpec[] },
): CommandUsage[];
export function defaultHarvestWrappers(variant?: HarvestVariant): WrapperSpec[];

// @eslint-sh/ast-services/internal: plugin support, no stability promise (it may change in any
// release), outside the root rollup and API report. The plugin passes its once-per-file
// enumerateCommands sites here, so a lint run enumerates each file once across every rule.
export function harvestEnumeratedCommands(
  file: File,
  sites: readonly CommandSite[],
  options?: { Variant?: HarvestVariant; transparentWrappers?: WrapperSpec[] },
): CommandUsage[];

// Codemod primitives — AST-aware edits applied as text patches (never reprints).
// Node ranges are UTF-16 (byte offsets are converted against the input text). Edits are placed by
// position, not call order: adjacent edits both apply; inserts at one position keep call order;
// an insert at a replaced node's start precedes the replacement. Overlaps throw EditOverlapError
// from apply(); a node from another parse (or a structuredClone) throws ForeignNodeError at the
// call. The result is not re-parsed. A word ending a CRLF line is edited without its "\r", and a here-document body without its
// closing delimiter. A non-node argument throws InvalidNodeError.
export interface TextEdit {
  range: [number, number];
  text: string;
}
export function createEditor(
  text: string,
  options?: ParseOptions, // KeepComments defaults to true
): {
  ast: ShFile;
  replaceNode(node: ShNode, newText: string): void;
  insertBefore(node: ShNode, text: string): void;
  apply(): string; // applies accumulated non-overlapping edits
};
```

## Shared engineering conventions

Testing runs on ESLint's `RuleTester` for every rule (it works with custom languages via the `language`/`plugins` options in the tester config), plus parser-level golden tests living in `sh-ast` itself: a kitchen-sink fixture exercising every node type (guards the generated tables), multibyte fixtures (emoji, CJK, combining marks) asserting slice-fidelity and fix placement, and a corpus test that parses a directory of real-world scripts without normalization errors.

Semver discipline: any change to a rule's findings on unchanged input is at least a **minor**; bumping the pinned mvdan/sh version is at least a minor of `sh-ast` and the plugin; the consumer lint-view contract is public API. CI publishes via changesets so every release has a human-readable delta — this is a documented commitment in the README because downstream attestation schemes hash linter+ruleset versions.

TypeScript throughout, ESM-first with CJS compatibility via conditional exports (the sync-instantiation path works identically in both; only browsers need the deferred top-level-await variant).
