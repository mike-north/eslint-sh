/**
 * Coverage for https://github.com/mike-north/eslint-sh/issues/96, criteria 1
 * and 2: the exported reference convention `commentPragma`, which reads
 * `# uses: jq curl` header comments.
 *
 * Every expected range below is counted by hand from the fixture text (UTF-16
 * code units, the coordinates of `sourceCode.text` and of every node range),
 * and the arithmetic is written next to it. Fixes are applied by ESLint's own
 * `verifyAndFix`, through a probe rule that binds the convention the way a
 * consuming rule does (`./declaration-convention-harness.ts`).
 *
 * Criterion → tests:
 *   - 1 (exported, optional hook used for fixes) → `describe('export')`.
 *   - 2 "several pragma lines accumulate" / "whitespace-separated" /
 *     "range covers exactly that name's text" → `describe('declaredCommands')`.
 *   - 2 edit hook (one name; whole line with `\n` / `\r\n`) →
 *     `describe('removeDeclaration')`.
 *   - 2 "multibyte fixtures cover range accuracy" →
 *     `describe('multibyte range accuracy')`.
 */
import type { RuleTextEditor } from '@eslint/core';
import { describe, expect, it } from 'vitest';
import { commentPragma } from '../src/index.js';
import type { DeclarationConvention } from '../src/index.js';
import {
  declarationsIn,
  fixDeclarations,
  HARNESS_FILE,
  lintDeclarations,
  sourceCodeFor,
} from './declaration-convention-harness.js';

const sh = String.raw;

/** The declarations `commentPragma` reads from `code`. */
function declared(code: string): { name: string; range: [number, number] }[] {
  return declarationsIn(code, commentPragma);
}

/** Applies `commentPragma`'s removal fix for each of `names` until stable. */
function removing(code: string, ...names: string[]): string {
  return fixDeclarations(code, commentPragma, names);
}

describe('export (criterion 1 and 2)', () => {
  it('is exported from the package entry point, frozen, with both methods', () => {
    expect(Object.isFrozen(commentPragma)).toBe(true);
    expect(typeof commentPragma.declaredCommands).toBe('function');
    expect(typeof commentPragma.removeDeclaration).toBe('function');
  });
});

describe('declaredCommands (criterion 2)', () => {
  it("marks every declaration kind: 'script' (issue #204)", () => {
    expect(
      commentPragma.declaredCommands(sourceCodeFor('# uses: jq curl\n'), HARNESS_FILE),
    ).toEqual([
      { kind: 'script', name: 'jq', range: [8, 10] },
      { kind: 'script', name: 'curl', range: [11, 15] },
    ]);
  });

  it('reads one pragma line after a shebang; each range covers exactly its name', () => {
    // "#!/bin/sh\n" is 10 units; "# uses: " is 8 → jq at 18..20, " ", curl at 21..25.
    const code = '#!/bin/sh\n# uses: jq curl\necho hi\n';
    expect(declared(code)).toEqual([
      { name: 'jq', range: [18, 20] },
      { name: 'curl', range: [21, 25] },
    ]);
    for (const { name, range } of declared(code)) {
      expect(code.slice(...range)).toBe(name);
    }
  });

  it('accumulates several pragma lines, in source order', () => {
    // Line 1: jq at 8..10, "\n" at 10. Line 2 starts at 11: curl at 19..23, git at 24..27.
    expect(declared('# uses: jq\n# uses: curl git\n')).toEqual([
      { name: 'jq', range: [8, 10] },
      { name: 'curl', range: [19, 23] },
      { name: 'git', range: [24, 27] },
    ]);
  });

  it('splits names on any run of spaces and tabs', () => {
    // "# uses:" 0..7, "\t" 7, jq 8..10, "   " 10..13, curl 13..17, " \t " 17..20, git 20..23.
    expect(declared('# uses:\tjq   curl \t git  \n')).toEqual([
      { name: 'jq', range: [8, 10] },
      { name: 'curl', range: [13, 17] },
      { name: 'git', range: [20, 23] },
    ]);
  });

  it('accepts no space after `#` or `uses:`, and leading indentation', () => {
    // "#uses:" is 6 units → jq at 6..8.
    expect(declared('#uses:jq\n')).toEqual([{ name: 'jq', range: [6, 8] }]);
    // "  #  uses: " is 2 + 1 + 2 + 5 + 1 = 11 units → jq at 11..13.
    expect(declared('  #  uses: jq\n')).toEqual([{ name: 'jq', range: [11, 13] }]);
  });

  it('reads pragmas anywhere in the header: after blank lines and other comments', () => {
    // "#!/bin/bash\n" 12, "\n" 13, "# A script.\n" 25, "   \n" 29; "# uses: " → jq at 37..39.
    expect(declared('#!/bin/bash\n\n# A script.\n   \n# uses: jq\necho\n')).toEqual([
      { name: 'jq', range: [37, 39] },
    ]);
  });

  it('reports a name declared twice twice, each with its own range', () => {
    expect(declared('# uses: jq jq\n')).toEqual([
      { name: 'jq', range: [8, 10] },
      { name: 'jq', range: [11, 13] },
    ]);
  });

  it('excludes the `\\r` of a CRLF terminator from the last name', () => {
    // "#!/bin/sh\r\n" is 11 units → jq at 19..21, curl at 22..26 (the "\r" is at 26).
    expect(declared('#!/bin/sh\r\n# uses: jq curl\r\necho\r\n')).toEqual([
      { name: 'jq', range: [19, 21] },
      { name: 'curl', range: [22, 26] },
    ]);
  });

  describe('a trailing `#` remark ends the name list', () => {
    it('does not declare the words of the remark', () => {
      // jq at 8..10; " # for json" is a remark, not the names "#", "for", "json".
      expect(declared('# uses: jq # for json\n')).toEqual([{ name: 'jq', range: [8, 10] }]);
    });

    it('stops at a `#`-word with no space after the `#`', () => {
      // jq 8..10, curl 11..15, then "#json-tools" starts the remark.
      expect(declared('# uses: jq curl #json-tools\n')).toEqual([
        { name: 'jq', range: [8, 10] },
        { name: 'curl', range: [11, 15] },
      ]);
    });

    it('declares nothing when the remark comes first', () => {
      expect(declared('# uses: # nothing yet\n')).toEqual([]);
    });

    it('keeps a name that merely contains `#` after its first character', () => {
      // "c#sharp" (7 units) at 8..15, " ", jq at 16..18.
      expect(declared('# uses: c#sharp jq\n')).toEqual([
        { name: 'c#sharp', range: [8, 15] },
        { name: 'jq', range: [16, 18] },
      ]);
    });

    it('reports only the declared names through ESLint', () => {
      const messages = lintDeclarations('# uses: jq # for json\necho\n', {
        convention: commentPragma,
      });
      expect(messages.map((m) => m.message)).toEqual(['declared jq']);
    });
  });

  it('treats a blank CRLF line as part of the header', () => {
    // "#!/bin/sh\r\n" 11, "\r\n" 13; "# uses: " → jq at 21..23.
    expect(declared('#!/bin/sh\r\n\r\n# uses: jq\r\necho\r\n')).toEqual([
      { name: 'jq', range: [21, 23] },
    ]);
  });

  describe('what is not a declaration', () => {
    it.each([
      ['an empty file', ''],
      ['a script with no pragma', '#!/bin/sh\necho hi\n'],
      ['an empty pragma', '# uses:\n# uses:   \n'],
      ['a capitalized keyword', '# Uses: jq\n'],
      ['a keyword without its colon', '# uses jq\n'],
      ['a longer keyword ending in "uses:"', '# reuses: jq\n'],
      ['the shebang line itself', '#!uses: jq\n'],
      ['a pragma after the first command', '#!/bin/sh\necho hi\n# uses: jq\n'],
      ['a pragma trailing a command', 'echo hi # uses: jq\n'],
      ['a pragma-shaped line in a heredoc body', 'cat <<EOF\n# uses: jq\nEOF\n'],
    ])('ignores %s', (_label, code) => {
      expect(declared(code)).toEqual([]);
    });
  });
});

describe('removeDeclaration (criterion 2)', () => {
  it('removes the first name and the whitespace after it', () => {
    expect(removing('# uses: jq curl git\necho\n', 'jq')).toBe('# uses: curl git\necho\n');
  });

  it('removes a middle name and the whitespace after it', () => {
    expect(removing('# uses: jq curl git\necho\n', 'curl')).toBe('# uses: jq git\necho\n');
  });

  it('removes the last name and the whitespace before it', () => {
    expect(removing('# uses: jq curl git\necho\n', 'git')).toBe('# uses: jq curl\necho\n');
  });

  it('removes a name separated by tabs without leaving a double separator', () => {
    expect(removing('# uses: jq\t\tcurl\n', 'jq')).toBe('# uses: curl\n');
    expect(removing('# uses: jq\t\tcurl\n', 'curl')).toBe('# uses: jq\n');
  });

  it('removes the whole line, with its `\\n`, when the name was its last', () => {
    expect(removing('#!/bin/sh\n# uses: jq\n# uses: curl\necho\n', 'jq')).toBe(
      '#!/bin/sh\n# uses: curl\necho\n',
    );
  });

  it('removes the whole line, with its `\\r\\n`, in a CRLF file', () => {
    expect(removing('#!/bin/sh\r\n# uses: jq\r\necho\r\n', 'jq')).toBe('#!/bin/sh\r\necho\r\n');
  });

  it('keeps the `\\r\\n` when removing one name from a CRLF pragma', () => {
    expect(removing('# uses: jq curl\r\necho\r\n', 'curl')).toBe('# uses: jq\r\necho\r\n');
  });

  it('removes a name before a trailing remark and keeps the remark', () => {
    expect(removing('# uses: jq curl # for json\necho\n', 'curl')).toBe(
      '# uses: jq # for json\necho\n',
    );
    expect(removing('# uses: jq curl # for json\necho\n', 'jq')).toBe(
      '# uses: curl # for json\necho\n',
    );
  });

  it('removes the whole line, remark included, when its only name is removed', () => {
    expect(removing('#!/bin/sh\n# uses: jq # for json\necho\n', 'jq')).toBe('#!/bin/sh\necho\n');
  });

  it('never removes the words of a trailing remark', () => {
    expect(removing('# uses: jq # for json\necho\n', 'for', 'json')).toBe(
      '# uses: jq # for json\necho\n',
    );
  });

  it('removes an indented pragma line including its indentation', () => {
    expect(removing('  # uses: jq\necho\n', 'jq')).toBe('echo\n');
  });

  it('removes the whole line once every one of its names is removed', () => {
    // The two removals overlap, so ESLint applies them over two passes; the
    // second pass sees a one-name line and removes it whole.
    expect(removing('#!/bin/sh\n# uses: jq curl\necho\n', 'jq', 'curl')).toBe('#!/bin/sh\necho\n');
  });

  it('removes a final pragma line with no terminator together with the newline before it', () => {
    expect(removing('#!/bin/sh\n# uses: jq', 'jq')).toBe('#!/bin/sh');
    expect(removing('#!/bin/sh\r\n# uses: jq', 'jq')).toBe('#!/bin/sh');
  });

  it('empties a file that is a single pragma with no terminator', () => {
    expect(removing('# uses: jq', 'jq')).toBe('');
  });

  it('leaves names it was not asked to remove', () => {
    expect(removing('# uses: jq\n# uses: curl\n', 'git')).toBe('# uses: jq\n# uses: curl\n');
  });

  describe('a declaration that is not one of this file’s pragma names', () => {
    /** A fixer that fails the test if the hook tries to edit anything. */
    const refusingFixer = new Proxy({} as RuleTextEditor, {
      get() {
        throw new Error('removeDeclaration must not edit a declaration it does not own');
      },
    });

    it('returns null for a range that is not a pragma name', () => {
      const sourceCode = sourceCodeFor('# uses: jq\necho\n');
      expect(
        commentPragma.removeDeclaration(
          sourceCode,
          { kind: 'script', name: 'jq', range: [0, 2] },
          refusingFixer,
        ),
      ).toBeNull();
    });

    it('returns null when the name does not match the text at that range', () => {
      const sourceCode = sourceCodeFor('# uses: jq\necho\n');
      expect(
        commentPragma.removeDeclaration(
          sourceCode,
          { kind: 'script', name: 'yq', range: [8, 10] },
          refusingFixer,
        ),
      ).toBeNull();
    });
  });
});

describe('multibyte range accuracy (criterion 2)', () => {
  // Line 1 "# 説明 🎉\n": "#", " ", "説", "明", " ", "🎉" (a surrogate pair, 2 units)
  // = 7 units, plus "\n" → line 2 starts at 8. "# uses: " is 8 → 日本 at 16..18,
  // " ", "tool🔧" (4 + 2 units) at 19..25, " ", "é" (e + combining acute) at 26..28.
  const combiningE = 'é';
  const code = `# 説明 🎉\n# uses: 日本 tool🔧 ${combiningE}\necho\n`;

  it('ranges each CJK, emoji, and combining-mark name in UTF-16 units', () => {
    expect(declared(code)).toEqual([
      { name: '日本', range: [16, 18] },
      { name: 'tool🔧', range: [19, 25] },
      { name: combiningE, range: [26, 28] },
    ]);
  });

  it('reports each name at the right line and column through ESLint', () => {
    // Columns are 1-based UTF-16 offsets from line 2's start (8): 16 → 9, 19 → 12, 26 → 19.
    const messages = lintDeclarations(code, { convention: commentPragma });
    expect(
      messages.map(({ message, line, column, endLine, endColumn }) => ({
        message,
        line,
        column,
        endLine,
        endColumn,
      })),
    ).toEqual([
      { message: 'declared 日本', line: 2, column: 9, endLine: 2, endColumn: 11 },
      { message: 'declared tool🔧', line: 2, column: 12, endLine: 2, endColumn: 18 },
      { message: `declared ${combiningE}`, line: 2, column: 19, endLine: 2, endColumn: 21 },
    ]);
  });

  it('removes a multibyte name without disturbing its neighbours', () => {
    expect(removing(code, 'tool🔧')).toBe(`# 説明 🎉\n# uses: 日本 ${combiningE}\necho\n`);
    expect(removing(code, '日本')).toBe(`# 説明 🎉\n# uses: tool🔧 ${combiningE}\necho\n`);
    expect(removing(code, combiningE)).toBe('# 説明 🎉\n# uses: 日本 tool🔧\necho\n');
  });

  it('removes the whole pragma line once all its multibyte names are removed', () => {
    expect(removing(code, '日本', 'tool🔧', combiningE)).toBe('# 説明 🎉\necho\n');
  });
});

describe('a convention without the edit hook (criterion 1)', () => {
  it('still reports its declarations, with no fix attached', () => {
    const declarationsOnly: DeclarationConvention = {
      declaredCommands: (sourceCode, file) => commentPragma.declaredCommands(sourceCode, file),
    };
    const messages = lintDeclarations(
      sh`# uses: jq
echo
`,
      { convention: declarationsOnly, remove: ['jq'] },
    );
    expect(messages.map((m) => [m.message, m.fix])).toEqual([['declared jq', undefined]]);
  });
});
