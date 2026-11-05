/**
 * Parser resource refusals belong to the file's fatal diagnostics. They must
 * precede rule execution, carry no fabricated AST and leave later files usable.
 */
import { expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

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
