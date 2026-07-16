# @eslint-sh/bridge

Synchronous shell-script parser, backed by mvdan/sh via a small Go/WASM shim, producing a
normalized AST with UTF-16-safe positions. No ESLint dependency — this is the library
`@eslint-sh/eslint-plugin` (and other consumers, e.g. `@eslint-sh/ast-services`) build on.

```ts
import { parseSync } from '@eslint-sh/bridge';

const file = parseSync('echo hi');
file.stmts[0].cmd.type; // "CallExpr"
```

## Status

Bridge productization per `design/PACKAGES.md` §`@eslint-sh/bridge` and
`design/ARCHITECTURE.md`. The visitor-keys and child-type-schema tables, plus the `ShNodes.*`
TypeScript typings, are generated from mvdan/sh's `syntax` package struct definitions by
`tools/gen-visitor-keys` — see that tool's README and design/ARCHITECTURE.md's "The schema table
is generated, not hand-written".

## Public API

- `parseSync(text, options?)` — synchronous parse; throws `ShParseError` (with `.line`,
  `.column`, `.filename`) on a shell syntax error.
- `ParseOptions` — `{ dialect?, filename? }`; `dialect` is one of `bash | posix | mksh | bats |
zsh`, mapped to mvdan/sh's `LangVariant` by string name.
- `ShNode` / `ShFile` — normalized node shape (`type`, `range`, `loc`, plus lowercased fields
  from mvdan/sh's tree).
- `ShNodes` — generated, strongly-typed `ShNode` subtypes for every mvdan/sh node type (e.g.
  `ShNodes.ShCallExprNode`, `ShNodes.ShDeclClauseNode`), plus union aliases (`ShAnyNode`,
  `ShCommandNode`, `ShWordPartNode`, …). Additive and optional — `ShNode`'s index signature
  remains the base contract.
- `visitorKeys` — generated node-type → child-field-name table.
- `walk(node, visit)` — visits every node in a normalized tree; discovers children structurally
  rather than depending on `visitorKeys`.

## Regenerating the schema tables

After bumping the pinned mvdan/sh version (`shim/go.mod` _and_ `../../tools/gen-visitor-keys/go.mod`
must move together):

```sh
pnpm run generate:bridge-schema
```

This regenerates `generated/visitor-keys.js(.d.ts)`, `generated/child-type-schema.js(.d.ts)`, and
`generated/node-types.d.ts`, then formats them with Prettier. CI
(`.github/workflows/gen-visitor-keys.yml`) reruns the same script and fails the build if the
committed artifacts don't come back byte-identical — the drift gate for future mvdan/sh bumps.
Re-run the kitchen-sink golden test (`test/kitchen-sink.test.ts`) afterward; it fails if the new
mvdan/sh version adds a node type the fixtures don't yet exercise.

## The WASM shim

`shim/main.go` parses with `mvdan.cc/sh/v3/syntax` and encodes the result with
`syntax/typedjson`, so interface-typed nodes (`CallExpr`, `BinaryCmd`, …) carry a `Type`
discriminator. The whole result envelope — including any error message — is marshaled with Go's
`encoding/json`, so JSON-significant bytes in an error message (e.g. an unclosed-quote message
containing `"`) survive the Go→JS boundary intact.

After editing `shim/main.go`, rebuild the committed `shim/eslint-sh.wasm`:

```sh
cd shim
GOOS=js GOARCH=wasm go build -buildvcs=false -trimpath -ldflags="-s -w -buildid=" -o eslint-sh.wasm .
```

The `-buildid=` flag blanks out Go's build-ID metadata (used only by the Go toolchain's own
build cache, never read at runtime); without it, `-trimpath` alone is not enough for a
byte-identical rebuild — the embedded build ID otherwise varies between build-cache states even
with identical source and dependencies.

`-buildvcs=false` is equally required: Go 1.18+ stamps binaries with `vcs.revision`/`vcs.time`/
`vcs.modified` by default (`-buildvcs=auto`), reading whatever commit and dirty-state the
checkout happens to be in at build time. That stamp isn't touched by `-s -w` (it lives outside
the symbol table/DWARF that those flags strip), so two builds of _identical source_ differ
whenever the checkout's commit or dirty-state differs — which is exactly what happens for a
`pull_request`-triggered CI run (GitHub synthesizes a fresh merge commit, with its own SHA and
timestamp, on every run) versus a `push`-triggered run (checks out the named branch commit
as-is), and equally for a local checkout with any uncommitted changes elsewhere in the working
tree. `-buildvcs=false` removes this source of non-determinism entirely; verified byte-for-byte
identical across a native macOS/arm64 build, a `linux/amd64` build under Docker/QEMU emulation,
and real `ubuntu-latest` CI runs triggered via `push`, `pull_request`, and `workflow_dispatch`.

CI rebuilds the shim with a pinned Go toolchain (`shim/go.mod`) and fails if the output differs
from the committed artifact.
