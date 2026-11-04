/**
 * `sh/max-script-complexity` (issue #159): three independent limits, each
 * reported once under its own message id, each disabled by `null`; `0` is a real limit (issue #252).
 *
 * Each case is named after the acceptance criterion it proves. Expected
 * positions are counted by hand from the fixture text (1-based columns,
 * `endColumn` exclusive). The nesting and statement reports anchor on the
 * first node past the limit; the function-count report anchors on line 1.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Compound-Commands
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { describe, expect, it } from 'vitest';
import { maxScriptComplexity } from '../../src/rules/max-script-complexity.js';
import { verifyShell } from '../helpers.js';
import { runShellRuleTests } from '../rule-tester.js';

/** `n` copies of `echo hi`, one per line. */
function statements(n: number): string {
  return 'echo hi\n'.repeat(n);
}

/** `n` empty function declarations, one per line. */
function functions(n: number): string {
  return Array.from({ length: n }, (_, i) => `f${String(i)}() { :; }\n`).join('');
}

describe('sh/max-script-complexity', () => {
  runShellRuleTests('max-script-complexity', maxScriptComplexity, {
    valid: [
      {
        name: 'nesting: five sibling ifs at depth 1 are clean under defaults',
        code: 'if a; then :; fi\n'.repeat(5),
      },
      {
        name: 'nesting: five different sibling constructs at depth 1 are clean under defaults',
        code: 'if a; then :; fi\nfor x in 1; do :; done\nwhile a; do :; done\nuntil a; do :; done\ncase x in *) : ;; esac\n',
      },
      {
        name: 'nesting: repeated depth-2 loops with an inner if never accumulate',
        code: 'for f in *.txt; do if [ -s "$f" ]; then echo ok; fi; done\n'.repeat(3),
      },
      {
        name: 'nesting: sibling ifs under maxNesting 1',
        code: 'if a; then :; fi\nif b; then :; fi\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'nesting: sibling fors under maxNesting 1',
        code: 'for x in 1; do :; done\nfor y in 1; do :; done\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'nesting: sibling whiles under maxNesting 1',
        code: 'while a; do :; done\nwhile b; do :; done\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'nesting: sibling untils under maxNesting 1',
        code: 'until a; do :; done\nuntil b; do :; done\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'nesting: sibling cases under maxNesting 1',
        code: 'case x in *) : ;; esac\ncase y in *) : ;; esac\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'nesting: sibling subshells under maxNesting 1',
        code: '( : )\n( : )\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'nesting: sibling brace groups under maxNesting 1',
        code: '{ :; }\n{ :; }\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'criterion 1: default maxFunctions allows exactly 20 functions',
        code: functions(20),
      },
      {
        name: 'criterion 1: default maxStatements allows exactly 300 statements',
        code: statements(300),
      },
      {
        name: 'criterion 1: default maxNesting allows exactly 4 levels',
        code: 'if a; then\n  for x in 1; do\n    while b; do\n      until c; do\n        echo hi\n      done\n    done\n  done\nfi\n',
      },
      {
        name: 'criterion 1: subshells and brace groups count as levels (4 is allowed)',
        code: '( { ( { echo hi; } ) } )\n',
      },
      {
        name: 'criterion 1: an elif/else arm adds no depth',
        code: 'if a; then\n  :\nelif b; then\n  :\nelse\n  :\nfi\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'criterion 1: a brace group inside a function is the first level',
        code: 'f() {\n  { echo hi; }\n}\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'criterion 1: a function body and its braces add no depth',
        code: 'f() {\n  echo hi\n}\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'criterion 1: command substitution adds no depth',
        code: 'x=$(echo $(echo hi))\n',
        options: [{ maxNesting: 1 }],
      },
      {
        name: 'criterion 1: a pipeline and an and-or list are one statement each',
        code: 'a | b | c\nd && e || f\n',
        options: [{ maxStatements: 2 }],
      },
      {
        name: 'criterion 3: maxFunctions null disables the function check',
        code: functions(50),
        options: [{ maxFunctions: null }],
      },
      {
        name: 'criterion 3: maxNesting null disables the nesting check',
        code: '( ( ( ( ( ( echo hi ) ) ) ) ) )\n',
        options: [{ maxNesting: null }],
      },
      {
        name: 'criterion 3: maxStatements null disables the statement check',
        code: statements(400),
        options: [{ maxStatements: null }],
      },
      {
        name: 'zero limit: maxFunctions 0 allows a script with no functions',
        code: 'echo hi\n',
        options: [{ maxFunctions: 0 }],
      },
      {
        name: 'zero limit: maxNesting 0 allows a script with no nested constructs',
        code: 'echo hi\n',
        options: [{ maxNesting: 0 }],
      },
      {
        name: 'zero limit: maxStatements 0 allows an empty script',
        code: '',
        options: [{ maxStatements: 0 }],
      },
      {
        name: 'criterion 3: a custom limit is respected',
        code: functions(3),
        options: [{ maxFunctions: 3 }],
      },
    ],
    invalid: [
      {
        name: 'zero limit: maxFunctions 0 reports two functions at the file level',
        code: 'f() { :; }\ng() { :; }\n',
        options: [{ maxFunctions: 0 }],
        errors: [
          {
            messageId: 'tooManyFunctions',
            data: { count: '2', max: '0' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 11,
          },
        ],
      },
      {
        name: 'zero limit: maxNesting 0 reports the first construct',
        code: 'if a; then :; fi\n',
        options: [{ maxNesting: 0 }],
        errors: [
          { messageId: 'tooMuchNesting', data: { depth: '1', max: '0' }, line: 1, column: 1 },
        ],
      },
      {
        name: 'zero limit: maxStatements 0 reports the first statement',
        code: 'echo hi\necho hi\n',
        options: [{ maxStatements: 0 }],
        errors: [{ messageId: 'tooManyStatements', data: { max: '0' }, line: 1, column: 1 }],
      },
      {
        name: 'nesting: true deep nesting still reports after sibling constructs',
        code: 'if a; then :; fi\nfor x in 1; do :; done\nwhile a; do :; done\nif a; then\n  for x in 1; do\n    ( { : ; } )\n  done\nfi\n',
        options: [{ maxNesting: 2 }],
        errors: [
          { messageId: 'tooMuchNesting', data: { depth: '3', max: '2' }, line: 6, column: 5 },
        ],
      },
      {
        name: 'statements: condition and header statements count (the `a` in `if a`)',
        code: 'if a; then :; fi\n',
        options: [{ maxStatements: 2 }],
        errors: [{ messageId: 'tooManyStatements', data: { max: '2' }, line: 1, column: 12 }],
      },
      {
        name: '#195 criterion 5: statements inside $(…) are counted',
        code: 'x=$(echo a; echo b)\n',
        options: [{ maxStatements: 2 }],
        errors: [{ messageId: 'tooManyStatements', data: { max: '2' }, line: 1, column: 13 }],
      },
      {
        name: 'criterion 2: 21 functions report once at the file level (line 1)',
        code: functions(21),
        errors: [
          {
            messageId: 'tooManyFunctions',
            data: { count: '21', max: '20' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 12,
          },
        ],
      },
      {
        name: 'criterion 2: function count reports once however far past the limit',
        code: functions(5),
        options: [{ maxFunctions: 1 }],
        errors: [{ messageId: 'tooManyFunctions', data: { count: '5', max: '1' }, line: 1 }],
      },
      {
        name: 'criterion 2: nested functions count toward the function limit',
        code: 'a() {\n  b() { :; }\n}\n',
        options: [{ maxFunctions: 1 }],
        errors: [{ messageId: 'tooManyFunctions', data: { count: '2', max: '1' }, line: 1 }],
      },
      {
        name: 'criterion 2: the 301st statement reports, once, at that statement',
        code: statements(305),
        errors: [
          {
            messageId: 'tooManyStatements',
            data: { max: '300' },
            line: 301,
            column: 1,
            endLine: 301,
            endColumn: 8,
          },
        ],
      },
      {
        name: 'criterion 1: statements inside function bodies count toward maxStatements',
        code: 'f() {\n  echo a\n  echo b\n}\n',
        options: [{ maxStatements: 2 }],
        errors: [{ messageId: 'tooManyStatements', data: { max: '2' }, line: 3, column: 3 }],
      },
      {
        name: 'criterion 1: statements inside nested compound commands count',
        code: 'if a; then\n  echo b\nfi\n',
        options: [{ maxStatements: 2 }],
        errors: [{ messageId: 'tooManyStatements', data: { max: '2' }, line: 2, column: 3 }],
      },
      {
        name: 'criterion 1: a fifth level of nesting reports at the construct that crosses it',
        code: 'if a; then\n  for x in 1; do\n    while b; do\n      until c; do\n        case $x in\n          1) : ;;\n        esac\n      done\n    done\n  done\nfi\n',
        errors: [
          {
            messageId: 'tooMuchNesting',
            data: { depth: '5', max: '4' },
            line: 5,
            column: 9,
            endLine: 7,
            endColumn: 13,
          },
        ],
      },
      {
        name: 'criterion 2: nesting reports once even when several constructs exceed the limit',
        code: '( ( ( echo hi ) ) )\n( ( ( echo hi ) ) )\n',
        options: [{ maxNesting: 2 }],
        errors: [
          { messageId: 'tooMuchNesting', data: { depth: '3', max: '2' }, line: 1, column: 5 },
        ],
      },
      {
        name: 'criterion 1: subshell and brace-group nesting both count',
        code: '{ ( echo hi ) }\n',
        options: [{ maxNesting: 1 }],
        errors: [
          { messageId: 'tooMuchNesting', data: { depth: '2', max: '1' }, line: 1, column: 3 },
        ],
      },
      {
        name: 'criterion 1: an if nested inside an elif body counts as a new level',
        code: 'if a; then\n  :\nelif b; then\n  if c; then\n    :\n  fi\nfi\n',
        options: [{ maxNesting: 1 }],
        errors: [
          { messageId: 'tooMuchNesting', data: { depth: '2', max: '1' }, line: 4, column: 3 },
        ],
      },
      {
        name: 'criterion 2: each exceeded limit reports under its own message id',
        code: 'a() { :; }\nb() { :; }\nif x; then\n  if y; then\n    echo hi\n  fi\nfi\n',
        options: [{ maxFunctions: 1, maxNesting: 1, maxStatements: 4 }],
        errors: [
          { messageId: 'tooManyFunctions', line: 1 },
          { messageId: 'tooManyStatements', line: 3, column: 1 },
          { messageId: 'tooMuchNesting', line: 4, column: 3 },
        ],
      },
      {
        name: 'multibyte: columns after emoji, CJK and combining marks are UTF-16 offsets',
        code: 'echo "🎉 你好 e\u0301" ; ( { echo hi; } )\n',
        options: [{ maxNesting: 1 }],
        errors: [
          { messageId: 'tooMuchNesting', data: { depth: '2', max: '1' }, line: 1, column: 21 },
        ],
      },
    ],
  });

  it('criterion 1: the default limits are 20 functions, 4 levels and 300 statements', () => {
    const messages = verifyShell(`${functions(21)}${statements(300)}`, {
      rules: { 'sh/max-script-complexity': 'error' },
    });
    expect(messages.map((m) => m.messageId)).toEqual(['tooManyFunctions', 'tooManyStatements']);
  });
});
