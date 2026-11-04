---
'@eslint-sh/ast-services': minor
---

Add `harvestCommands(text, options?)`, which parses a shell script and returns one `CommandUsage` per use of a command: every word of each invocation's wrapper chain (`sudo -u x curl` uses `sudo` and `curl`), minus the dialect's builtins and the functions the file defines. Each usage carries `name`, `dynamic`, `viaWrapper`, `argv0Chain`, and `sh-ast`'s own `node` and `site` records; the README documents this schema as stable. A command word that cannot be known before run time (`"$cmd" x`, `$(pick) x`, an unrecognized wrapper flag) is a usage with `dynamic: true`, `name: null` and the analysis `reason`. `Variant` selects the dialect and `transparentWrappers` replaces the default wrapper table, which `defaultHarvestWrappers(variant)` returns (`sh-ast`'s defaults, plus bats' `run` under `LangBats`). `harvestFileCommands(file, options?)` does the same for a file already parsed with `sh-ast`. No ESLint is needed at runtime.
