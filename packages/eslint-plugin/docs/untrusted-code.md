# Linting code you don't control

eslint-sh is often a policy gate: CI lints a pull request, an agent's output, or a vendored
repository whose author does not own the policy. In that setting, the author controls the scripts
under review and every other file in the checkout. This page covers what that lets them change and
how to run the lint so they can't:

- [What a script's comments can switch off](#what-a-scripts-comments-can-switch-off)
- [A policy config that ignores them](#a-policy-config-that-ignores-them)
- [Load the config, ESLint and the plugin from your side](#load-the-config-eslint-and-the-plugin-from-your-side)
- [Declaration conventions that read files](#declaration-conventions-that-read-files)

Everything below was run against ESLint 10, the version this plugin's peer range allows.

## What a script's comments can switch off

ESLint's inline comments work in shell scripts the same way they do in JavaScript, with `#` as the
comment marker. With the default `linterOptions`, a script can silence any rule for itself, and
neither `sh/recommended` nor `sh/agent-authored` changes that. Each of these scripts lints with no
`sh/no-eval` report under `sh.configs.recommended`:

```sh
#!/bin/bash
# eslint-disable-next-line sh/no-eval
eval "$x"
```

| Comment                                      | Effect                                       |
| -------------------------------------------- | -------------------------------------------- |
| `# eslint-disable-next-line sh/no-eval`      | Silences the rule on the next line.          |
| `eval "$x" # eslint-disable-line sh/no-eval` | Silences the rule on its own line.           |
| `# eslint-disable` … `# eslint-enable`       | Silences every rule between the two.         |
| `# eslint sh/no-eval: off`                   | Turns the rule off for the rest of the file. |

The `eslint` prefix is the default `languageOptions.directivePrefix`. A config that sets it, for
example to `shellcheck-sh`, makes `# shellcheck-sh-disable-next-line sh/no-eval` the working form
and turns `# eslint-disable-next-line` into an ordinary comment. The prefix is chosen by the config,
not by the script, and it does not stop directives, it only renames them.

## A policy config that ignores them

Set `linterOptions.noInlineConfig` in the config you lint with:

```js
// policy/eslint.config.mjs
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin';

export default defineConfig([
  {
    files: ['**/*.sh', '**/*.bash', 'bin/?*'],
    extends: [sh.configs.recommended],
    linterOptions: { noInlineConfig: true },
  },
]);
```

`noInlineConfig: true` makes ESLint ignore every comment in the table above, whatever the
`directivePrefix`. The rule reports as if the comment were not there, and ESLint adds a warning with
no rule id at the comment itself. For the script above:

```text
2:1  warning  '# eslint-disable-next-line sh/no-eval' has no effect because you have 'noInlineConfig' setting in your config
3:1  error    `eval` runs text as shell code at run time, so the code it executes cannot be statically reviewed. Write the commands directly instead  sh/no-eval
```

The plugin returns its directives to ESLint through the language's `getDisableDirectives` and
`getInlineConfigNodes` hooks, and ESLint applies `noInlineConfig` to them as it does to
JavaScript comments. Under `--max-warnings 0`, that warning fails the
run on its own: a contributed script that contains any directive fails the gate, even one that would
have suppressed nothing. If you would rather let those through, run without `--max-warnings 0` and
read the warnings, but then no other warning fails the run either (see the
[continuous integration exit codes](https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-sh/README.md#continuous-integration)).

**If you accept directives instead.** `linterOptions.reportUnusedDisableDirectives` sets the
severity of a disable comment that suppressed nothing. ESLint 10's default is `"warn"`; `"error"`
fails the run on one:

```js
// policy/eslint.config.mjs, directives allowed
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin';

export default defineConfig([
  {
    files: ['**/*.sh', '**/*.bash', 'bin/?*'],
    extends: [sh.configs.recommended],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
]);
```

This keeps stale directives out of the tree, but it is not a gate: the `# eslint-disable-next-line
sh/no-eval` above still silences `sh/no-eval`, because it did suppress something. Setting both
options is allowed, but `reportUnusedDisableDirectives` then reports nothing, because
`noInlineConfig` has already discarded every directive.

## Load the config, ESLint and the plugin from your side

`linterOptions` only helps if the contributor can't replace the config, ESLint or the plugin. All
three are code that runs in your job, with its environment variables:

- **The checkout's config.** `eslint .` without `--config` imports the `eslint.config.mjs` in the
  directory it runs in. In a checkout under review, that file is JavaScript the
  contributor wrote. ESLint 10 also loads an `eslint.config.*` from a subdirectory for the files
  under it, so a nested config in the checkout runs, and replaces your policy for its directory,
  even if your config sits at the root. `--config <file>` loads that one file and no other.
- **Where the config's imports resolve.** `import sh from '@eslint-sh/eslint-plugin'` resolves
  from the config file's own location. A copy of your config placed inside the checkout imports
  the checkout's `node_modules`. Keep the config in a directory with its own install.
- **Which ESLint runs.** `npx eslint` in the checkout runs the checkout's
  `node_modules/.bin/eslint`. Run ESLint by its path in your install.
- **Installing the checkout.** `npm ci` and `npm install` run the package's lifecycle scripts, such
  as `preinstall`. The lint needs none of the checkout's dependencies, so don't
  install them.

The recipe: keep the policy in a directory the contributor can't change in the same change, such
as a separate repository or a path your CI provides, with `eslint` and `@eslint-sh/eslint-plugin`
installed there from its own lockfile. Then, from the root of the checkout under review:

```sh
../policy/node_modules/.bin/eslint \
  --config ../policy/eslint.config.mjs \
  --format ../policy/node_modules/eslint/lib/cli-engine/formatters/stylish.js \
  --max-warnings 0 \
  .
```

- `--config` loads only the policy, and its imports resolve from `policy/node_modules`. With
  `--config`, ESLint matches the config's `files` patterns against the directory it runs in, so run
  the command from the checkout's root.
- `--format` names the report formatter by its path in your install, so the report is printed by
  code you installed.
- `--max-warnings 0` makes warnings, including the "has no effect" warnings above, fail the run.
  The exit codes are the ones in the
  [continuous integration table](https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-sh/README.md#continuous-integration).
- Leave `--cache` off. A cache file stores earlier results and ESLint reuses them without
  linting again.

The workflow that runs this command is part of the gate too: keep it, like the policy, where the
contributor's change can't edit it.

## Declaration conventions that read files

A [`DeclarationConvention`](./declaration-conventions.md) is code in your config, and one that reads
files reads whatever path it is given. When linting code you don't control, read only paths you
control: a file built from the policy config's own location (`new URL('./commands.txt',
import.meta.url)`), or data in the config itself. Don't read a file located from the linted script's
path, such as the per-script sidecars in
[declarations outside the script](./declaration-conventions.md#declarations-outside-the-script) or
`scriptSidecarCommands()` in the repository's
[container-entrypoint example pack](https://github.com/mike-north/eslint-sh/tree/main/examples/container-entrypoint-pack):
in a checkout under review, every file next to a script belongs to the contributor.
