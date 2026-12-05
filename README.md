# eslint-sh

Lint shell scripts with ESLint.

[![npm](https://img.shields.io/npm/v/eslint-sh)](https://www.npmjs.com/package/eslint-sh)
[![CI](https://github.com/mike-north/eslint-sh/actions/workflows/ci.yml/badge.svg)](https://github.com/mike-north/eslint-sh/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/eslint-sh)](./LICENSE)

eslint-sh is an ESLint plugin that lints shell scripts. It ships rules such as "every script starts
with a shebang and `set -euo pipefail`" and "no `eval`". You can also write your own rules for your
project's conventions. It runs inside ESLint, so your existing config,
editor integration and `eslint --fix` work with it unchanged. It works well beside shellcheck, which
finds general shell mistakes such as bad quoting.

## Install

```sh
npm install --save-dev eslint eslint-sh
```

Requires Node.js 22 (22.14 or later) or Node.js 24 or later, and ESLint 10 (10.2 or later).
ES module with CommonJS `require` support, TypeScript types included.

## Quickstart

Create `eslint.config.js` (name it `eslint.config.mjs` instead if your `package.json` does not
set `"type": "module"`):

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
  1 error and 0 warnings potentially fixable with the `--fix` option.
```

Run `npx eslint . --fix` to add the shebang. Apply the strict-mode suggestion if the script should
exit on errors or unset variables, and rewrite the `eval` call.

## Learn more

- [`eslint-sh` package README](./packages/eslint-sh/README.md): configuration, presets, the
  `languageOptions` reference and troubleshooting.
- [Rules index](./packages/eslint-plugin/docs/rules/README.md): every built-in rule, its presets
  and whether it has an autofix.
- [Running eslint-sh beside shellcheck](./packages/eslint-plugin/docs/shellcheck.md): which tool
  checks what.
- [From a shell-script policy to a config](./packages/eslint-plugin/docs/policy-recipe.md): turn
  statements like "only these commands" or "network calls go through our wrapper" into rules.
- [Rules about commands](./packages/eslint-plugin/docs/rules-about-commands.md): match an invoked command through wrappers.
- [Custom-rule tutorial](./packages/eslint-plugin/docs/custom-rule-tutorial.md): write a rule for
  your own conventions.
- [`@eslint-sh/eslint-plugin` README](./packages/eslint-plugin/README.md): the plugin package that
  `eslint-sh` re-exports.
- [API reference](./docs/api/index.md): every export.

## Repository layout

- [`packages/eslint-sh`](./packages/eslint-sh): the `eslint-sh` npm package, the one most people install.
- [`packages/eslint-plugin`](./packages/eslint-plugin): `@eslint-sh/eslint-plugin`, the plugin itself, with its rule documentation.
- [`docs`](./docs): the generated API reference and the maintainer procedures.
- [`design`](./design): design notes behind the rules and packages.

## Contributing and security

See [CONTRIBUTING.md](./CONTRIBUTING.md) to build and test the project. Report vulnerabilities
privately as described in [SECURITY.md](./SECURITY.md), not in public issues.

## License

MIT, see [LICENSE](./LICENSE).
