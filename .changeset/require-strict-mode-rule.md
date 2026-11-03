---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/require-strict-mode` rule. It reports a script that does not turn on its strict-mode shell options within its first few top-level statements. By default, `errexit`, `nounset` and `pipefail` must all be on within the first 5 statements. It checks which options end up on, not the text, so `set -euo pipefail`, `set -e; set -u; set -o pipefail` and `set -o errexit -o nounset -o pipefail` all pass, while a `set +e` later in the window turns `errexit` off again. The autofix inserts the prologue after the shebang, or at line 1, using the file's line ending.

Options: `mode` (a `set` command string, or a list of option names such as `['errexit', 'nounset']` for POSIX `sh`), `withinStatements` (default `5`) and `allowShebangOnly` (default `false`; when `true`, options on the shebang line such as `#!/usr/bin/env -S bash -euo pipefail` count). The rule is not enabled in any shipped config.
