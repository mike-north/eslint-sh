# Generator fuzzing

A grammar-based fuzzer for eslint-sh. It generates valid, harmless shell programs from integer
seeds and checks properties of the built plugin on each one. The corpus soak
(`scripts/corpus-soak`) finds what real scripts contain. This fuzzer finds what they rarely do:
unusual mixes of multibyte text, CRLF, here-documents, nesting and quoting.

Run `pnpm build` first; the fuzzer lints with `packages/eslint-plugin/dist`.

```bash
pnpm fuzz -- --seed 1 --count 10000
```

```bash
node scripts/fuzz/fuzz.mjs check 4242
```

```bash
node scripts/fuzz/fuzz.mjs shrink 4242
```

## Files

| File               | What it is                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `rng.mjs`          | The seeded random source (sfc32). The same seed always gives the same draws.                                                     |
| `generator.mjs`    | The grammar. `generateProgram(seed)` returns one program and the metadata needed to run it.                                      |
| `sandbox.mjs`      | Runs a program in a real shell, confined (see below).                                                                            |
| `properties.mjs`   | The properties, checked against the built plugin.                                                                                |
| `known-issues.mjs` | Failures that belong to a dependency, each with its minimal reproduction. These are reported as known, not as failures.          |
| `fuzz.mjs`         | The runner: parallel runs, `show`, `check`, `shrink`, and `summarize` (re-reads `--out` files against the current known issues). |
| `*.test.mjs`       | Tests of the generator and the property checks, plus the short CI run (`pnpm test:fuzz`).                                        |

## Seeds

Each program is a pure function of one integer seed in `[0, 2^32)`. A run over `--seed S
--count N` checks seeds `S` to `S+N-1`, and every failure is reported with its seed.
`fuzz.mjs show SEED` prints that program exactly, CRLF included, and `fuzz.mjs check SEED`
re-runs every property on it. Changing the grammar or `rng.mjs` changes what each seed means.
After such a change, a seed recorded earlier reproduces only against the older version.

## The grammar

`generator.mjs` writes Bash programs (about 60%) and POSIX programs. Each Bash program is also
linted against one of three targets: no target, Bash 3.2 or Bash 4.2. The 3.2 target turns on
the `compat/*` rules. A program has, in order:

- an optional shebang and header (comments, blank lines, `# uses:` pragmas);
- an optional strict-mode prologue, in several spellings, some of them partial;
- constants and functions;
- top-level statements;
- an optional `exit`.

Statements include assignments, `local` and `declare`, `read` (unguarded ones too) and
`select`, `mapfile`, arrays and associative arrays, `if`, `case` (including `;&` and `;;&`), `for`, bounded `while` and
`until` loops, read loops fed by a pipe, a here-document, a here-string or a process
substitution, groups and subshells, `cd`, `eval`, background jobs, nested function
definitions, and ESLint directive comments.

The grammar leans hard on the inputs that break coordinate and edit code:

- **Text.** Accented and combining-mark letters, CJK, right-to-left text, astral-plane
  characters (surrogate pairs in JavaScript), ZWJ sequences, flags, variation selectors,
  invisible characters, and characters some line counters treat as line breaks (`U+2028`,
  `U+2029`, `U+0085`, VT, FF).
- **Quoting.** Every quoting style, mixed within one word: single, double, `$'…'` (with
  `\u`, `\U`, `\x` and octal escapes), `$"…"`, backslashes and bare words. Quoted
  strings can span lines.
- **Line endings.** About 25% of programs are CRLF and 5% mix CRLF and LF. Some files end
  without a newline or with trailing blank lines.
- **Here-documents.** Quoted, unquoted and tab-stripped forms, several on one line, inside
  command substitutions, loops and function bodies, with multibyte delimiters, and with
  body lines that only look like the delimiter.
- **Nesting.** Command substitutions inside command substitutions, `case` inside `$( )`,
  `$( (subshell) )`, arithmetic holding substitutions, and backquotes.

### Well-behaved by construction

To compare a fixed program with its original, both must behave deterministically, and no fix
that keeps behaviour may change the result. So the generator keeps these invariants:

- Programs use only builtins and `cat`. They write no files and stay inside their working
  directory. Every loop has a bound, and a call budget stops nested calls from blowing up.
- No command fails outside a condition, no pipeline stage fails (readers drain their input,
  so no writer takes SIGPIPE), and no variable is read before it is assigned. Turning on
  `set -euo pipefail` (the `require-strict-mode` fix) therefore changes nothing.
- Every variable name is unique to its program. A function reads only its own variables, its
  arguments and the constants assigned before any function. Nothing outside a function reads
  what it assigns. Declaring a function's variables `local` (the `prefer-local` fix)
  therefore changes nothing.
- `cd` always enters a directory the sandbox has, and comes back out.

`generator.test.mjs` checks these invariants by running generated programs in real shells,
both as written and with a strict prologue added.

## The properties

`properties.mjs` lints every program with every built-in rule that fixes or suggests.
One program in eight is linted with every built-in rule. Every lint also reports unused
directives, binds the reference `commentPragma` convention, and uses the program's dialect
and target. It then checks:

| Property      | What must hold                                                                                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `crash`       | Linting and `--fix` never throw.                                                                                                                                                                                                                                                                                         |
| `parse`       | A program the shells run cleanly also parses.                                                                                                                                                                                                                                                                            |
| `boundary`    | Every reported location, fix range and suggestion range is a character boundary of the source. It must lie inside the source, outside any surrogate pair, not between the `\r` and `\n` of a CRLF, and not past the end of its line. So must every tree node's range, and each node's `loc` must agree with its `range`. |
| `line-ending` | An edit writes no bare `\n` into a CRLF file and no `\r` into an LF file. The same holds for the whole `--fix` output.                                                                                                                                                                                                   |
| `edit-parses` | Every fix and every suggestion, applied alone, still parses. So does the `--fix` output.                                                                                                                                                                                                                                 |
| `behaviour`   | The `--fix` output runs exactly like the original: same exit status, stdout and stderr. Bash programs run under `bash`; POSIX programs under both `dash` and `bash --posix`. Fixes applied alone are checked the same way whenever the `--fix` output differs (to name the rule), and otherwise for one program in four. |
| `settle`      | After `--fix`, nothing more is fixable, and repeated `--fix` does not cycle. A file that settles only because `sh/prefer-local` needs more than ten passes is counted (`slowPreferLocal`) but not reported. That case is fixed separately.                                                                               |
| `generator`   | The original misbehaved in a shell. This is a generator bug, not an eslint-sh bug.                                                                                                                                                                                                                                       |

Suggestions are exempt from `behaviour`, because a suggestion may change behaviour. A
character here means a code point. Graphemes fall outside the language's coordinate contract
(see `packages/eslint-plugin/src/language/source-coordinates.ts`), so a range may separate a
combining mark from its base letter.

CRLF and mixed programs run with every `\r\n` written as `\n`. The generator emits `\r` only
as part of a line break, so this is exact, and the `line-ending` property checks the
edits' line breaks separately.

`--fix` is ESLint's own: the same `SourceCodeFixer` and pass loop as `Linter#verifyAndFix`,
up to ten passes, started from the messages of the first lint rather than linting the
original twice. The run's summary counts fixes and suggestions per rule
(`fix:sh/prefer-local=…`), which shows that every rule with an edit was exercised.

## The sandbox

Each program runs with:

- an environment holding only `PATH` (a directory containing only `cat`), `HOME` and a
  `C.UTF-8` locale;
- a private scratch directory as its working directory, holding only the directories the
  generator may enter;
- fixed standard input, longer than any program can read, so an unguarded `read` never
  reaches end of file;
- a 2-second timeout, after which it is killed.

The script file lives outside the working directory, so globs in the program never see it.
These guards back up the generator's own guarantees; they are not the main defence.

## Known dependency issues

When a failure is a bug in a dependency, it goes in `known-issues.mjs` with a minimal
reproduction. A matcher sees the failure and the program it came from (regenerated from its
seed), since some issues show only in the program's text. The entry matches failures as narrowly as the evidence allows. The runner
then reports those failures as known and still exits zero. Remove an entry once the
dependency ships its fix.

## CI

`pnpm test:fuzz` runs the generator and property tests, plus a fixed run of 150 seeds with
real shells. It needs Bash 5 or later and `dash`, which the Ubuntu CI runners include. On a
machine without them, such as a stock Mac whose first `bash` on `PATH` is 3.2, the tests that run
real shells are skipped and say why, and `pnpm fuzz` exits 2 unless you pass `--no-shells`. CI fails
instead of skipping. The seed range is fixed, so CI is deterministic. A bigger run is a manual step:

```bash
pnpm fuzz -- --seed 1 --count 300000 --out fuzz-results.json
```
