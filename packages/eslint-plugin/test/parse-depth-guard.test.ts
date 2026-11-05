/**
 * Regression tests for https://github.com/mike-north/eslint-sh/issues/220:
 * input that nests too deeply for the WASM parser must end in the guard's own
 * fatal message, never a bare `Maximum call stack size exceeded`, and normal
 * scripts must lint exactly as before.
 *
 * Every row of the issue's table goes through a real `Linter.verify` with
 * every `sh/*` rule on. Each expected line and column is derived by hand from
 * the fixture and the guard's counting rule (see each comment): ESLint lines
 * and columns are one-based, and a column counts UTF-16 code units.
 *
 * @see ../src/language/parse-depth-guard.ts
 */
import type { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import {
  MAX_COMMENT_LINE_RUN,
  MAX_PARSE_NESTING_DEPTH,
  findParseDepthViolation,
} from '../src/language/parse-depth-guard.js';
import { verifyShell } from './helpers.js';

const ALL_RULES = Object.fromEntries(
  Object.keys(shPlugin.rules).map((name) => [`sh/${name}`, 'error']),
);

const NESTING_MESSAGE =
  "Parsing error: This file nests too deeply for the shell parser: its estimated nesting depth passes 150 here. eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Reduce the nesting, for example by moving inner parts into functions or variables.";

const COMMENT_RUN_MESSAGE =
  "Parsing error: This file has more than 10000 consecutive comment lines, counting from the first comment line of the run to here. Blank lines between them do not end the run. The shell parser recurses once per comment line in such a run, so eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Break the run with a statement, such as `:` on its own line, or split the file.";

/** Lints `code` as `x.sh` with every rule on. */
function lintAll(code: string): Linter.LintMessage[] {
  return verifyShell(code, { filename: 'x.sh', rules: ALL_RULES });
}

/** The single fatal message's text and position, or the messages themselves when there is not exactly one fatal. */
function fatalOf(messages: Linter.LintMessage[]) {
  const fatal = messages.filter((message) => message.fatal === true);
  if (fatal.length !== 1 || messages.length !== 1) return messages;
  const [{ message, line, column }] = fatal as [Linter.LintMessage];
  return { message, line, column };
}

const n = 2000;

/**
 * The issue's table, with where each input first passes the limit. The guard
 * counts each `$(`, `${`, `(`, `[` (in arithmetic), `**`, assignment `=` and
 * `?` as one level, and `$((` as two.
 */
const ROWS: readonly (readonly [string, string, { line: number; column: number }])[] = [
  [
    // `echo ${#x}` is 10 units and its `${…}` closes again. The k-th `$(`
    // (from 0) starts at index 10 + 2k at depth k + 1, which passes 150 at
    // k = 150: index 310, column 311.
    '`${#x}` followed by `$(` nested 400 deep',
    `echo \${#x}${'$('.repeat(400)}x${')'.repeat(400)}\n`,
    { line: 1, column: 311 },
  ],
  [
    // `$((` at index 5 is depth 2. The k-th `[` is at index 10 + 2k at depth
    // 3 + k, which passes 150 at k = 148: index 306, column 307.
    'array subscripts `a[a[…]]` 400 deep',
    `echo $(( ${'a['.repeat(400)}1${']'.repeat(400)} ))\n`,
    { line: 1, column: 307 },
  ],
  [
    // The k-th `**` is at index 10 + 3k at depth 3 + k: k = 148, index 454.
    'right-associative `2**2**…`',
    `echo $(( ${Array<string>(n).fill('2').join('**')} ))\n`,
    { line: 1, column: 455 },
  ],
  [
    // The k-th `=` is at index 10 + 2k at depth 3 + k: k = 148, index 306.
    'chained assignment `a=a=…`',
    `echo $(( ${'a='.repeat(n)}1 ))\n`,
    { line: 1, column: 307 },
  ],
  [
    // The k-th `?` is at index 10 + 4k at depth 3 + k: k = 148, index 602.
    'chained ternary `a?1:a?1:…`',
    `echo $(( ${'a?1:'.repeat(n)}1 ))\n`,
    { line: 1, column: 603 },
  ],
];

describe("issue #220: each form in the issue's table gets the guard's message, not a stack overflow", () => {
  it.each(ROWS)('%s', (_name, code, position) => {
    expect(fatalOf(lintAll(code))).toEqual({ message: NESTING_MESSAGE, ...position });
  });

  it('16,000 consecutive comment lines get the comment-run message at the line that passes the limit', () => {
    // The shebang is comment line 1, so line 10,001 is the first past the limit.
    const code = `#!/bin/bash\n${'# hello world xx\n'.repeat(16_000)}`;
    expect(fatalOf(lintAll(code))).toEqual({
      message: COMMENT_RUN_MESSAGE,
      line: 10_001,
      column: 1,
    });
  }, 30_000);

  it('50,000 consecutive comment lines get the same documented message (criterion 3)', () => {
    const code = `#!/bin/bash\n${'# hello world xx\n'.repeat(50_000)}`;
    expect(fatalOf(lintAll(code))).toEqual({
      message: COMMENT_RUN_MESSAGE,
      line: 10_001,
      column: 1,
    });
  }, 30_000);

  it('the nesting check still applies to plain `$(` nesting, which sh-ast already guarded', () => {
    // Index 5 + 2k at depth k + 1: k = 150, index 305.
    const code = `echo ${'$('.repeat(400)}x${')'.repeat(400)}\n`;
    expect(fatalOf(lintAll(code))).toEqual({ message: NESTING_MESSAGE, line: 1, column: 306 });
  });
});

describe('issue #220: further forms sh-ast 0.7.0 does not count', () => {
  // Each of these reached a stack overflow through ESLint before this guard.
  const forms: readonly (readonly [string, string])[] = [
    ['`${a:-${…}}` inside double quotes', `echo "${'${a:-'.repeat(n)}x${'}'.repeat(n)}"\n`],
    ['`${a:-${…}}` in a heredoc body', `cat <<EOF\n${'${a:-'.repeat(n)}x${'}'.repeat(n)}\nEOF\n`],
    ['a ternary chain in a `${x:offset}` slice', `echo \${x:${'a?1:'.repeat(n)}1}\n`],
    ['a ternary chain in `$[ … ]`', `echo $[ ${'a?1:'.repeat(n)}1 ]\n`],
    ['a ternary chain split across lines', `echo $((\n${'a?1:\n'.repeat(n)}1 ))\n`],
    ['a `let` assignment chain', `let ${'a='.repeat(3000)}1\n`],
  ];
  it.each(forms)('%s', (_name, code) => {
    const result = fatalOf(lintAll(code));
    expect(result).toMatchObject({ message: NESTING_MESSAGE });
  });
});

/**
 * A script nested about as deeply as hand-written scripts get: functions,
 * loops, `case`, `if`, command and arithmetic substitutions, `${#…}`,
 * subscripts, a heredoc whose body holds stray closers, and a long comment
 * header. One `eval` on line 32 gives `sh/no-eval` a known finding.
 */
const REALISTIC = `#!/usr/bin/env bash
${'# Licensed under the MIT license. See the LICENSE file for details.\n'.repeat(2000)}set -euo pipefail

usage() {
  cat <<EOF
Usage: deploy [-n] TARGET (see the docs
fi done esac ) } ]
EOF
}

declare -a hosts=(alpha beta gamma)

deploy() {
  local target="$1" count=\${#hosts[@]} i
  for ((i = 0; i < count; i++)); do
    case "\${hosts[i]}" in
      (alpha|beta)
        if [[ "\${hosts[i]}" =~ ^[a-z]+$ ]]; then
          while read -r line; do
            if [ -n "$line" ]; then
              echo "$(printf '%s' "$(basename "$(dirname "\${line:-/tmp/x}")")")"
              echo "$(( (i ** 2) + (count > 1 ? i : 0) ))" "\${line:1:2}" "\${#line}"
            fi
          done < <(printf '%s\\n' "$target")
        fi
        ;;
      *)
        { echo "skip \${hosts[i]}"; } >&2
        ;;
    esac
  done
  eval "echo done"
}

deploy "\${1:-prod}"
`;

describe('issue #220: realistic scripts still lint normally', () => {
  it('a realistically nested script parses with every rule on, and sh/no-eval reports its one finding', () => {
    expect(lintAll(REALISTIC).filter((message) => message.fatal === true)).toEqual([]);
    const evalFindings = verifyShell(REALISTIC, {
      filename: 'x.sh',
      rules: { 'sh/no-eval': 'error' },
    });
    // The shebang and 2,000 comment lines are lines 1 to 2,001 and `set` is
    // line 2,002. `eval` is the 30th line after `set`, indented two spaces.
    expect(evalFindings.map(({ ruleId, line, column }) => ({ ruleId, line, column }))).toEqual([
      { ruleId: 'sh/no-eval', line: 2032, column: 3 },
    ]);
  });

  it('a normal file lints the same after every rejected input, in the same process (criterion 4)', () => {
    const before = verifyShell(REALISTIC, { filename: 'x.sh', rules: { 'sh/no-eval': 'error' } });
    for (const [, code] of ROWS) lintAll(code);
    lintAll(`#!/bin/bash\n${'# c\n'.repeat(50_000)}`);
    const after = verifyShell(REALISTIC, { filename: 'x.sh', rules: { 'sh/no-eval': 'error' } });
    expect(after).toEqual(before);
    expect(after).toHaveLength(1);
  }, 30_000);

  it('exactly the comment-line limit lints without a fatal message', () => {
    // The shebang plus 9,999 comments is 10,000 comment lines, then a statement.
    const code = `#!/bin/bash\n${'# c\n'.repeat(MAX_COMMENT_LINE_RUN - 1)}echo ok\n`;
    expect(lintAll(code).filter((message) => message.fatal === true)).toEqual([]);
  }, 30_000);

  it('50,000 comment lines lint when a statement breaks the run every 5,000 lines', () => {
    const chunk = '# c\n'.repeat(5_000);
    const code = `#!/bin/bash\n${`${chunk}:\n`.repeat(10)}`;
    expect(lintAll(code).filter((message) => message.fatal === true)).toEqual([]);
  }, 60_000);

  it('nesting at exactly the limit parses', () => {
    // `$(` k = 0…149 reaches depth 150, which does not pass the limit.
    const code = `echo ${'$('.repeat(MAX_PARSE_NESTING_DEPTH)}x${')'.repeat(MAX_PARSE_NESTING_DEPTH)}\n`;
    expect(lintAll(code).filter((message) => message.fatal === true)).toEqual([]);
  });

  it('`${#x}` and `${x#…}` are not comments, and do not hide what follows', () => {
    expect(findParseDepthViolation('echo ${#x} ${x#*/} ${x##*.}\n')).toBeUndefined();
    const hidden = `echo \${#x}${'$('.repeat(151)}x${')'.repeat(151)}\n`;
    expect(findParseDepthViolation(hidden)).toEqual({ kind: 'nesting', limit: 150, index: 310 });
  });
});

describe('findParseDepthViolation: counting rules', () => {
  it('a real comment after whitespace or `;` skips the rest of the line', () => {
    expect(findParseDepthViolation(`echo x # ${'$('.repeat(200)}\n`)).toBeUndefined();
    expect(findParseDepthViolation(`echo x;# ${'$('.repeat(200)}\n`)).toBeUndefined();
  });

  it('a statement between comment lines ends the run; a blank line does not', () => {
    const half = '# c\n'.repeat(6_000);
    expect(findParseDepthViolation(`${half}:\n${half}`)).toBeUndefined();
    expect(findParseDepthViolation(`${half}\n${half}`)).toEqual({
      kind: 'comment-run',
      limit: 10_000,
      // The 10,001st comment starts after 6,000 four-unit lines, one blank
      // line, and 4,000 more four-unit lines.
      index: 6_000 * 4 + 1 + 4_000 * 4,
    });
  });

  it('`#` lines inside a heredoc body or a double-quoted string are not comments', () => {
    expect(findParseDepthViolation(`cat <<EOF\n${'# c\n'.repeat(12_000)}EOF\n`)).toBeUndefined();
    expect(findParseDepthViolation(`echo "\n${'# c\n'.repeat(12_000)}"\n`)).toBeUndefined();
  });

  it('stray closers in a heredoc body do not close regions opened outside it', () => {
    const body = ') } ] fi done esac ))\n'.repeat(200);
    const code = `${'$('.repeat(100)}cat <<EOF\n${body}EOF\n${'$('.repeat(51)}x${')'.repeat(151)}\n`;
    expect(findParseDepthViolation(code)?.kind).toBe('nesting');
  });

  it('`case` pattern parentheses, with or without the leading `(`, close nothing', () => {
    const arms = 'case x in (a) $(case y in b) '.repeat(80);
    expect(findParseDepthViolation(`${arms}:\n`)?.kind).toBe('nesting');
  });

  it('runs of `=`, `?` and `*` are not counted as arithmetic chains', () => {
    // A `${…}` default is not arithmetic at all, so these never count; the
    // run rule is what keeps `$(( ==== ))`-style text from counting.
    for (const ch of ['=', '?', '*']) {
      expect(findParseDepthViolation(`echo "\${SEP:-${ch.repeat(500)}}"\n`)).toBeUndefined();
    }
    expect(findParseDepthViolation(`echo $(( ${'a == '.repeat(300)}1 ))\n`)).toBeUndefined();
  });

  it('a long ordinary line of assignments outside arithmetic is not counted', () => {
    expect(findParseDepthViolation(`docker run ${'-e A=1 '.repeat(400)}img\n`)).toBeUndefined();
  });
});

describe('findParseDepthViolation: only real arithmetic counts (PR review)', () => {
  const chain = `${'a='.repeat(200)}1`;
  const ternaries = `${'a?1:'.repeat(200)}1`;

  it('negative: a `${x:-…}`, `${x:=…}` or `${x//…/…}` word is not arithmetic, however many `=` or `?` it holds', () => {
    // Each passes `bash -n` and holds a single parameter expansion.
    expect(findParseDepthViolation(`echo "\${x:-${'a='.repeat(151)}}"\n`)).toBeUndefined();
    expect(findParseDepthViolation(`echo "\${x:=${chain}}"\n`)).toBeUndefined();
    expect(findParseDepthViolation(`echo \${x//${'?='.repeat(200)}/-}\n`)).toBeUndefined();
  });

  it('a `${name:offset}` slice is arithmetic, with or without a subscript or a space', () => {
    for (const code of [
      `echo \${x:${ternaries}}\n`,
      `echo \${x[0]:${ternaries}}\n`,
      `echo \${x: ${ternaries}}\n`,
    ]) {
      expect(findParseDepthViolation(code)?.kind).toBe('nesting');
    }
  });

  it('negative: a quoted heredoc body is literal, however deep its `${`/`$(` text looks', () => {
    const body = `${'${a:-'.repeat(151)}x${'}'.repeat(151)}\n${'$('.repeat(200)}\n`;
    expect(findParseDepthViolation(`cat <<'EOF'\n${body}EOF\n`)).toBeUndefined();
    expect(findParseDepthViolation(`cat <<"EOF"\n${body}EOF\n`)).toBeUndefined();
    expect(findParseDepthViolation(`cat <<\\EOF\n${body}EOF\n`)).toBeUndefined();
  });

  it('an unquoted heredoc body still counts, and code after a quoted one still counts', () => {
    const deep = `${'${a:-'.repeat(151)}x${'}'.repeat(151)}`;
    expect(findParseDepthViolation(`cat <<EOF\n${deep}\nEOF\n`)?.kind).toBe('nesting');
    const after = `echo ${'$('.repeat(151)}${')'.repeat(151)}\n`;
    expect(findParseDepthViolation(`cat <<'EOF'\n\${a:-\nEOF\n${after}`)?.kind).toBe('nesting');
  });

  it('negative: `let` as an argument does not make the rest of the command arithmetic', () => {
    const options = '-e A=1 '.repeat(151);
    expect(findParseDepthViolation(`docker run --name let ${options}img\n`)).toBeUndefined();
    expect(findParseDepthViolation(`echo let ${chain}\n`)).toBeUndefined();
  });

  it('`let` in command position still counts: at a line start, after a keyword, separator, assignment prefix or builtin', () => {
    for (const code of [
      `let ${chain}\n`,
      `if true; then let ${chain}; fi\n`,
      `true && let ${chain}\n`,
      `X=1 let ${chain}\n`,
      `builtin let ${chain}\n`,
      `x=$(let ${chain})\n`,
      `f() { let ${chain}; }\n`,
    ]) {
      expect(findParseDepthViolation(code)?.kind).toBe('nesting');
    }
  });
});
