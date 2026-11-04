---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`posix-portable` now reports `[[ … ]]`, `let` and `source`, through three new rules at `error`: `sh/compat/no-double-bracket`, `sh/compat/no-let` and `sh/compat/no-source`. Each construct fails on dash with `not found`, and an `if [[ … ]]` there silently takes its `else` branch, yet a `#!/bin/sh` script using them linted clean. Scripts linted under this preset can get new findings. The rules report only under `dialect: "posix"`, so `dialect: "bash"` and the `bash-3.2` preset do not change. `no-source` suggests `.` where the rewrite reads the same file with the same effect, except that `.` ends the script when the file is missing. A `let` or `source` function defined anywhere in the file exempts direct calls by name only, so a call the function cannot reach at run time stays silent; a call through a wrapper such as `command` is reported.

The preset no longer claims to cover any POSIX `sh`. `local`, `echo -e` and the other constructs listed in `docs/compat.md` stay with shellcheck, and a clean run does not prove a script is portable. `local` works on dash and BusyBox ash, and `echo -e` exits 0 everywhere with only its output differing.
