/**
 * Parser resource refusals belong to the file's fatal diagnostics. They must
 * precede rule execution, carry no fabricated AST and leave later files usable.
 */
import { expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

/**
 * The six nested inputs from issue #220 must name the parser's resource limit
 * in a fatal diagnostic. Counts reproduce the published table: 400 for command
 * substitutions and subscripts, 2,000 for the remaining arithmetic forms.
 */
const nestingRows: readonly (readonly [string, string])[] = [
  ['command substitutions', `echo ${'$('.repeat(400)}x${')'.repeat(400)}\n`],
  [
    'command substitutions after a parameter length expansion',
    `echo \${#x}${'$('.repeat(400)}x${')'.repeat(400)}\n`,
  ],
  ['arithmetic array subscripts', `echo $(( ${'a['.repeat(400)}1${']'.repeat(400)} ))\n`],
  ['arithmetic exponentiation', `echo $(( ${'2**'.repeat(2_000)}2 ))\n`],
  ['arithmetic assignments', `echo $(( ${'a='.repeat(2_000)}1 ))\n`],
  ['arithmetic ternaries', `echo $(( ${'a?1:'.repeat(2_000)}1 ))\n`],
];

it.each(nestingRows)('issue #220: refuses %s with a parser-limit diagnostic', (_label, code) => {
  const messages = verifyShell(code);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({ fatal: true, ruleId: null });
  expect(messages[0]?.message).toContain('native parser node work');
  expect(messages[0]?.message).toContain('exceeds the maximum this bridge accepts (128)');
  expect(messages[0]?.message).not.toMatch(
    /RangeError|Maximum call stack size exceeded|parser runtime failure/i,
  );
});

it('issue #220: accepts 16,000 comment lines from the table', () => {
  const code = `#!/bin/bash\n${'# hello world xx\n'.repeat(16_000)}`;
  expect(verifyShell(code)).toEqual([]);
}, 15_000);

it('issue #220: accepts 50,000 flat comment lines', () => {
  const code = `#!/bin/bash\n${'# hello world xx\n'.repeat(50_000)}`;
  expect(verifyShell(code)).toEqual([]);
}, 15_000);

it('refuses native nesting before command analysis, then parses the next file', () => {
  const code = `if a; then b; ${'elif c; then d; '.repeat(600)}fi\n`;
  const messages = verifyShell(code, { rules: { 'sh/no-dynamic-invocation': 'error' } });
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({ fatal: true, ruleId: null, line: 1, column: 1 });
  expect(messages[0]?.message).toContain('128');
  expect(messages[0]?.message).not.toContain('parser runtime failure');
  expect(verifyShell('echo ok\n')).toEqual([]);
});

it('accepts a long flat comment run and still checks later commands', () => {
  const code = `${'# ordinary comment\n'.repeat(10_000)}eval "$x"\n`;
  expect(verifyShell(code, { rules: { 'sh/no-eval': 'error' } })).toMatchObject([
    { ruleId: 'sh/no-eval', messageId: 'noEval', line: 10_001 },
  ]);
}, 15_000);
