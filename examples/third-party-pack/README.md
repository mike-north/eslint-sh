# example-shell-rule-pack

A private, unpublished rule pack written the way an outside author would write one: it imports
only the documented entry points of `@eslint-sh/eslint-plugin` and the direct `sh-ast` / `sh-analysis` packages. It exists to prove the plugin's extension points are enough on their own.

| Piece                               | Extension point proved                           |
| ----------------------------------- | ------------------------------------------------ |
| `pack/require-retry`                | `createWrapperRule`                              |
| `depLinesConvention`                | `DeclarationConvention` (with edit hook)         |
| `pack/no-world-writable-chmod`      | `ShellSourceCode.getCommandInventory().commands` |
| `pack/prefer-posix-function-syntax` | An autofix over typed lint-view nodes            |
| Both rules above                    | `defineShellRule` and its types                  |
| `configs.recommended`               | A shared config that binds the convention        |

The rules are written with the plugin's `defineShellRule`, which sets `meta.languages: ['sh/sh']`
and types `context.sourceCode` as `ShellSourceCode`, so the pack has no `@eslint/core` dependency
and no rule types of its own. `eslint` is imported only for the plugin and config types.

`test/public-api-only.test.ts` fails on any import outside that surface.
`test/tarball.test.ts` packs `@eslint-sh/eslint-plugin`, installs the tarball into a temp project,
compiles this pack's sources against it and lints fixtures with ESLint's CLI.

The [generated API reference](../../docs/api/example-shell-rule-pack.md) documents this pack's programmatic exports. Its API report is checked with `pnpm check:api-report`.
