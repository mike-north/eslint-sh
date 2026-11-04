# shellcheck findings on the corpus, and which ones eslint-sh covers

This measures which common shellcheck findings eslint-sh already reports and which it doesn't. It
uses the real tools on the same files, not the "Relationship to shellcheck" sections in the
docs. It is meant to decide which rules to build next. No rule was changed.

## Re-running

```sh
NX_SKIP_NX_CACHE=true pnpm build
pnpm soak:corpus -- --corpus "$CORPUS" --out "$SOAK"
pnpm soak:shellcheck-coverage -- --corpus "$CORPUS" --results "$SOAK/results.json" --out "$COV" --timeout 60
```

`shellcheck` must be on `PATH`, or passed with `--shellcheck PATH`. One way to install it without
root is `python3 -m venv sc && sc/bin/pip install shellcheck-py`, which provides
`sc/bin/shellcheck`. After the first run, `--reuse` compares a new soak against the saved
shellcheck findings without running shellcheck again. The script's header documents every
option.

## Inputs

- **shellcheck 0.11.0**, run with `--norc -f json1` from each project's root, one process per
  file, with a 60-second timeout per file. `--norc` means a project's own `.shellcheckrc` does
  not hide codes, but in-file `# shellcheck disable=` directives still apply. `-x` was not
  passed, so shellcheck did not follow `source`d files.
- **Corpus:** the 21 projects in `scripts/corpus-soak/manifest.json` at their pinned commits:
  6,447 files, selected the same way the soak selects them.
- **eslint-sh:** every finding from all four soak runs (`recommended`, `agent-authored`,
  `bash-3.2`, `posix-portable`), pooled and deduplicated. A rule counts if any shipped preset
  enables it.
- **Files compared:** 6,321. Two kinds of file are left out of the comparison: 125 files that
  eslint-sh cannot parse under their own dialect, and `nvm/nvm.sh`, which shellcheck did not
  finish within 60 seconds (it was still running after 9 minutes and using 12 GB).

shellcheck reported 50,180 findings in 191 codes: 37,853 info, 10,190 warning, 1,128 error and
1,009 style. eslint-sh reported 85,634.

## Method

**Measured.** These are computed over every finding:

- Findings per code, files per code, projects per code, and whether shellcheck offers its own
  fix.
- Overlap per code and per rule. A rule overlaps a code when it reports on a line range that
  intersects the code's lines in the same file. For the codes that correspond to a rule, the
  overlap was also checked at the column.

**Heuristic.** These are computed over every finding, but with regular expressions over the
source line, so they are approximate:

- The reasons behind `no-unchecked-cd`'s extra findings.
- The positions of `quote-expansions`' extra findings.
- How many SC2155 findings are in files that turn on errexit.

**Sampled.** These findings were read by hand:

- 25 each of SC2155, SC2034, SC2154, SC2162 and SC2004. The samples are chosen by a stable hash
  and spread across projects (`samples.md` in the output directory).
- 10 each of SC2016, SC2006, SC2181, SC2031 and SC2329.
- 24 of `no-unchecked-cd`'s findings that have no SC2164 beside them.
- 30 of `quote-expansions`' findings that have no shellcheck quoting code beside them.

A line-level overlap is only an upper bound on coverage. For example, `no-undeclared-commands`
reports on a third of all lines, so it "overlaps" almost every code by chance. The
classification below therefore relies only on the rule that corresponds to each code.

## The most frequent codes

| Code                                   | Findings | Projects | Largest project | eslint-sh overlap                                      | Class                                    |
| -------------------------------------- | -------: | -------: | --------------- | ------------------------------------------------------ | ---------------------------------------- |
| SC2086 unquoted expansion              |   21,913 |       18 | oss-fuzz 56%    | `quote-expansions` 21,484 of 21,486 at the same column | covered                                  |
| SC2016 expression in single quotes     |   10,258 |       12 | git 95%         | none                                                   | not covered, no rule needed              |
| SC2034 variable appears unused         |    3,655 |       18 | git 53%         | none                                                   | not covered, no rule needed              |
| SC1091 not following a sourced file    |    3,329 |       17 | git 44%         | `no-eval` 1,578 (47%), only on non-literal paths       | partly covered                           |
| SC2155 declare and assign separately   |    1,297 |       14 | podman 36%      | none (`prefer-local` 0)                                | **not covered: rule recommended**        |
| SC2046 unquoted `$(…)`                 |      938 |       12 | oss-fuzz 75%    | `quote-expansions` 930 of 930                          | covered                                  |
| SC2154 referenced but not assigned     |      916 |       14 | oh-my-bash 70%  | none                                                   | not covered, no rule needed              |
| SC2044 `for` over `find` output        |      551 |        3 | oss-fuzz 100%   | `quote-expansions` 551 of 551                          | partly covered                           |
| SC2031 variable modified in a subshell |      417 |       10 | podman 39%      | none                                                   | not covered, shellcheck owns it          |
| SC2207 `arr=($(…))`                    |      362 |        9 | oh-my-bash 79%  | `quote-expansions` 361 of 361                          | partly covered                           |
| SC2004 `$` in arithmetic               |      361 |       10 | git 62%         | none                                                   | not covered, no rule needed              |
| SC2329 function never invoked          |      342 |       10 | nvm 82%         | none                                                   | not covered, no rule needed              |
| SC1083 literal `{`/`}`                 |      314 |        6 | git 56%         | none of substance                                      | not covered, shellcheck owns it          |
| SC2162 `read` without `-r`             |      261 |        9 | git 46%         | `require-tty-guard` 28 (a different concern)           | not covered, shellcheck owns it          |
| SC2148 no shebang or `shell=`          |      218 |       10 | git 43%         | `require-shebang` 218 of 218                           | covered                                  |
| SC2181 checking `$?` indirectly        |      210 |        8 | acme.sh 90%     | none                                                   | not covered, no rule needed              |
| SC2239 shebang not an absolute path    |      210 |        1 | oh-my-bash 100% | `require-shebang` 209 of 209                           | covered                                  |
| SC3043 `local` in POSIX sh             |      197 |        3 | git 69%         | none                                                   | not covered, tracked in #210             |
| SC2030 variable modified in a subshell |      179 |       10 | pyenv 38%       | none                                                   | not covered, shellcheck owns it          |
| SC2006 backticks                       |      151 |        9 | oss-fuzz 51%    | none                                                   | not covered, shellcheck already fixes it |
| SC2164 unchecked `cd`                  |      151 |       12 | oss-fuzz 42%    | `no-unchecked-cd` 151 of 151                           | covered                                  |
| SC2068 unquoted `$@`                   |       82 |        8 | oss-fuzz 41%    | `quote-expansions` 81 of 81                            | covered                                  |
| SC1090 non-constant `source`           |       71 |       10 | oh-my-bash 24%  | `no-eval` 71 of 71                                     | covered                                  |

Some codes were left out of the table, for two reasons:

- **Files eslint-sh cannot parse.** SC2102, SC2211, SC2283, SC1036, SC1088 and SC2093 (102–228
  findings each) come almost entirely from files eslint-sh cannot parse, mainly in `brew`. So
  they can't be compared: only 0–28 of each code's findings fall in files both tools read.
- **Quoting codes covered by `quote-expansions`.** SC2128, SC2035, SC1007 and SC2001 are
  individually small, under 170 findings each. The other quoting codes are covered by
  `quote-expansions` at the same column: SC2048, SC2206, SC2231, SC2027, SC2061 and SC2223.
  The full table is in `coverage.md` in the output directory.

## Partly covered: examples

- **SC1091.** `bash-it/bash_it.sh:21` reads `source "${BASH_IT}/vendor/…/composure.sh"`.
  `no-eval` reports this because the path isn't a literal. shellcheck resolves the path through
  the project's `source-path` directive, then reports only that it wasn't asked to follow the
  file. shellcheck's SC1091 findings for literal paths, which are not a policy question, have
  no eslint-sh counterpart, and need none.
- **SC2207.** `oh-my-bash/completions/salt.completion.sh` has
  `COMPREPLY=($(compgen -W "$opts" -- "$cur"))`. `quote-expansions` reports the unquoted
  substitution, but its quoting suggestion turns the result into a single array element.
  shellcheck's advice is to use `mapfile` or `read -a`. A Bash 3.2 target can't take that
  advice, and `compat/no-mapfile` says so.
- **SC2044.** `oss-fuzz/projects/*/build.sh` has `for f in $(find …)`. `quote-expansions`
  reports the substitution, but not that the loop splits filenames.

## Docs claims the data contradicts

1. **`no-unchecked-cd`.** The docs say that with SC2164 enabled "the two agree on the common
   cases". They agree on every SC2164 (151 of 151). But only 151 of the rule's 2,068 findings
   (7%) have an SC2164 beside them. Of the other 1,917, by heuristic:
   - 1,707 are in files whose shebang turns on errexit (`#!/bin/bash -eu`, almost all of them
     in oss-fuzz `build.sh`). shellcheck treats that as `set -e`. The rule reads only `set`
     statements in the prologue, as `require-strict-mode` does by default.
   - 147 are in bats tests (#195 criterion 1).
   - 21 are in files that run `set -e` after the first five statements.
   - 6 are a bare `cd ..`, which shellcheck exempts.

   So the claim holds only for files that set errexit with a `set` statement in the prologue.

2. **`require-shebang`.** The docs say SC2148 "fires when a file has no shebang and no `shell=`
   directive". shellcheck also infers the shell from a `.bash`, `.bats` or `.ksh` extension. 261
   files with no shebang and no directive (57 `.bash` and 204 `.bats`) get no SC2148, while the
   rule reports all of them. The rule's docs list the directive as the difference, not the
   extension.
3. **`quote-expansions`.** The docs explain the gap with SC2086 as dataflow: shellcheck skips
   expansions it can prove are safe. That explains a minority of the gap. The rule reports
   4,578 expansions that shellcheck's quoting codes don't, and by heuristic:
   - 1,677 (37%) are in command-name position, such as `$sh_c "yum …"`.
   - 735 (16%) are `for … in` lists.

   shellcheck deliberately reports neither, whatever the variable holds; checked with
   shellcheck 0.11.0: `for x in $LIST` and `$cmd arg` give no SC2086. "If you run shellcheck,
   disable this rule" is still right for avoiding double reports, since every SC2086 is covered
   at the same column. But disabling the rule also drops those positions, which shellcheck never
   reports, and the docs don't say so.

4. **Internal inconsistency, not data.** `quote-expansions.md` and `no-eval.md` each call
   themselves "one of eslint-sh's two deliberate overlaps". `docs/shellcheck.md` lists nine.

The data confirms these claims:

- `quote-expansions` covers SC2086 and SC2068.
- `require-shebang` covers SC2148, and SC2239 through `unrecognizedInterpreter`.
- `no-eval` covers SC1090.
- `prefer-local` and SC2155 never report the same line.
- `require-tty-guard` and SC2162 are different questions: 28 of 257 overlap.
- The `compat/*` rules overlap no SC3xxx finding, because shellcheck only raises those under
  `sh`.

## Uncovered codes, judged

**SC2155: recommended.** All 25 sampled findings were accurate: `local`, `export`, `readonly`
or `typeset` assigned from `$(…)`.

- By heuristic, 949 of the 1,297 (73%) are in files that turn on errexit: a shebang `-e`,
  `set -e` anywhere in the file, or bats. In those files the masked status is a real hole in
  strict mode.
- shellcheck has no fix for it (0 of 1,297 findings carry one).
- eslint-sh can tie the rule to its strict-mode contract, and can offer the split as a
  suggestion.
- Projects fix this by hand: `kubernetes/cluster/gce/util.sh` comments "declare across two
  lines so errexit can catch failures".

**SC2034: no rule.** Of the 25 sampled findings, 4 were really unused (two of them dead
constants). 7 were deliberate: loop counters, documented positional names, and dokku's
`declare desc=` convention. 12 were used from another file or by a framework, such as git's
`test_description`, oh-my-bash theme colours and tpm's `variables.sh`. 2 were read indirectly
through `eval echo \$${cpu}_magic`. A single-file linter cannot do better than shellcheck here.
A `varsIgnorePattern`-style option would only hide the cross-file cases, not resolve them.

**SC2154: no rule.** Of the 25 sampled findings:

- 5 are variables bats provides (`status`, `output`, `lines`) used in `test_helper.bash` files.
- 18 come from sourced files or a framework.
- 2 might be real; I did not verify them.

A `globals` setting would have to list hundreds of framework names (oh-my-bash alone accounts
for 637 findings). shellcheck's `-x` and `source-path` address the cause.

**SC2162: no rule.** All 25 sampled findings were accurate (`while read line`). But adding `-r`
changes how backslashes are read, so it can only be a suggestion. The check is a pure gotcha,
and `docs/shellcheck.md` already assigns `read` parsing to shellcheck.

**SC2004: no rule.** All 25 sampled findings were accurate. It is a style check, and removing
the `$` is not a safe autofix. When `x='3+4'`, `$(($x*2))` is 11 but `$((x*2))` is 14. Forms
such as `${#x}`, `${x::-1}` and `$1` cannot drop the `$` at all.

**SC2016, SC2329 and SC2181: no rule.** The first two mostly report intended code: 95% of
SC2016 is git's single-quoted test bodies, and SC2329 is mostly functions called from another
file. SC2181 is style, and 90% of it is in acme.sh.

**SC2006: no rule.** shellcheck already offers a fix for every finding (151 of 151, through
`shellcheck -f diff`).

**SC2030, SC2031 and SC1083: no rule.** These are correctness gotchas with no policy dimension.

**SC2096: small and not filed.** It is 54 findings in one project:
`#!/usr/bin/env bats   -*- bats -*-` passes one argument to `env`. `require-shebang` already
parses shebang arguments and could report it.
