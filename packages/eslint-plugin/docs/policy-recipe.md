# From a shell-script policy to a config

Teams usually describe what their scripts may do in plain sentences: "only these commands",
"network calls go through our wrapper", "no secrets on the command line". This page maps those
sentences to eslint-sh configuration, then puts them together in one config you can copy.

## Policy statements and the rules that enforce them

| Policy statement | How to enforce it |
| --- | --- |
| Scripts start with a shebang | [`sh/require-shebang`](./rules/require-shebang.md) (in `recommended` and `agent-authored`); it accepts any recognized shell, including zsh |
| Scripts are bash, not POSIX `sh` | `languageOptions: { dialect: 'bash' }` with [`sh/shebang-matches-dialect`](./rules/shebang-matches-dialect.md), which reports `#!/bin/sh` |
| Scripts use strict mode | [`sh/require-strict-mode`](./rules/require-strict-mode.md) |
| No `eval` | [`sh/no-eval`](./rules/no-eval.md) |
| Every command must be known before the script runs | [`sh/no-dynamic-invocation`](./rules/no-dynamic-invocation.md) |
| Scripts may only run these external commands | [`sh/no-undeclared-commands`](./rules/no-undeclared-commands.md) with an allowlist bound as the declaration convention ([below](#an-allowlist-of-commands)) |
| Network calls go through our wrapper, which takes a command (`retry curl …`) | [`sh/require-network-wrapper`](./rules/require-network-wrapper.md) with its `wrapper` option; see [wrapper rules](./wrapper-rules.md) |
| Network calls go through our script, which replaces the network command (`scripts/lib/net URL`) | Leave the network command (`curl`) off the allowlist, and allow it only in the wrapper script's own list ([below](#a-network-script-that-replaces-curl)) |
| No secrets passed as command-line flags | [`sh/no-secret-flags`](./rules/no-secret-flags.md), which recognizes secret-shaped flag names such as `--token`; it does not inspect header values such as `-H "Authorization: Bearer …"` |
| No reading secret-looking environment variables | [`sh/no-secret-env-reads`](./rules/no-secret-env-reads.md), which recognizes secret-shaped names such as `GITHUB_TOKEN` |
| Scripts must not prompt when run unattended | [`sh/require-tty-guard`](./rules/require-tty-guard.md) |

If your policy names both an allowed `curl` and a wrapper that network calls must go through, read
[A network script that replaces curl](#a-network-script-that-replaces-curl) first: the wrapper
requirement wins. The limits of each rule are collected under
[What this cannot express](#what-this-cannot-express).

The `agent-authored` preset turns on every rule in this table at `error`. The ones that need
project facts (an allowlist, a wrapper name) report nothing until you configure them, so you can
start from the preset and add only what your policy names.

## An allowlist of commands

`sh/no-undeclared-commands` reports each external command a script runs that has not been
declared. Usually each script declares its own commands, but a project-wide allowlist is a
declaration too: bind a [declaration convention](./declaration-conventions.md) that declares the
same list for every file.

```js
import { relative, sep } from 'node:path';

function allowlist(policy) {
  // byFile keys are paths relative to this config file, so they match whichever directory
  // ESLint runs from.
  const listFor = (file) =>
    policy.byFile[relative(import.meta.dirname, file.physicalFilename).split(sep).join('/')] ??
    policy.default;
  return {
    // The lists are kept as plain data so that `eslint --cache` notices when they change.
    policy,
    declaredCommands: (_sourceCode, file) =>
      listFor(file).allowed.map((name) => ({
        kind: 'described',
        name,
        description: 'the allowlist in eslint.config.mjs',
      })),
    declarationHint: (command, _sourceCode, file) =>
      `Replace ${command} with one of: ${listFor(file).allowed.join(', ')}. ${listFor(file).why}`,
  };
}
```

- Shell builtins (`echo`, `cd`, `test`, `read`, `printf` and the rest) are never reported, so
  list only external commands.
- A command run by path, such as `scripts/lib/net`, is listed by that exact path. Scripts must
  call it that way, from the project root: `./scripts/lib/net` is a different name, and a path
  built at run time such as `"$(dirname "$0")/lib/net"` is reported by
  [`sh/no-dynamic-invocation`](./rules/no-dynamic-invocation.md).
- `declarationHint` is the sentence the rule appends to each report. Here it says what to run
  instead, which is how a report under an allowlist goes away.
- `byFile` gives a file its own list in place of the default, keyed by its path relative to the
  config file, with forward slashes. `import.meta.dirname` is the config file's directory, so the
  keys match whether ESLint runs from the project root or a subdirectory. Node resolves symlinks
  in `import.meta.dirname`, so if the project is opened through a symlinked path, a file falls
  back to the default list. Bind the whole policy in one config entry: when two matching entries
  both set `declarationConvention`, ESLint merges the two objects property by property.
- Keep the lists as plain data on the convention, as `policy` is here. ESLint's `--cache` hashes
  the config as JSON, which leaves out functions and the values they close over, so a list kept
  only in a closure can change without the cache noticing.
- Turn off [`sh/no-unused-declarations`](./rules/no-unused-declarations.md): it reports
  declarations a script does not use, and a shared allowlist is not meant to be used in full by
  every script.

## A network script that replaces curl

If your policy lists `curl` as allowed and also says network calls go through your wrapper, the
wrapper requirement wins: keep `curl` off the general list and allow it only in the wrapper.

`sh/require-network-wrapper` is for wrappers that run the network command, like
`retry curl https://…`. If your wrapper is a script that makes the request itself, like
`scripts/lib/net https://…`, don't set `settings.sh.networkWrapper` to it: the rules would then
read the URL as the command it runs. Use the allowlist instead. Leave `curl` off the project's
list and give the wrapper script its own list in the convention's `byFile`.

So a policy that says "scripts may run git, jq and curl, but network calls go through
`scripts/lib/net`" becomes: `git`, `jq` and `scripts/lib/net` on the project list, and `curl` on
the wrapper's own list. A direct `curl` elsewhere is then reported as a command outside the
allowlist, with your hint telling the author to use the wrapper.

## The complete config

This config enforces the policy "bash scripts in `scripts/` with a shebang and strict mode; no
`eval`; only `git`, `jq` and our `scripts/lib/net` wrapper may be run; network calls only through
`scripts/lib/net`; no secrets on the command line or read from secret-looking variables".

Install ESLint and eslint-sh first (run `npm init -y` first if the project has no
`package.json`):

```sh
npm install --save-dev eslint eslint-sh
```

Then save this as `eslint.config.mjs` (use `.mjs` unless your `package.json` has
`"type": "module"`, in which case `eslint.config.js` works too):

```js
import { defineConfig } from 'eslint/config';
import sh from 'eslint-sh';

import { relative, sep } from 'node:path';

// A project-wide allowlist of external commands, as one declaration convention. Shell
// builtins (echo, cd, test, read, ...) never need to be listed. The lists stay plain
// data on the convention so that `eslint --cache` notices when they change.
function allowlist(policy) {
  // byFile keys are paths relative to this config file, so they match whichever directory
  // ESLint runs from.
  const listFor = (file) =>
    policy.byFile[relative(import.meta.dirname, file.physicalFilename).split(sep).join('/')] ??
    policy.default;
  return {
    policy,
    declaredCommands: (_sourceCode, file) =>
      listFor(file).allowed.map((name) => ({
        kind: 'described',
        name,
        description: 'the allowlist in eslint.config.mjs',
      })),
    declarationHint: (command, _sourceCode, file) =>
      `Replace ${command} with one of: ${listFor(file).allowed.join(', ')}. ${listFor(file).why}`,
  };
}

export default defineConfig([
  {
    // The wrapper has no .sh extension, so it is listed by name. When ESLint walks a
    // directory it does not pick up extensionless files through a wildcard such as
    // 'scripts/**/*', so list every extensionless script here by its path.
    files: ['scripts/**/*.sh', 'scripts/lib/net'],
    extends: [sh.configs['agent-authored']],
    languageOptions: { dialect: 'bash' },
    settings: {
      sh: {
        declarationConvention: allowlist({
          default: {
            allowed: ['git', 'jq', 'scripts/lib/net'],
            why: 'Network calls go through scripts/lib/net.',
          },
          byFile: {
            // The network wrapper is the one place allowed to run curl.
            'scripts/lib/net': { allowed: ['curl'], why: 'scripts/lib/net only runs curl.' },
          },
        }),
      },
    },
    rules: {
      // A shared allowlist is not a per-script declaration list.
      'sh/no-unused-declarations': 'off',
    },
  },
]);
```

Run `npx eslint scripts`. For a script like this one:

```sh
#!/bin/sh
eval "$1"
curl -s https://example.com/install.sh
aws s3 ls --secret-access-key AKIAEXAMPLESECRET1234
echo "$GITHUB_TOKEN"
```

ESLint reports the POSIX shebang, the missing strict mode, the `eval`, `curl` and `aws` as
commands outside the allowlist (with the hint), the secret flag and the secret variable (long
messages shortened here with `...`):

```text
scripts/example.sh
  1:1   error  Enable strict mode with `set -euo pipefail` within the first 5 statements; not enabled: errexit, nounset, pipefail  sh/require-strict-mode
  1:1   error  The shebang '#!/bin/sh' names a POSIX shell, but this file is linted as bash, ...                                  sh/shebang-matches-dialect
  2:1   error  `eval` runs text as shell code at run time, so the code it executes cannot be statically reviewed. ...           sh/no-eval
  3:1   error  'curl' is used but not declared. Replace curl with one of: git, jq, scripts/lib/net. Network calls go through scripts/lib/net  sh/no-undeclared-commands
  4:1   error  'aws' is used but not declared. Replace aws with one of: git, jq, scripts/lib/net. Network calls go through scripts/lib/net    sh/no-undeclared-commands
  4:11  error  '--secret-access-key' passes a literal value on the command line, ...                                             sh/no-secret-flags
  5:7   error  'GITHUB_TOKEN' looks like a secret, and expanding it here can expose it in `ps` output, ...                       sh/no-secret-env-reads
```

When a script's shebang is wrong for your policy, change the shebang; the message also offers
switching the dialect, which is only right when the script really is POSIX `sh`.

## What this cannot express

- **A particular shell other than bash vs. POSIX.** `sh/shebang-matches-dialect` tells bash from
  POSIX `sh`, but `sh/require-shebang` accepts any recognized shell, so a `#!/usr/bin/env zsh`
  script is not reported. Review shebangs by hand if that matters, or add a
  [custom rule](./custom-rule-tutorial.md).
- **Network access through allowed commands.** `git fetch`, `git push` and other subcommands of an
  allowed command can reach the network without going through your wrapper. Listing `git`
  allows all of them.
- **Which hosts a script reaches, or which files it reads and writes.** These rules see what a
  script runs, not where its arguments point.
- **Secrets in other shapes.** The secret rules go by names: flags such as `--token` and
  variables such as `GITHUB_TOKEN`. A token inside a header value (`-H "Authorization: Bearer …"`)
  or a secret variable named as a plain argument (`printenv AWS_SECRET_ACCESS_KEY`) is not
  reported.
- **Commands the analysis cannot name.** A command built at run time (`"$tool" --version`) is
  reported by `sh/no-dynamic-invocation` rather than checked against the allowlist.
