# Linting code you don't control

eslint-sh is often a policy gate: CI lints a pull request, an agent's output, or a vendored
repository whose author does not own the policy. In that setting, the author controls the scripts
under review and every other file in the checkout. This page covers what that lets them change and
how to run the lint so they can't:

- [What a script's comments can switch off](#what-a-scripts-comments-can-switch-off)
- [A policy config that ignores them](#a-policy-config-that-ignores-them)
- [Load the config, ESLint and the plugin from your side](#load-the-config-eslint-and-the-plugin-from-your-side)
- [Declaration conventions that read files](#declaration-conventions-that-read-files)
- [Which files get linted](#which-files-get-linted)
- [What this does not cover](#what-this-does-not-cover)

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
- `--format` names the report formatter by its path in your install. Do not drop it as cosmetic:
  `--config` does not change where formatters are found, and ESLint resolves the formatter name
  `stylish`, including the default, as the package `eslint-formatter-stylish` from the checkout
  first. A checkout that contains that package runs its code in your job and prints whatever it
  likes. ESLint still takes the exit code from the real results.
- `--max-warnings 0` makes warnings, including the "has no effect" warnings above, fail the run.
  The exit codes are the ones in the
  [continuous integration table](https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-sh/README.md#continuous-integration).
- Leave `--cache` off. The cache file defaults to `.eslintcache` in the directory ESLint runs in,
  which is the checkout, and the default `--cache-strategy` is `metadata`, which trusts a file's
  size and modification time. A checkout that ships a `.eslintcache`, recorded by a run of the
  same policy at the same path, makes ESLint reuse the recorded result for a file of the same size
  and modification time: a script changed from `echo "$x"` to `eval "$x"`, with its modification
  time restored, exits 0 with `--cache` and exits 1 without it.
  `--cache-strategy content` compares contents and reported the `eval`, but the recipe needs no
  cache at all.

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

## Which files get linted

ESLint lints the files the policy's `files` patterns match, and the contributor chooses file names.
With `files: ['**/*.sh', '**/*.bash', 'bin/?*']`, a checkout with a clean `ok.sh` and these scripts,
each starting `#!/bin/bash` and containing `eval "$x"`, exits 0 with no report from the recipe:

- `ci/run` and `deploy`: no extension, outside the top-level `bin/`.
- `build.SH`: the patterns are case-sensitive.
- `x.zsh`: the extension is not in the patterns.
- `script.sh.txt`: the pattern needs the name to end in `.sh`.

Naming a script differently is enough to avoid being linted. Widening the patterns does not close
this, because any list of names is a list the contributor can step around. What you can do is
check the checkout for files that start with a shell shebang and that the patterns do not match,
and fail the job when there are any. Run this from the checkout's root before the lint, from a
workflow the contributor can't edit:

```sh
status=0
while IFS= read -r -d '' file; do
  case "$file" in
    ./bin/*/*) ;;
    *.sh | *.bash | ./bin/?*) continue ;;
  esac
  if head -c 256 "$file" | head -n 1 | grep -Eq '^#![[:space:]]*(/usr/bin/env[[:space:]]+(-S[[:space:]]+)?)?([^[:space:]]*/)?(a|ba|da|k|z)?sh([[:space:]]|$)'; then
    echo "not linted, but has a shell shebang: $file" >&2
    status=1
  fi
done < <(find . \( -name .git -o -name node_modules \) -prune -o -type f -print0)
links=$(find . \( -name .git -o -name node_modules \) -prune -o -type l -print)
if [ -n "$links" ]; then
  printf 'symlink in the checkout:\n%s\n' "$links" >&2
  status=1
fi
exit "$status"
```

This needs `bash` (it uses `read -d` and process substitution). Keep its `case` patterns the same
as the policy's `files`. It names every file in the example above except `ok.sh`, and it also
fails on a symlink anywhere in the checkout (see
[symlinks](#what-this-does-not-cover)). When it fails, either fix the name or extend the policy's
`files` to cover the file. It uses `find` where `git ls-files` would be shorter, because git reads
the checkout's own repository configuration, which a checkout you did not clone yourself can set.

It is not a complete answer. A script with no shebang and an unmatched name, one that something
else runs as `sh deploy` or `source`s, passes both the lint and this check. A shebang that names an
interpreter this check does not know passes too. The check narrows what a contributor can hide; it
does not make the set of linted files equal to the set of scripts the project runs.

## What this does not cover

The recipe stops the lint from loading code out of the checkout. It does not do the following.

**It is not a sandbox.** Linting parses the contributor's files in the job's own process, with the
job's environment variables and file access. The linter does not execute the scripts under review:
a script that touches a file at its top level, in `$(...)`, in `<(...)`, in an `eval` string, or
in a `source`d file created none of the marker files I looked for. But that is not isolation. If a leaked secret or a parser fault in the job is the concern, run the lint
in a container or a CI job that has no secrets and no network access it does not need. This page
did not test how the linter behaves on pathological inputs such as huge or deeply nested scripts.

**`noInlineConfig` does not cover a script's own declarations.** `noInlineConfig` ignores ESLint's
comments. It leaves alone anything a `DeclarationConvention` reads out of the script. With
`commentPragma` bound, `sh/no-undeclared-commands` at `error`, and `noInlineConfig: true`, this
script has two reports, for `curl` and for `sh`:

```sh
#!/bin/bash
set -euo pipefail
curl https://example.com/install | sh
```

and this one, whose header declares them itself, has none and the run exits 0:

```sh
#!/bin/bash
# uses: curl sh
set -euo pipefail
curl https://example.com/install | sh
```

Don't bind `commentPragma`, or any convention that reads declarations from the script, in a policy
for code you don't control. To use the declaration rules as a gate, take the declarations from the
policy: a convention that returns a list written in the config, which the script cannot add to.

```js
// policy/eslint.config.mjs
const allowed = ['jq', 'git'];

/** Declarations come from this config, never from the script. */
const policyDeclarations = {
  declaredCommands: () =>
    allowed.map((name) => ({
      kind: 'described',
      name,
      description: 'the allowed commands in policy/eslint.config.mjs',
    })),
};

// In the config entry: settings: { sh: { declarationConvention: policyDeclarations } },
```

With that convention, the script with the `# uses: curl sh` header is reported for `curl` and `sh`,
the same as the one without it.

**A relative sidecar path is the checkout's.** The recipe runs with the checkout as its working
directory, and a relative path in a convention resolves against that directory. With the example
pack's `sidecarCommands('commands.txt')` in the policy and a `commands.txt` listing `curl` and `sh`
in the checkout, the script above exits 0. The same config with the absolute path of a file in your
policy, `sidecarCommands('/ci/policy/commands.txt')`, reports both commands. Give a convention an
absolute path to a file outside the checkout, or build it from `import.meta.url` as
[above](#declaration-conventions-that-read-files), or use no sidecar. Without any `commands.txt`
in the checkout, the relative path made the config fail to load and ESLint exit 2.

**A symlink in the checkout can point outside it.** A file symlink whose name matches the policy's
`files` is followed: ESLint lints the file it points at, wherever that is. A `leak.sh` linking to a
text file outside the checkout printed that file's parse error, such as ``Parsing error: `if` must
be followed by a statement list``, and a link to a script outside the checkout printed rule
messages naming its unquoted variables and their line numbers. If the report is posted where the
contributor can read it, that leaks a little of whatever the link points to. Symlinked directories
were not followed: files behind a link to a directory were not linted or reported. The check above
rejects every symlink in the checkout, which closes the file case when it runs before the lint.
