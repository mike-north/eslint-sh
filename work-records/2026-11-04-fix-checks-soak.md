# Corpus soak: fix checks against real shells (issue #199)

The corpus soak (#194) confirms that every fix leaves a file parseable, but
with the parser that produced the fix. This change adds three checks that do
not trust it, and a test that makes the multibyte gate for fixers
unavoidable. This record has the results over the pinned corpus.

## Re-running

```sh
NX_SKIP_NX_CACHE=true pnpm build
pnpm soak:corpus -- --fix-checks --corpus /path/outside/the/repo --out /path/for/results
```

`--fix-checks` adds the three checks below to the existing ones; `--bash PATH`
and `--sh PATH` name the shells to ask (default: `bash` and `sh` on `PATH`).
The corpus is the one pinned in `scripts/corpus-soak/manifest.json`, unchanged
(6,447 files from 21 projects). Only syntax is checked: `-n` parses and runs
nothing, and no corpus script is executed. The checks are in
`scripts/corpus-soak/fix-checks.mjs` and pinned by
`scripts/corpus-soak/fix-checks.test.mjs` (`pnpm test:soak-checks`). The run
below used `--jobs 3`, default `--batch-size 100`.

## The shells

| Shell | Path it resolved to | Version                                                          |
| ----- | ------------------- | ---------------------------------------------------------------- |
| bash  | `/usr/bin/bash`     | GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)        |
| sh    | `/usr/bin/dash`     | dash 0.5.12-6ubuntu5 (dash has no `--version`; read from `dpkg`) |

`results.json` records both (`shells`), so a result is tied to the program
that produced it. The shell is chosen by the run's dialect: `bash` for a
`bash` config, `sh` for a `posix` config. `bats` has no shell: a bats file is
not valid bash as written, so file-runs in the `bats` dialect are counted and
skipped.

## The checks

**1. Real shell.** When the shell accepts the original file, each autofix,
each suggestion (each applied alone to the original) and the full `--fix`
output must still be accepted. A file the shell already rejects says nothing
about a fix and is skipped, with a count. Anything newly rejected is reported
with the config, file, rule, kind (`fix`, `suggestion` or `fix-all`), the
edit, and the shell's first line of complaint.

**2. Idempotence.** For each config, `--fix` is run on the original and then
again on its output (ESLint's `verifyAndFix`, which is what `eslint --fix`
does, including its limit of 10 passes). A violation is one of:
`changed-on-second-pass` (the second run changes the text),
`new-fixable-finding` (a finding with a fix remains after the second run that
the first run did not leave), or `unsettled-fixable-finding` (a fixable
finding remains after the first run itself). Each is reported with the config,
file and rule.

**3. Conflicting fixes.** Take the file's text `T` and every fix the rules
offer on it in one lint pass. Applying a fix alone removes the text in its
range and inserts its `text`, and changes nothing else. Two fixes _conflict_
when their closed ranges meet (`a.start <= b.end && b.start <= a.end`),
directly or through a chain, so two insertions at one offset, or a deletion
beside an insertion, conflict as well as two edits over the same characters.
In a file with at least one such group the `--fix` output `O` must satisfy:

- _no lost text_: the characters of `T` that lie in no fix's range
  ("survivors") are all in `O`, in order (a subsequence);
- _no duplicated text_: `len(O) <= len(survivors) + the sum of len(fix.text)`,
  since each fix applied once adds at most its own text.

This is exactly "compared with applying each fix alone": the alone-results
fix what each edit may remove and add, and `--fix` may do no more. It checks
the first lint pass's fixes against the final output, so a conflict that only
shows up when a later pass re-reports (the second shebang a rule adds
because an earlier fix moved the first) is seen only as growth in `O`, not
as a conflict group of its own.

## Results

| Measure                                                      | Result                             |
| ------------------------------------------------------------ | ---------------------------------- |
| Files                                                        | 6,447 from 21 projects             |
| Crashes                                                      | 0                                  |
| Autofixes / suggestions applied alone and reparsed (as #194) | 20,708 / 65,376, 0 broke parsing   |
| CRLF copies                                                  | 6,447, 0 mismatches                |
| File-shells accepted by their shell and checked              | 7,899                              |
| Already rejected by their shell and skipped                  | 2                                  |
| In the `bats` dialect, no shell reads them, skipped          | 573                                |
| Autofixes checked by a real shell                            | 10,843, 0 newly rejected           |
| Suggestions checked by a real shell                          | 25,220, 0 newly rejected           |
| `--fix` outputs checked by a real shell                      | 15,232, 0 newly rejected           |
| `--fix` outputs run through `--fix` again                    | 16,382, 113 violations in 11 files |
| Overlapping or adjacent fix groups                           | 2,232, 0 lost or duplicated text   |

The real-shell counts are lower than the parse counts (20,708 and 65,376)
because the same edit recurs across the four configs and is checked once per
file and shell, and because the 573 `bats` file-runs are skipped.

### Idempotence: all 113 violations are `sh/prefer-local`

All are in the `agent-authored` run (the only config that enables the rule),
in 11 files: 11 `changed-on-second-pass` and 102 `unsettled-fixable-finding`.

| File                                                      | Most names undeclared in one function |
| --------------------------------------------------------- | ------------------------------------- |
| bash-it/completion/available/vagrant.completion.bash      | 11                                    |
| bash-it/plugins/available/pack.plugin.bash                | 11                                    |
| dehydrated/dehydrated                                     | 29                                    |
| dokku/plugins/openresty-vhosts/docker-args-process-deploy | 14                                    |
| git/t/test-lib.sh                                         | 20                                    |
| kubernetes/cluster/gce/upgrade.sh                         | 12                                    |
| kubernetes/cluster/log-dump/log-dump.sh                   | 12                                    |
| kubernetes/test/cmd/authentication.sh                     | 12                                    |
| kubernetes/third_party/forked/shell2junit/sh2ju.sh        | 16                                    |
| pi-hole/automated install/basic-install.sh                | 15                                    |
| podman/test/apiv2/test-apiv2                              | 11                                    |

The cause is the one `docs/rules/prefer-local.md` describes: every report in
a function carries its own fix, and all of them insert at the same offset, so
ESLint applies one per pass. ESLint stops after 10 passes, so a function with
more than 10 undeclared names is left with fixable findings, and a second
`--fix` changes the file. Run to a fixpoint, each of the 11 files settles in 3
to 4 runs, and no other rule is involved. The shell check shows the
intermediate outputs are all valid shell.

That behaviour is documented and was chosen deliberately: the docs reject
merging every name into one declaration because it would also declare a name
whose report a user suppressed with a directive, silently making a variable
they chose to leave global into a local. Making `--fix` converge in one run
means giving up that guarantee, or moving each `local` next to its first
assignment, which changes where the fix inserts. That is a spec decision, so
this change leaves the rule alone and reports the finding.

### Real shell and conflicts

Nothing was newly rejected by `bash -n` or `sh -n`, for any of the 51,295
edits and outputs checked. Of the 2,232 conflict groups, 1,706 are
`sh/require-shebang` with `sh/require-strict-mode`, which both insert at
offset 0 of a file that has neither, and 526 are `sh/prefer-local`
declarations that all insert at one offset in a function. No corpus file has a
`# uses:` pragma, so `sh/no-unused-declarations` contributes none; its adjacent
whole-line removals are covered by the fixtures in `fix-checks.test.mjs`. In
no group did `--fix` lose a character of the file's own text or add more than
the fixes insert.

## Each check catches a broken fixer

A fixer was broken in `dist` (then restored) and the soak run over the
rbenv and n projects (74 files; clean baseline: 0 shell, 0 idempotence, 0
conflict violations):

| Broken fixer                                                                  | Check that fired                                                                 |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `sh/quote-expansions` suggestion drops the closing quote                      | real shell: 16 newly rejected (`n/bin/n` and others), with the shell's complaint |
| `sh/require-strict-mode` always inserts `set -e`, so the rule keeps reporting | idempotence: 342 violations; conflicts: 8                                        |
| `sh/require-shebang` always reports, so every pass adds a shebang             | idempotence: 296 violations; conflicts: 8 (`duplicated-text`)                    |
| `sh/require-shebang` replaces the first character instead of inserting        | conflicts: 6 (`duplicated-text`, `rbenv/completions/rbenv.bash`)                 |

The multibyte gate (`packages/eslint-plugin/test/fixer-multibyte-gate.test.ts`)
was shown failing on three breakages, each reverted:

- A fixture removed (`compat/no-mapfile`): "has no multibyte fixture".
- `sh/no-eval` given `fixable: 'code'` with no fixture: "no-eval has no
  multibyte fixture".
- `sh/prefer-local` inserting one code unit late: the exact-output assertion
  fails (`xlocal x` where `local x` is expected).

## Parser findings

None from these checks. No fix was accepted by the parser and rejected by a
real shell, or the reverse, in this corpus. (Valid bash the parser rejects is
a separate finding, listed in `2026-11-04-corpus-soak.md`.)

## Open question

`sh/prefer-local`'s fix does not converge within `eslint --fix`'s 10 passes in
functions with more than 10 undeclared names (11 of the 6,447 corpus files).
Whether to change the fix is a decision for the rule's spec, as above; no
change was made.

## Not done

- Compare mode (`soak.mjs compare`) does not read the new failure lists
  (`shellFailures`, `idempotenceFailures`, `conflictFailures`).
- The soak is not part of CI.
