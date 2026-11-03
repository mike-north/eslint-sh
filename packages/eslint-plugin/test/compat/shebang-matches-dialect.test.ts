/**
 * `sh/compat/shebang-matches-dialect` fixtures, one named group per acceptance
 * criterion of issue #153. Every message id, location, and message text below
 * is written from the issue's wording, not captured from the rule.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/153
 */
import type { RuleTester } from 'eslint';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compatShebangMatchesDialect } from '../../src/rules/compat/shebang-matches-dialect.js';
import { rules } from '../../src/rules/index.js';
import sh from '../../src/index.js';
import { runShellRuleTests } from '../rule-tester.js';

const NAME = 'compat/shebang-matches-dialect';
const POSIX = { dialect: 'posix' } as const;
const BASH = { dialect: 'bash' } as const;

/** A report spanning all of line 1; `endColumn` is the line length plus one. */
function atLine1(
  messageId: 'posixShebangBashDialect' | 'bashShebangPosixDialect',
  shebang: string,
  endColumn: number,
): RuleTester.TestCaseError {
  return { messageId, data: { shebang }, line: 1, column: 1, endLine: 1, endColumn };
}

describe('criterion 1: POSIX shebang under dialect bash, bash shebang under dialect posix', () => {
  runShellRuleTests(NAME, compatShebangMatchesDialect, {
    valid: [],
    invalid: [
      {
        name: '#!/bin/sh under the default dialect',
        code: '#!/bin/sh\necho hi\n',
        errors: [atLine1('posixShebangBashDialect', '#!/bin/sh', 10)],
      },
      {
        name: '#!/bin/sh under an explicit bash dialect',
        code: '#!/bin/sh\necho hi\n',
        languageOptions: BASH,
        errors: [atLine1('posixShebangBashDialect', '#!/bin/sh', 10)],
      },
      {
        name: 'dash by absolute path',
        code: '#!/bin/dash\necho hi\n',
        errors: [atLine1('posixShebangBashDialect', '#!/bin/dash', 12)],
      },
      {
        name: 'ash by absolute path',
        code: '#!/bin/ash\necho hi\n',
        errors: [atLine1('posixShebangBashDialect', '#!/bin/ash', 11)],
      },
      {
        name: 'sh through env',
        code: '#!/usr/bin/env sh\necho hi\n',
        errors: [atLine1('posixShebangBashDialect', '#!/usr/bin/env sh', 18)],
      },
      {
        name: 'sh through env -S',
        code: '#!/usr/bin/env -S sh -e\necho hi\n',
        errors: [atLine1('posixShebangBashDialect', '#!/usr/bin/env -S sh -e', 24)],
      },
      {
        name: 'trailing whitespace is excluded from the quoted shebang but not the span',
        code: '#!/bin/sh  \necho hi\n',
        errors: [atLine1('posixShebangBashDialect', '#!/bin/sh', 12)],
      },
      {
        name: '#!/bin/bash under dialect posix',
        code: '#!/bin/bash\necho hi\n',
        languageOptions: POSIX,
        errors: [atLine1('bashShebangPosixDialect', '#!/bin/bash', 12)],
      },
      {
        name: 'bash through env under dialect posix',
        code: '#!/usr/bin/env bash\necho hi\n',
        languageOptions: POSIX,
        errors: [atLine1('bashShebangPosixDialect', '#!/usr/bin/env bash', 20)],
      },
    ],
  });
});

describe('criterion 2: the message says to set languageOptions.dialect, with a snippet, or change the shebang', () => {
  runShellRuleTests(NAME, compatShebangMatchesDialect, {
    valid: [],
    invalid: [
      {
        name: 'POSIX shebang under bash',
        code: '#!/bin/sh\necho hi\n',
        errors: [
          {
            message:
              "The shebang '#!/bin/sh' names a POSIX shell, but this file is linted as bash, so bash-only advice (such as pipefail) can break it. Set the dialect for these files with `languageOptions: { dialect: 'posix' }` in your eslint.config.js, or change the shebang to a bash one such as '#!/usr/bin/env bash'.",
          },
        ],
      },
      {
        name: 'bash shebang under posix',
        code: '#!/bin/bash\necho hi\n',
        languageOptions: POSIX,
        errors: [
          {
            message:
              "The shebang '#!/bin/bash' names bash, but this file is linted as posix, so bash syntax goes unchecked. Set the dialect for these files with `languageOptions: { dialect: 'bash' }` in your eslint.config.js, or change the shebang to a POSIX one such as '#!/bin/sh'.",
          },
        ],
      },
    ],
  });
});

describe('criterion 3: no shebang, or a matching shebang, is clean', () => {
  runShellRuleTests(NAME, compatShebangMatchesDialect, {
    valid: [
      { name: 'no shebang under bash', code: 'echo hi\n' },
      { name: 'no shebang under posix', code: 'echo hi\n', languageOptions: POSIX },
      { name: 'empty file', code: '' },
      { name: 'env bash under bash', code: '#!/usr/bin/env bash\necho hi\n' },
      { name: 'absolute bash under bash', code: '#!/bin/bash\necho hi\n', languageOptions: BASH },
      { name: 'sh under posix', code: '#!/bin/sh\necho hi\n', languageOptions: POSIX },
      {
        name: 'env dash under posix',
        code: '#!/usr/bin/env dash\necho hi\n',
        languageOptions: POSIX,
      },
      { name: 'a shebang on line 2 is not a shebang', code: '\n#!/bin/sh\necho hi\n' },
      {
        name: 'bash5 is not bash (exact basename match)',
        code: '#!/bin/bash5\necho hi\n',
        languageOptions: POSIX,
      },
      { name: 'a relative interpreter is not read', code: '#!sh\necho hi\n' },
      { name: 'env with no command', code: '#!/usr/bin/env\necho hi\n' },
      { name: 'a non-shell interpreter', code: '#!/usr/bin/python3\necho hi\n' },
      { name: 'zsh under bash', code: '#!/bin/zsh\necho hi\n' },
      {
        name: 'sh under mksh is not compared',
        code: '#!/bin/sh\necho hi\n',
        languageOptions: { dialect: 'mksh' },
      },
      {
        name: 'bash under zsh is not compared',
        code: '#!/bin/bash\necho hi\n',
        languageOptions: { dialect: 'zsh' },
      },
      {
        name: 'sh under bats is not compared',
        code: '#!/bin/sh\n@test "x" { true; }\n',
        languageOptions: { dialect: 'bats' },
      },
    ],
    invalid: [],
  });
});

describe('multibyte content does not shift the report span', () => {
  runShellRuleTests(NAME, compatShebangMatchesDialect, {
    valid: [],
    invalid: [
      {
        // '#!/bin/sh -e 🎉' is 15 UTF-16 code units (the emoji is a surrogate pair), so endColumn is 16.
        name: 'emoji after the interpreter',
        code: '#!/bin/sh -e 🎉\necho "日本語"\n',
        errors: [atLine1('posixShebangBashDialect', '#!/bin/sh -e 🎉', 16)],
      },
      {
        name: 'CJK and a combining mark after the interpreter',
        code: '#!/bin/bash 日本語 é\necho hi\n',
        languageOptions: POSIX,
        errors: [atLine1('bashShebangPosixDialect', '#!/bin/bash 日本語 é', 19)],
      },
    ],
  });
});

describe('criterion 4: registration and the require-strict-mode link', () => {
  it('links the require-strict-mode docs to the rule from the pipefail note', () => {
    const doc = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '..',
        '..',
        'docs',
        'rules',
        'require-strict-mode.md',
      ),
      'utf8',
    );
    expect(doc).toContain(
      '[`sh/compat/shebang-matches-dialect`](./compat/shebang-matches-dialect.md)',
    );
  });

  it('registers the rule under its grouped name', () => {
    expect(rules[NAME]).toBe(compatShebangMatchesDialect);
  });

  it('is enabled at error by recommended, and so by agent-authored which extends it', () => {
    expect(sh.configs.recommended.rules?.[`sh/${NAME}`]).toBe('error');
    expect(sh.configs['agent-authored'].rules?.[`sh/${NAME}`]).toBe('error');
  });
});
