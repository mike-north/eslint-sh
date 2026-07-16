# @eslint-sh/bridge

Synchronous shell-script parser, backed by mvdan/sh via a small Go/WASM shim, producing a
normalized AST with UTF-16-safe positions. No ESLint dependency — this is the library
`eslint-plugin-sh` (and other consumers, e.g. `@eslint-sh/ast-services`) build on.

```ts
import { parseSync } from '@eslint-sh/bridge';

const file = parseSync('echo hi');
file.stmts[0].cmd.type; // "CallExpr"
```

## Status

Bridge productization per `design/PACKAGES.md` §`@eslint-sh/bridge` and
`design/ARCHITECTURE.md`. The visitor-keys/child-type schema tables are hand-written for now — a
Go-struct-driven generator is separate, tracked work (`design/MILESTONES.md` M1).

## Public API

- `parseSync(text, options?)` — synchronous parse; throws `ShParseError` (with `.line`,
  `.column`, `.filename`) on a shell syntax error.
- `ParseOptions` — `{ dialect?, filename? }`; `dialect` is one of `bash | posix | mksh | bats |
zsh`, mapped to mvdan/sh's `LangVariant` by string name.
- `ShNode` / `ShFile` — normalized node shape (`type`, `range`, `loc`, plus lowercased fields
  from mvdan/sh's tree).
- `visitorKeys` — hand-maintained node-type → child-field-name table.
- `walk(node, visit)` — visits every node in a normalized tree; discovers children structurally
  rather than depending on `visitorKeys`.

## The WASM shim

`shim/main.go` parses with `mvdan.cc/sh/v3/syntax` and encodes the result with
`syntax/typedjson`, so interface-typed nodes (`CallExpr`, `BinaryCmd`, …) carry a `Type`
discriminator. The whole result envelope — including any error message — is marshaled with Go's
`encoding/json`, so JSON-significant bytes in an error message (e.g. an unclosed-quote message
containing `"`) survive the Go→JS boundary intact.

Rebuild the committed `shim/eslint-sh.wasm` after editing `shim/main.go`:

```sh
cd shim
GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w -buildid=" -o eslint-sh.wasm .
```

The `-buildid=` flag blanks out Go's build-ID metadata (used only by the Go toolchain's own
build cache, never read at runtime); without it, `-trimpath` alone is not enough for a
byte-identical rebuild — the embedded build ID otherwise varies between build-cache states even
with identical source and dependencies. CI rebuilds the shim with a pinned Go toolchain
(`shim/go.mod`) and fails if the output differs from the committed artifact — verified locally
across cold `go clean -cache` rebuilds to confirm the build is genuinely reproducible byte-for-byte.
