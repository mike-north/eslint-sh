# Running eslint-sh beside shellcheck

Run both. They answer different questions, and each is blind to what the other checks.

- **shellcheck** is the general-correctness tool. It finds shell gotchas: quoting and
  word-splitting mistakes, constructs that behave differently from how they read, and
  portability problems for the shell named in the shebang. It works from a fixed catalog of
  checks and has no plugin system, so it cannot learn your project's rules.
- **eslint-sh** is the policy tool. It enforces conventions and contracts that shellcheck
  treats as style or cannot express: a required strict-mode prologue, declared commands,
  network wrappers, and the shell version or dialect you deploy to.

eslint-sh does not aim to reproduce shellcheck's diagnostic catalog. If a check is only about
whether a construct is a bug, shellcheck owns it.

## Running both

They are independent commands with independent exit codes. Run them side by side in CI and in
your editor:

```sh
git ls-files -z '*.sh' '*.bash' 'bin/*' | xargs -0 sh -c '[ "$#" -eq 0 ] || exec shellcheck -- "$@"' sh
npx eslint . --max-warnings 0
```

The first command checks every tracked shell script, including extensionless ones under `bin/`,
and does nothing in a project with no such files. Adapt the pathspecs to where your scripts live.

`eslint .` lints the files your config's `files` patterns select, including extensionless
scripts when the config lists `bin/?*`. A CLI glob such as `'scripts/**/*.sh'` would skip them.
For a complete GitHub Actions job, exit codes, a pre-commit hook and editor setup, see the
[`eslint-sh` README](https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-sh/README.md#continuous-integration).

Give them the same target shell, since each reads its own configuration. shellcheck takes it
from the shebang, a `# shellcheck shell=…` directive, or a `.bash`, `.bats` or `.ksh` extension;
eslint-sh takes it from `languageOptions.dialect` and `languageOptions.minBashVersion`. The `bash-3.2` and
`posix-portable` presets set the latter for you, and
[`sh/shebang-matches-dialect`](./rules/shebang-matches-dialect.md) reports a
shebang that disagrees with the configured dialect, so the two tools do not end up advising for
different shells.

Silence each tool with its own directive: `# shellcheck disable=SC2086` for shellcheck and
`# eslint-disable-next-line sh/quote-expansions -- reason` for eslint-sh. One does not
silence the other.

## Who owns what

| Concern | Owner | Notes |
| ------- | ----- | ----- |
| Quoting and word splitting in general (SC2086, SC2068, …) | shellcheck | eslint-sh's [`quote-expansions`](./rules/quote-expansions.md) covers only the list contexts it documents, deliberately. |
| Unreachable code, useless commands, misuse of `[` / `[[` / `test`, `$?` mistakes | shellcheck | Correctness gotchas with no policy dimension. |
| Bugs caused by subshells, pipelines, and `read` without `-r` | shellcheck | Parsing and scoping behavior. |
| `source` of a path shellcheck cannot follow (SC1090, SC1091) | shellcheck | Configure its `source-path`. eslint-sh only objects to a non-literal path as a policy. |
| Bash-only syntax in a script whose shebang says `sh` (SC3xxx) | shellcheck | It judges the file against its own shebang. eslint-sh reports only the few constructs [`posix-portable`](./compat.md#presets) names, and leaves `local`, `echo -e` and [the rest](./compat.md#what-posix-portable-does-not-report) here. |
| Bash-only features on a specific Bash version, such as the 3.2 macOS ships | eslint-sh | shellcheck cannot be pointed at a Bash version. See [version compatibility](./compat.md). |
| Whether the shebang agrees with the dialect you lint for | eslint-sh | [`shebang-matches-dialect`](./rules/shebang-matches-dialect.md). |
| A strict-mode prologue every script must start with | eslint-sh | shellcheck only warns about the consequences of lacking one. |
| Which commands a script may run, and that each is declared | eslint-sh | [`no-dynamic-invocation`](./rules/no-dynamic-invocation.md), [`no-undeclared-commands`](./rules/no-undeclared-commands.md), [`no-unused-declarations`](./rules/no-unused-declarations.md). Needs your declaration convention. |
| Network commands going through your wrapper | eslint-sh | [`require-network-wrapper`](./rules/require-network-wrapper.md). Needs your wrapper name. |
| Secrets passed as flags or read from environment variables | eslint-sh | [`no-secret-flags`](./rules/no-secret-flags.md), [`no-secret-env-reads`](./rules/no-secret-env-reads.md). |
| Size and structure caps on a script | eslint-sh | [`max-script-complexity`](./rules/max-script-complexity.md). |
| Guarding interactive `read` with a TTY check | eslint-sh | [`require-tty-guard`](./rules/require-tty-guard.md). shellcheck's `read` checks concern how input is parsed. |

## Deliberate overlaps

Some eslint-sh rules report the same code as a shellcheck check. They exist anyway for the
reason given, and each rule's page has a "Relationship to shellcheck" section. The shellcheck findings for the version-compat rules below were observed with shellcheck 0.11.0 under `-s sh` and `-s bash`.

| eslint-sh rule | Overlapping shellcheck code | Why the rule exists anyway |
| -------------- | --------------------------- | -------------------------- |
| [`sh/quote-expansions`](./rules/quote-expansions.md) | SC2086, SC2068 | Makes unquoted expansions a project policy with a severity you choose, and offers a quoting suggestion. It is `warn` in `recommended`; disabling it when you enforce SC2086 avoids double reports, but also drops checks in command-name position and `for … in` lists, which SC2086 never reports. |
| [`sh/no-eval`](./rules/no-eval.md) | SC2294 (`eval` on arrays), SC1090 (non-literal `source`) | shellcheck flags `eval` only in specific misuse patterns. The rule treats every `eval` and every non-literal `source` as a reviewable exception. |
| [`sh/no-unchecked-cd`](./rules/no-unchecked-cd.md) | SC2164 | Offers a suggestion and covers `pushd` and `popd` too. shellcheck suppresses SC2164 for shebang errexit flags; `ignoreWhenErrexit` reads only prologue `set` statements, so the rule still reports those unchecked directory changes. |
| [`sh/require-shebang`](./rules/require-shebang.md) | SC2148, SC1008 | Requires a recognized shebang even when shellcheck infers the shell from a `.bash`, `.bats` or `.ksh` extension, a directive or a command-line flag and emits no SC2148. |
| [`sh/no-masked-exit-status`](./rules/no-masked-exit-status.md) | SC2155 | `require-strict-mode` makes `set -euo pipefail` a contract, and `local x=$(cmd)` is the most common way a script that honours it still swallows a failure. shellcheck offers no fix; the rule offers the split as an editor suggestion and can be limited to files where errexit is on. It is not in `recommended`, because that preset runs beside shellcheck. |
| [`sh/prefer-local`](./rules/prefer-local.md) | SC2155 (a related check) | Requires `local` declarations. Declare a variable on a separate line from a command substitution to avoid SC2155. |
| [`sh/compat/no-associative-arrays`](./rules/compat/no-associative-arrays.md), [`no-case-modification`](./rules/compat/no-case-modification.md), [`no-negative-array-index`](./rules/compat/no-negative-array-index.md), [`no-mapfile`](./rules/compat/no-mapfile.md) | SC3044 (the `declare` or `mapfile` command, not the `-A` option), SC3043 (`local -A`), SC3054 (`${a[-1]}`), SC3059 (case modification) | shellcheck reports these only for scripts it treats as POSIX `sh`. These rules report them for a Bash version you name. |
| [`sh/compat/no-double-bracket`](./rules/compat/no-double-bracket.md), [`no-let`](./rules/compat/no-let.md), [`no-source`](./rules/compat/no-source.md) | SC3010 (`[[`), SC3039 (`let`), SC3046 (`source`), under `-s sh` only | Under `-s bash` shellcheck reports nothing for `[[` or `source`, and for `let` only SC2219, a style note that prefers `(( ))`. These rules report them for the dialect you configure, because they fail on dash and would otherwise defeat a preset named for portability. |
| [`sh/compat/no-test-v`](./rules/compat/no-test-v.md), [`no-wait-n`](./rules/compat/no-wait-n.md), [`no-globstar`](./rules/compat/no-globstar.md), [`no-pipe-all`](./rules/compat/no-pipe-all.md), [`no-fd-variable`](./rules/compat/no-fd-variable.md), [`no-unicode-escape`](./rules/compat/no-unicode-escape.md) | SC3016 (`test -v`, with SC3010 for `[[`), SC3045 (`wait -n`), SC3044 (`shopt`), SC3029 (`\|&`), SC3022 (`{fd}`), SC3003 (`$'…'`) | shellcheck reports these Bash features only for scripts it treats as POSIX `sh`. These rules report them for a Bash version you name. |
| [`sh/compat/no-nameref`](./rules/compat/no-nameref.md), [`no-case-attributes`](./rules/compat/no-case-attributes.md) | SC3043 (`local`), SC3044 (`declare`, `typeset`): the command, not the `-n`, `-l` or `-u` option | Under `-s sh` shellcheck reports the command that carries the option; under `-s bash` it reports nothing for either. These rules report the option for a Bash version you name. |
| [`sh/compat/no-brace-sequence-padding-step`](./rules/compat/no-brace-sequence-padding-step.md) | SC3009 (brace expansion, under `-s sh` only) | Under `-s sh` shellcheck reports every brace expansion, a plain `{1..3}` and `{a,b}` too, as undefined in POSIX sh. Under `-s bash` it reports nothing, so a Bash older than 4.0 gets no finding for the padded and stepped forms. The rule reports only those two forms, for a Bash version you name. |
| [`sh/compat/no-case-fallthrough`](./rules/compat/no-case-fallthrough.md) | SC2127 (an error, not an SC3xxx check) | Under `-s sh` shellcheck asks for a bash or ksh shebang; under `-s bash` it reports nothing. The rule reports `;&` and `;;&` for a Bash version you name. |
| [`sh/compat/no-epoch-variables`](./rules/compat/no-epoch-variables.md) | SC3028 (`$EPOCHSECONDS`, `$EPOCHREALTIME`, under `-s sh` only) | Under `-s bash` shellcheck reports nothing, so a Bash older than 5.0 gets no finding. The rule reports them for a Bash version you name. |
| [`sh/compat/no-append-all-redirect`](./rules/compat/no-append-all-redirect.md), [`no-parameter-transformation`](./rules/compat/no-parameter-transformation.md), [`no-printf-time-format`](./rules/compat/no-printf-time-format.md), [`no-nounset-empty-array`](./rules/compat/no-nounset-empty-array.md) | none | shellcheck reports nothing for `&>>`, `${v@op}`, `printf '%(…)T'` or an empty array under `set -u`, under `-s sh` or `-s bash` (it reports only the array syntax, SC3030 and SC3054, under `-s sh`). |
| [`sh/compat/no-lastpipe-semantics`](./rules/compat/no-lastpipe-semantics.md) | SC2030, SC2031 | shellcheck explains the subshell effect of lastpipe; the rule reports `shopt -s lastpipe` on a Bash that lacks it. |
| [`sh/shebang-matches-dialect`](./rules/shebang-matches-dialect.md) | SC3xxx | shellcheck judges the syntax against the shebang. This rule compares the shebang with your configured dialect, a different question. |
| [`sh/require-strict-mode`](./rules/require-strict-mode.md) | none directly (SC2164, an unchecked `cd`, is one consequence) | shellcheck has no check that requires strict mode. |

`sh/compat/no-nounset-empty-array` requires explicit opt-in for `bash-3.2`. Enable it when a
script runs with `set -u` on Bash below 4.4 and its arrays can really be empty. Local checks
cannot prove safety across every caller or helper contract. `posix-portable` still enables it.
