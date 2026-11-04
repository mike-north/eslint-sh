/**
 * `sh/require-shebang`: how the rule reads the text of line 1 and the file's
 * line breaks. A U+FEFF character counts as a byte order mark only at the very
 * start of the file; the shebang quoted in an `unrecognizedInterpreter` report
 * leaves out trailing whitespace; and the inserted shebang ends with the
 * file's own line break, which is the break that ends line 1.
 *
 * Locations are counted by hand from each fixture (1-based columns,
 * `endColumn` exclusive); a report spans line 1 in full.
 *
 * @see docs/rules/require-shebang.md
 * @see https://man7.org/linux/man-pages/man2/execve.2.html — "Interpreter scripts"
 * @see https://www.unicode.org/faq/utf_bom.html#bom1
 */
import { describe } from 'vitest';
import { requireShebang } from '../src/rules/require-shebang.js';
import { runShellRuleTests } from './rule-tester.js';

describe('sh/require-shebang: line 1 text', () => {
  runShellRuleTests('require-shebang', requireShebang, {
    valid: [
      {
        name: 'a U+FEFF at the end of the file is not a byte order mark',
        code: '#!/bin/bash\n# ﻿',
      },
      {
        name: 'a U+FEFF at the end of line 1 is an interpreter argument, not a byte order mark',
        code: '#!/bin/bash ﻿\necho hi\n',
      },
    ],
    invalid: [
      {
        name: 'the quoted shebang leaves out trailing whitespace',
        code: '#!/usr/bin/python3 \necho hi\n',
        errors: [
          {
            messageId: 'unrecognizedInterpreter',
            data: { shebang: '#!/usr/bin/python3' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 20,
          },
        ],
      },
      {
        name: 'the inserted line break is the one ending line 1, not a later CRLF',
        code: 'echo a\necho b\r\n',
        errors: [
          {
            messageId: 'missingShebang',
            data: { shebang: '#!/usr/bin/env bash' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 7,
          },
        ],
        output: '#!/usr/bin/env bash\necho a\necho b\r\n',
      },
    ],
  });
});
