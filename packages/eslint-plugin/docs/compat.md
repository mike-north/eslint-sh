# Version compatibility (`compat/*` rules)

The `compat/*` rules report shell features that the shell you deploy to does not have. They
are for scripts that must run on an older Bash, such as the Bash 3.2 that macOS ships as
`/bin/bash`, or on a plain POSIX `sh`.

The parser does not do this for you. It accepts everything its grammar knows, whatever target
you configure: Bash mode parses `declare -A` and `mapfile` even with `shellVersion: "3.2"`, and
POSIX mode parses `declare -A` as an ordinary command. Only the `compat/*` rules enforce the
target.

A `compat/*` finding stays reported when the code is behind a runtime version guard
(`if (( BASH_VERSINFO[0] >= 4 )); then …`): the rules do not follow control flow. Silence a guarded
use with a disable comment on the line before it:

```sh
if (( BASH_VERSINFO[0] >= 4 )); then
  # eslint-disable-next-line sh/compat/no-mapfile
  mapfile -t lines < file
fi
```

## Rules

| Rule | Feature | Bash | POSIX sh |
| ---- | ------- | ---- | -------- |
| [`sh/compat/no-associative-arrays`](./rules/compat/no-associative-arrays.md) | `declare -A`, `typeset -A` | 4.0 | no |
| [`sh/compat/no-case-modification`](./rules/compat/no-case-modification.md) | `${v^}`, `${v^^}`, `${v,}`, `${v,,}` | 4.0 | no |
| [`sh/compat/no-coproc`](./rules/compat/no-coproc.md) | `coproc` | 4.0 | no |
| [`sh/compat/no-declare-g`](./rules/compat/no-declare-g.md) | `declare -g`, `typeset -g` | 4.2 | no |
| [`sh/compat/no-lastpipe-semantics`](./rules/compat/no-lastpipe-semantics.md) | `shopt -s lastpipe` | 4.2 | no |
| [`sh/compat/no-mapfile`](./rules/compat/no-mapfile.md) | `mapfile`, `readarray` | 4.0 | no |
| [`sh/compat/no-negative-array-index`](./rules/compat/no-negative-array-index.md) | `${arr[-1]}`, `arr[-1]=x` | 4.3 | no |

The Bash column is the oldest Bash release that has the feature, taken from the Bash release notes
([NEWS](https://tiswww.case.edu/php/chet/bash/NEWS)). Bash 4.2 NEWS already lets a negative array subscript be read;
4.3 NEWS adds assigning and unsetting, and the table uses 4.3, the first release where every use works. The `bash-3.2` and `posix-portable` presets enable them; see
[Presets](#presets).

## Setting the target

Every `compat/*` rule reads the same two `languageOptions`, and nothing else. They have no rule
options of their own:

```js
// eslint.config.js
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin';

export default defineConfig({
  files: ['**/*.sh'],
  extends: [sh.configs.recommended],
  languageOptions: { dialect: 'bash', shellVersion: '3.2' },
  rules: {
    'sh/compat/no-associative-arrays': 'error',
    'sh/compat/no-mapfile': 'error',
    // …and the other rules in the table above.
  },
});
```

A gated feature is available, and its rule reports nothing, according to these rules:

- **`shellVersion` unset means the newest version.** With no `shellVersion`, every Bash feature
  is available and no `compat/*` rule reports under `dialect: "bash"`. Set a version to opt in.
- **Versions compare numerically, major first, then minor.** `shellVersion` has the shape
  `MAJOR[.MINOR]`. A missing minor is `0`, so `"4"` is the same as `"4.0"`. Each part is a
  number, not text, so `"3.10"` is newer than `"3.2"` and still older than `"4.0"`. A feature
  is available when `shellVersion` is its minimum version or newer.
- **`dialect: "posix"` makes Bash-only features unavailable at any `shellVersion`.** A POSIX sh
  script cannot rely on a feature that only Bash has, whatever version number is configured.
- **`dialect: "bats"` is gated as Bash**, because Bats test files run under Bash.
  `shellVersion` is the version of that Bash.
- **`dialect: "mksh"` and `dialect: "zsh"` are not gated.** These shells number their own
  releases, so a `shellVersion` there is not a Bash version, and the rules have no data on
  which of their releases added which feature. The `compat/*` rules report nothing for them.

## Presets

Two presets name a deployment target and enable every rule that enforces it, so you do not list
the rules yourself:

- **`sh.configs['bash-3.2']`** sets `languageOptions: { dialect: 'bash', shellVersion: '3.2' }`
  and enables all seven `compat/*` rules at `error`. Use it for scripts that must run on the Bash
  3.2 that macOS ships as `/bin/bash`.
- **`sh.configs['posix-portable']`** sets `languageOptions: { dialect: 'posix' }` and enables the
  same seven rules, `sh/compat/shebang-matches-dialect`, and `sh/require-strict-mode` configured
  as `set -eu`, all at `error`. Use it for scripts that must run under any POSIX `sh`. Strict mode
  is `set -eu` and not `set -euo pipefail` because `pipefail` joined POSIX only in POSIX.1-2024,
  and older `dash` and BusyBox `ash` reject it, so a `pipefail` requirement would make the
  autofix break a working `#!/bin/sh` script.

Both presets are single objects with no `files`; extend them from an entry that lists your
scripts, after `recommended` if you want its rules too:

```js
// eslint.config.js
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin';

export default defineConfig([
  { files: ['scripts/**/*.sh'], extends: [sh.configs.recommended, sh.configs['bash-3.2']] },
  { files: ['install/?*'], extends: [sh.configs.recommended, sh.configs['posix-portable']] },
]);
```

Because the presets carry `languageOptions`, a `languageOptions` of your own in the same entry
overrides them key by key. To run these rules beside shellcheck, see [shellcheck](./shellcheck.md).

## Fixes

The `compat/*` rules never autofix, because the portable alternative can change how a script
behaves. Where a rewrite with the same behavior exists, the rule offers it as an editor
suggestion that you apply by choice. Each rule's page says when it offers one.
