/**
 * `sh/require-strict-mode`: how the rule reads its `mode` string, the shebang
 * line under `allowShebangOnly`, and the statements in its window, and when it
 * offers the autofix. These cases complement `require-strict-mode.test.ts`
 * with the spellings at the edges of each of those readings.
 *
 * Every expected value is written by hand from the rule's documentation and
 * TSDoc: a string `mode` must be a `set` command that only enables options;
 * shebang options count only when the kernel (or `env -S`) hands them to the
 * shell as written; only plain top-level `set` commands change the state; and
 * the fix is offered when inserting the prologue as the new first statement
 * would satisfy the rule. Reports are at line 1, column 1.
 *
 * @see design/RULES.md — Hygiene rules, `require-strict-mode`
 * @see docs/rules/require-strict-mode.md
 * @see docs/rules/no-unchecked-cd.md — "Files running under `set -e`"
 * @see https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html
 * @see https://man7.org/linux/man-pages/man2/execve.2.html — "Interpreter scripts"
 */
import { describe, expect, it } from 'vitest';
import { noUncheckedCd } from '../src/rules/no-unchecked-cd.js';
import { requireStrictMode } from '../src/rules/require-strict-mode.js';
import { verifyShell } from './helpers.js';
import { runShellRuleTests } from './rule-tester.js';

const ERREXIT_AND_NOUNSET = [{ allowShebangOnly: true, mode: ['errexit', 'nounset'] }];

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

describe('sh/require-strict-mode: reading the mode string', () => {
  runShellRuleTests('require-strict-mode', requireStrictMode, {
    valid: [
      {
        name: 'a mode with surrounding whitespace is still a set command',
        code: 'set -eu\n',
        options: [{ mode: '  set -eu\n' }],
      },
      {
        name: 'a mode with several spaces between words is still a set command',
        code: 'set -eu\n',
        options: [{ mode: 'set  -eu' }],
      },
    ],
    invalid: [],
  });

  /** Lints a one-line file with `mode` configured, so a bad `mode` throws. */
  function lintWithMode(mode: string) {
    return () =>
      verifyShell('echo hi\n', { rules: { 'sh/require-strict-mode': ['error', { mode }] } });
  }

  it('rejects a command other than set, even when its arguments are option flags', () => {
    expect(lintWithMode('echo -e')).toThrow(/`mode` must be a `set` command/u);
  });

  it('rejects a set command with positional parameters', () => {
    expect(lintWithMode('set -e foo')).toThrow(/`mode` must be a `set` command/u);
  });

  it('rejects a set command that enables nothing', () => {
    expect(lintWithMode('set')).toThrow(/`mode` must be a `set` command/u);
  });

  it('rejects a set command that disables one option among enabled ones', () => {
    expect(lintWithMode('set -e +u')).toThrow(/`mode` must be a `set` command/u);
  });

  it('names an example prologue and the offending value in the error', () => {
    expect(lintWithMode('set +e')).toThrow(/\(for example "set -euo pipefail"\)/u);
    expect(lintWithMode('set +e')).toThrow(/got "set \+e"\./u);
  });
});

describe('sh/require-strict-mode: reading the shebang under allowShebangOnly', () => {
  runShellRuleTests('require-strict-mode', requireStrictMode, {
    valid: [
      {
        name: 'whitespace between #! and the interpreter is skipped',
        code: '#! /bin/bash -eu\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
      },
      {
        name: 'trailing whitespace on the shebang line is not a second argument',
        code: '#!/bin/bash -eu \necho hi\n',
        options: ERREXIT_AND_NOUNSET,
      },
      {
        name: 'a run of spaces separates the interpreter from its one argument',
        code: '#!/bin/bash  -eu\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
      },
      {
        name: 'a shebang-only file without a final newline reads its last flag letter',
        code: '#!/bin/bash -eu',
        options: ERREXIT_AND_NOUNSET,
      },
    ],
    invalid: [
      {
        name: 'a first line that is not a shebang passes no options',
        code: '# x -eu\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
        errors: missing('errexit, nounset', 'set -eu'),
        output: 'set -eu\n# x -eu\necho hi\n',
      },
      {
        name: 'env without -S passes no options, however many words follow the shell',
        code: '#!/usr/bin/env bash -e -u\necho hi\n',
        options: ERREXIT_AND_NOUNSET,
        errors: missing('errexit, nounset', 'set -eu'),
        output: '#!/usr/bin/env bash -e -u\nset -eu\necho hi\n',
      },
    ],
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
        name: 'a disable that the insertion pushes out of the window does not block the fix',
        code: 'echo 1\necho 2\necho 3\necho 4\nset +e\n',
        errors: missing('errexit, nounset, pipefail', 'set -euo pipefail'),
        output: 'set -euo pipefail\necho 1\necho 2\necho 3\necho 4\nset +e\n',
      },
    ],
  });
});

describe('sh/no-unchecked-cd: the prologue is read as require-strict-mode reads it by default', () => {
  // `require-strict-mode`'s `allowShebangOnly` is off by default, so a `-e`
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
