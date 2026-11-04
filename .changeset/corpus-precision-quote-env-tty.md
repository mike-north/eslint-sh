---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Precision fixes from a review of these rules' findings on real scripts:

- `sh/quote-expansions` no longer reports a bare reference to a Bash variable that always holds an integer under `dialect: "bash"` or `"bats"`: `$RANDOM`, `$SECONDS`, `$LINENO`, `$PPID`, `$UID`, `$EUID`, `$OPTIND` and `$BASH_SUBSHELL`. Each always expands to a single word with no glob characters, like `$?` and `$#`. They still report under `dialect: "posix"`, where they are ordinary variables, and with an operator that substitutes other text (`${RANDOM/1/ }`). `$BASHPID`, `$EPOCHSECONDS` and `$SRANDOM` still report, because an older Bash leaves them unset.
- `sh/quote-expansions` now reports an unquoted indirect expansion of a special parameter, such as `${!#}` (the last positional parameter). It was skipped as if it were `$#`.
- `sh/no-secret-env-reads` no longer reports a length (`${#API_KEY}`) or an alternate value (`${API_KEY:+word}`, `${API_KEY+word}`), which expand to a number or to `word`, never to the secret. A read nested inside `word` still reports.
- `sh/require-tty-guard` accepts a test that stdin is a pipe as a guard: `[ -p /dev/stdin ]`, `test -p /dev/stdin` and `[[ -p /dev/stdin ]]`, with `/dev/fd/0` accepted for `/dev/stdin`. A `read` inside such a guard runs only when its input is piped in.
