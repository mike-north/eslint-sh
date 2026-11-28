# `sh/shebang-matches-dialect`

Require the shebang to name the same kind of shell, bash or POSIX, as `languageOptions.dialect`.

| Configs                         | Fixable     | Languages |
| ------------------------------- | ----------- | --------- |
| `recommended`, `agent-authored`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Dialect-sensitive rules read `languageOptions.dialect` from your config, not the file. When the
two disagree they advise for the wrong shell. A `#!/bin/sh` script linted under the default
`bash` dialect is told, by [`sh/require-strict-mode`](./require-strict-mode.md), to turn on
`pipefail`, which dash and older BusyBox `ash` reject. This rule reports the disagreement once,
at the shebang (line 1, in full), so the fix is one config entry or one line.

It reports two cases:

- **`posixShebangBashDialect`**: the shebang runs a POSIX shell (`sh`, `dash` or `ash`) but the
  dialect is `bash` (the default).
- **`bashShebangPosixDialect`**: the shebang runs `bash` but the dialect is `posix`.

The shell is found the way [`sh/require-shebang`](./require-shebang.md) finds it: an absolute
interpreter path (`#!/bin/sh`, `#!/usr/local/bin/bash`), or an absolute-path `env` and the command
it runs (`#!/usr/bin/env sh`, `#!/usr/bin/env -S bash -e`). A relative interpreter such as
`#!sh` is not read; `sh/require-shebang` reports it.

On Linux, a terminal carriage return on a bare interpreter name stays part of the name.
`sh/require-shebang` reports that unrecognized interpreter.

Nothing else is reported. A file with no shebang is clean here (that is `sh/require-shebang`'s
concern), as is a shebang that names another interpreter, and any file whose dialect is `mksh`,
`zsh` or `bats`. A shebang and dialect that already agree are clean: `#!/usr/bin/env bash` under
`bash`, `#!/bin/sh` under `posix`.

The message tells you to set the dialect for these files, or to change the shebang. To set it,
scope `languageOptions.dialect` to the files that use that shell:

```js
// eslint.config.js
export default [
  {
    files: ['scripts/posix/**/*.sh'],
    languageOptions: { dialect: 'posix' },
  },
];
```

## Options

This rule has no options.

```js
// eslint.config.js
{
  rules: {
    'sh/shebang-matches-dialect': 'error',
  },
}
```

## Examples

### Incorrect

<!-- example: {"dialect": "bash", "messageIds": ["posixShebangBashDialect"], "findings": 1} -->
```sh
#!/bin/sh
# dialect: 'bash' (the default): posixShebangBashDialect
echo "hello"
```

<!-- example: {"dialect": "bash", "messageIds": ["posixShebangBashDialect"], "findings": 1} -->
```sh
#!/usr/bin/env dash
# dialect: 'bash': posixShebangBashDialect
echo "hello"
```

<!-- example: {"dialect": "posix", "messageIds": ["bashShebangPosixDialect"], "findings": 1} -->
```sh
#!/usr/bin/env bash
# dialect: 'posix': bashShebangPosixDialect
echo "hello"
```

### Correct

<!-- example: {"dialect": "bash"} -->
```sh
#!/usr/bin/env bash
# dialect: 'bash'
echo "hello"
```

<!-- example: {"dialect": "posix"} -->
```sh
#!/bin/sh
# dialect: 'posix'
echo "hello"
```

```sh
echo "no shebang: sh/require-shebang's concern, not this rule's"
```

## When not to use it

Turn it off if your project deliberately lints POSIX-shebang scripts as bash, for example
because every `sh` on your targets is bash. Also turn it off for files you only source, whose
shebang is never read.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck chooses its dialect from the shebang (or a `shell=` directive) and then checks the file
against it, so it has no notion of a mismatch between the shebang and a separately configured
dialect. Its SC3xxx checks report bash-only features in a `#!/bin/sh` script, which is
a different question: that the syntax is wrong for the shebang, not that your lint configuration
disagrees with it. This rule keeps eslint-sh's own dialect-sensitive rules honest about the
shell they are advising for.
