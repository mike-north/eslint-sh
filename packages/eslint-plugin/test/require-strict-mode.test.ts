/**
 * `sh/require-strict-mode` fixtures, grouped by the acceptance criterion of
 * issue #93 each one proves (the case `name` starts with `AC<n>`), plus the
 * dialect-dependent default prologue of issue #133 (the case `name` starts
 * with `#133 AC<n>`): with no configured `mode`, a `posix` file requires
 * `set -eu`, every other dialect `set -euo pipefail`, and a configured `mode`
 * wins whatever the dialect.
 *
 * Every expected value is written by hand from the rule's specification and
 * the fixture text: the reported message's `missing` list is the required
 * options not enabled after the statement window, in the order the `mode`
 * names them; `output` is the fixture with the prologue inserted on its own
 * line after the shebang (or at the top), using the fixture's line ending.
 *
 * @see design/RULES.md — Hygiene rules, `require-strict-mode`
 * @see https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#set
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import { requireStrictMode } from '../src/rules/require-strict-mode.js';
import { runShellRuleTests } from './rule-tester.js';
import { verifyShell } from './helpers.js';

const DEFAULT_PROLOGUE = 'set -euo pipefail';
const ALL_DEFAULT_MISSING = 'errexit, nounset, pipefail';
const POSIX_DEFAULT_PROLOGUE = 'set -eu';
const ALL_POSIX_DEFAULT_MISSING = 'errexit, nounset';
const POSIX = { dialect: 'posix' } as const;

/** The single report this rule makes, at line 1, column 1. */
function missing(
  missingOptions: string,
  { prologue = DEFAULT_PROLOGUE, window = 'the first 5 statements' } = {},
) {
  return [
    {
      messageId: 'missingStrictMode',
      data: { prologue, window, missing: missingOptions },
      line: 1,
      column: 1,
    },
  ];
}

describe('sh/require-strict-mode', () => {
  runShellRuleTests('require-strict-mode', requireStrictMode, {
    valid: [
      // AC1: default prologue, default window of 5 statements.
      {
        name: 'AC1: default prologue after a shebang',
        code: '#!/bin/bash\nset -euo pipefail\necho hi\n',
      },
      { name: 'AC1: default prologue without a shebang', code: 'set -euo pipefail\necho hi\n' },
      {
        name: 'AC1: prologue as the 5th statement is inside the default window',
        code: 'echo 1\necho 2\necho 3\necho 4\nset -euo pipefail\n',
      },
      {
        name: 'AC1: comments are not statements and do not use up the window',
        code: '#!/bin/bash\n# 1\n# 2\n# 3\n# 4\n# 5\n# 6\nset -euo pipefail\n',
      },
      {
        name: 'AC1: positional parameters after the options do not matter',
        code: 'set -euo pipefail -- a b\n',
      },
      {
        name: 'AC1: a disable after the window does not matter',
        code: 'set -euo pipefail\necho 2\necho 3\necho 4\necho 5\nset +e\n',
      },

      // AC2: the set of enabled options counts, not the spelling.
      {
        name: 'AC2: flags spread over statements on one line',
        code: 'set -e; set -u; set -o pipefail\n',
      },
      { name: 'AC2: flags spread over lines', code: 'set -e\nset -u\nset -o pipefail\n' },
      { name: 'AC2: long-form options', code: 'set -o errexit -o nounset -o pipefail\n' },
      { name: 'AC2: reordered cluster plus long form', code: 'set -ue -o pipefail\n' },
      { name: 'AC2: quoted static words', code: `set '-euo' "pipefail"\n` },

      // AC3: options.
      {
        name: 'AC3: mode as a string prologue',
        code: 'set -eu\n',
        options: [{ mode: 'set -eu' }],
      },
      {
        name: 'AC3: mode as a list of option names',
        code: 'set -o nounset\nset -e\n',
        options: [{ mode: ['errexit', 'nounset'] }],
      },
      {
        name: 'AC3: withinStatements widens the window',
        code: 'echo 1\necho 2\necho 3\necho 4\necho 5\necho 6\nset -euo pipefail\n',
        options: [{ withinStatements: 7 }],
      },
      {
        name: 'AC3: allowShebangOnly accepts env -S shell options',
        code: '#!/usr/bin/env -S bash -euo pipefail\necho hi\n',
        options: [{ allowShebangOnly: true }],
      },
      {
        name: 'AC3: allowShebangOnly accepts one flag word after the interpreter',
        code: '#!/bin/bash -eu\necho hi\n',
        options: [{ allowShebangOnly: true, mode: ['errexit', 'nounset'] }],
      },
      {
        name: 'AC3: allowShebangOnly combines shebang options with set statements',
        code: '#!/bin/bash -e\nset -uo pipefail\n',
        options: [{ allowShebangOnly: true }],
      },

      // AC5: the POSIX interaction.
      {
        name: 'AC5: a POSIX file with set -eu is clean when mode omits pipefail',
        code: '#!/bin/sh\nset -eu\necho hi\n',
        options: [{ mode: ['errexit', 'nounset'] }],
        languageOptions: { dialect: 'posix' },
      },

      // #133: the dialect-dependent default, valid side.
      {
        name: '#133 AC1: a POSIX file with set -eu is clean with no configured mode',
        code: '#!/bin/sh\nset -eu\necho hi\n',
        languageOptions: POSIX,
      },
      {
        name: '#133 AC1: an empty options object leaves mode unconfigured',
        code: '#!/bin/sh\nset -eu\necho hi\n',
        options: [{}],
        languageOptions: POSIX,
      },
      {
        name: '#133 AC1: other options do not configure mode',
        code: '#!/bin/sh\necho 1\nset -eu\n',
        options: [{ withinStatements: 2 }],
        languageOptions: POSIX,
      },
      {
        name: '#133 AC1: a POSIX file may still turn pipefail on',
        code: '#!/bin/sh\nset -euo pipefail\necho hi\n',
        languageOptions: POSIX,
      },
      {
        name: '#133 AC1: a configured mode with pipefail wins under posix',
        code: '#!/bin/sh\nset -euo pipefail\necho hi\n',
        options: [{ mode: 'set -euo pipefail' }],
        languageOptions: POSIX,
      },
      {
        name: '#133 AC2: the zsh default is unchanged',
        code: '#!/bin/zsh\nset -euo pipefail\necho hi\n',
        languageOptions: { dialect: 'zsh' },
      },

      // AC6: re-enabling inside the window restores the requirement.
      {
        name: 'AC6: set +e then set -e again inside the window is clean',
        code: 'set -euo pipefail\nset +e\nfalse\nset -e\n',
      },
    ],
    invalid: [
      // AC1: default reporting.
      {
        name: 'AC1: no prologue at all',
        code: '#!/bin/bash\necho hi\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/bash\nset -euo pipefail\necho hi\n',
      },
      {
        name: 'AC1: prologue as the 6th statement is outside the default window',
        code: 'echo 1\necho 2\necho 3\necho 4\necho 5\nset -euo pipefail\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\necho 1\necho 2\necho 3\necho 4\necho 5\nset -euo pipefail\n',
      },
      {
        name: 'AC1: an empty file',
        code: '',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\n',
      },
      {
        name: 'AC1: a partial prologue names only what is missing',
        code: 'set -eu\n',
        errors: missing('pipefail'),
        output: 'set -euo pipefail\nset -eu\n',
      },
      {
        name: 'AC1: set inside a compound command does not count',
        code: 'if true; then set -euo pipefail; fi\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\nif true; then set -euo pipefail; fi\n',
      },
      {
        name: 'AC1: set inside a function does not count',
        code: 'f() { set -euo pipefail; }\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\nf() { set -euo pipefail; }\n',
      },
      {
        name: 'AC1: a background set runs in a subshell and does not count',
        code: 'set -euo pipefail &\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\nset -euo pipefail &\n',
      },
      {
        name: 'AC1: a non-static argument ends the reading of that set',
        code: 'set -e "$X" -u -o pipefail\n',
        errors: missing('nounset, pipefail'),
        output: 'set -euo pipefail\nset -e "$X" -u -o pipefail\n',
      },
      {
        name: 'AC1: flags after -- are positional parameters',
        code: 'set -- -euo pipefail\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\nset -- -euo pipefail\n',
      },

      // AC3: options.
      {
        name: 'AC3: withinStatements narrows the window',
        code: 'echo 1\necho 2\nset -euo pipefail\n',
        options: [{ withinStatements: 2 }],
        errors: missing(ALL_DEFAULT_MISSING, { window: 'the first 2 statements' }),
        output: 'set -euo pipefail\necho 1\necho 2\nset -euo pipefail\n',
      },
      {
        name: 'AC3: withinStatements of 1 is worded in the singular',
        code: 'echo 1\nset -euo pipefail\n',
        options: [{ withinStatements: 1 }],
        errors: missing(ALL_DEFAULT_MISSING, { window: 'the first statement' }),
        output: 'set -euo pipefail\necho 1\nset -euo pipefail\n',
      },
      {
        name: 'AC3: a string mode is inserted verbatim',
        code: 'echo hi\n',
        options: [{ mode: 'set -o errexit -o nounset' }],
        errors: missing('errexit, nounset', { prologue: 'set -o errexit -o nounset' }),
        output: 'set -o errexit -o nounset\necho hi\n',
      },
      {
        name: 'AC3: a list mode is spelled with short flags and a trailing -o',
        code: 'echo hi\n',
        options: [{ mode: ['errexit', 'nounset', 'pipefail'] }],
        errors: missing('errexit, nounset, pipefail'),
        output: 'set -euo pipefail\necho hi\n',
      },
      {
        name: 'AC3: a list mode keeps its order and spells extra long-only options as -o',
        code: 'echo hi\n',
        options: [{ mode: ['nounset', 'pipefail', 'errexit', 'posix'] }],
        errors: missing('nounset, pipefail, errexit, posix', {
          prologue: 'set -ueo pipefail -o posix',
        }),
        output: 'set -ueo pipefail -o posix\necho hi\n',
      },
      {
        name: 'AC3: a list mode of only long-only options',
        code: 'echo hi\n',
        options: [{ mode: ['pipefail'] }],
        errors: missing('pipefail', { prologue: 'set -o pipefail' }),
        output: 'set -o pipefail\necho hi\n',
      },
      {
        name: 'AC3: shebang options do not count without allowShebangOnly',
        code: '#!/usr/bin/env -S bash -euo pipefail\necho hi\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/usr/bin/env -S bash -euo pipefail\nset -euo pipefail\necho hi\n',
      },
      {
        name: 'AC3: allowShebangOnly ignores several words after a direct interpreter',
        code: '#!/bin/bash -e -u\necho hi\n',
        options: [{ allowShebangOnly: true, mode: ['errexit', 'nounset'] }],
        errors: missing('errexit, nounset', { prologue: 'set -eu' }),
        output: '#!/bin/bash -e -u\nset -eu\necho hi\n',
      },
      {
        name: 'AC3: allowShebangOnly ignores flags after env without -S',
        code: '#!/usr/bin/env bash -eu\necho hi\n',
        options: [{ allowShebangOnly: true, mode: ['errexit', 'nounset'] }],
        errors: missing('errexit, nounset', { prologue: 'set -eu' }),
        output: '#!/usr/bin/env bash -eu\nset -eu\necho hi\n',
      },

      // AC4: autofix placement and line endings.
      {
        name: 'AC4: CRLF file with a shebang keeps CRLF',
        code: '#!/bin/bash\r\necho hi\r\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/bash\r\nset -euo pipefail\r\necho hi\r\n',
      },
      {
        name: 'AC4: CRLF file without a shebang keeps CRLF',
        code: 'echo hi\r\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\r\necho hi\r\n',
      },
      {
        name: 'AC4: LF file without a shebang inserts at line 1',
        code: 'echo hi\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: 'set -euo pipefail\necho hi\n',
      },
      {
        name: 'AC4: a shebang-only file without a final newline',
        code: '#!/bin/bash',
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/bash\nset -euo pipefail',
      },
      {
        name: 'AC4: multibyte emoji in the shebang line',
        code: '#!/bin/bash # 🚀\necho "🚀"\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/bash # 🚀\nset -euo pipefail\necho "🚀"\n',
      },
      {
        name: 'AC4: multibyte CJK and combining marks, CRLF',
        code: '#!/bin/bash # 日本語\r\necho "é 日本語"\r\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/bash # 日本語\r\nset -euo pipefail\r\necho "é 日本語"\r\n',
      },
      {
        name: 'AC4: multibyte content before an out-of-window prologue, no shebang',
        code: 'echo 🚀\necho 日本語\necho é\necho 4\necho 5\nset -euo pipefail\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output:
          'set -euo pipefail\necho 🚀\necho 日本語\necho é\necho 4\necho 5\nset -euo pipefail\n',
      },

      // AC5: the POSIX interaction, invalid side.
      {
        name: 'AC5: a POSIX file is fixed with set -eu, not forced to add pipefail',
        code: '#!/bin/sh\necho hi\n',
        options: [{ mode: ['errexit', 'nounset'] }],
        languageOptions: { dialect: 'posix' },
        errors: missing('errexit, nounset', { prologue: 'set -eu' }),
        output: '#!/bin/sh\nset -eu\necho hi\n',
      },

      // #133: the dialect-dependent default, invalid side.
      {
        name: '#133 AC1: a POSIX file with only echo hi is fixed with set -eu',
        code: '#!/bin/sh\necho hi\n',
        languageOptions: POSIX,
        errors: missing(ALL_POSIX_DEFAULT_MISSING, { prologue: POSIX_DEFAULT_PROLOGUE }),
        output: '#!/bin/sh\nset -eu\necho hi\n',
      },
      {
        name: '#133 AC1: a POSIX file without a shebang is fixed with set -eu at line 1',
        code: 'echo hi\n',
        languageOptions: POSIX,
        errors: missing(ALL_POSIX_DEFAULT_MISSING, { prologue: POSIX_DEFAULT_PROLOGUE }),
        output: 'set -eu\necho hi\n',
      },
      {
        name: '#133 AC1: a POSIX partial prologue names only nounset, never pipefail',
        code: '#!/bin/sh\nset -e\n',
        languageOptions: POSIX,
        errors: missing('nounset', { prologue: POSIX_DEFAULT_PROLOGUE }),
        output: '#!/bin/sh\nset -eu\nset -e\n',
      },
      {
        name: '#133 AC1: an empty options object under posix still uses set -eu',
        code: '#!/bin/sh\necho hi\n',
        options: [{}],
        languageOptions: POSIX,
        errors: missing(ALL_POSIX_DEFAULT_MISSING, { prologue: POSIX_DEFAULT_PROLOGUE }),
        output: '#!/bin/sh\nset -eu\necho hi\n',
      },
      {
        name: '#133 AC1: a configured string mode with pipefail wins under posix',
        code: '#!/bin/sh\necho hi\n',
        options: [{ mode: 'set -euo pipefail' }],
        languageOptions: POSIX,
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/sh\nset -euo pipefail\necho hi\n',
      },
      {
        name: '#133 AC1: a configured list mode with pipefail wins under posix',
        code: '#!/bin/sh\nset -eu\n',
        options: [{ mode: ['errexit', 'nounset', 'pipefail'] }],
        languageOptions: POSIX,
        errors: missing('pipefail'),
        output: '#!/bin/sh\nset -euo pipefail\nset -eu\n',
      },
      {
        // The dialect comes from `languageOptions`, not the shebang: a
        // `#!/bin/sh` file linted under the default `bash` dialect keeps the
        // Bash default.
        name: '#133 AC2: a sh shebang under the default bash dialect keeps pipefail',
        code: '#!/bin/sh\necho hi\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/sh\nset -euo pipefail\necho hi\n',
      },
      {
        name: '#133 AC2: an explicit bash dialect keeps set -euo pipefail',
        code: '#!/bin/bash\necho hi\n',
        languageOptions: { dialect: 'bash' },
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/bash\nset -euo pipefail\necho hi\n',
      },
      {
        name: '#133 AC2: the mksh dialect keeps set -euo pipefail',
        code: '#!/bin/mksh\necho hi\n',
        languageOptions: { dialect: 'mksh' },
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/mksh\nset -euo pipefail\necho hi\n',
      },
      {
        name: '#133 AC2: the zsh dialect keeps set -euo pipefail',
        code: '#!/bin/zsh\necho hi\n',
        languageOptions: { dialect: 'zsh' },
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/bin/zsh\nset -euo pipefail\necho hi\n',
      },
      {
        name: '#133 AC2: set -eu alone still misses pipefail under mksh',
        code: '#!/bin/mksh\nset -eu\n',
        languageOptions: { dialect: 'mksh' },
        errors: missing('pipefail'),
        output: '#!/bin/mksh\nset -euo pipefail\nset -eu\n',
      },
      {
        name: '#133 AC2: set -eu alone still misses pipefail under zsh',
        code: '#!/bin/zsh\nset -eu\n',
        languageOptions: { dialect: 'zsh' },
        errors: missing('pipefail'),
        output: '#!/bin/zsh\nset -euo pipefail\nset -eu\n',
      },
      {
        name: '#133: the bats dialect runs under Bash and keeps set -euo pipefail',
        code: '#!/usr/bin/env bats\necho hi\n',
        languageOptions: { dialect: 'bats' },
        errors: missing(ALL_DEFAULT_MISSING),
        output: '#!/usr/bin/env bats\nset -euo pipefail\necho hi\n',
      },

      // AC6: disabling does not count; no fix, since the prologue would be undone again.
      {
        name: 'AC6: set -e then set +e reports',
        code: 'set -e\nset +e\n',
        errors: missing(ALL_DEFAULT_MISSING),
        output: null,
      },
      {
        name: 'AC6: set +e after a full prologue reports errexit missing',
        code: '#!/bin/bash\nset -euo pipefail\nset +e\n',
        errors: missing('errexit'),
        output: null,
      },
      {
        name: 'AC6: set +o pipefail after a full prologue reports pipefail missing',
        code: 'set -euo pipefail\nset +o pipefail\n',
        errors: missing('pipefail'),
        output: null,
      },
    ],
  });
});

describe('sh/require-strict-mode configuration errors (AC3)', () => {
  it('rejects a string mode that is not a set command', () => {
    expect(() =>
      verifyShell('echo hi\n', {
        rules: { 'sh/require-strict-mode': ['error', { mode: 'echo hi' }] },
      }),
    ).toThrow(/`mode` must be a `set` command/u);
  });

  it('rejects a string mode that disables an option', () => {
    expect(() =>
      verifyShell('echo hi\n', {
        rules: { 'sh/require-strict-mode': ['error', { mode: 'set +e' }] },
      }),
    ).toThrow(/`mode` must be a `set` command/u);
  });

  it('rejects an option name set does not have', () => {
    expect(() =>
      verifyShell('echo hi\n', {
        rules: { 'sh/require-strict-mode': ['error', { mode: ['errexitt'] }] },
      }),
    ).toThrow(
      /Key "sh\/require-strict-mode"[\s\S]*"errexitt" should be equal to one of the allowed values/u,
    );
  });

  it('rejects a withinStatements below 1', () => {
    expect(() =>
      verifyShell('echo hi\n', {
        rules: { 'sh/require-strict-mode': ['error', { withinStatements: 0 }] },
      }),
    ).toThrow(/Key "sh\/require-strict-mode"[\s\S]*Value 0 should be >= 1/u);
  });
});

describe('sh/require-strict-mode through ESLint’s multi-pass fixer (AC4, AC6, #133)', () => {
  /** Runs `Linter.verifyAndFix`, which reapplies fixes until none remain (at most 10 passes). */
  function fix(code: string, languageOptions: { dialect?: string } = {}) {
    return new Linter().verifyAndFix(
      code,
      {
        files: ['**/*.sh'],
        plugins: { sh: shPlugin },
        language: 'sh/sh',
        languageOptions,
        rules: { 'sh/require-strict-mode': 'error' },
      },
      { filename: 'script.sh' },
    );
  }

  it('converges in one insertion and leaves the file clean', () => {
    const result = fix('#!/bin/bash\necho hi\n');
    expect(result.output).toBe('#!/bin/bash\nset -euo pipefail\necho hi\n');
    expect(result.messages).toEqual([]);
  });

  it('#133: fixes a POSIX file to set -eu and leaves it clean, without pipefail', () => {
    const result = fix('#!/bin/sh\necho hi\n', { dialect: 'posix' });
    expect(result.output).toBe('#!/bin/sh\nset -eu\necho hi\n');
    expect(result.messages).toEqual([]);
  });

  it('does not insert a prologue that a later set +e would undo', () => {
    const result = fix('set -e\nset +e\n');
    expect(result.fixed).toBe(false);
    expect(result.output).toBe('set -e\nset +e\n');
    expect(result.messages.map((message) => message.messageId)).toEqual(['missingStrictMode']);
  });
});
