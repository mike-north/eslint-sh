# eslint-sh Architecture

Load-bearing claims below were verified against live sources and a working prototype on ESLint 10.7.0 / mvdan/sh v3.13.1; the prototype's parser bridge is now the standalone `sh-ast` package. Claims that are design decisions rather than facts are marked as such.

## Scope

This document defines the architecture of the eslint-sh language plugin: how shell source becomes an ESLint-lintable tree, the serialization contract between the Go parser and JavaScript, how synchronous parsing is achieved, and the invariants rules can depend on. Package layout lives in `PACKAGES.md`, the rule catalog in `RULES.md`, shipped and planned work in `ROADMAP.md`.

## Faithful parser boundary

The [fenced ecosystem map in AGENTS.md](../AGENTS.md#ecosystem-map) governs
layer responsibilities and dependency direction. ESLint consumes syntax directly
from `sh-ast` and interpretation directly from `sh-analysis`; neither plugin
package forwards those public surfaces.
The TypeScript library surface is pre-1.0, so necessary changes may hard break
without compatibility aliases or migration support. Interpretation lives in the
independent `mike-north/sh-analysis` repository, published as the npm package
`sh-analysis`.

The plugin consumes the standalone `sh-ast` syntax API, including its public traversal and current-tree printing operations. The prototype and early bridge measurements below record how the design got here; their typedjson and parser-owned normalization contract is superseded by this boundary.

The shebang rules read the kernel's interpreter header from the physical source. Shell syntax treats the header as a comment. Its interpreter argument follows the kernel protocol and, for an absolute `env` path, GNU env's argument grammar. Interpreter recognition and shebang option checks share that reading, including physical LF and NUL boundaries and any carriage returns the kernel passes through.

Parsing preserves upstream fields and positions. ESLint-specific lowercasing, UTF-16 ranges/locations, nil-slice normalization, child enumeration, and synthetic views for auxiliary structs belong to `src/language/syntax-view.ts` in this repository. Real view nodes retain their original syntax association without mutating the syntax tree. Bounds come from `parseWithPositionsSync`'s separate `PositionSnapshot`, observed in bulk during the original parse. Projection queries that snapshot once per real node and never invokes live `nodePos`/`nodeEnd` operations. The snapshot belongs to the original source and raw-node identities; missing observations are errors, not a reason to fall back to current-tree operations. Later raw edits do not update this source view. Public `nodePos` and `nodeEnd` continue to observe edited syntax independently. Empty source uses a whole-source fallback when upstream bounds are invalid. Auxiliary view spans cover their children, or inherit an enclosing span if they have none; they are not upstream Nodes. One adaptation is deliberate: the parser treats only `\n` as a line break, so on CRLF input a line-final unbraced `ParamExp` or word-final `Lit` includes the `\r` of the `\r\n` in its bounds and value (`ls $z\r\n` puts `$z` at `[3,6]`), which sh-ast passes through faithfully (mike-north/sh-ast#59). The view ends any real node whose observed end falls between that `\r` and its `\n` one character earlier, drops the `\r` from that node's text fields, and `resolveWord`, the command-site index and the `ShellSourceCode` word and command helpers drop it from a static resolution of such a word, so a CRLF file lints, reports and fixes exactly like its LF equivalent. The raw syntax records and their positions are untouched.

`SourceCoordinates` maps UTF-8 boundaries to JavaScript UTF-16 indices and derives columns from source line starts, including CRLF and multibyte text. Off-boundary offsets are errors, never silently rounded. Parser diagnostics use the same conversion. `ShellLanguage` opts into comments and maps its string dialect labels to the parser's named numeric constants. Recovery stays disabled. `ShellSourceCode` walks the consumer's schema-derived visitor relationships for comments and selectors, with no assertion that this is upstream Walk ordering or control flow.

The `ShellSourceCode.resolveWord` method accepts a parsed lint Word, recovers its original syntax identity, and delegates to `sh-analysis`. Synthetic or fabricated view nodes are rejected. The method defaults to command-argument context for `CallExpr.args` and conservative analyzer defaults elsewhere; explicit options override that policy. `resolveWordText` is exactly its static text or `null`. Raw `resolveWord` comes directly from `sh-analysis` for syntax records. A custom rule therefore keeps using lowercase lint fields and source spans while the parser remains independent of ESLint.

Built-in rules use the language layer's position-aware word resolver. It derives analyzer options from the word's parent, including declaration options, assignment values, conditional operands, redirect targets, and array members. It uses the selected source dialect where it can establish filename-generation rules. The analyzer still owns interpretation and uncertainty. Repository lint checks require built-in rules to use the shared resolver rather than a context-free API. The language passes the selected dialect to all analysis calls, treating Bats as Bash. The command inventory provides per-argument facts in the original argv order. Rules use field bounds and known literal edges to decide which diagnostics and edits are justified. Heredoc words suppress filename and brace expansion.

A rule that prints an edit works on an independent copy of the original syntax, never on the original records. `ShellSourceCode#getEditableSyntax(node)` returns `structuredClone` of the record `getSyntax(node)` returns. sh-ast 0.7.0 documents and tests ordinary `structuredClone` as the supported way to make an independent editable copy of a syntax subtree (sh-ast README, "Editing and printing"; mike-north/sh-ast#41), so the copy needs no second parse. The original lint tree, its parse-time position snapshot, its cached traversal and the view-aware helpers all stay tied to the original source. A copy's position fields keep their original values and the copy has no entry in the snapshot, so the original view node, not the copy, says which source range a fix replaces. `ShellSourceCode#getPrintedReplacement(node, edited, options)` prints the edited copy with `printSync` and pairs it with that range: `node.range` for every printable root, or the whole text for a `File` root, which allows whole-file regeneration. A subtree replacement requires the parse-time range to cover its original heredocs and each edited heredoc to correspond to one within that range. A command replacement cannot cross a heredoc header owned by an enclosing statement. A `File` root can cover deferred heredocs outside a subtree. Both subtree and whole-file replacements are refused when carriage returns may affect a heredoc, since the parser can normalize them and change its boundary. The guard uses the parser’s redirect positions and conservatively checks the rest of the source when no body extent is available. A replacement also requires equal carriage-return positions in the original range and the printed output, including for quoted words. It rejects a non-printable root and non-UTF-8 printer output (`Uint8Array`) with `TypeError` rather than decoding bytes lossily. For a `Stmt` root it prints without the statement's own comments, which lie outside the statement's range, and restores the `;` terminator that the printer leaves to the enclosing list, so the text matches exactly what the range covers. Printed output starts at column 0 with upstream indentation, so replacing a multi-line nested root keeps shell meaning but may change formatting. `Word` and `WordPart` roots are the surgical choice. Re-indenting printed output to the original column is deliberately not attempted, because heredoc bodies make naive re-indentation unsafe. Printed output is reparsed and linted again before considering a fix stable. Neither the printer nor the language adapter gains a second normalization mode.

The parser's public walker uses ordinary mutable TypeScript arrays. Callback field edits, replacement of later existing child slots, pruning, synchronous boolean callbacks and reentrant walks are supported. Each active list captures its initial array reference and length: later existing slots are read live, appended elements are not visited by that active list, and replacing the owner's array field does not retarget it. Rules must not rely on Go slice capacity, resliced or shared backing storage, or retained pointers to Comment value slots. Every index within an active list's captured extent must remain present: edits that create holes or shrink below that extent are outside the supported contract, without an automatic rejection policy. Removing appended slots beyond the captured extent is permitted. Dense slot replacement or reordering follows live reads and may revisit a moved object; traversal does not promise unique-object visitation. Ordinary JavaScript aliases remain live. A rule can instead build a replacement list and assign it as a field, or collect structural edits for application after the walk. The printed-fix acceptance rule changes an ordinary quoted-text field within this supported boundary.

## Environment facts (verified 2026-07-15)

ESLint's languages API has been stable since v9.7.0 and is documented at https://eslint.org/docs/latest/extend/languages. The current release line is v10 (v10.7.0 at time of writing), and **ESLint v9.x reached end of life on 2026-08-06**. eslint-sh should therefore develop and test against v10, with a peer range of `>=9.7.0` only if CI actually exercises 9.x; otherwise declare a v10-only range honestly. ESLint v10.2.0 added `meta.languages` on rules, letting a rule declare which languages it supports and making ESLint error when a rule is applied to the wrong language — every eslint-sh rule must declare `meta.languages: ["sh/sh"]` (namespace `sh`, see PACKAGES.md), enforced mechanically as required in "Missing `language: 'sh/sh'`" below. **Decision: the peer range is `^10.2.0`, not `^10.0.0`,** because that check is what turns a config missing `language: "sh/sh"` into a clear config-time error instead of a misleading JS `Parsing error`. Verified against real installs: ESLint 10.0.0, 10.0.3 and 10.1.0 silently ignore `meta.languages` (the rule runs on `js/js` and a `.sh` file gets `Parsing error: Unexpected token [`), while 10.2.0 and 10.7.0 refuse the config with `The following rules do not support the language "js/js"` (https://github.com/mike-north/eslint-sh/issues/79). Both published packages declare the identical range (enforced by syncpack), and each package's ESLint dev dependency must stay inside it (`scripts/eslint-peer-range.test.mjs`). CI runs a single ESLint version; if a CI matrix across ESLint versions is ever added, revisit the range against this rule.

On the parser side, the official `mvdan-sh` npm package (GopherJS build) is **archived**; mvdan/sh's README now directs users to `sh-syntax`, a WASM build maintained by the un-ts org (also behind prettier-plugin-sh). `sh-syntax` 0.6.0 tracks mvdan/sh v3.13, which follows Bash 5.2, adds experimental zsh and bats variants, and — breaking change worth knowing — turned `LangVariant` values into bit flags in v3.13, changing every enum value.

## The decisive finding: sh-syntax's serialization is unusable for linting

This was the single most important verification. sh-syntax's Go side serializes the parsed `*syntax.File` with plain `encoding/json`. Go's `encoding/json` gives no type discriminator, and mvdan's nodes reached through interface-typed fields (`Stmt.Cmd syntax.Command`, `Word.Parts []syntax.WordPart`, …) serialize to **only their position fields**. Verified concretely: `await parse('echo hi')` via sh-syntax 0.6.0 returns a `Stmt` whose `Cmd` is `{Pos, End}` — no `CallExpr`, no args, no `"echo"` anywhere in the output.

This is invisible to sh-syntax's only serious consumer, prettier-plugin-sh, because printing happens _inside_ Go; the JS side never reads the tree. For a linter the tree is the entire product, so sh-syntax as published cannot be the bridge.

mvdan/sh already ships the correct answer: the `syntax/typedjson` package (what `shfmt --to-json` uses), which encodes a `"Type"` discriminator wherever the static type is an interface, plus `Pos`/`End` objects with `Offset`/`Line`/`Col` on every node.

**Decision:** the project owns a small Go→WASM shim (≈60 lines of Go in the prototype) that calls `syntax.NewParser(KeepComments(true), Variant(...)).Parse(...)` and `typedjson.Encode`. The shim now lives in the `sh-ast` repository. Owning the interchange contract end to end lets the project pin the exact mvdan/sh version in `go.mod` (a semver-visible fact, important for attestation-minded consumers) and expose the printer alongside the parser.

## Serialization contract

The shim returns a single JSON document per parse:

```json
{ "file": { "Type": "File", "Pos": {...}, "End": {...}, "Stmts": [...] } }
{ "parseError": { "message": "b.sh:1:10: `then` must be followed by a statement list" } }
```

Facts about the typedjson tree, verified in the prototype:

`"Type"` appears **only** on nodes reached through interface-typed fields (`CallExpr`, `BinaryCmd`, `Lit`, `DblQuoted`, `ParamExp`, …). Nodes whose static type is a concrete struct (`Stmt`, `Word`, `Comment`, `Assign`, `Redirect`, `CaseItem`, …) carry no `Type`. The JS normalizer must inject these from a **static child-type schema**: a table mapping `(parentType, fieldName) → childType`.

Every node carries `Pos` and `End` as `{Offset, Line, Col}`. `Offset` is a **byte** offset. `Line` is 1-based. `Col` is 1-based and counts **bytes**, not characters — this surprised us and means columns need conversion too, not just offsets. Many nodes carry extra named positions (`OpPos`, `ValuePos`, `Semicolon`, `Hash`, …) that are useful to rules but are not child nodes.

Comments are attached to nodes (`Stmt.Comments`, `File.Last`) because the shim parses with `KeepComments(true)`. Comments are load-bearing: disable directives live in them.

### Normalized node shape

The bridge's normalizer converts the typedjson tree into the shape ESLint sees. The transformation, per node:

```
{ type: <Type or schema-injected>,          // nodeTypeKey = "type"
  range: [utf16Start, utf16End],            // code.slice(range[0], range[1]) === node text
  loc: { start: {line, column}, end: {line, column} },   // 1-based, UTF-16 columns
  <fieldName lowercased>: <child | scalar>, ... }
```

Byte→UTF-16 conversion is a single pass over the source building a byte-boundary → UTF-16-index map; columns are derived as `utf16Index − utf16IndexOfLineStart + 1`. The prototype verifies with emoji and accented text that `code.slice(start, end)` reproduces node text exactly and that autofixes applied after multibyte content land at the right characters. Multibyte fixtures (emoji, CJK, combining characters) are a permanent part of the test suite; any range bug here silently corrupts autofix output.

Invariant to state and test: every byte offset the parser emits falls on a UTF-8 code-point boundary (the map throws otherwise), and normalized `range`s nest properly (child ranges within parent ranges) for command/expression children. The one documented exception, verified while hardening the parser bridge: mvdan attaches a statement's *leading* comments to that statement's node (`Stmt.Comments`), but the statement's own `Pos`/`End` cover only the command itself, not the leading comment — so a `Comment` child's range can precede its parent `Stmt`'s range entirely. Consumers walking the tree for range-based work should not assume comment children nest.

### The schema table is generated, not hand-written

The static child-type schema and the `visitorKeys` table are two projections of the same information: mvdan/sh's node struct definitions. The prototype hand-wrote a subset and was immediately punished — a 700-line fixture hit `DeclClause.Variant` (a `*Lit`) that the hand-written table missed and normalization threw. **Decision:** a small Go generator (`go/types` over the `syntax` package, or parsing `syntax/nodes.go`) emits both tables as checked-in, diff-reviewable JS. The generator runs when bumping the mvdan/sh version, and a golden test parses a kitchen-sink fixture exercising every node type to catch drift.

## Synchronous parse: solved, two mechanisms

ESLint's `Language.parse()` is synchronous, and sh-syntax's public API is async-only — this was flagged as the top design risk. It dissolves, for two independent reasons verified in the prototype:

First, the only genuinely async steps in a WASM bridge are loading the bytes and instantiation. In Node both have synchronous forms: `fs.readFileSync` plus `new WebAssembly.Module(bytes)` / `new WebAssembly.Instance(module, importObject)`. Node imposes no size limit on synchronous compilation (the 4 KB limit is a browser main-thread restriction).

Second, the actual parse call is synchronous either way. Two viable ABIs were considered:

- **syscall/js** (what the prototype used, since replaced): Go registers a global function via `js.FuncOf`; after `go.run(instance)` starts the runtime, JS calls it synchronously and gets the JSON string back synchronously. Simple, no manual memory management.
- **Linear-memory exports** (what the shipped bridge uses, per sh-syntax's `process` export pattern): `alloc`/`process`/`free` WASM exports (`go:wasmexport`, not `syscall/js`) with pointer passing and `TextDecoder`. More code, but the real motivation turned out to be architectural clarity and avoiding `syscall/js`'s reflective JS↔Go value bridge for its own sake — profiling found this switch alone was *not* the dominant latency fix (see Performance); a `reflect.StructOf` caching fix in the AST encoder was.

Either ABI reuses the same lazily-instantiated instance across parses — unlike sh-syntax, which re-instantiates a fresh Go/WASM instance per call — verified for both.

Initialization strategy: instantiate lazily-synchronously on first `parse()` in Node. For environments where sync instantiation is unavailable (browser main thread), the module can instead instantiate at load time with top-level `await` in ESM — after which `parse()` is still synchronous. Browser support is explicitly deferred (open question below); ESLint itself runs in Node, as do editor integrations.

## Parse errors and dialects

Parse failures return `{ok: false, errors: [...]}` from `Language.parse()`; ESLint surfaces them as fatal messages. mvdan's errors carry precise positions (verified: `b.sh:1:10: `then` must be followed by a statement list` reported at the right location). `recoverErrors` (parser option for best-effort recovery) is off by default — a convention/contract linter should not lint half-understood trees; revisit for editor scenarios.

Unicode source characters, including U+0080 and U+0081, are preserved by the parser in words, quotes, comments and here-documents. `Language.parse()` and sh-codemod's independently maintained `format` and `createEditor` rely on the parser's complete tree; they do not substitute characters or compare alternate prints before parsing.

The parser enforces a fixed native node-nesting budget of 128 units. A `ShParseMaxDepthError` returns no partial tree or positions. `Language.parse()` presents it as a fatal resource-limit diagnostic at 1:1, not as a parser runtime failure, and the same parser remains usable for later files. sh-codemod's `format` and `createEditor` propagate that typed refusal unchanged. Flat comment runs, command lists, pipelines and left-associative arithmetic chains are parsed without a per-link nesting charge. Grammar-nested sequences, including elif ladders and right-associative arithmetic, remain subject to the budget. This is an empirical budget for ordinary caller stacks, not a guarantee for arbitrary process resource use or caller-constructed trees.

`languageOptions.dialect` retains string labels (`"bash"`, `"posix"`, `"mksh"`, `"bats"`, `"zsh"`) and maps them to named constants exported by the pinned parser. The plugin never embeds numeric variant values. zsh is documented as experimental upstream and marked experimental in our schema.

A verified nuance worth stating loudly: dialect selection changes grammar acceptance only where _syntax_ differs. `declare -A m` parses fine in **posix** mode — it's just a command named `declare` there. And bash mode happily parses `mapfile`, `declare -A`, and other bash-4+ features regardless of what bash version will run the script. **The parser enforces no version constraints whatsoever.** Version compatibility (the bash-3.2 pack) is entirely a rule-layer concern driven by `languageOptions.minBashVersion`, as anticipated at design time; the prototype double-confirmed it.

`languageOptions` schema (validated in `validateLanguageOptions`, unknown keys silently ignored per ESLint contract):

```ts
interface ShellLanguageOptions {
  dialect?: 'bash' | 'posix' | 'mksh' | 'bats' | 'zsh'; // default "bash"
  minBashVersion?: string; // e.g. "3.2", "4", "5.2" — consumed by rules, not the parser
}
```

## SourceCode and Language objects

`ShellLanguage` and `ShellSourceCode` are type-only public exports. `plugin.languages.sh` is the single runtime language handle; ESLint constructs and supplies the per-file source instance to rules. Construction remains internal, with no factory or alternate public handle.

`ShellSourceCode` extends `TextSourceCodeBase` from `@eslint/plugin-kit` (0.7.2). Note the base class does **not** implement `traverse()` — it throws `Not implemented` (verified) — so we implement it, yielding `VisitNodeStep` objects (phase 1 enter / 2 exit) exactly as `@eslint/json` does. We implement the recommended extras (`lines`, `getParent`, `getAncestors`, `getText`) and both strategic optional members:

`getDisableDirectives()` recognizes `# eslint-disable-next-line rule-a, rule-b -- justification` (and `-line`, `-disable`, `-enable` variants) in comment nodes, gathered by walking the AST (the consumer's schema-derived `walkShell`) and parsed with `@eslint/plugin-kit`'s `ConfigCommentParser` — the same building blocks `@eslint/json`'s `JSONSourceCode` uses. Verified end-to-end against a real `Linter.verify()`: suppression works through ESLint's native machinery, and `linterOptions.reportUnusedDisableDirectives` reports unused directives with no extra work from us — the "for free" claim is real. The directive prefix is configurable (`languageOptions.directivePrefix`) but defaults to the ESLint-conventional spelling (`"eslint"`).

The opt-in `sh/require-disable-justification` processor reports missing reasons at disable
comments. It uses the ordinary shell source built for the unchanged block, so the selected
dialect, directive prefix, and parser coordinates apply. It appends its own errors in
`postprocess`, after ESLint has applied directives and computed unused-directive reports
and fixes. A policy directive cannot suppress the processor's finding or be counted as used
because of it. An optional processor factory selects exact rule IDs and literal prefixes
ending in `*`.

`getInlineConfigNodes()` / `applyInlineConfig()` are supported so consumers can _choose_ to honor or forbid whole-file inline rule config (a bare `# eslint rule-a: "error"` comment). **Verified against a real `Linter.verify()` run (`eslint@10.7.0`, both the built-in JS language and this one): `linterOptions.noInlineConfig: true` suppresses this whole-file inline config _and_ per-line disable directives together, not independently.** ESLint core gates both on the same flag in its own `lib/linter/linter.js` (`commentDirectives = options.allowInlineConfig && !options.warnInlineConfig ? getDirectiveCommentsForFlatConfig(...) : []`) before a language's `SourceCode` is ever consulted about which comments stay active — no `SourceCode` implementation can make per-line disables survive `noInlineConfig: true`. `noInlineConfig` cannot split the two (https://github.com/mike-north/eslint-sh/issues/22). A consumer who genuinely needs "forbid whole-file config, keep per-line disables" for untrusted/machine-generated scripts would need a custom `Linter` wrapper that post-processes `getDisableDirectives()`/`applyInlineConfig()` results itself, outside what this package's `SourceCode` alone can express.

`ShellLanguage` declares `fileType: "text"`, `lineStart: 1`, `columnStart: 1`, `nodeTypeKey: "type"`, the generated `visitorKeys`, `validateLanguageOptions`, `parse`, and `createSourceCode`.

`matchesSelectorClass` exposes selector classes so rules and end users can write esquery selectors against shell trees. Class set: `:command` (`CallExpr` with nonempty `args`, exactly calls with command sites; `FOO=1` is excluded, while `FOO=1 jq .` and dynamic invocations match; select `CallExpr` directly for every call), `:loop` (For/While — the AST's own node names are `ForClause`/`WhileClause`, not bare `For`/`While`; `CStyleLoop` is `ForClause.loop`'s nested arithmetic header, not itself a loop statement, so it is excluded), `:conditional` (If/Case, i.e. `IfClause`/`CaseClause`), `:expansion` (ParamExp/CmdSubst/ArithmExp/ProcSubst), `:quoted` (SglQuoted/DblQuoted), `:function` (FuncDecl). Selector-first rule authoring (`CallExpr[args.0.parts.0.value='jq']`-style) is a headline feature and has its own docs page with a cookbook (`packages/eslint-plugin/docs/selectors.md`).

## Missing `language: 'sh/sh'` (verified 2026-11-02 against ESLint 10.7.0)

A config entry that matches shell files but omits `language: 'sh/sh'` is the worst failure path in the product: the resulting error does not point at the cause. The shipped presets carry the key (PACKAGES.md, "Shared config shape"), which prevents the failure for users who extend them. Users who write their own entry can still omit it. These findings bound what the project can do about that. Each was checked against ESLint 10.7.0's source and a real `Linter.verify()` run.

1. **Plugin-side detection is impossible. Do not retry it.** Without a `language` key, the entry resolves to ESLint's default language, `@/js` (reported as `js/js`), and none of this plugin's code runs for that file. Every `Language` hook (`parse`, `createSourceCode`, `validateLanguageOptions`, `normalizeLanguageOptions`, `defaultLanguageOptions`, `matchesSelectorClass`) lives on the _selected_ language object, which is ESLint's JavaScript language here. Plugin `meta` carries only `name`, `version` and `namespace`. ESLint offers plugins no config-load hook. Rules cannot fill the gap either. A rule runs only after the JavaScript parser has accepted the file, which a shell script almost never passes, and when no `sh/*` rule is enabled none of the plugin's code is reached at all. No rule-level or plugin-level runtime check can detect the missing key or explain it to the user.
2. **`meta.languages` is the mitigation the project controls.** On ESLint ≥10.2, enabling a rule that declares `meta.languages: ["sh/sh"]` on an entry whose language resolved to `js/js` throws a config error naming each offending rule: `Key "rules": The following rules do not support the language "js/js": - "sh/<rule>"`. The CLI exits with code 2. The check is `doesRuleSupportLanguage` in ESLint's `lib/config/config.js`.
3. **`"sh/sh"` is safe to hardcode.** When matching a rule's `meta.languages` entry, ESLint accepts both the config's plugin key and the plugin's `meta.namespace` as the plugin part. A rule declaring `"sh/sh"` therefore still matches when a consumer registers the plugin as `plugins: { shell: sh }` and writes `language: 'shell/sh'`. Declare exactly `"sh/sh"`, not the `"sh/*"` wildcard: the wildcard would silently approve any language the plugin adds later, before anyone has checked that the rule works on it.
4. **The diagnostic has a hole.** ESLint checks `meta.languages` only for rules that are _enabled_ on the entry. An entry with `plugins` and `files` but no `sh/*` rules, or with every `sh/*` rule set to `"off"`, gets no config error. ESLint parses the shell file as JavaScript and reports a raw `Parsing error` (for example `Parsing error: Unexpected token [` on `if [ -n "$x" ]; then …`). Separately, an entry that keeps `languageOptions: { dialect: … }` but omits `language` crashes with `Key "languageOptions": Unexpected key "dialect" found.`, because JavaScript's language options reject the key. That crash happens whether or not any rule is enabled. `meta.languages` covers neither case, so user-facing troubleshooting documentation is required, not optional.
5. **Ecosystem prior art.** Of four surveyed language plugins (`@eslint/json`, `@eslint/css`, `@eslint/markdown`, `@html-eslint/eslint-plugin`), none attempts plugin-side detection, which is consistent with finding 1. Only `@eslint/json` declares `meta.languages` on its rules. Only `@eslint/markdown` bundles `language` in a preset. eslint-sh does both.
6. **Version floor.** `meta.languages` requires ESLint ≥10.2.0. On 10.0 and 10.1 the key is inert, ESLint does not validate it, and the finding-2 diagnostic does not appear. The declared peer range is therefore `^10.2.0` (decision in "Environment facts" above), so every supported install gets the diagnostic. Users on an unsupported 10.0 or 10.1 install get only the troubleshooting documentation below.

Requirements that follow:

- **Every rule declares `meta.languages: ["sh/sh"]`, and the repository enforces it mechanically.** A per-rule convention erodes one omission at a time. Some mechanism must make a registered rule that lacks the exact declaration fail the repository's gate (build, check or test) before release. This spec states the requirement, not the mechanism. A typed rule factory, a registry-wide test and a lint rule are all acceptable. The mechanism chosen is the public `defineShellRule` (PACKAGES.md, "Rule-authoring helper"): every built-in rule is built with it, it is the only code that sets the field, and third-party rule packs use the same helper, so they get the declaration without writing it. A registry-wide test (`rule-languages-contract.test.ts`) checks the outcome independently of the helper.
- **User-facing troubleshooting documentation covers both failure modes.** The plugin cannot explain these failures at runtime (finding 1), so the shipped docs must. There must be one entry per symptom, each titled by what the user sees. One covers the misleading `Parsing error` reported when a shell file routes to the JavaScript parser. The other covers the `Unexpected key "dialect"` crash. Each entry names the missing `language: 'sh/sh'` key as the cause and gives the fix: add `language: 'sh/sh'` to the entry, or extend a shipped preset, which carries it.

## Performance (measured)

Prototype numbers on a 700-line bash fixture, warm instance: wasm call (parse + typedjson encode + string marshal) 280 ms producing 881 KB of JSON; `JSON.parse` 16 ms; normalization 21 ms. The prototype's hypothesis was that this was overwhelmingly the syscall/js string return path (wasm_exec marshals strings expensively) plus the verbose position encoding.

**That hypothesis was wrong, and profiling the actual Go-side cost found the truth.** Switching the return path to linear memory + `TextDecoder` alone (sh-syntax's `process` export pattern) made *no measurable difference* — a like-for-like comparison of the old syscall/js ABI and the new linear-memory ABI, same machine, same fixture, both landed at ~91-92 ms for the wasm call. The actual dominant cost, found by timing each stage inside the Go call itself: mvdan/sh's own parse, <1 ms; `typedjson.Encode`, ~75-90 ms of the ~90 ms total. Inside `typedjson.Encode`, the cost is `reflect.StructOf` — called once per **node instance** (thousands, for a 700-line fixture) to rebuild an identical synthetic struct shape for a given node **type**, rather than once per type. `internal/nodeencode`, in the sh-ast repository's shim, is a performance fork of typedjson's encode path that caches this shape per source `reflect.Type`; that cache alone cut the wasm call from ~90 ms to ~24 ms (encode ~14 ms of that, down from ~75-90 ms). A hand-rolled envelope wrap (skipping a redundant `encoding/json.Marshal` re-compaction of the already-encoded, ~900 KB AST) shaved the remaining ~9 ms. Net: **~97 ms → ~29 ms end-to-end warm `parseSync`** (p50, 700-line fixture, Apple M-series) — meeting the ≤30 ms target, landed via the linear-memory ABI switch (a real, if not dominant, contributor and a worthwhile simplification over syscall/js in its own right) plus the reflection-caching fix profiling actually called for. Compact position arrays (`"P":[off,line,col]`) were evaluated but not needed once the encode-side fix landed, and were not implemented, to keep the change's blast radius smaller.

Binary size: standard Go still emits ~4.1 MB (unaffected by either fix above — the transport and encoding changes don't touch what's statically linked). TinyGo, evaluated for its ~4x smaller runtime (sh-syntax's TinyGo build is ~720 KB), **cannot run this shim**: `reflect.StructOf` (used by both `nodeencode` and upstream `typedjson`) compiles under TinyGo without error but panics at runtime — `unimplemented: reflect.StructOf()` — confirmed against TinyGo 0.41.1, exactly the risk open question 2 flagged ("test, don't assume"). The fallback `wasm-opt -Oz` (binaryen, version-pinned for reproducibility) gets ~4.09 MB → ~3.82 MB, a ~7% reduction, well short of the 1.5 MB stretch target; see open question 2's updated verdict.

## Dependency direction and the consumer boundary

eslint-sh contains zero consumer-specific concepts. Where a consumer needs project-specific semantics (how dependencies are declared in a script, which wrapper must guard network calls), eslint-sh exposes a generic extension point — an interface plus rule options — and the consumer binds it in their own rule pack. The concrete extension points are specified per-rule in `RULES.md`. Test for the boundary holding: eslint-sh's repo should never need to change when a downstream convention changes.

## Open questions

1. **Browser/worker story.** Sync instantiation is Node-only on the main thread. Options: top-level-await ESM init, or don't support browsers. Current position: Node-only, documented.
2. **TinyGo. Resolved: cannot be used.** Confirmed by actually building and running the shim under TinyGo 0.41.1 (not just reading its docs): the shim — both `internal/nodeencode` and, identically, upstream `typedjson`, since both call `reflect.StructOf` — compiles cleanly under `tinygo build -target=wasm` (TinyGo produced a 1.72 MB binary, ~2.3x smaller than standard Go's ~4.1 MB) but panics at runtime the instant the encoder runs: `panic: unimplemented: reflect.StructOf()`. TinyGo's reflection support does not implement dynamic struct construction, and there is no compile-time diagnostic for this — it is a silent runtime trap, exactly why this had to be tested rather than assumed. Rewriting the AST encoder to avoid `reflect.StructOf` entirely (e.g. a fully static, generated, non-reflective marshaler per node type) would be a much larger undertaking and carries real correctness risk across mvdan/sh's several dozen node types; not pursued here. Fallback taken: `wasm-opt -Oz` (binaryen, pinned in CI) on the standard Go build, ~4.09 MB → ~3.82 MB (~7%). The 1.5 MB target is not met by either path currently available; revisit only if a non-reflective encoding strategy becomes worth the investment (e.g. if install size becomes a concrete adoption blocker).
3. **Extra-position exposure. Resolved (issue #109): on demand, not on the view.** Named token positions (`OpPos`, `ValuePos`, `Semicolon`, …) stay off the lint view so its nodes stay small. A rule reads them from the original record with `ShellSourceCode#getSyntax(node)` and converts them with `#getIndexFromSyntaxPos(pos)` / `#getLocFromSyntaxPos(pos)`. Those convert through the file's one `SourceCoordinates` index, the one projection built, and throw `RangeError` for invalid, recovered or overflowed positions and non-boundary offsets rather than rounding. `#getViewNode(record)` maps a record back to its view node. Conversion is a `ShellSourceCode` method, not a free export, because a byte position is only meaningful against the exact source it was parsed from; positions of an edited or copied tree are out of scope.
4. **Token API.** ESLint's rule ecosystem often uses `getFirstToken`/`getTokenBefore`. mvdan doesn't expose a token stream; decide whether to synthesize a minimal token view or document its absence (current position: document the absence; ranges + `getText` cover most needs).

## Command inventory completeness

`ShellSourceCode.getCommandInventory()` maps the analysis inventory to original
ESLint nodes and UTF-16 spans, retaining both represented `commands` and
`uncertainties`. Function context frames carry a frozen `names` array in
declaration order. An anonymous function has an empty `names` array. Opaque
Zsh subscript patterns are observations about missing interpretation, not
invented parser errors or synthetic hidden commands.
`no-dynamic-invocation` reports opaque executable text even inside an allowed
dispatcher function. `no-unused-declarations` reports and deletes nothing when
uncertainties exist. Known-command rules and dependency harvesting retain known
observations; the internal harvest carries uncertainties alongside its map.
Plugin and umbrella syntax forwarding subpaths are removed; raw syntax and
analysis are imported from their owning packages directly.
