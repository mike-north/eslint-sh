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

| Shell | Path it resolved to | Version                                                                                            | SHA-256 of the binary |
| ----- | ------------------- | -------------------------------------------------------------------------------------------------- | --------------------- |
| bash  | `/usr/bin/bash`     | GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)                                          | `bc5945fe…aaef1`      |
| sh    | `/usr/bin/dash`     | dash 0.5.12-6ubuntu5 (dash has no `--version`; read from `dpkg`, `unknown` on a system without it) | `86d31f6f…f4f42`      |

`results.json` records both (`shells`: path, resolved path, version, SHA-256), so a
result is tied to the program that produced it even where the version is unknown. The shell is chosen by the run's dialect: `bash` for a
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
`changed-on-second-pass` (the second run changes the text; the record names the
rules whose fixes it applied),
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
In a file with at least one such group the `--fix` output `O` must be
_consistent with applying a subset_ of the fixes: `O` equals `T` with some
pairwise non-overlapping subset of the fixes applied (abutting is not
overlapping; insertions at one offset may land in either order; a fix offered
twice counts once). A fix may be dropped, because its rule stopped reporting once
another fix landed, but it may not be half-applied, merged with a neighbour's or
applied twice. For example, with `abcdef` and fixes `[1,3)->X` and `[3,5)->Y`,
`aXYf`, `aXdef`, `abcYf` and `abcdef` pass, and `aXdf` and `aYcf` fail. Two
diagnoses are also reported when they hold: _lost text_ (a character of `T` in
no fix's range is missing from `O`, or out of order) and _duplicated text_ (`O`
is longer than the untouched characters plus, per fix, the longer of its text
and its range).

The check looks at the first lint pass's fixes against the final output, so a
fix that only appears in a later pass (the second shebang a rule adds because an
earlier fix moved the first) is seen as an output no subset explains, or as
growth in `O`, not as a conflict group of its own.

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
file and shell, and because the 573 `bats` file-runs are skipped. The autofix
count is lower than in the first run of this check (10,843) because
`sh/prefer-local` now offers one fix per function, not one per name.

### Idempotence: `sh/prefer-local` fixed

The first run of this check found 113 violations in 11 files, all
`sh/prefer-local`: every report in a function carried its own fix, all inserting
at one offset, so ESLint applied one per pass and stopped after 10. A function
with 11 to 29 undeclared names (vagrant.completion.bash, pack.plugin.bash,
dehydrated, dokku's docker-args-process-deploy, git's test-lib.sh, three
kubernetes scripts, sh2ju.sh, pi-hole's basic-install.sh, podman's test-apiv2)
was left with fixable findings, and a second `--fix` changed the file.

The rule's autofix now declares all of a function's reported names in one
`local a b c` statement and every report in the function carries that same fix,
so a function settles in one pass. Findings, messages and positions are
unchanged (`soak.mjs compare` of the two runs shows only the removed
idempotence violations). The trade-off is the one the docs described:
the declaration also covers a name whose report a directive suppressed. Fixtures
for 1, 2 and 12 names, multibyte text, CRLF, nested functions and a one-line
function are in `test/prefer-local.test.ts`. Re-run: 0 idempotence violations
over 16,382 `--fix` outputs.

### Real shell and conflicts

Nothing was newly rejected by `bash -n` or `sh -n`, for any of the 51,295
edits and outputs checked. Of the 2,232 conflict groups, 1,706 are
`sh/require-shebang` with `sh/require-strict-mode`, which both insert at
offset 0 of a file that has neither, and 526 are `sh/prefer-local`
declarations that all carry the same insertion in a function. No corpus file has a
`# uses:` pragma, so `sh/no-unused-declarations` contributes none; its adjacent
whole-line removals are covered by the fixtures in `fix-checks.test.mjs`. In
every group the `--fix` output was `T` with a non-overlapping subset of the
fixes applied.

## Each check catches a broken fixer

A fixer was broken in `dist` (then restored) and the soak run over the
rbenv and n projects (74 files; clean baseline: 0 shell, 0 idempotence, 0
conflict violations):

| Broken fixer                                                                  | Check that fired                                                                                                                |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `sh/quote-expansions` suggestion drops the closing quote                      | real shell: 16 newly rejected (`n/bin/n` and others), with the shell's complaint                                                |
| `sh/require-strict-mode` always inserts `set -e`, so the rule keeps reporting | idempotence: 342 violations, naming `sh/require-strict-mode`; conflicts: 16 (8 `not-a-subset-application`, 8 `duplicated-text`) |
| `sh/require-shebang` always reports, so every pass adds a shebang             | idempotence: 296 violations, naming `sh/require-shebang`; conflicts: 16 (8 `not-a-subset-application`, 8 `duplicated-text`)     |
| `sh/require-shebang` replaces the first character instead of inserting        | conflicts: 12 (6 `not-a-subset-application`, 6 `duplicated-text`, `rbenv/completions/rbenv.bash`)                               |

The multibyte gate (`packages/eslint-plugin/test/fixer-multibyte-gate.test.ts`)
counts only non-ASCII _code_: the AST's `Word` ranges, not comments, so
`'# 🎉 é\necho a $name b\n# 你好\n'` fails it (a test asserts that). Only
`sh/no-unused-declarations` waives the code-before requirement
(`noCodeBefore`), because `commentPragma` reads only a header of comments, and
the gate checks that its fixture has no code before the edit. It was shown failing on three breakages, each reverted:

- A fixture removed (`compat/no-mapfile`): "has no multibyte fixture".
- `sh/no-eval` given `fixable: 'code'` with no fixture: "no-eval has no
  multibyte fixture".
- `sh/prefer-local` inserting one code unit late: the exact-output assertion
  fails (`xlocal x` where `local x` is expected).

## Parser findings

None from these checks. No fix was accepted by the parser and rejected by a
real shell, or the reverse, in this corpus. (Valid bash the parser rejects is
a separate finding, listed in `2026-11-04-corpus-soak.md`.)

## Not done

- The soak is not part of CI.
