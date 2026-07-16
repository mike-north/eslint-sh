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

Rebuild the committed `shim/eslint-sh.wasm` after editing `shim/main.go`, using a `linux/amd64`
Go toolchain matching `shim/go.mod` (CI runs on `ubuntu-latest`/amd64 — see below for why the
host platform matters):

```sh
cd shim
docker run --rm --platform linux/amd64 -v "$(pwd)/..":/repo -w /repo/shim \
  golang:1.26.5 \
  sh -c 'GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w -buildid=" -o eslint-sh.wasm .'
```

(On a `linux/amd64` machine already running the pinned Go version, the bare `GOOS=js
GOARCH=wasm go build ...` command works without Docker.)

The `-buildid=` flag blanks out Go's build-ID metadata (used only by the Go toolchain's own
build cache, never read at runtime); without it, `-trimpath` alone is not enough for a
byte-identical rebuild — the embedded build ID otherwise varies between build-cache states even
with identical source and dependencies. CI rebuilds the shim with a pinned Go toolchain
(`shim/go.mod`) and fails if the output differs from the committed artifact.

Rebuilds are only byte-identical to the committed artifact when built on the same **host**
platform as CI (`linux/amd64`), not merely the same Go version: a `GOOS=js GOARCH=wasm` build
run from a macOS/arm64 host embeds host-specific compiler artifacts that differ from a Linux/amd64
build even with identical source, dependencies, Go version, and flags. Same-host rebuilds are
verified byte-for-byte reproducible across cold `go clean -cache` rebuilds; cross-host rebuilds
(e.g. macOS vs. Linux) are not, so always rebuild via the Docker command above (or an actual
`linux/amd64` box) to keep the committed artifact matching what CI will produce.
