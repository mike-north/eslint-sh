/**
 * The `set` option-flag model behind `sh/require-strict-mode`: how argument
 * lists become option changes, and how an option list is spelled back as a
 * `set` command. Expected values follow the `set` builtin's documented
 * argument syntax.
 *
 * @see https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#set
 */
import { describe, expect, it } from 'vitest';
import {
  applySetOptionChanges,
  formatSetCommand,
  parseSetArguments,
} from '../src/rules/set-options.js';

const on = (option: string) => ({ option, enable: true });
const off = (option: string) => ({ option, enable: false });

describe('parseSetArguments', () => {
  it('reads a flag cluster whose o consumes the next argument', () => {
    expect(parseSetArguments(['-euo', 'pipefail'])).toEqual({
      changes: [on('errexit'), on('nounset'), on('pipefail')],
      stoppedBy: undefined,
    });
  });

  it('reads + flags as disables', () => {
    expect(parseSetArguments(['+e', '+o', 'pipefail'])).toEqual({
      changes: [off('errexit'), off('pipefail')],
      stoppedBy: undefined,
    });
  });

  it('consumes option names for several o letters in one cluster, in order', () => {
    expect(parseSetArguments(['-oo', 'errexit', 'nounset'])).toEqual({
      changes: [on('errexit'), on('nounset')],
      stoppedBy: undefined,
    });
  });

  it('stops at --', () => {
    expect(parseSetArguments(['-e', '--', '-u'])).toEqual({
      changes: [on('errexit')],
      stoppedBy: undefined,
    });
  });

  it('treats a lone - as turning off xtrace and verbose, then stopping', () => {
    expect(parseSetArguments(['-', '-e'])).toEqual({
      changes: [off('xtrace'), off('verbose')],
      stoppedBy: undefined,
    });
  });

  it('stops at the first operand', () => {
    expect(parseSetArguments(['-e', 'a', '-u'])).toEqual({
      changes: [on('errexit')],
      stoppedBy: 'operand',
    });
  });

  it('keeps changes before a non-static argument and stops there', () => {
    expect(parseSetArguments(['-e', null, '-u'])).toEqual({
      changes: [on('errexit')],
      stoppedBy: 'unknown',
    });
  });

  it('stops when the option name after o is not static', () => {
    expect(parseSetArguments(['-eo', null])).toEqual({
      changes: [on('errexit')],
      stoppedBy: 'unknown',
    });
  });

  it('reports an o with no option name after it as malformed', () => {
    expect(parseSetArguments(['-o'])).toEqual({ changes: [], stoppedBy: 'malformed' });
  });

  it('reports an unknown option name as malformed', () => {
    expect(parseSetArguments(['-o', 'nosuch'])).toEqual({ changes: [], stoppedBy: 'malformed' });
  });

  it('reports an unknown letter as malformed', () => {
    expect(parseSetArguments(['-eZ'])).toEqual({
      changes: [on('errexit')],
      stoppedBy: 'malformed',
    });
  });

  it('reads an empty list as no changes', () => {
    expect(parseSetArguments([])).toEqual({ changes: [], stoppedBy: undefined });
  });
});

describe('applySetOptionChanges', () => {
  it('applies changes in order, so a later disable wins', () => {
    const enabled = applySetOptionChanges(new Set(), [
      on('errexit'),
      on('nounset'),
      off('errexit'),
    ]);
    expect([...enabled]).toEqual(['nounset']);
  });
});

describe('formatSetCommand', () => {
  it('spells the strict-mode default as set -euo pipefail', () => {
    expect(formatSetCommand(['errexit', 'nounset', 'pipefail'])).toBe('set -euo pipefail');
  });

  it('spells letter-only options as one cluster', () => {
    expect(formatSetCommand(['errexit', 'nounset'])).toBe('set -eu');
  });

  it('spells long-only options as -o pairs', () => {
    expect(formatSetCommand(['pipefail', 'posix'])).toBe('set -o pipefail -o posix');
  });

  it('attaches the first long-only option to the cluster and the rest as -o', () => {
    expect(formatSetCommand(['errexit', 'pipefail', 'posix'])).toBe('set -eo pipefail -o posix');
  });
});
