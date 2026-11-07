/** Static integer spellings with a negative value in Bash arithmetic need the same gate. */
import { describe, expect, it } from 'vitest';
import { verifyShell } from '../helpers.js';

/** Reports under Bash 3.2; computed, invalid and zero literals must stay outside this check. */
function messages(code: string) {
  return verifyShell(code, {
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
    rules: { 'sh/compat/no-negative-array-index': 'error' },
  });
}

describe('negative integer radices', () => {
  for (const literal of ['0x1', '0Xf', '01', '2#1', '8#1', '16#A', '64#_']) {
    for (const code of [
      `echo "\${arr[-${literal}]}"\n`,
      `echo "\${#arr[-${literal}]}"\n`,
      `arr[-${literal}]=x\n`,
      `unset 'arr[-${literal}]'\n`,
    ]) {
      it(`reports ${code.trim()}`, () => {
        expect(messages(code).map((message) => message.messageId)).toEqual(['negativeIndex']);
      });
    }
  }

  for (const literal of [
    '0',
    '00',
    '0x0',
    '2#0',
    '08',
    '0xG',
    '2#2',
    '02#1',
    '08#1',
    '65#1',
    '$n',
    '(1)',
  ]) {
    it(`does not treat -${literal} as a known negative integer`, () => {
      expect(messages(`echo "\${arr[-${literal}]}"\n`)).toEqual([]);
      expect(messages(`unset 'arr[-${literal}]'\n`)).toEqual([]);
    });
  }

  it('does not offer a decimal rewrite for a hexadecimal literal', () => {
    expect(messages('echo "${arr[-0x1]}"\n')[0]).toMatchObject({ messageId: 'negativeIndex' });
    expect(messages('echo "${arr[-0x1]}"\n')[0]?.suggestions ?? []).toEqual([]);
  });

  it('allows negative radix literals for a shell that supports them', () => {
    expect(
      verifyShell('echo "${arr[-0x1]}"\n', {
        languageOptions: { minBashVersion: '4.3' },
        rules: { 'sh/compat/no-negative-array-index': 'error' },
      }),
    ).toEqual([]);
  });
});
