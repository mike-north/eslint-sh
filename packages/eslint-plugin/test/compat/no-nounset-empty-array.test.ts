/**
 * `sh/compat/no-nounset-empty-array` fixtures in the compat discipline of
 * design/RULES.md: (a) a whole-array expansion in a file that turns on
 * `set -u`, under a target that aborts on an empty array, reports; (b) the
 * same under a target that does not abort, or in a file without `set -u`, is
 * clean; (c) the suggested guards and the forms that work on an empty array
 * in every Bash are clean. Expected values are written by hand: the report
 * is the expansion, and the gate is Bash 4.4 (proven by the
 * `nounset-empty-array` probes).
 */
import { describe } from 'vitest';
import { noNounsetEmptyArray } from '../../src/rules/compat/no-nounset-empty-array.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** The guarded spelling the message and suggestion show. */
function guard(name: string, subscript: '@' | '*'): string {
  return subscript === '@' ? `\${${name}[@]+"\${${name}[@]}"}` : `"\${${name}[*]-}"`;
}

/** One report on `line`, columns `column`..`endColumn`, with an optional suggestion. */
function reported(
  name: string,
  subscript: '@' | '*',
  line: number,
  column: number,
  endColumn: number,
  output?: string,
  target = 'bash 3.2',
) {
  const example = guard(name, subscript);
  return {
    messageId: 'emptyArray',
    data: { name, subscript, example, required: 'bash 4.4 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
    suggestions:
      output === undefined
        ? []
        : [{ messageId: 'guardExpansion', data: { replacement: example }, output }],
  };
}

describe('sh/compat/no-nounset-empty-array', () => {
  runShellRuleTests('compat/no-nounset-empty-array', noNounsetEmptyArray, {
    valid: [
      {
        name: '(b) bash 4.4',
        code: 'set -u\nf "${a[@]}"\n',
        languageOptions: { shellVersion: '4.4' },
      },
      { name: '(b) shellVersion unset', code: 'set -u\nf "${a[@]}"\n' },
      {
        name: '(b) no set -u in the file',
        code: 'set -e\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
      },
      { name: '(b) set +u turns it off', code: 'set +u\nf "${a[@]}"\n', languageOptions: BASH_3_2 },
      {
        name: '(b) set -u only as text',
        code: 'echo "set -u"\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: '(b) env without -S passes no flag',
        code: '#!/usr/bin/env bash -u\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: '(c) the suggested guards',
        code: 'set -u\nf ${a[@]+"${a[@]}"} "${a[*]-}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: '(c) the :+ form of the guard',
        code: 'set -u\nf ${a[@]:+"${a[@]}"}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'forms that work on an empty array in every Bash',
        code: 'set -u\nf "${#a[@]}" "${!a[@]}" "${a[@]-}" "${a[@]:-x}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'the slice and replacement forms (they fail only on 4.2 and 4.3)',
        code: 'set -u\nf "${a[@]:1}" "${a[@]/x/y}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'one element, a scalar, and the positional parameters',
        code: 'set -u\nf "${a[0]}" "$a" "$@" "${@}"\n',
        languageOptions: BASH_3_2,
      },
      { name: 'in single quotes', code: "set -u\necho '${a[@]}'\n", languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) "${a[@]}" after set -u, with the guard suggestion',
        code: 'set -u\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 4, 11, 'set -u\nf ${a[@]+"${a[@]}"}\n')],
      },
      {
        name: '(a) "${a[*]}" keeps its one word with the - guard',
        code: 'set -euo pipefail\nfor x in "${a[*]}"; do :; done\n',
        languageOptions: { shellVersion: '4.3' },
        errors: [
          reported(
            'a',
            '*',
            2,
            11,
            18,
            'set -euo pipefail\nfor x in "${a[*]-}"; do :; done\n',
            'bash 4.3',
          ),
        ],
      },
      {
        name: '(a) set -o nounset; an unquoted or partly quoted expansion has no suggestion',
        code: 'set -o nounset\nf ${a[@]} "x${b[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 3, 10), reported('b', '@', 2, 13, 20)],
      },
      {
        // The rule cannot know the array is empty, so the message must not say it is.
        name: '(a) the message is conditional on the array being empty',
        code: 'set -u\ng "${a[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            message:
              'If this array is empty, `${a[@]}` under `set -u` needs bash 4.4 or newer, but this file targets bash 3.2, where it aborts with "unbound variable". Guard it, for example `${a[@]+"${a[@]}"}`.',
            line: 2,
            column: 4,
            endLine: 2,
            endColumn: 11,
            suggestions: [
              {
                messageId: 'guardExpansion',
                data: { replacement: guard('a', '@') },
                output: 'set -u\ng ${a[@]+"${a[@]}"}\n',
              },
            ],
          },
        ],
      },
      {
        name: '(a) a shebang that passes -u',
        code: '#!/bin/bash -eu\nf "${args[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [reported('args', '@', 2, 4, 14, '#!/bin/bash -eu\nf ${args[@]+"${args[@]}"}\n')],
      },
      {
        name: '(a) an expansion before the set -u still reports',
        code: 'f() { g "${a[@]}"; }\nset -u\nf\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 1, 10, 17, 'f() { g ${a[@]+"${a[@]}"}; }\nset -u\nf\n')],
      },
      {
        name: '(a) a guard on another array does not guard this one',
        code: 'set -u\nf ${b[@]+"${a[@]}"}\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 11, 18, 'set -u\nf ${b[@]+${a[@]+"${a[@]}"}}\n')],
      },
      {
        name: '(a) multibyte text before the expansion keeps the column in UTF-16 units',
        code: 'set -u\necho "🎉 日本"; f "${a[@]}" é\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 18, 25, 'set -u\necho "🎉 日本"; f ${a[@]+"${a[@]}"} é\n')],
      },
    ],
  });
});
