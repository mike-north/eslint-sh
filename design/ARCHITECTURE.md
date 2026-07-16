# eslint-sh Architecture

Status: draft v0.1 · 2026-07-15 · All load-bearing claims below were verified against live sources and a working spike on ESLint 10.7.0 / mvdan/sh v3.13.1, since productized as `packages/bridge` (the standalone spike directory no longer exists in this repo). Claims that are decisions rather than facts are marked as such.

## Scope

This document defines the architecture of the eslint-sh language plugin: how shell source becomes an ESLint-lintable tree, the serialization contract between the Go parser and JavaScript, how synchronous parsing is achieved, and the invariants rules can depend on. Package layout lives in `PACKAGES.md`, the rule catalog in `RULES.md`, sequencing in `MILESTONES.md`.

## Environment facts (verified 2026-07-15)

ESLint's languages API has been stable since v9.7.0 and is documented at https://eslint.org/docs/latest/extend/languages. The current release line is v10 (v10.7.0 at time of writing), and **ESLint v9.x reaches end of life on 2026-08-06** — three weeks from now. eslint-sh should therefore develop and test against v10, with a peer range of `>=9.7.0` only if CI actually exercises 9.x; otherwise declare `^10.0.0` honestly. ESLint v10.2.0 added `meta.languages` on rules, letting a rule declare which languages it supports and making ESLint error when a rule is applied to the wrong language — every eslint-sh rule should declare `languages: ["sh/sh"]` (namespace `sh`, decided in PACKAGES.md).

On the parser side, the official `mvdan-sh` npm package (GopherJS build) is **archived**; mvdan/sh's README now directs users to `sh-syntax`, a WASM build maintained by the un-ts org (also behind prettier-plugin-sh). `sh-syntax` 0.6.0 tracks mvdan/sh v3.13, which follows Bash 5.2, adds experimental zsh and bats variants, and — breaking change worth knowing — turned `LangVariant` values into bit flags in v3.13, changing every enum value.

## The decisive finding: sh-syntax's serialization is unusable for linting

This was the single most important verification. sh-syntax's Go side serializes the parsed `*syntax.File` with plain `encoding/json`. Go's `encoding/json` gives no type discriminator, and mvdan's nodes reached through interface-typed fields (`Stmt.Cmd syntax.Command`, `Word.Parts []syntax.WordPart`, …) serialize to **only their position fields**. Verified concretely: `await parse('echo hi')` via sh-syntax 0.6.0 returns a `Stmt` whose `Cmd` is `{Pos, End}` — no `CallExpr`, no args, no `"echo"` anywhere in the output.

This is invisible to sh-syntax's only serious consumer, prettier-plugin-sh, because printing happens _inside_ Go; the JS side never reads the tree. For a linter the tree is the entire product, so sh-syntax as published cannot be the bridge.

mvdan/sh already ships the correct answer: the `syntax/typedjson` package (what `shfmt --to-json` uses), which encodes a `"Type"` discriminator wherever the static type is an interface, plus `Pos`/`End` objects with `Offset`/`Line`/`Col` on every node.

**Decision:** eslint-sh ships its own small Go→WASM shim (≈60 lines of Go) that calls `syntax.NewParser(KeepComments(true), Variant(...)).Parse(...)` and `typedjson.Encode`. The spike's `main.go` was the working prototype; it now lives on as `packages/bridge/shim/main.go`. We own the interchange contract end to end, we pin the exact mvdan/sh version in `go.mod` (a semver-visible fact, important for attestation-minded consumers), and we can extend the shim later to expose the printer for `ast-services`. A parallel good-citizen move is to propose a typedjson mode upstream to sh-syntax; if accepted, adopting it becomes an implementation detail behind our bridge API, not a contract change.

## Serialization contract

The shim returns a single JSON document per parse:

```json
{ "file": { "Type": "File", "Pos": {...}, "End": {...}, "Stmts": [...] } }
{ "parseError": { "message": "b.sh:1:10: `then` must be followed by a statement list" } }
```

Facts about the typedjson tree, verified in the spike:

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

Byte→UTF-16 conversion is a single pass over the source building a byte-boundary → UTF-16-index map; columns are derived as `utf16Index − utf16IndexOfLineStart + 1`. The spike verifies with emoji and accented text that `code.slice(start, end)` reproduces node text exactly and that autofixes applied after multibyte content land at the right characters. Multibyte fixtures (emoji, CJK, combining characters) are a permanent part of the test suite; any range bug here silently corrupts autofix output.

Invariant to state and test: every byte offset the parser emits falls on a UTF-8 code-point boundary (the map throws otherwise), and normalized `range`s nest properly (child ranges within parent ranges) for command/expression children. The one documented exception, verified while productizing the bridge (`packages/bridge`): mvdan attaches a statement's *leading* comments to that statement's node (`Stmt.Comments`), but the statement's own `Pos`/`End` cover only the command itself, not the leading comment — so a `Comment` child's range can precede its parent `Stmt`'s range entirely. Consumers walking the tree for range-based work should not assume comment children nest.

### The schema table is generated, not hand-written

The static child-type schema and the `visitorKeys` table are two projections of the same information: mvdan/sh's node struct definitions. The spike hand-wrote a subset and was immediately punished — a 700-line fixture hit `DeclClause.Variant` (a `*Lit`) that the hand-written table missed and normalization threw. **Decision:** a small Go generator (`go/types` over the `syntax` package, or parsing `syntax/nodes.go`) emits both tables as checked-in, diff-reviewable JS. The generator runs when bumping the mvdan/sh version, and a golden test parses a kitchen-sink fixture exercising every node type to catch drift.

## Synchronous parse: solved, two mechanisms

ESLint's `Language.parse()` is synchronous, and sh-syntax's public API is async-only — this was flagged as the top design risk. It dissolves, for two independent reasons verified in the spike:

First, the only genuinely async steps in a WASM bridge are loading the bytes and instantiation. In Node both have synchronous forms: `fs.readFileSync` plus `new WebAssembly.Module(bytes)` / `new WebAssembly.Instance(module, importObject)`. Node imposes no size limit on synchronous compilation (the 4 KB limit is a browser main-thread restriction).

Second, the actual parse call is synchronous either way. Two viable ABIs:

- **syscall/js** (what the spike uses): Go registers a global function via `js.FuncOf`; after `go.run(instance)` starts the runtime, JS calls it synchronously and gets the JSON string back synchronously. Simple, no manual memory management, and — unlike sh-syntax, which re-instantiates per call — the instance is **reused across parses** (verified).
- **Linear-memory exports** (what sh-syntax uses): `wasmAlloc`/`process`/`wasmFree` exports with pointer passing and `TextDecoder`. More code, much faster string transfer (see Performance).

Initialization strategy: instantiate lazily-synchronously on first `parse()` in Node. For environments where sync instantiation is unavailable (browser main thread), the module can instead instantiate at load time with top-level `await` in ESM — after which `parse()` is still synchronous. Browser support is explicitly deferred (open question below); ESLint itself runs in Node, as do editor integrations.

## Parse errors and dialects

Parse failures return `{ok: false, errors: [...]}` from `Language.parse()`; ESLint surfaces them as fatal messages. mvdan's errors carry precise positions (verified: `b.sh:1:10: `then` must be followed by a statement list` reported at the right location). `recoverErrors` (parser option for best-effort recovery) is deliberately off at launch — a convention/contract linter should not lint half-understood trees; revisit for editor scenarios.

`languageOptions.dialect` maps to mvdan's `LangVariant` by **string name** (`"bash"`, `"posix"`, `"mksh"`, `"bats"`, `"zsh"`) via `LangVariant.Set()`, never by numeric value — the v3.13 bit-flag change proves numbers are not stable. zsh is documented as experimental upstream and marked experimental in our schema.

A verified nuance worth stating loudly: dialect selection changes grammar acceptance only where _syntax_ differs. `declare -A m` parses fine in **posix** mode — it's just a command named `declare` there. And bash mode happily parses `mapfile`, `declare -A`, and other bash-4+ features regardless of what bash version will run the script. **The parser enforces no version constraints whatsoever.** Version compatibility (the bash-3.2 pack) is entirely a rule-layer concern driven by `languageOptions.shellVersion`, exactly as the design brief predicted; the spike double-confirmed it.

`languageOptions` schema (validated in `validateLanguageOptions`, unknown keys silently ignored per ESLint contract):

```ts
interface ShellLanguageOptions {
  dialect?: 'bash' | 'posix' | 'mksh' | 'bats' | 'zsh'; // default "bash"
  shellVersion?: string; // e.g. "3.2", "4", "5.2" — consumed by rules, not the parser
}
```

## SourceCode and Language objects

`ShellSourceCode` extends `TextSourceCodeBase` from `@eslint/plugin-kit` (0.7.2). Note the base class does **not** implement `traverse()` — it throws `Not implemented` (verified) — so we implement it, yielding `VisitNodeStep` objects (phase 1 enter / 2 exit) exactly as `@eslint/json` does. We implement the recommended extras (`lines`, `getParent`, `getAncestors`, `getText`) and both strategic optional members:

`getDisableDirectives()` recognizes `# eslint-disable-next-line rule-a, rule-b -- justification` (and `-line`, `-disable`, `-enable` variants) in comment nodes. Verified end-to-end in the spike: suppression works through ESLint's native machinery, and `linterOptions.reportUnusedDisableDirectives` reports unused directives with no extra work from us — the "for free" claim is real. The directive prefix is configurable but defaults to the ESLint-conventional spelling.

`getInlineConfigNodes()` / `applyInlineConfig()` are supported so consumers can _choose_ to honor or forbid whole-file inline config (`noInlineConfig: true`) while still permitting per-line disables — the security-relevant split for anyone linting untrusted or machine-generated scripts.

`ShellLanguage` declares `fileType: "text"`, `lineStart: 1`, `columnStart: 1`, `nodeTypeKey: "type"`, the generated `visitorKeys`, `validateLanguageOptions`, `parse`, and `createSourceCode`.

`matchesSelectorClass` exposes selector classes so rules and end users can write esquery selectors against shell trees. Initial class set (extensible): `:command` (CallExpr), `:loop` (For/While), `:conditional` (If/Case), `:expansion` (ParamExp/CmdSubst/ArithmExp/ProcSubst), `:quoted` (SglQuoted/DblQuoted), `:function` (FuncDecl). Selector-first rule authoring (`CallExpr[args.0.parts.0.value='jq']`-style) is a headline feature and gets its own docs page with a cookbook.

## Performance (measured, with a known fix)

Spike numbers on a 700-line bash fixture, warm instance: wasm call (parse + typedjson encode + string marshal) 280 ms producing 881 KB of JSON; `JSON.parse` 16 ms; normalization 21 ms. The cost is overwhelmingly the syscall/js string return path (wasm_exec marshals strings expensively) plus the verbose position encoding.

The fix is known and proven by sh-syntax itself: switch the return path to linear memory + `TextDecoder` (their `process` export pattern), and optionally compact positions (e.g. `"P":[off,line,col]` arrays) to shrink the JSON. Binary size: standard Go emits a 4.0 MB wasm (spike); sh-syntax's 720 KB shows what TinyGo achieves — evaluate TinyGo compatibility with `typedjson` (uses reflection; TinyGo's reflect support has historically been partial — must be tested, not assumed). None of this blocks correctness; it's Milestone 2 work with a measurable target (≤30 ms warm parse for 700 lines, wasm ≤1.5 MB).

## Dependency direction and the Toolsmith boundary

eslint-sh contains zero consumer-specific concepts. Where a consumer needs project-specific semantics (how dependencies are declared in a script, which wrapper must guard network calls), eslint-sh exposes a generic extension point — an interface plus rule options — and the consumer binds it in their own rule pack. The concrete extension points are specified per-rule in `RULES.md`. Test for the boundary holding: eslint-sh's repo should never need to change when a downstream convention changes.

## Open questions

1. **Browser/worker story.** Sync instantiation is Node-only on the main thread. Options: top-level-await ESM init, or don't support browsers at launch. Leaning: Node-only at 1.0, documented.
2. **TinyGo.** 4 MB → ~1 MB matters for install size. Blocked on verifying TinyGo's reflection support covers `typedjson`. If not, `wasm-opt -Oz` + gzip (npm serves compressed) may be enough.
3. **Upstreaming.** Offer sh-syntax a typedjson mode? Low cost, good citizenship, doesn't change our architecture either way.
4. **Extra-position exposure.** `OpPos`, `ValuePos` etc. are dropped by the spike normalizer. Rules will want some (e.g. fixers targeting an operator). Decide: keep as `{line, column, index}` scalars on the normalized node (leaning yes, lazily normalized).
5. **Token API.** ESLint's rule ecosystem often uses `getFirstToken`/`getTokenBefore`. mvdan doesn't expose a token stream; decide whether to synthesize a minimal token view or document its absence (leaning: document absence at 1.0; ranges + `getText` cover most needs).
