# example-shell-rule-pack

A private, unpublished rule pack written the way an outside author would write one: it imports
only the documented entry points of `@eslint-sh/eslint-plugin` (`.`, `./syntax`,
`./syntax/analyze`). It exists to prove the plugin's extension points are enough on their own.

| Piece                               | Extension point proved                    |
| ----------------------------------- | ----------------------------------------- |
| `pack/require-retry`                | `createWrapperRule`                       |
| `depLinesConvention`                | `DeclarationConvention` (with edit hook)  |
| `pack/no-world-writable-chmod`      | `ShellSourceCode.getCommandSites()`       |
| `pack/prefer-posix-function-syntax` | An autofix over sh-ast positions          |
| `configs.recommended`               | A shared config that binds the convention |

`test/public-api-only.test.ts` fails on any import outside that surface.
`test/tarball.test.ts` packs `@eslint-sh/eslint-plugin`, installs the tarball into a temp project,
compiles this pack's sources against it and lints fixtures with ESLint's CLI.
