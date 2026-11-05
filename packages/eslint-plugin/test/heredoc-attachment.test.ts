/**
 * A pending here-document belongs to the command that opened it, even when
 * that physical line opens a subshell. Body text is data; commands following
 * its terminator must still reach lint policies. Command substitutions retain
 * their separate upstream here-document scope.
 */
import { expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

it.each(['(', '( :'])('attaches the pending body before %s', (opening) => {
  const code = `cat <<EOF; ${opening}\neval body-data\nEOF\neval "$inner"\n)\neval "$outer"\n`;
  expect(verifyShell(code, { rules: { 'sh/no-eval': 'error' } })).toMatchObject([
    { ruleId: 'sh/no-eval', messageId: 'noEval', line: 4 },
    { ruleId: 'sh/no-eval', messageId: 'noEval', line: 6 },
  ]);
});

it('retains the upstream command-substitution scope refusal', () => {
  const code = 'cat <<EOF; value=$(\nbody-data\nEOF\nprintf inner\n)\n';
  const messages = verifyShell(code);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({ fatal: true, ruleId: null });
  expect(messages[0]?.message).toContain('unclosed here-document');
});
