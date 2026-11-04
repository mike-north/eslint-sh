---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`set` and `env` arguments are read as the shells and GNU `env` read them in two more cases. A lone `+` in `set + -euo pipefail` no longer ends option processing, so `sh/require-strict-mode` accepts that line as the strict prologue (bash and dash ignore the `+`). In a shebang, `NAME=value` assignments after `env --` are skipped when finding the command `env` runs, so `#!/usr/bin/env -- FOO=1 bash` is a recognized `bash` shebang for `sh/require-shebang` and the other shebang-reading rules instead of an unrecognized interpreter.
