# eslint-sh

Shell script parsing and syntax-error reporting for ESLint, with custom-rule authoring over a
typed shell AST.

**Roadmap:** built-in lint rules and shared configs are planned but not implemented yet.

## Get started

Install the [`eslint-sh`](./packages/eslint-sh/README.md) package — its README is the canonical
quickstart for this project (installation, config example, the `languageOptions` reference, the
current capability caveat, and troubleshooting), and applies whether you end up depending on
`eslint-sh` or the underlying `@eslint-sh/eslint-plugin` package directly.

## Project structure

This repository is a pnpm workspace. Publishable packages live under `packages/`:

- `packages/eslint-sh` — the unscoped umbrella package; start here.
- `packages/eslint-plugin` (`@eslint-sh/eslint-plugin`) — the underlying ESLint plugin: the `sh`
  language, plus the public API reference, selector cookbook, and custom-rule authoring tutorial.

## Contributing

See [`design/README.md`](./design/README.md) for the project's design rationale, and
[`design/ARCHITECTURE.md`](./design/ARCHITECTURE.md), [`design/PACKAGES.md`](./design/PACKAGES.md),
[`design/RULES.md`](./design/RULES.md), and [`design/MILESTONES.md`](./design/MILESTONES.md) for
the architecture, package layout, rule catalog, and roadmap respectively.
