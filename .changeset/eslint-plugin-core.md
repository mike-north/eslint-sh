---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `@eslint-sh/eslint-plugin`: the `ShellLanguage`/`ShellSourceCode` core that lets ESLint 10
parse and traverse shell scripts via `language: "sh/sh"`, backed by `@eslint-sh/bridge`. Parse
failures surface as fatal lint messages at mvdan/sh's real reported position; `languageOptions`
supports `dialect` (`bash`/`posix`/`mksh`/`bats`/`zsh`) and `shellVersion`. `plugin.rules` is
empty at this milestone — rules and shared configs land in a later milestone. The `eslint-sh`
umbrella now re-exports this plugin object as its default export (replacing the placeholder).
