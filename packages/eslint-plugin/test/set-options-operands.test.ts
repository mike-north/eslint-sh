/**
 * `parseSetArguments`: where option processing ends. The first argument that
 * is not a flag cluster starts the positional parameters, even when its
 * letters happen to name `set` flags, so `set -e hello` enables `errexit` and
 * sets `$1` to `hello` rather than reading `hello` as flags. A lone `+` is
 * not an operand: bash and dash ignore it and keep reading options, so
 * `set + -e` enables `errexit` and leaves `$#` at 0.
 *
 * @see https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#set
 */
import { describe, expect, it } from 'vitest';
import { parseSetArguments } from '../src/rules/set-options.js';
import { verifyShell } from './helpers.js';

describe('parseSetArguments: the first operand', () => {
  it('stops at a word that does not start with - or +, even one made of flag letters', () => {
    expect(parseSetArguments(['-e', 'hello', '-u'])).toEqual({
      changes: [{ option: 'errexit', enable: true }],
      stoppedBy: 'operand',
    });
  });
});

describe('parseSetArguments: a lone +', () => {
  it('skips a lone + and keeps reading the options after it', () => {
    expect(parseSetArguments(['+', '-eu', '-o', 'pipefail'])).toEqual({
      changes: [
        { option: 'errexit', enable: true },
        { option: 'nounset', enable: true },
        { option: 'pipefail', enable: true },
      ],
      stoppedBy: undefined,
    });
  });

  it('lets sh/require-strict-mode accept `set + -euo pipefail` as the strict prologue', () => {
    const messages = verifyShell('#!/bin/bash\nset + -euo pipefail\necho hi\n', {
      rules: { 'sh/require-strict-mode': 'error' },
    });
    expect(messages).toEqual([]);
  });
});
