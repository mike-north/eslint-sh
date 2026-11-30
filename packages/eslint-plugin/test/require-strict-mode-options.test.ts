/**
 * `sh/require-strict-mode`: how the rule reads the shebang
 * line under `allowShebangOnly`, and the statements in its window, and when it
 * offers the suggestion. These cases complement `require-strict-mode.test.ts`
 * with the spellings at the edges of each of those readings.
 *
 * Every expected value is written by hand from the rule's documentation and
 * TSDoc: required option names describe policy;
 * shebang options count only when the kernel (or `env -S`) hands them to the
 * shell as written; only plain top-level `set` commands change the state; and
 * the suggestion is offered when inserting the prologue as the new first statement
 * would satisfy the rule. Reports are at line 1, column 1.
 *
 * @see design/RULES.md — Hygiene rules, `require-strict-mode`
 * @see docs/rules/require-strict-mode.md
 * @see docs/rules/no-unchecked-cd.md — "Files running under `set -e`"
 * @see https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html
 * @see https://man7.org/linux/man-pages/man2/execve.2.html — "Interpreter scripts"
 */
import { describe } from 'vitest';
import { noUncheckedCd } from '../src/rules/no-unchecked-cd.js';
import { requireStrictMode } from '../src/rules/require-strict-mode.js';
import { runShellRuleTests } from './rule-tester.js';

const ERREXIT_AND_NOUNSET = [{ requiredOptions: ['errexit', 'nounset'] }];
/** Interpreter flags are shared project facts for these fixtures. */
const SHEBANG_SETTINGS = { sh: { strictModePrologue: { allowShebangOnly: true } } };

/** The rule's single report, at line 1, column 1, for the default five-statement window. */
function missing(missingOptions: string, prologue: string) {
  return [
    {
      messageId: 'missingStrictMode',
      data: { prologue, window: 'the first 5 statements', missing: missingOptions },
      line: 1,
      column: 1,
    },
  ];
}

describe('sh/require-strict-mode: reading the shebang under allowShebangOnly', () => {
  runShellRuleTests('require-strict-mode', requireStrictMode, {
    valid: [
      {
        name: 'whitespace between #! and the interpreter is skipped',
        code: '#! /bin/bash -eu\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
        settings: SHEBANG_SETTINGS,
      },
      {
        name: 'trailing whitespace on the shebang line is not a second argument',
        code: '#!/bin/bash -eu \necho hi\n',
        options: ERREXIT_AND_NOUNSET,
        settings: SHEBANG_SETTINGS,
      },
      {
        name: 'a run of spaces separates the interpreter from its one argument',
        code: '#!/bin/bash  -eu\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
        settings: SHEBANG_SETTINGS,
      },
      {
        name: 'a shebang-only file without a final newline reads its last flag letter',
        code: '#!/bin/bash -eu',
        options: ERREXIT_AND_NOUNSET,
        settings: SHEBANG_SETTINGS,
      },
    ],
    invalid: [
      {
        name: 'a first line that is not a shebang passes no options',
        code: '# x -eu\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
        settings: SHEBANG_SETTINGS,
        errors: missing('errexit, nounset', 'set -eu'),
        output: 'set -eu\n# x -eu\necho hi\n',
      },
      {
        name: 'env without -S passes no options, however many words follow the shell',
        code: '#!/usr/bin/env bash -e -u\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
        settings: SHEBANG_SETTINGS,
        errors: missing('errexit, nounset', 'set -eu'),
        output: '#!/usr/bin/env bash -e -u\nset -eu\necho hi\n',
      },
    ].map(({ errors, output, ...fixture }) => ({
      ...fixture,
      output: null,
      errors: errors.map((error) => ({
        ...error,
        suggestions: [{ messageId: 'enableStrictMode', output }],
      })),
    })),
  });
});

describe('sh/require-strict-mode: which statements count', () => {
  runShellRuleTests('require-strict-mode', requireStrictMode, {
    valid: [
      {
        name: 'a statement that is only a redirection uses up a window slot and nothing else',
        code: '>out.log\nset -euo pipefail\n',
      },
      {
        name: 'the first operand ends the options without a --',
        code: 'set -euo pipefail hello\n',
      },
    ],
    invalid: [
      {
        name: 'a command other than set does not enable options, whatever its arguments',
        code: 'echo -euo pipefail\n',
        errors: missing('errexit, nounset, pipefail', 'set -euo pipefail'),
        output: 'set -euo pipefail\necho -euo pipefail\n',
      },
      {
        // Inserting the prologue pushes the 5th statement (`set +e`) out of
        // the window, so the fixed file satisfies the rule.
        name: 'a disable that the insertion pushes out of the window does not block the suggestion',
        code: 'echo 1\necho 2\necho 3\necho 4\nset +e\n',
        errors: missing('errexit, nounset, pipefail', 'set -euo pipefail'),
        output: 'set -euo pipefail\necho 1\necho 2\necho 3\necho 4\nset +e\n',
      },
    ].map(({ errors, output, ...fixture }) => ({
      ...fixture,
      output: null,
      errors: errors.map((error) => ({
        ...error,
        suggestions: [{ messageId: 'enableStrictMode', output }],
      })),
    })),
  });
});

describe('sh/no-unchecked-cd: the prologue is read as require-strict-mode reads it by default', () => {
  // The shared prologue's `allowShebangOnly` is off by default, so a `-e`
  // on the shebang line does not put the file under errexit.
  runShellRuleTests('no-unchecked-cd', noUncheckedCd, {
    valid: [],
    invalid: [
      {
        name: 'a shebang -e alone does not make a bare cd clean',
        code: '#!/bin/bash -e\ncd /tmp\n',
        errors: [
          {
            messageId: 'uncheckedCd',
            data: { command: 'cd' },
            line: 2,
            column: 1,
            endLine: 2,
            endColumn: 8,
            suggestions: [
              {
                messageId: 'appendExit',
                data: { command: 'cd' },
                output: '#!/bin/bash -e\ncd /tmp || exit\n',
              },
            ],
          },
        ],
      },
    ],
  });
});
