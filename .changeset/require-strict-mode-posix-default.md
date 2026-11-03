---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Stop `sh/require-strict-mode`'s autofix from inserting `pipefail` into POSIX scripts by default. When `mode` is not configured and `languageOptions.dialect` is `posix`, the rule now requires and inserts `set -eu` (`errexit` and `nounset`). Shells that predate POSIX.1-2024, such as older `dash` and BusyBox `ash`, reject `set -o pipefail`, so the old default could break a working `#!/bin/sh` script. The `bash`, `bats`, `mksh` and `zsh` dialects keep the `set -euo pipefail` default. A configured `mode` always wins, so `mode: ['errexit', 'nounset', 'pipefail']` still requires `pipefail` under `posix`.
