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

After editing `shim/main.go`, rebuild the committed `shim/eslint-sh.wasm`:

```sh
cd shim
GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w -buildid=" -o eslint-sh.wasm .
```

The `-buildid=` flag blanks out Go's build-ID metadata (used only by the Go toolchain's own
build cache, never read at runtime); without it, `-trimpath` alone is not enough for a
byte-identical rebuild — the embedded build ID otherwise varies between build-cache states even
with identical source and dependencies. CI rebuilds the shim with a pinned Go toolchain
(`shim/go.mod`) and fails if the output differs from the committed artifact.

**A local rebuild is only guaranteed to byte-match the committed artifact when built on genuine,
non-emulated `linux/amd64` hardware — the same runner class CI uses (`ubuntu-latest`).** Neither
matching the Go version nor matching the target OS/arch is sufficient on its own: builds from a
macOS/arm64 host, and even `linux/amd64` builds run under Apple Silicon's Docker QEMU emulation,
produce different (and differently-sized) bytes than the real `ubuntu-latest` runner, despite
identical source, dependencies, Go version, and flags. Genuine same-host-class rebuilds (verified
directly against `ubuntu-latest` runner output across independent CI runs) are byte-for-byte
reproducible; anything else is not, and should not be trusted to produce a matching artifact.

If the `rebuild-match` CI job fails after a legitimate `shim/main.go` change, don't chase a local
rebuild — download the `bridge-wasm-shim` artifact the workflow uploads on every run (from the
failing run's summary page) and commit that file directly as the new `eslint-sh.wasm`.
