/**
 * `sh/no-masked-exit-status` (issue #270, shellcheck SC2155): a declaration
 * builtin whose value is a command substitution reports; the split forms and
 * every value without a status-bearing substitution are clean.
 *
 * Columns are 1-based UTF-16 columns counted by hand from the fixture text;
 * a report spans the `name=value` operand, `endColumn` exclusive. Each
 * suggestion `output` is the fixture with only the declaration rewritten, as
 * the issue's "Fix" section specifies, except that `export` assigns first:
 * `export x; x=$(printenv x)` hands the command the old value, which the
 * original does not. A case with `suggestions: []` asserts
 * that no suggestion is offered.
 *
 * Whether shellcheck 0.11.0 agrees was checked by running it: it reports
 * SC2155 on scalar values for `local`, `declare`, `typeset`, `export` and
 * `readonly`, but not for `local -r` or `declare -r`, which this rule reports
 * anyway. It does not report an array value, which is why
 * `local -a a=($(cmd))` is a valid case.
 *
 * Suggestion expectations were also checked against real shells: for each
 * case the original and the rewritten script were run under Bash 5.3, Bash
 * 3.2 and dash with the command succeeding and failing, and the cases below
 * with `suggestions: []` are the ones where the rewrite behaved differently
 * or turned an error into an assignment.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Shell-Parameter-Expansion
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_08_01
 *
 * @see https://www.shellcheck.net/wiki/SC2155
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bash-Builtins — `local`, `declare`
 */
import { describe } from 'vitest';
import { noMaskedExitStatus } from '../../src/rules/no-masked-exit-status.js';
import { runShellRuleTests } from '../rule-tester.js';

/** One report of the operand `name` of `builtin` at `line`:`column`–`endColumn`. */
function masked(builtin: string, name: string, line: number, column: number, endColumn: number) {
  return {
    messageId: 'maskedExitStatus' as const,
    data: { builtin, name },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

/** `masked` plus the declare-then-assign suggestion that yields `output`. */
function withSplit(
  report: ReturnType<typeof masked>,
  names: string,
  output: string,
  messageId: 'declareThenAssign' | 'assignThenExport' | 'assignThenReadonly' = 'declareThenAssign',
) {
  return { ...report, suggestions: [{ messageId, data: { names }, output }] };
}

/** `masked` plus the assign-then-export suggestion that yields `output`. */
function withExport(report: ReturnType<typeof masked>, names: string, output: string) {
  return withSplit(report, names, output, 'assignThenExport');
}

/** `masked` with no suggestion at all. */
function withoutSuggestion(report: ReturnType<typeof masked>) {
  return { ...report, suggestions: [] };
}

describe('sh/no-masked-exit-status', () => {
  runShellRuleTests('no-masked-exit-status', noMaskedExitStatus, {
    valid: [
      { name: 'no substitution: plain expansion', code: 'f() {\n  local x=$y\n}\n' },
      { name: 'no substitution: default expansion', code: 'f() {\n  local x="${y:-z}"\n}\n' },
      { name: 'no substitution: arithmetic expansion', code: 'f() {\n  local n=$((a + b))\n}\n' },
      { name: 'no value: local', code: 'f() {\n  local x\n}\n' },
      { name: 'no value: export', code: 'export X\n' },
      { name: 'no value: readonly', code: 'readonly X\n' },
      {
        name: 'posix dialect: split form is clean',
        code: 'f() {\n  local x; x=$(cmd)\n}\n',
        languageOptions: { dialect: 'posix' },
      },
      {
        name: 'posix dialect: no substitution',
        code: 'export X=$y\n',
        languageOptions: { dialect: 'posix' },
      },
      { name: 'plain assignment keeps the command status', code: 'x=$(cmd)\n' },
      { name: 'split form: local then assign', code: 'f() {\n  local x; x=$(cmd)\n}\n' },
      { name: 'split form: export then assign', code: 'export X; X=$(cmd)\n' },
      {
        name: 'process substitution expands to a path, not a status',
        code: 'f() {\n  local p=<(cmd)\n}\n',
      },
      {
        name: 'array value from a substitution: shellcheck 0.11.0 does not report it either',
        code: 'f() {\n  local -a a=($(cmd))\n}\n',
      },
      { name: 'other builtins are not declarations', code: 'echo local x=$(cmd)\n' },
      { name: 'command -v only looks the builtin up', code: 'command -v local\n' },
      {
        name: 'option builtins: export is not in the list',
        code: 'export X=$(cmd)\n',
        options: [{ builtins: ['local'] }],
      },
      {
        name: 'option onlyWithErrexit: a file without errexit is not reported',
        code: 'f() {\n  local x=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: the right side of && is not a place the status is read',
        code: 'f() {\n  [[ -n $a ]] && local y=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: a set -e after the declaration is not on yet',
        code: 'export x=$(cmd)\nset -e\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: set +e turns it off again',
        code: 'set -e\nset +e\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: a set -e inside a function is not tracked',
        code: 'f() { set -e; }\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: a set -e inside a group is not tracked',
        code: '{ set -e; }\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: the shebang does not count without allowShebangOnly',
        code: '#!/bin/bash -e\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: a shebang with no shell option',
        code: '#!/usr/bin/env bash\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true, allowShebangOnly: true }],
      },
      {
        name: 'option onlyWithErrexit: the last command of a && chain is not read',
        code: 'true && echo c && export x=$(cmd)\n',
        options: [{ onlyWithErrexit: true }],
      },
      {
        name: 'option onlyWithErrexit: bats helper functions are not under errexit',
        code: 'helper() {\n  local x=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
        languageOptions: { dialect: 'bats' },
      },
      {
        name: 'option onlyWithErrexit: a bats @test statement nested in an if is not tracked',
        code: '@test "t" {\n  if true; then\n    local x=$(cmd)\n  fi\n}\n',
        options: [{ onlyWithErrexit: true }],
        languageOptions: { dialect: 'bats' },
      },
      {
        name: 'option onlyWithErrexit: a bats @test body that turned errexit off',
        code: '@test "t" {\n  set +e\n  local x=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
        languageOptions: { dialect: 'bats' },
      },
    ],
    invalid: [
      {
        name: 'local in a function, with a split suggestion',
        code: 'f() {\n  local x=$(cmd)\n}\n',
        errors: [
          withSplit(masked('local', 'x', 2, 9, 17), 'x', 'f() {\n  local x\n  x=$(cmd)\n}\n'),
        ],
      },
      {
        name: 'export at top level',
        code: 'export X=$(cmd)\n',
        errors: [withExport(masked('export', 'X', 1, 8, 16), 'X', 'X=$(cmd)\nexport X\n')],
      },
      {
        name: 'typeset',
        code: 'typeset n=$(cmd)\n',
        errors: [withSplit(masked('typeset', 'n', 1, 9, 17), 'n', 'typeset n\nn=$(cmd)\n')],
      },
      {
        name: 'declare with an unrelated flag keeps the flag',
        code: 'f() {\n  local -i n=$(cmd)\n}\n',
        errors: [
          withSplit(masked('local', 'n', 2, 12, 20), 'n', 'f() {\n  local -i n\n  n=$(cmd)\n}\n'),
        ],
      },
      {
        name: 'an escaped declaration flag keeps the split suggestion',
        code: 'f() { local \\-i x=$(printf 1); }\n',
        errors: [
          withSplit(masked('local', 'x', 1, 17, 30), 'x', 'f() { local -i x; x=$(printf 1); }\n'),
        ],
      },
      {
        name: 'backticks',
        code: 'f() {\n  local x=`cmd`\n}\n',
        errors: [
          withSplit(masked('local', 'x', 2, 9, 16), 'x', 'f() {\n  local x\n  x=`cmd`\n}\n'),
        ],
      },
      {
        name: 'double-quoted substitution',
        code: 'f() {\n  local x="$(cmd)"\n}\n',
        errors: [
          withSplit(masked('local', 'x', 2, 9, 19), 'x', 'f() {\n  local x\n  x="$(cmd)"\n}\n'),
        ],
      },
      {
        name: 'substitution inside a larger word',
        code: 'export TEST=/usr/local/$(basename "$P")\n',
        errors: [
          withExport(
            masked('export', 'TEST', 1, 8, 40),
            'TEST',
            'TEST=/usr/local/$(basename "$P")\nexport TEST\n',
          ),
        ],
      },
      {
        name: 'substitution inside a parameter expansion operand',
        code: 'f() {\n  local x="${y:-$(z)}"\n}\n',
        errors: [
          withSplit(masked('local', 'x', 2, 9, 23), 'x', 'f() {\n  local x\n  x="${y:-$(z)}"\n}\n'),
        ],
      },
      {
        name: 'builtin wrapper is read, without a suggestion',
        code: 'f() {\n  builtin local x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 17, 25))],
      },
      {
        name: 'command wrapper is read, without a suggestion',
        code: 'command export X=$(cmd)\n',
        errors: [withoutSuggestion(masked('export', 'X', 1, 16, 24))],
      },
      {
        name: 'readonly: assign first, then make it read-only',
        code: 'readonly X=$(cmd)\n',
        errors: [
          withSplit(
            masked('readonly', 'X', 1, 10, 18),
            'X',
            'X=$(cmd)\nreadonly X\n',
            'assignThenReadonly',
          ),
        ],
      },
      {
        name: 'declare -r inside a function: declare, assign, then readonly',
        code: 'f() {\n  declare -r x=$(cmd)\n}\n',
        errors: [
          withSplit(
            masked('declare', 'x', 2, 14, 22),
            'x',
            'f() {\n  declare x\n  x=$(cmd)\n  readonly x\n}\n',
            'assignThenReadonly',
          ),
        ],
      },
      {
        name: 'local -ri keeps -i and drops -r',
        code: 'f() {\n  local -ri n=$(cmd)\n}\n',
        errors: [
          withSplit(
            masked('local', 'n', 2, 13, 21),
            'n',
            'f() {\n  local -i n\n  n=$(cmd)\n  readonly n\n}\n',
            'assignThenReadonly',
          ),
        ],
      },
      {
        name: 'readonly with a plain sibling keeps the sibling readonly',
        code: 'readonly A=1 B=$(cmd)\n',
        errors: [
          withSplit(
            masked('readonly', 'B', 1, 14, 22),
            'B',
            'readonly A=1\nB=$(cmd)\nreadonly B\n',
            'assignThenReadonly',
          ),
        ],
      },
      {
        name: 'declare -r with a plain sibling makes both read-only',
        code: 'declare -r A=1 B=$(cmd)\n',
        errors: [
          withSplit(
            masked('declare', 'B', 1, 16, 24),
            'B',
            'declare A=1 B\nB=$(cmd)\nreadonly A B\n',
            'assignThenReadonly',
          ),
        ],
      },
      {
        name: 'several operands: declare every name, assign the substituted one',
        code: 'f() {\n  local APP="" REMOTE="$(fn)" HOST=""\n}\n',
        errors: [
          withSplit(
            masked('local', 'REMOTE', 2, 16, 30),
            'REMOTE',
            'f() {\n  local APP="" REMOTE HOST=""\n  REMOTE="$(fn)"\n}\n',
          ),
        ],
      },
      {
        name: 'two substituted operands: one report each, the same suggestion',
        code: 'export A=$(a) B=$(b)\n',
        errors: [
          withExport(masked('export', 'A', 1, 8, 14), 'A B', 'A=$(a)\nB=$(b)\nexport A B\n'),
          withExport(masked('export', 'B', 1, 15, 21), 'A B', 'A=$(a)\nB=$(b)\nexport A B\n'),
        ],
      },
      {
        name: 'self-reference under local in a function: no suggestion',
        code: 'f() {\n  local P=$(echo "$P" | cut -d. -f1)\n}\n',
        errors: [withoutSuggestion(masked('local', 'P', 2, 9, 37))],
      },
      {
        name: 'self-reference through arithmetic in a function: no suggestion',
        code: 'f() {\n  local n=$(g $((n + 1)))\n}\n',
        errors: [withoutSuggestion(masked('local', 'n', 2, 9, 26))],
      },
      {
        name: 'self-reference under export is safe to split',
        code: 'export PATH="$(dirname "$X"):$PATH"\n',
        errors: [
          withExport(
            masked('export', 'PATH', 1, 8, 36),
            'PATH',
            'PATH="$(dirname "$X"):$PATH"\nexport PATH\n',
          ),
        ],
      },
      {
        name: 'self-reference under declare at top level creates no scope: safe to split',
        code: 'declare x=$(f "$x")\n',
        errors: [withSplit(masked('declare', 'x', 1, 9, 20), 'x', 'declare x\nx=$(f "$x")\n')],
      },
      {
        name: 'value reads a sibling operand: no suggestion',
        code: 'export A=1 B=$(f "$A")\n',
        errors: [withoutSuggestion(masked('export', 'B', 1, 12, 23))],
      },
      {
        name: 'after [[ ]] &&: not standalone, no suggestion',
        code: 'f() {\n  [[ -n $a ]] && local y=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'y', 2, 24, 32))],
      },
      {
        name: 'left side of &&: reported, no suggestion',
        code: 'f() {\n  local y=$(cmd) && echo ok\n}\n',
        errors: [withoutSuggestion(masked('local', 'y', 2, 9, 17))],
      },
      {
        name: 'pipeline element: no suggestion',
        code: 'export Y=$(cmd) | cat\n',
        errors: [withoutSuggestion(masked('export', 'Y', 1, 8, 16))],
      },
      {
        name: 'if condition: reported, no suggestion',
        code: 'f() {\n  if local x=$(cmd); then :; fi\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 12, 20))],
      },
      {
        name: 'negated statement: no suggestion',
        code: 'f() {\n  ! local x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 11, 19))],
      },
      {
        name: 'background statement: no suggestion',
        code: 'f() {\n  local x=$(cmd) &\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 17))],
      },
      {
        name: 'redirected statement: no suggestion',
        code: 'f() {\n  local x=$(cmd) 2>/dev/null\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 17))],
      },
      {
        name: 'append operand: no suggestion',
        code: 'export X+=$(cmd)\n',
        errors: [withoutSuggestion(masked('export', 'X', 1, 8, 17))],
      },
      {
        name: 'word path: a subscripted assignment behind a wrapper is reported, no suggestion',
        code: 'f() {\n  command local w[1]=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'w', 2, 17, 28))],
      },
      {
        name: 'word path: a subscript holding an expansion is read too',
        code: 'f() {\n  builtin local w[$i]=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'w', 2, 17, 29))],
      },
      {
        name: 'word path: a subscripted append is reported, no suggestion',
        code: 'f() {\n  command local w[1]+=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'w', 2, 17, 29))],
      },
      {
        name: 'word path: a quoted bracket does not close the subscript',
        code: 'f() {\n  command local w["]"]=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'w', 2, 17, 30))],
      },
      {
        name: 'word path under posix: a subscripted operand is reported, no suggestion',
        code: 'export w[1]=$(cmd)\n',
        languageOptions: { dialect: 'posix' },
        errors: [withoutSuggestion(masked('export', 'w', 1, 8, 19))],
      },
      {
        name: 'a command reading the local by name: [ -v x ], suggestion withheld',
        code: 'f() {\n  local x=$([ -v x ] && echo set)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 34))],
      },
      ...['test -v "$key" && echo set', '[[ -v "$key" ]] && echo set', 'declare -p "$key"'].map(
        (value) => {
          const line = `  local x=$(${value})`;
          return {
            name: `a computed argument in ${value} may name the local before it is declared`,
            code: `f() {\n${line}\n}\n`,
            errors: [withoutSuggestion(masked('local', 'x', 2, 9, line.length + 1))],
          };
        },
      ),
      {
        name: 'a command reading the local by name: declare -p x, suggestion withheld',
        code: 'f() {\n  local x=$(declare -p x)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 26))],
      },
      {
        name: 'a command reading another operand by name: printenv A, suggestion withheld',
        code: 'export A=1 B=$(printenv A)\n',
        errors: [withoutSuggestion(masked('export', 'B', 1, 12, 27))],
      },
      {
        name: 'a longer identifier does not count as a mention of the name',
        code: 'f() {\n  local x=$(printenv xy)\n}\n',
        errors: [
          withSplit(
            masked('local', 'x', 2, 9, 25),
            'x',
            'f() {\n  local x\n  x=$(printenv xy)\n}\n',
          ),
        ],
      },
      {
        name: 'export assigns first: the substitution does not see the old value exported',
        code: 'export x=$(printenv x)\n',
        errors: [withExport(masked('export', 'x', 1, 8, 23), 'x', 'x=$(printenv x)\nexport x\n')],
      },
      {
        name: 'export keeps a static operand on the export, after the assignment',
        code: 'export A=1 B=$(cmd)\n',
        errors: [withExport(masked('export', 'B', 1, 12, 20), 'B', 'B=$(cmd)\nexport A=1 B\n')],
      },
      {
        name: 'local -x would export the name to the substitution: suggestion withheld',
        code: 'f() {\n  local -x x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 12, 20))],
      },
      {
        name: 'local PATH empties the variable the substitution needs: suggestion withheld',
        code: 'f() {\n  local PATH=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'PATH', 2, 9, 20))],
      },
      {
        name: 'local IFS next to another operand: suggestion withheld',
        code: 'f() {\n  local IFS=: x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 15, 23))],
      },
      {
        name: 'a top-level declare of PATH creates no scope and keeps its suggestion',
        code: 'declare PATH=$(cmd)\n',
        errors: [
          withSplit(masked('declare', 'PATH', 1, 9, 20), 'PATH', 'declare PATH\nPATH=$(cmd)\n'),
        ],
      },
      {
        name: 'export: a sibling value reads a substituted operand: suggestion withheld',
        code: 'export A=$(c) B=$A\n',
        errors: [withoutSuggestion(masked('export', 'A', 1, 8, 14))],
      },
      {
        name: 'export: a substituted operand after the sibling that reads it: suggestion withheld',
        code: 'export B=${A}x A=$(c)\n',
        errors: [withoutSuggestion(masked('export', 'A', 1, 16, 22))],
      },
      {
        name: 'export -n: a sibling value reads a substituted operand: suggestion withheld',
        code: 'export -n A=$(c) B=$((A + 1))\n',
        errors: [withoutSuggestion(masked('export', 'A', 1, 11, 17))],
      },
      {
        name: 'declare -n would write through an existing nameref: suggestion withheld',
        code: 'declare -n r=$(cmd)\n',
        errors: [withoutSuggestion(masked('declare', 'r', 1, 12, 20))],
      },
      {
        name: 'local -rn: suggestion withheld',
        code: 'f() {\n  local -rn r=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'r', 2, 13, 21))],
      },
      {
        name: 'local TERM is consulted by commands: suggestion withheld',
        code: 'f() {\n  local TERM=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'TERM', 2, 9, 20))],
      },
      {
        name: 'subscripted operand: no suggestion',
        code: 'f() {\n  local w[1]=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'w', 2, 9, 20))],
      },
      {
        name: 'statement in an if body shares its line: separator is "; "',
        code: 'f() {\n  if true; then local x=$(cmd); fi\n}\n',
        errors: [
          withSplit(
            masked('local', 'x', 2, 23, 31),
            'x',
            'f() {\n  if true; then local x; x=$(cmd); fi\n}\n',
          ),
        ],
      },
      {
        name: 'brace body on one line: separator is "; "',
        code: 'f() { local x=$(cmd); }\n',
        errors: [withSplit(masked('local', 'x', 1, 13, 21), 'x', 'f() { local x; x=$(cmd); }\n')],
      },
      {
        name: 'trailing comment stays after the assignment',
        code: 'f() {\n  local x=$(cmd) # why\n}\n',
        errors: [
          withSplit(masked('local', 'x', 2, 9, 17), 'x', 'f() {\n  local x\n  x=$(cmd) # why\n}\n'),
        ],
      },
      {
        name: 'CRLF files keep CRLF between the split statements',
        code: 'f() {\r\n  local x=$(cmd)\r\n}\r\n',
        errors: [
          withSplit(
            masked('local', 'x', 2, 9, 17),
            'x',
            'f() {\r\n  local x #\r\n  x=$(cmd)\r\n}\r\n',
          ),
        ],
      },
      {
        name: 'multibyte text before the declaration and inside the value',
        code: 'f() {\n  echo "🎉 é"; local x="你好$(cmd)"\n}\n',
        errors: [
          withSplit(
            masked('local', 'x', 2, 22, 34),
            'x',
            'f() {\n  echo "🎉 é"; local x; x="你好$(cmd)"\n}\n',
          ),
        ],
      },
      {
        name: 'posix dialect has no declaration clause: local is still read, with a suggestion',
        code: 'f() {\n  local x=$(cmd)\n}\n',
        languageOptions: { dialect: 'posix' },
        errors: [
          withSplit(masked('local', 'x', 2, 9, 17), 'x', 'f() {\n  local x\n  x=$(cmd)\n}\n'),
        ],
      },
      {
        name: 'posix dialect: a bare name next to the substituted operand is kept',
        code: 'export A B=$(cmd)\n',
        languageOptions: { dialect: 'posix' },
        errors: [withExport(masked('export', 'B', 1, 10, 18), 'B', 'B=$(cmd)\nexport A B\n')],
      },
      {
        name: 'posix dialect: readonly assigns first, then makes the name read-only',
        code: 'readonly X=$(cmd)\n',
        languageOptions: { dialect: 'posix' },
        errors: [
          withSplit(
            masked('readonly', 'X', 1, 10, 18),
            'X',
            'X=$(cmd)\nreadonly X\n',
            'assignThenReadonly',
          ),
        ],
      },
      {
        name: 'posix dialect: a dynamic operand makes the flags unknown, so no suggestion',
        code: 'export "$name" X=$(cmd)\n',
        languageOptions: { dialect: 'posix' },
        errors: [withoutSuggestion(masked('export', 'X', 1, 16, 24))],
      },
      {
        name: 'option onlyWithErrexit: reported when the prologue enables errexit',
        code: 'set -e\nf() {\n  local x=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
        errors: [
          withSplit(
            masked('local', 'x', 3, 9, 17),
            'x',
            'set -e\nf() {\n  local x\n  x=$(cmd)\n}\n',
          ),
        ],
      },
      {
        name: 'option onlyWithErrexit: the left side of && is reported without errexit',
        code: 'f() {\n  local x=$(cmd) && echo ok\n}\n',
        options: [{ onlyWithErrexit: true }],
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 17))],
      },
      {
        name: 'option onlyWithErrexit: an if condition is reported without errexit',
        code: 'f() {\n  if local x=$(cmd); then :; fi\n}\n',
        options: [{ onlyWithErrexit: true }],
        errors: [withoutSuggestion(masked('local', 'x', 2, 12, 20))],
      },
      {
        name: 'option onlyWithErrexit: a while condition is reported without errexit',
        code: 'f() {\n  while local x=$(cmd); do :; done\n}\n',
        options: [{ onlyWithErrexit: true }],
        errors: [withoutSuggestion(masked('local', 'x', 2, 15, 23))],
      },
      // ---- prefix assignments: the replacement overwrites the whole command
      {
        name: 'prefix assignment on export: reported, suggestion withheld (it would delete A=1)',
        code: 'A=1 export x=$(cmd)\n',
        errors: [withoutSuggestion(masked('export', 'x', 1, 12, 20))],
      },
      {
        name: 'two prefix assignments on export: suggestion withheld',
        code: 'A=1 B=2 export x=$(cmd)\n',
        errors: [withoutSuggestion(masked('export', 'x', 1, 16, 24))],
      },
      {
        name: 'prefix assignment on readonly: suggestion withheld',
        code: 'A=1 readonly x=$(cmd)\n',
        errors: [withoutSuggestion(masked('readonly', 'x', 1, 14, 22))],
      },
      {
        name: 'prefix assignment on local in a function: suggestion withheld',
        code: 'f() {\n  A=1 local x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 13, 21))],
      },
      // ---- -g retargets the assignment to the global scope
      {
        name: 'declare -g: suggestion withheld',
        code: 'f() {\n  declare -g x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('declare', 'x', 2, 14, 22))],
      },
      {
        name: 'typeset -g: suggestion withheld',
        code: 'f() {\n  typeset -g x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('typeset', 'x', 2, 14, 22))],
      },
      {
        name: 'declare -gx: -g in a cluster, suggestion withheld',
        code: 'f() {\n  declare -gx x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('declare', 'x', 2, 15, 23))],
      },
      {
        name: 'declare -xg: -g at the end of a cluster, suggestion withheld',
        code: 'f() {\n  declare -xg x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('declare', 'x', 2, 15, 23))],
      },
      {
        name: 'declare -x would export the name to the substitution: suggestion withheld',
        code: 'f() {\n  declare -x x=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('declare', 'x', 2, 14, 22))],
      },
      // ---- code the rule cannot read may read the declared names
      {
        name: 'local x=$(g) where a function defined in the file reads x: suggestion withheld',
        code: 'g() { echo "$x"; }\nf() {\n  local x=$(g)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 3, 9, 15))],
      },
      {
        name: 'a call to a file function nested in a pipeline in the substitution',
        code: 'g() { echo "$x"; }\nf() {\n  local x=$(echo a | g)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 3, 9, 24))],
      },
      {
        name: 'a function defined after the declaration is still a file function',
        code: 'f() {\n  local x=$(g)\n}\ng() { echo "$x"; }\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 15))],
      },
      {
        name: 'eval in the substitution: suggestion withheld',
        code: 'f() {\n  local x=$(eval echo \\$x)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 27))],
      },
      {
        name: 'source in the substitution: suggestion withheld',
        code: 'f() {\n  local x=$(source ./lib; echo hi)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 35))],
      },
      {
        name: '. in the substitution: suggestion withheld',
        code: 'f() {\n  local x=$(. ./lib; echo hi)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 30))],
      },
      {
        name: 'dynamic command word in the substitution: suggestion withheld',
        code: 'f() {\n  local x=$($cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 2, 9, 18))],
      },
      {
        name: 'local y=1 x=$(g) where g reads y: suggestion withheld',
        code: 'g() { echo "$y"; }\nf() {\n  local y=1 x=$(g)\n}\n',
        errors: [withoutSuggestion(masked('local', 'x', 3, 13, 19))],
      },
      {
        name: 'export y=1 x=$(g) where g reads y: suggestion withheld (no scope, two operands)',
        code: 'g() { echo "$y"; }\nexport y=1 x=$(g)\n',
        errors: [withoutSuggestion(masked('export', 'x', 2, 12, 18))],
      },
      {
        name: 'readonly y=1 x=$(g) where g reads y: suggestion withheld',
        code: 'g() { echo "$y"; }\nreadonly y=1 x=$(g)\n',
        errors: [withoutSuggestion(masked('readonly', 'x', 2, 14, 20))],
      },
      {
        name: 'a lone export of a name a file function reads keeps its suggestion',
        code: 'g() { echo "$x"; }\nexport x=$(g)\n',
        errors: [
          withExport(
            masked('export', 'x', 2, 8, 14),
            'x',
            'g() { echo "$x"; }\nx=$(g)\nexport x\n',
          ),
        ],
      },
      {
        name: 'a lone top-level declare of a name a file function reads keeps its suggestion',
        code: 'g() { echo "$x"; }\ndeclare x=$(g)\n',
        errors: [
          withSplit(
            masked('declare', 'x', 2, 9, 15),
            'x',
            'g() { echo "$x"; }\ndeclare x\nx=$(g)\n',
          ),
        ],
      },
      {
        name: 'local with an external command that no function shadows keeps its suggestion',
        code: 'g() { echo "$x"; }\nf() {\n  local x=$(h)\n}\n',
        errors: [
          withSplit(
            masked('local', 'x', 3, 9, 15),
            'x',
            'g() { echo "$x"; }\nf() {\n  local x\n  x=$(h)\n}\n',
          ),
        ],
      },
      // ---- -i evaluates operand values as arithmetic
      {
        name: 'local -i a=$(cmd) b=a+1: b reads a, suggestion withheld',
        code: 'f() {\n  local -i a=$(cmd) b=a+1\n}\n',
        errors: [withoutSuggestion(masked('local', 'a', 2, 12, 20))],
      },
      {
        name: 'local -i b=a+1 a=$(cmd): an earlier operand reads a, suggestion withheld',
        code: 'f() {\n  local -i b=a+1 a=$(cmd)\n}\n',
        errors: [withoutSuggestion(masked('local', 'a', 2, 18, 26))],
      },
      {
        name: 'local -i a=$(cmd) b=1: no operand reads a, suggestion kept',
        code: 'f() {\n  local -i a=$(cmd) b=1\n}\n',
        errors: [
          withSplit(
            masked('local', 'a', 2, 12, 20),
            'a',
            'f() {\n  local -i a b=1\n  a=$(cmd)\n}\n',
          ),
        ],
      },
      // ---- invalid input must not become a valid assignment
      {
        name: 'declare -f with an assignment is an error: suggestion withheld',
        code: 'declare -f x=$(cmd)\n',
        errors: [withoutSuggestion(masked('declare', 'x', 1, 12, 20))],
      },
      {
        name: 'local outside a function is an error: suggestion withheld',
        code: 'local x=$(cmd)\n',
        errors: [withoutSuggestion(masked('local', 'x', 1, 7, 15))],
      },
      {
        name: 'export -x is not an option: suggestion withheld',
        code: 'export -x x=$(cmd)\n',
        errors: [withoutSuggestion(masked('export', 'x', 1, 11, 19))],
      },
      {
        name: 'export -n is an option: suggestion kept',
        code: 'export -n x=$(cmd)\n',
        errors: [withExport(masked('export', 'x', 1, 11, 19), 'x', 'x=$(cmd)\nexport -n x\n')],
      },
      // ---- every context a substitution's status can be lost in
      {
        name: 'a substitution inside an arithmetic expansion is reported',
        code: 'f() {\n  local n=$(( $(cmd) + 1 ))\n}\n',
        errors: [
          withSplit(
            masked('local', 'n', 2, 9, 28),
            'n',
            'f() {\n  local n\n  n=$(( $(cmd) + 1 ))\n}\n',
          ),
        ],
      },
      {
        name: 'a substitution in a substring offset is reported',
        code: 'export x=${y:$(c):1}\n',
        errors: [withExport(masked('export', 'x', 1, 8, 21), 'x', 'x=${y:$(c):1}\nexport x\n')],
      },
      {
        name: 'a substitution in an array subscript is reported',
        code: 'export x=${y[$(c)]}\n',
        errors: [withExport(masked('export', 'x', 1, 8, 20), 'x', 'x=${y[$(c)]}\nexport x\n')],
      },
      // ---- option onlyWithErrexit: order, shebang, bats, status reads
      {
        name: 'option onlyWithErrexit: a set -e at the sixth statement counts for what follows',
        code: ':\n:\n:\n:\n:\nset -e\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true }],
        errors: [
          withExport(
            masked('export', 'x', 7, 8, 16),
            'x',
            ':\n:\n:\n:\n:\nset -e\nx=$(cmd)\nexport x\n',
          ),
        ],
      },
      {
        name: 'option onlyWithErrexit: a function body is read at its definition',
        code: 'set -e\nf() {\n  export x=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
        errors: [
          withExport(
            masked('export', 'x', 3, 10, 18),
            'x',
            'set -e\nf() {\n  x=$(cmd)\n  export x\n}\n',
          ),
        ],
      },
      {
        name: 'option onlyWithErrexit: #!/bin/bash -e with allowShebangOnly',
        code: '#!/bin/bash -e\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true, allowShebangOnly: true }],
        errors: [
          withExport(masked('export', 'x', 2, 8, 16), 'x', '#!/bin/bash -e\nx=$(cmd)\nexport x\n'),
        ],
      },
      {
        name: 'option onlyWithErrexit: #!/bin/sh -e with allowShebangOnly',
        code: '#!/bin/sh -e\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true, allowShebangOnly: true }],
        errors: [
          withExport(masked('export', 'x', 2, 8, 16), 'x', '#!/bin/sh -e\nx=$(cmd)\nexport x\n'),
        ],
      },
      {
        name: 'option onlyWithErrexit: #!/usr/bin/env -S bash -e with allowShebangOnly',
        code: '#!/usr/bin/env -S bash -e\nexport x=$(cmd)\n',
        options: [{ onlyWithErrexit: true, allowShebangOnly: true }],
        errors: [
          withExport(
            masked('export', 'x', 2, 8, 16),
            'x',
            '#!/usr/bin/env -S bash -e\nx=$(cmd)\nexport x\n',
          ),
        ],
      },
      {
        name: 'option onlyWithErrexit: the middle of a && chain is read',
        code: 'true && export x=$(false) && echo c\n',
        options: [{ onlyWithErrexit: true }],
        errors: [withoutSuggestion(masked('export', 'x', 1, 16, 26))],
      },
      {
        name: 'option onlyWithErrexit: the middle of a && chain in an if condition is read',
        code: 'if a && export x=$(false); then :; fi\n',
        options: [{ onlyWithErrexit: true }],
        errors: [withoutSuggestion(masked('export', 'x', 1, 16, 26))],
      },
      {
        name: 'option onlyWithErrexit: the middle of a && chain in a while condition is read',
        code: 'while read l && export x=$(false); do :; done\n',
        options: [{ onlyWithErrexit: true }],
        errors: [withoutSuggestion(masked('export', 'x', 1, 24, 34))],
      },
      {
        name: 'option onlyWithErrexit: bats @test body runs under errexit',
        code: '@test "t" {\n  local x=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
        languageOptions: { dialect: 'bats' },
        errors: [
          withSplit(masked('local', 'x', 2, 9, 17), 'x', '@test "t" {\n  local x\n  x=$(cmd)\n}\n'),
        ],
      },
      {
        name: 'option onlyWithErrexit: bats setup hook runs under errexit',
        code: 'setup() {\n  export x=$(cmd)\n}\n',
        options: [{ onlyWithErrexit: true }],
        languageOptions: { dialect: 'bats' },
        errors: [
          withExport(
            masked('export', 'x', 2, 10, 18),
            'x',
            'setup() {\n  x=$(cmd)\n  export x\n}\n',
          ),
        ],
      },
      {
        name: 'option builtins: a listed builtin is still checked',
        code: 'f() {\n  local x=$(cmd)\n}\nexport Y=$(cmd)\n',
        options: [{ builtins: ['local'] }],
        errors: [
          withSplit(
            masked('local', 'x', 2, 9, 17),
            'x',
            'f() {\n  local x\n  x=$(cmd)\n}\nexport Y=$(cmd)\n',
          ),
        ],
      },
    ],
  });
});
