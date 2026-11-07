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

The plugin owns the separate `ShellNode` / `ShellFile` / `ShellComment` / `ShellPosition` view types. They retain the existing `type`, lowercase fields, UTF-16 `range`, and one-based UTF-16 `loc` conventions. A WeakMap associates real view nodes with their unmodified parser records. Auxiliary records have explicit synthetic view nodes for selector reachability, but do not become upstream Nodes. The plugin derives its visitor relationships from the parser's complete `SYNTAX_SCHEMA`; this consumer traversal does not claim upstream Walk behavior. `ShellNode` is the union of per-record node types, `ShellNodeOf<'Stmt'>` and friends, computed at the type level from `sh-ast`'s generated record interfaces by the same rules the runtime projection applies to `SYNTAX_SCHEMA` (lowercase keys, positions dropped, a nilable single child optional, a slice always an array, a Go string a `string`); no field list is restated, and `lint-view-types-drift.test.ts` fails when types and schema disagree. `range` is typed as the mutable tuple ESLint's fixer methods take, so `node.range` needs no cast.

The plugin uses `parseWithPositionsSync`, explicitly requests `KeepComments: true`, maps its string dialect configuration to exported upstream constants, and converts byte offsets against the original source. It consumes the returned `PositionSnapshot` once per real node, so deriving ESLint locations does not retransmit every descendant subtree. These immutable bounds are observations of the original parse; the source view is built before any raw edits, and missing node observations are rejected. `ShellSourceCode.resolveWord` accepts parsed lint Word views and delegates to `sh-ast/analyze` using the associated raw Word. Fabricated views are rejected because they lack an authoritative syntax association.

Versioning note: the parser's minor bumps identify changes to the pinned mvdan/sh version or syntax contract. The plugin's lint-view contract is independently public, so changes to it require a consumer changeset. Candidate acceptance verifies both local linking and an installed tarball against exact byte receipts; see `CANDIDATE-VALIDATION.md`.

## `@eslint-sh/eslint-plugin`

```js
// eslint.config.mjs — what a user writes
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin'; // or the umbrella: import sh from "eslint-sh"

export default defineConfig([
  {
    files: ['**/*.sh', '**/*.bash'],
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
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
    'posix-portable': Config; // target-dependent POSIX compatibility checks
  };
};
export default plugin;
```

### CommonJS package entry

Both package roots return the plugin directly from Node's synchronous `require(ESM)`.
The same object is the ESM default, `require(pkg).default`, and each preset's
`plugins.sh`. Named runtime helpers and `default` are non-enumerable, read-only,
non-configurable properties, preserving the enumerable `meta`, `languages`, `rules`,
`configs` shape. There is no separate CommonJS build. The scoped package's handwritten published type
entry re-exports its API Extractor rollup and declares the quoted `module.exports`
export separately; the umbrella forwards that entry unchanged. Packed installed-consumer tests cover what the API report cannot.
TypeScript supports `node20`/`node16` and `nodenext`/`nodenext` module/resolution pairs;
`module: node16` cannot model requiring ESM.

### Shared config shape (decided 2026-10-30)

Every entry in `configs` is a **single config object with no `files` key** (also no `ignores`). `recommended` and `agent-authored` carry no `languageOptions`; the deployment-target packs `bash-3.2` (`dialect: 'bash'`, `minBashVersion: '3.2'`) and `posix-portable` (`dialect: 'posix'`) do, because the target they name is their meaning. Apart from registration and naming, target presets contain only `language`, `languageOptions`, and rules whose findings depend on the target: effective `compat/*` gates and shebang/dialect consistency. The shebang check belongs because the file's declared interpreter must agree with the target. They impose no error-handling policy. `posix-portable` excludes `require-strict-mode` and the Bash-only `compat/no-nounset-empty-array`, which cannot report there. Compose `extends: [sh.configs.recommended, sh.configs['posix-portable']]` to require the dialect-aware POSIX `set -eu` policy. `recommended` ships as:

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

`ShellLanguage` and `ShellSourceCode` are type-only root exports. `plugin.languages.sh` is the single runtime language handle, selected through `language: "sh/sh"`; ESLint constructs the source instance and supplies it to rules as `context.sourceCode`. No public constructor or factory is provided.

`ShellSourceCode` public surface for rule authors (beyond the SourceCode contract). `sh-ast/analyze` is the source of truth for every answer below: each helper maps the lint view node back to its original syntax and delegates, and none reinterprets words itself. "Is this word statically the string `jq`" is the question every command-level rule asks, and delegating is what makes it answered identically everywhere. A word is static **iff** `sh-ast/analyze` `resolveWord` reports `static: true`. Non-static reasons are `expansion`, `tilde`, `glob`, `brace`, `locale`, and `unsupported`; this package does not restate or narrow that definition.

```ts
interface ShellSourceCode {
  /** Full resolution using grammar-position defaults unless options are supplied. */
  resolveWord(word: ShellNodeOf<'Word'>, options?: ResolveWordOptions): WordResolution;
  /** Literal text when `resolveWord` reports the word static, else null. */
  resolveWordText(word: ShellNodeOf<'Word'>, options?: ResolveWordOptions): string | null;
  /** Static argv0 text of the `enumerateCommands` site; wrappers are not followed. */
  getCommandName(callExpr: ShellNode): string | null;
  /** `resolveArgv0`'s full result; null for a CallExpr with no command site. */
  resolveInvokedCommand(callExpr: ShellNode, options?: ResolveArgv0Options): Argv0Resolution | null;
  /** Normalized `languageOptions.dialect` (default `"bash"`). */
  get dialect(): ShellDialect;
  /** Configured `languageOptions.minBashVersion`, or undefined. */
  get minBashVersion(): string | undefined;
}
```

- `resolveWordText` is exactly the static text or `null` of `this.resolveWord(word, options)`. `resolveWord` forwards explicit `options` to the raw analyzer unchanged. When `options` is omitted, a word in `CallExpr.args` resolves with `{ context: 'command-argument' }`, the context `enumerateCommands` uses for argv, so `resolveWordText(callExpr.args[0])` equals `getCommandName(callExpr)`. Every other word uses `resolveWord`'s conservative default, which also tilde-expands after an unquoted `:` as assignment values do.
- `getCommandName` and `resolveInvokedCommand` read one per-file index: `enumerateCommands(originalFile)`, keyed by the raw `CallExpr` object each `CommandSite.node` is, built lazily the first time either helper is called and at most once per file. An assignment-only statement (`FOO=1`) has no argv0 and no `CommandSite`, and yields `null` from both.
- `resolveInvokedCommand` passes `options` to `resolveArgv0` unchanged and returns its `Argv0Resolution` (re-exported from this package), so rules can read `effective.reason` (for example `embedded-command` vs `expansion`) and the wrapper `chain`. Read the effective name as `res.effective.static ? res.effective.text : null`. A shell interpreter's `-c` operand has a non-static effective with reason `embedded-command`; the interpreter remains in `chain.at(-2)` and the final `chainIndices` entry locates the selector flag. Pass `embeddedCommandInterpreters: []` when a policy needs the interpreter's program identity instead. Absolute-path utility wrappers follow their basename while retaining the written path in `chain`. Shell builtin entries (`command`, `exec`, and specs with `shellBuiltin: true`) require exact names; an external path does not acquire builtin semantics. `transparentWrappers` replaces `DEFAULT_TRANSPARENT_WRAPPERS`; spread the defaults to extend them.
- Depth guard: the parser's native nesting budget refuses deeply nested source before any command helper runs, with one fatal diagnostic and no partial tree. If enumeration itself reaches its separate recursion guard, `ShAnalyzeMaxDepthError` still propagates unchanged rather than returning a partial index. Files whose rules never call a command helper are never enumerated.
- Non-view inputs (fabricated nodes, or a node of the wrong type) throw `TypeError`.
- `getComments(node)` is planned and not yet implemented.

`ShellSourceCode.resolveWord` adapts a parsed lint Word to its original syntax before calling `sh-ast/analyze`. It returns the full `WordResolution`, including the reason for a dynamic word; `resolveWordText` is its `string | null` projection with the same default policy. The root exports no free `resolveWord`. The `./syntax/analyze` function remains unchanged for raw syntax records and retains upstream defaults.

### Rule-authoring helper

The public way to build a shell rule, built-in or third-party. One implementation owns `meta.languages`, so a rule built with it cannot omit the declaration (see ARCHITECTURE.md, "Missing `language: 'sh/sh'`"), and its types give rule authors the shell-typed context without a direct `@eslint/core` dependency.

```ts
// A key that is exactly a node type (or `<type>:exit`) types its listener's node as `ShellNodeOf<type>`;
// any other selector string receives the `ShellNode` union.
interface ShellRuleVisitor extends { [Type in ShellNodeType as Type | `${Type}:exit`]?: (node: ShellNodeOf<Type>, parent: ShellNode | undefined) => void } {
  [selector: string]: ((node: ShellNode, parent: ShellNode | undefined) => void) | undefined;
}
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

The generic extension point that downstream rule packs (including Toolsmith's) bind. eslint-sh defines the interface and ships one reference implementation, `commentPragma`, which reads `# uses: jq curl` header comments (a `#`-word ends a pragma's name list, so `# uses: jq # for json` declares only `jq`). Consumers supply their own convention through the shared setting `settings: { sh: { declarationConvention: commentPragma } }`:

```ts
import type { RuleTextEdit, RuleTextEditor } from '@eslint/core';

/** The file ESLint is linting, as the rule context names it. */
export interface LintedFile {
  readonly filename: string;         // context.filename (virtual for a processor's code block)
  readonly physicalFilename: string; // context.physicalFilename: the path on disk ESLint associates with the code
  readonly cwd: string;              // context.cwd; a relative FileDeclaredCommand.path is relative to it
}

/** Written in the script's own text. */
export interface ScriptDeclaredCommand {
  readonly kind: 'script';
  readonly name: string;
  /** UTF-16 [start, end) offsets into sourceCode.text, within the text, covering just this declaration. */
  readonly range: readonly [number, number];
}
/** Written in another file (a sidecar, a manifest), at 1-based `line` when known. */
export interface FileDeclaredCommand {
  readonly kind: 'file';
  readonly name: string;
  readonly path: string; // where to look: relative to cwd, or absolute
  readonly line?: number;
}
/** From a source that is neither the script nor a file: a config list, a registry snapshot. */
export interface DescribedDeclaredCommand {
  readonly kind: 'described';
  readonly name: string;
  readonly description: string;
}
export type DeclaredCommand = ScriptDeclaredCommand | FileDeclaredCommand | DescribedDeclaredCommand;

/** null means unbound; an empty list means bound with no declarations. */
export function getDeclaredCommands(
  context: LintedFile & { sourceCode: ShellSourceCode; settings: SettingsConfig },
): DeclaredCommand[] | null;
/** For convention hooks such as removeDeclaration, not unchecked declaration reads. */
export function resolveDeclarationConvention(
  context: { settings: SettingsConfig },
): DeclarationConvention | null;

export interface DeclarationConvention {
  /** Every command the linted file declares, in source order. */
  declaredCommands(sourceCode: ShellSourceCode, file: LintedFile): DeclaredCommand[];
  /** Optional edit hook: the fix that deletes one stale in-script declaration, or null. */
  removeDeclaration?(
    sourceCode: ShellSourceCode,
    declared: ScriptDeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null;
}
// settings: { sh: { declarationConvention: myConvention } }
```

`settings: { sh: { declarationConvention: commentPragma } }` is the only binding. ESLint flat config clones rule options, which cannot carry a convention's methods. `getDeclaredCommands(context)` resolves that setting and validates its declarations, returning `null` for no binding and `[]` when a bound convention declares nothing. A configured value without a `declaredCommands` method is a configuration error naming the setting. `resolveDeclarationConvention(context: { settings })` remains for consumers needing hooks such as `removeDeclaration`; no rule id or options participate in binding. Conventions should be plain objects bound in one config entry, because ESLint merges `settings` from several matching entries property by property.

Rules `sh/no-undeclared-commands` and `sh/no-unused-declarations` consume it; they are inert unless a convention is configured (recommended config leaves them off). A pack's consumer uses `getDeclaredCommands(context)` and is inert on `null` too.

#### Where a declaration lives

A declaration is a statement, somewhere, that a script depends on a command. *Where* that statement is written is part of what the declaration is, and it decides everything a consumer does with it: where a report about it can point, what its message tells the reader to edit, and whether an autofix can exist. So a `DeclaredCommand` carries its source as one of three named kinds, discriminated by a **required** `kind`:

- **`script`**: written in the linted file's text, at `range`, which lies within the text. This is the only kind an ESLint fix can edit, because a fix edits only the file being linted.
- **`file`**: written in another file (a per-script sidecar, a shared manifest). `path` says where a person or a tool should look for the declaration: relative to `LintedFile.cwd` unless absolute, a non-empty single line. `line` is the 1-based line in that file, when the convention knows it. Rules name the path as given and never read it.
- **`described`**: from a source that can only be described in words: there is no range in the script and no path to point at, only a phrase that tells a person where the declaration comes from, such as a list in `eslint.config.js`, a convention's own constant, or a snapshot of a tool registry. `description` holds that phrase, a single line that reads after "declared in" (`` the `web` image list in eslint.config.js ``, `the tool registry snapshot of 2026-11-01`). The kind was first drafted as `configuration`, which a registry snapshot is not, and then as `other`, which defines it by what it isn't: a later kind carved out of an `other` bucket would change what existing `other` values mean. `described` names what the declaration is, a source given only in words.

`kind` is required on every kind. An optional `kind` meaning `script` was tried first, to keep `{ name, range }` valid, and it bit: an exhaustive `switch (d.kind)` with a `never` default does not compile against an optional discriminant, and a `kind === 'script'` filter silently drops every kindless declaration, which was every `commentPragma` declaration. On 0.x the one-line migration (add `kind: 'script'`) is cheaper than a default that consumers have to remember. A declaration without `kind` fails validation.

`sh/no-unused-declarations` reports each kind accordingly:

- A `script` declaration keeps exactly what it had: message `unusedDeclaration`, location `range` mapped with `getLocFromIndex`, and the convention's `removeDeclaration` edit as its fix.
- A `file` or `described` declaration reports `unusedFileDeclaration` or `unusedDescribedDeclaration`, whose message names the source once (`entrypoint.commands:3`, or the description) and says to remove it there. It has no fix: `removeDeclaration` is typed to receive only a `ScriptDeclaredCommand` and is never called with another kind, because an ESLint fix can only edit the linted script and no edit to the script removes a declaration kept somewhere else. Its location is a zero-width position at the start of the file (line 1, column 1, no end). ESLint can report only inside the linted file, so the report cannot point at the sidecar; a position at the start, with no end, is the one location that belongs to the file as a whole rather than to text in it, so editors draw no range over the shebang and the message, not the location, says where to look. Anchoring on the first line's range (the workaround the second rule pack used) made the shebang look like the culprit.
- **Consequence: no comment silences it in a script with a shebang.** The shebang must be the whole first line, so it cannot carry `eslint-disable-line`, and a directive on line 2 covers only later lines. (Without a shebang, a line-1 directive works.) The ways out are configuration, not comments: a `files` override that turns the rule off, ESLint's bulk suppressions (`--suppress-rule`), or fixing the declaration. The rule docs say so, and each way out is tested. Moving the report to line 2 to make a directive reachable was rejected: it would point at unrelated text, which is the misleading location this design removes.

`sh/no-undeclared-commands` reads only names, so every kind counts the same there.

#### One checked read path

Both built-in consumers and pack rules read declarations through `getDeclaredCommands(context)`, which resolves the shared setting before reading. It passes the convention a frozen `LintedFile` and checks each declaration: a missing or unknown `kind`, a kind's missing fields, a `path` or `description` that is empty or spans lines, a `line` that is not a positive integer, or a `range` outside `0 <= start <= end <= text.length` stops linting with a configuration error naming the declaration-convention setting that shows the declaration. Before this, an out-of-range `range` threw an unnamed "Index out of range" in one rule and was accepted silently by the other, and a pack rule calling `declaredCommands` directly got unchecked values.

#### Which file is being linted

`declaredCommands` receives a `LintedFile` (`filename`, `physicalFilename`, `cwd`, as ESLint's rule context names them) as its second argument, so a convention can resolve a per-script sidecar from the file it is asked about (`entrypoint.sh` → `entrypoint.commands`). `physicalFilename` is the path on disk ESLint associates with the code: the file it read, the file a processor's code block came from (`README.md` for `README.md/0_0.sh`), or, with `--stdin --stdin-filename scripts/new.sh`, the name given on the command line, which may not exist because the code came from standard input. A convention therefore treats a missing sidecar as a normal case. A convention that ignores the argument needs no change. The container-entrypoint pack (`examples/container-entrypoint-pack`) uses it to check each `entrypoint.sh` against the `entrypoint.commands` beside it, with one config entry for every image.

#### Cross-file state and `eslint --cache`

The convention object is one value shared by every file a config entry matches, and the plugin keeps no state about it between files: each built-in rule reads declarations once per file with that file's `sourceCode` and `LintedFile`, and caches nothing across calls. A convention stays correct by being a function of those two arguments and of data it holds, never of which file it saw last. Telling it the file is what removes the need for such state: before, a per-script convention had nowhere to learn the file except state smuggled in from elsewhere.

ESLint's result cache does not know a convention reads files. `--cache` reuses a file's previous result while the file's content and the hash of its computed config are unchanged. That hash serializes the config, `settings` included, as JSON, so a convention's own enumerable data properties are part of it and its methods and closures are not. Two honest patterns follow, and both are tested against a real `ESLint` with `cache: true`:

- **Read at config load, keep the content as data.** A convention that reads its sidecars when the config loads and holds their contents as a plain data property is cache-correct: editing a sidecar changes the next run's config hash, so every file of that config entry is linted again.
- **Read at lint time.** A convention that reads the sidecar inside `declaredCommands` is invisible to the cache: after only the sidecar changes, `eslint --cache` reports the previous result. The fix is to delete the cache file the cached runs use. A run without `--cache` deletes only the file at its own cache location (`.eslintcache` by default), so with `--cache-location X` the next cached run is stale again unless `X` is deleted; the docs say exactly that, and a test shows it.

eslint-sh does not read files for a convention and ships no sidecar convention; both are consumer policy.

#### Alternatives considered

- **Keep `range` and anchor out-of-script declarations on line 1** (the status quo workaround). It overloads an in-script range to mean "somewhere else", the report points at the shebang, the message cannot name the source, and a `removeDeclaration` hook would be handed a range that is not the declaration.
- **A nullable `range` plus an optional `label`.** Absence would be the signal for "not in the script", so every consumer must infer the kind from which fields are missing, and nothing stops `{ name }` with neither. Named kinds make each case explicit and let the type checker demand each kind's fields.
- **An optional `kind` defaulting to `script`.** Kept `{ name, range }` valid, but made exhaustive switches and kind filters wrong (see above).
- **A nested `source: { kind, … }` object.** Equally explicit, but it adds a level every consumer has to unwrap, for no extra expressiveness over a flat union with a required discriminant.
- **A file path on `ShellSourceCode`.** ESLint keeps the filename on the rule context, not the source code, and a processor's virtual filename is not the file on disk; passing a `LintedFile` mirrors the context and keeps `ShellSourceCode` about text.
- **Let `removeDeclaration` see every kind.** Its result is an edit of the linted script; there is no safe script edit that removes a declaration kept anywhere else, so admitting those kinds would only invite unsafe fixes. If a kind with a safe in-script edit ever appears, it can be added to the hook's parameter then.
- **Make the rule rewrite `path` relative to `cwd` for display.** `path` means where to look, relative to `cwd` unless absolute; it is already in the form a reader and a tool need, so the rule names it as given rather than second-guessing the convention.

#### Compatibility

On 0.x this is a minor bump with a type and runtime break for conventions, stated in the changeset:

- Every in-script declaration must carry `kind: 'script'`: `{ name, range }` becomes `{ kind: 'script', name, range }`. A declaration without `kind` now fails validation. `commentPragma` and every example return it.
- `DeclaredCommand` names any declaration; code that reads `range` narrows on `kind === 'script'` first.
- A rule that reads declarations calls `getDeclaredCommands(context)` instead of `convention.declaredCommands(...)`.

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

The public `resolveTransparentWrappers(context, builtIns?)` composes a rule's built-in scope (defaulting to `DEFAULT_TRANSPARENT_WRAPPERS`) with project facts from `settings: { sh: { transparentWrappers: ['with-retry'] } }` and the shared network wrapper. Every wrapper-following rule and factory uses it. Explicit project specs remove overridden names from lower-priority entries while preserving unrelated aliases. Shared specs compare option shapes for overlapping names, treating omitted flag lists as empty, while network policy still compares its full approved name set. Duplicate names and contradictory shared shapes throw. Utility paths match by basename even with only built-ins; builtin specs require exact names. Its public `TransparentWrappersBindingContext` requires only `settings` and `sourceCode`, so pack rules can use the identical resolver. Tables are not mutated.

The returned rule is built with `defineShellRule` (through the internal `createRule`, which adds its docs URL), so it declares `meta.languages: ["sh/sh"]`; it takes no options. Its return type is the public `ShellRule`, so a pack's emitted declarations name only this plugin, never `@eslint/core`. Its `meta.docs.url` defaults to `docs/wrapper-rules.md` and its `meta.docs.description` to a sentence naming the policy; a pack's `docs` overrides either, so the link in a lint report can lead to the pack's own documentation. A static command word containing a slash matches a configured name by its basename, for listed commands and for every wrapper followed (`/usr/bin/curl` is `curl`; `/usr/local/bin/retry curl x` is wrapped), so a path cannot bypass the policy. Utility wrappers run by path are followed under the named wrapper's spec; a spec with `shellBuiltin: true` instead requires an exact name and never gains a path spelling through basename matching. It reports `unwrappedCommand` on a listed command whose `resolveArgv0` chain (default transparent wrappers, plus the bound wrapper, plus each subcommand-restricted command modeled as a wrapper whose "wrapped word" is its subcommand) has no wrapper name before it. Nothing unknowable is guessed: a chain that stops at a dynamic word or an undeclared flag before a listed command, or a non-static subcommand, does not report. `sh/require-network-wrapper` is the built-in instance: its options (`wrapper`, `commands`, `additionalCommands`) produce a factory config per file, the wrapper coming from the shared `settings: { sh: { networkWrapper: 'with-retry' } }` or the local rule option (disagreeing values throw; see RULES.md), and with neither it registers no listeners. Its `wrapper` option also accepts the JSON-expressible `WrapperSpec` fields, so a wrapper's flag shape can be declared in config.

## `@eslint-sh/ast-services`

Same `sh-ast` parser, non-lint jobs. ESLint's fix model is text-range patches; whole-file reprinting and harvest jobs fight that grain, so they live here.

The project grammar vocabulary (`ShellDialect`, default `bash`) and its mapping to upstream numeric variants have one canonical source under `shared/`. Builds materialize that source into each consumer and compile package-local modules. The plugin and ast-services therefore share one maintained mapping without a runtime dependency on each other or on an unpublished workspace package. Ast-services depends only on `sh-ast`, with no ESLint dependency; the same module is available to the command harvest when that feature lands. `format` and `createEditor` accept `dialect` and `filename`, reject removed `Variant`/`Filename` names, and keep raw upstream vocabulary unchanged on `./syntax`.

Deliberate runtime errors carry stable `ESLINT_SH_` codes. Plain failures retain native error prototypes; named classes carry structured data. Configuration messages identify the actual option/setting path and received value. Dependency errors are explicitly wrapped or passed through per entry point; syntax and resource diagnostics never become configuration errors. The canonical list lives in `packages/eslint-plugin/docs/error-codes.md`.

```ts
// Formatting — thin wrapper over mvdan's printer, exposed through our shim (M3).
// Decision: re-expose the printer ourselves rather than delegate to prettier-plugin-sh;
// we already ship the WASM, delegation would add a prettier dependency for no capability,
// and print options then version-lock to our pinned mvdan/sh. Document parity/differences
// with prettier-plugin-sh in the README instead.
// FormatOptions = sh-ast's PrintOptions plus project `dialect?: ShellDialect` and `filename?: string`. A syntax error
// throws FormatSyntaxError (UTF-16 offset/line/column); formatting never returns partial output.
export function format(text: string, options?: FormatOptions): string;

// Command/dependency harvest — the library behind command-usage rules, exposed directly
// because CI systems want the inventory itself, not lint findings about it.
export interface CommandUsage {
  name: string;
  node: ShNode;
  dynamic: boolean;
  viaWrapper?: string;
  argv0Chain: string[];
}
export function harvestCommands(text: string, options?: ParseOptions): CommandUsage[];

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
  options?: EditorOptions, // { dialect?: ShellDialect; filename?: string }, comments always kept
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
