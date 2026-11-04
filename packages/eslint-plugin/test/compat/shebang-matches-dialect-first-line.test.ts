/**
 * What `sh/compat/shebang-matches-dialect` accepts as a shebang on line 1:
 * the line must start with `#!`. A comment that merely names a shell path is
 * not a shebang, and a U+FEFF character at the end of the line is ordinary
 * trailing text (only a leading one is a byte order mark), so it neither hides
 * the shebang nor appears in the quoted shebang.
 *
 * Every expected value is written by hand: the report spans all of line 1,
 * so `endColumn` is the line's length in UTF-16 units plus one.
 *
 * @see ../../docs/rules/compat/shebang-matches-dialect.md
 * @see https://github.com/mike-north/eslint-sh/issues/153
 */
import { describe } from 'vitest';
import { compatShebangMatchesDialect } from '../../src/rules/compat/shebang-matches-dialect.js';
import { runShellRuleTests } from '../rule-tester.js';

describe('sh/compat/shebang-matches-dialect: recognizing the shebang line', () => {
  runShellRuleTests('compat/shebang-matches-dialect', compatShebangMatchesDialect, {
    valid: [
      {
        name: 'a comment naming /bin/sh is not a shebang',
        code: '# /bin/sh\necho hi\n',
        languageOptions: { dialect: 'bash' },
      },
    ],
    invalid: [
      {
        name: 'a U+FEFF at the end of line 1 does not hide the shebang',
        // `#!/bin/sh -e ` is 13 units, plus the U+FEFF: 14, so endColumn 15.
        code: '#!/bin/sh -e ﻿\necho hi\n',
        languageOptions: { dialect: 'bash' },
        errors: [
          {
            messageId: 'posixShebangBashDialect',
            data: { shebang: '#!/bin/sh -e' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 15,
          },
        ],
      },
    ],
  });
});
