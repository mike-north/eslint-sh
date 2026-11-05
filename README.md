# eslint-sh

Shell script linting for ESLint: enforce project conventions and contracts with built-in rules,
shared presets, and custom rules over a typed shell AST.

## Get started

Install the [`eslint-sh`](./packages/eslint-sh/README.md) package — its README is the canonical
quickstart for this project (installation, config example, the `languageOptions` reference, the
rules and shellcheck positioning, and troubleshooting), and applies whether you end up depending on
`eslint-sh` or the underlying `@eslint-sh/eslint-plugin` package directly. To run it beside
shellcheck, see [`docs/shellcheck.md`](./packages/eslint-plugin/docs/shellcheck.md).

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
