# eslint-sh

Lint shell scripts with ESLint.

[![npm](https://img.shields.io/npm/v/eslint-sh)](https://www.npmjs.com/package/eslint-sh)
[![CI](https://github.com/mike-north/eslint-sh/actions/workflows/ci.yml/badge.svg)](https://github.com/mike-north/eslint-sh/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/eslint-sh)](./LICENSE)

eslint-sh is an ESLint plugin that checks shell scripts against your project's rules. It ships rules
such as "every script starts with a shebang and `set -euo pipefail`" and "no `eval`". You can also
write rules for your own project's conventions. It runs inside ESLint, so your existing config,
editor integration and `eslint --fix` work with it unchanged. It works well beside shellcheck, which
finds general shell mistakes such as bad quoting.

## Install

```sh
npm install --save-dev eslint eslint-sh
```

Requires Node.js 22.14 or later on the 22 line, or Node.js 24 or later.
Requires ESLint 10.2 or a later 10.x release.
ES module with CommonJS `require` support, TypeScript types included.

## Quickstart

Create `eslint.config.js`:

```js
import { defineConfig } from 'eslint/config';
import sh from 'eslint-sh';

export default defineConfig([
  {
    files: ['**/*.sh'],
    extends: [sh.configs.recommended],
  },
]);
```

Save a script as `deploy.sh`:

```sh
echo "deploying $1"
eval "$CMD"
```

Run `npx eslint .`:

```text
deploy.sh
  1:1  error  Enable strict mode with `set -euo pipefail` within the first 5 statements; not enabled: errexit, nounset, pipefail                      sh/require-strict-mode
  1:1  error  This file has no shebang, so it runs under whichever shell invokes it. Add one on line 1, such as '#!/usr/bin/env bash'                 sh/require-shebang
  2:1  error  `eval` runs text as shell code at run time, so the code it executes cannot be statically reviewed. Write the commands directly instead  sh/no-eval

✖ 3 problems (3 errors, 0 warnings)
  2 errors and 0 warnings potentially fixable with the `--fix` option.
```

Run `npx eslint . --fix` to add the shebang and strict mode. The `eval` stays for you to rewrite.

## Learn more

- [`eslint-sh` package README](./packages/eslint-sh/README.md): configuration, presets, the
  `languageOptions` reference and troubleshooting.
- [Rules index](./packages/eslint-plugin/docs/rules/README.md): every built-in rule, its presets
  and whether it has an autofix.
- [Running eslint-sh beside shellcheck](./packages/eslint-plugin/docs/shellcheck.md): which tool
  checks what.
- [Custom-rule tutorial](./packages/eslint-plugin/docs/custom-rule-tutorial.md): write a rule for
  your own conventions.
- [`@eslint-sh/eslint-plugin` README](./packages/eslint-plugin/README.md): the plugin package that
  `eslint-sh` re-exports.
- [API reference](./docs/index.md): every export.

## Repository layout

- [`packages/eslint-sh`](./packages/eslint-sh): the `eslint-sh` npm package, the one most people install.
- [`packages/eslint-plugin`](./packages/eslint-plugin): `@eslint-sh/eslint-plugin`, the plugin itself, with its rule documentation.
- [`docs`](./docs): the generated API reference.
- [`design`](./design): design notes behind the rules and packages.

## Contributing and security

See [CONTRIBUTING.md](./CONTRIBUTING.md) to build and test the project. Report vulnerabilities
privately as described in [SECURITY.md](./SECURITY.md), not in public issues.

## License

MIT, see [LICENSE](./LICENSE).
