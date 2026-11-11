# What `posix-portable` reports, and what stays with shellcheck

Scope decision for the `posix-portable` preset (issue #210).

`posix-portable` was described as "for scripts that must run under any POSIX `sh`", yet a `#!/bin/sh` script full of `[[`, `let`, `local`, `source` and `echo -e` linted clean. This note decides which of those constructs the plugin reports and which stay with shellcheck, using what real shells do with them.

## The test for being in scope

A construct is in scope when all of these hold:

1. **POSIX does not define it.** The standard either lists it as unspecified or leaves its meaning to the implementation.
2. **It really fails on dash, the reference shell.** dash is `/bin/sh` on Debian and Ubuntu, so it is the shell these scripts most often meet, and it is available in CI. "Fails" means it is not found or is a syntax error. A finding is a claim that the script breaks, and that claim has to be true somewhere a user can check.
3. **The parser does not already reject it.** A construct the parser rejects under `dialect: "posix"` is already a finding, one at a time, as a parse error.
4. **The issue's reproduction names it.** Reproducing shellcheck's SC3xxx catalog is a non-goal, and `docs/shellcheck.md` keeps "is this construct a bug" with shellcheck. The plugin takes the common constructs that defeat the preset's name and no more.

`bash --posix` cannot be the check. POSIX mode changes how Bash resolves conflicts with the standard, and it does not turn off Bash's extensions: it accepts every construct below. BusyBox ash cannot be the check either, because it accepts `[[`, `let`, `source` and `local`, and even `function f {}` and `${v//a/b}`, which dash rejects.

## What the shells do

Each script ran with `<shell> -c '<script>'`. "127" means the shell printed `<name>: not found` and the status of the command was 127. Shells: dash from macOS 27.2 (`/bin/dash`), GNU bash 5.3.9 with `--posix`, ksh `AJM 93u+ 2012-08-01`, and BusyBox 1.37.0 ash on Alpine 3.23.4. shellcheck is 0.11.0, run on a `#!/bin/sh` file.

| Script | dash | BusyBox ash | `bash --posix` | ksh93 | shellcheck | `posix` parser |
|---|---|---|---|---|---|---|
| `if [[ a == a ]]; then echo yes; else echo no; fi` | 127, prints `no` | prints `yes` | prints `yes` | prints `yes` | SC3010 | command named `[[` |
| `let n=1+2` | 127, `n` unset | `n=3` | `n=3` | `n=3` | SC3039 | command named `let` |
| `source ./lib.sh` | 127, file not read | reads it | reads it | reads it | SC3046 | command named `source` |
| `f() { local v=1; echo "$v"; }; f` | prints `1` | prints `1` | prints `1` | 127, prints an empty line | SC3043 | command named `local` |
| `echo -e x` | exit 0, prints `-e x` | exit 0, prints `x` | exit 0, prints `x` | exit 0, prints `x` | SC3037 | command named `echo` |

Under `set -e`, the 127 stops the script, except in an `if` condition: dash takes the `else` branch and carries on, which is the worst case for `[[`.

The three reported constructs and the alternatives their messages recommend are also probes in `scripts/compat-matrix/`, so every Bash release in the matrix and a dash built from source are checked the same way as the other gates. The results are in the Evidence table of `docs/compat.md`. BusyBox ash and ksh93 are not in that matrix, so their columns above come only from the runs described here.

## Decisions

### `[[ … ]]`: reported, `compat/no-double-bracket`

POSIX [section 2.4, Reserved Words](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_04) lists `[[` and `]]` among the words whose results are unspecified. dash has no such word and fails as shown. shellcheck's `[[` checks are about misuse, so the new rule answers a different question: whether the target shell has the construct at all. The parser ends the command at `&&` or `||`, so the rule reports the `[[` word, not the node. A `[[` containing a parenthesis is already a parse error.

### `let`: reported, `compat/no-let`

POSIX [section 2.9.1.4, Command Search and Execution](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_09_01_04), step 1(b), lists `let` among the command names whose results are unspecified. dash has no such command. The portable spelling is arithmetic expansion.

### `source`: reported, `compat/no-source`

Section 2.9.1.4 lists `source` too, and dash has no such command. The portable spelling is the `.` special built-in, offered as a suggestion only where the rewrite reads the same file with the same effect (see the rule's page). One difference remains: POSIX has a non-interactive shell abort when [`.`](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#dot) finds no readable file, so `. ./missing || echo fallback` ends the script with status 2 on dash, where Bash's `source` runs the fallback. The rule's page and the suggestion's text both say so.

### A function with the same name: exempt by name only

A file defining a `let` or `source` function is exempt for calls that name it directly, since dash can run that function; `bash --posix` refuses a `source` definition. The check reads the name across the whole file, with no flow analysis, so it does not prove the function exists at the call. A call before the definition, a definition in a branch not taken, in a subshell or in a function never called, and a later `unset -f` all stay silent, and dash still fails with status 127. A call through a wrapper is reported, because `command`, `env` and `exec` do not run functions and dash has no `builtin`.

### `local`: left to shellcheck (SC3043)

Section 2.9.1.4 lists `local` as unspecified, so it is not POSIX. But it does not fail on dash or BusyBox ash, the two shells this issue checks against, or under `bash --posix`, so the second test above is not met and a finding could not honestly claim the script breaks there. It does fail on ksh93, which has no `local`, and a script relying on it there gets an unset variable. It stays out because it does not fail on dash, and the corpus shows it in `#!/bin/sh` scripts people depend on (`rustup-init.sh` is one; 53 of the 2,081 corpus files with an `sh` or `dash` shebang have a line starting with `local`). The preset's description names it as not reported.

### `echo -e`: left to shellcheck (SC3037)

This one is a different kind of problem. The grammar defines the command, and every shell tested exits 0. Only the output differs: dash prints `-e x`, the others print `x`. POSIX [`echo`](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/echo.html) makes a first operand of `-` followed by characters from `{e, E, n}` implementation-defined, and on XSI-conformant systems it is written as text, which is what dash does. So `echo -e x` is not "a construct that fails": dash is conforming, and a script could mean it literally. It stays out because it does not fail on dash, and a gate here means "this shell lacks the feature", not "the output differs". The preset's description names it as not reported.

## A branch for one shell

`[[`, `let` and `source` are commands to dash, not syntax, so dash only fails when it runs one. The corpus soak showed real scripts relying on that: 10 of the first 19 findings on `#!/bin/sh` files sat in a branch for one shell, and dash never enters it (`oh-my-bash/tools/uninstall.sh`, `if [ -n "${BASH_VERSION-}" ]; then … source ~/.bashrc; fi`, and nine `[[ -o … ]]` in `nvm`'s tests after `[ -n "${ZSH_VERSION-}" ] || exit 0` or in `if [ -n "${ZSH_VERSION-}" ]`). A finding there would claim a failure that cannot happen, so the rules exempt the shapes `docs/compat.md` lists. Recognition is shallow and syntactic, like the guard in `require-tty-guard`: it has no dataflow and reads only a direct test of `BASH_VERSION`, `KSH_VERSION` or `ZSH_VERSION`.

## Other constructs that lint clean

Probing beyond the reproduction found more constructs that pass under `posix-portable`. They are out of scope under the fourth test, not because they are fine, and each is named in `docs/compat.md`. The first group (`declare`, `typeset`, `shopt`, `(( ))` and `+=`) fails on both dash and BusyBox ash, and still stays out, for two reasons. shellcheck reports each one under `#!/bin/sh`, with the codes below. And the corpus has almost none of them where this preset applies: of the 2,081 corpus files with an `sh` or `dash` shebang, a line starting with the construct appears in 1 file for `declare`, 1 for `typeset`, 2 for `shopt`, 1 for `(( ))` and none for `+=`. That is a text search, so it is a rough count, and it includes lines in a branch for one shell.

| Construct | dash | BusyBox ash | `bash --posix` | shellcheck |
|---|---|---|---|---|
| `declare x=1`, other than `-A`, `-g`, `-n`, `-l` and `-u` | 127 | 127 | works | SC3044 |
| `typeset x=1`, other than `-A`, `-g`, `-n`, `-l` and `-u` | 127 | 127 | works | SC3044 |
| `shopt -s nullglob`, any option but `lastpipe` and `globstar` | 127 | 127 | works | SC3044 |
| `(( 1 + 1 ))` | 127 (runs `1`) | 127 (runs `1`) | works | SC3006 |
| `x+=2` | 127 | 127 | appends | SC3024 |
| `[ a == a ]` | status 2 | works | works | SC3014 |
| `$'a'` | prints `$a` | prints `a` | prints `a` | SC3003 |
| `$"a"` | prints `$a` | prints `$a` | prints `a` | SC3004 |
| `{a,b}` | prints `{a,b}` | prints `{a,b}` | prints `a b` | SC3009 |

The parser already rejects these under `dialect: "posix"`, each as a parse error: `function f {}`, `${v//a/b}`, `${v:1:1}`, `${!v}`, `<<<`, `<(…)`, `&>`, `|&`, `select`, arrays, C-style `for`, and a `[[` containing a parenthesis.

## What this means for the preset's description

The preset no longer promises "any POSIX `sh`". Its introducing sentence in the READMEs and `docs/compat.md` says what it reports and what it does not, and that a clean run is not proof of portability. Run shellcheck beside it, as `docs/shellcheck.md` already says.

## How the decision is held in place

`packages/eslint-plugin/test/compat/posix-gates-real-shell.test.ts` runs the reported constructs, their alternatives, a branch for one shell, the same-name function cases, `.` on a missing file, and `local` and `echo -e` under dash, and fails in CI if dash is missing. The BusyBox ash and ksh93 columns above were run by hand: CI has neither shell.
