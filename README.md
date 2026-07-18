# eslint-sh

Shell script parsing and syntax-error reporting for ESLint, with custom-rule authoring over a
typed shell AST.

`eslint-sh` is under active development and not yet published. Once released, it will let you
report shell syntax errors and author custom lint rules for shell scripts inside your existing
ESLint setup.

**Roadmap:** built-in lint rules and shared configs are planned but not implemented yet.

## Installation

```sh
npm install --save-dev eslint-sh
```

_(Not yet published to npm — this is a placeholder for the eventual installation step.)_

## Project structure

This repository is a pnpm workspace. Publishable packages live under `packages/`.
