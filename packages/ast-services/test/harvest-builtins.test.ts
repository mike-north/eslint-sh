/**
 * Dialect-aware builtin data for the command harvest (issue #97 criterion 2), keyed by the
 * `sh-ast` parse variant since it moved to this package (issue #181).
 *
 * Expected memberships come from the cited standards, not from the lists
 * under test: `cd`, `echo`, `test`, `[`, `printf` and `read` are builtins in
 * bash and in every POSIX shell; `mapfile` is a bash 4.0+ builtin that POSIX
 * does not specify; `local` and `source` are bash builtins POSIX lacks.
 * Under `bats`, the helpers bats-core's "Writing tests" chapter documents
 * (`run`, `load`, `skip`, …) are provided too.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Shell-Builtin-Commands
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_14 — XCU §2.14 Special Built-In Utilities
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_09_01_01 — XCU §2.9.1.1 Command Search and Execution
 * @see https://bats-core.readthedocs.io/en/stable/writing-tests.html
 */
import { LangBash, LangBats, LangMirBSDKorn, LangPOSIX, LangZsh } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { builtinsForVariant } from '../src/harvest/builtins/index.js';
import { POSIX_REGULAR_BUILTINS, POSIX_SPECIAL_BUILTINS } from '../src/harvest/builtins/posix.js';

describe('builtinsForVariant', () => {
  const bash = builtinsForVariant(LangBash);
  const posix = builtinsForVariant(LangPOSIX);

  it.each(['cd', 'echo', 'test', '[', 'printf', 'read'])(
    'criterion 2: %s is a builtin for both bash and posix',
    (name) => {
      expect(bash.has(name)).toBe(true);
      expect(posix.has(name)).toBe(true);
    },
  );

  it('criterion 2: mapfile is a bash builtin but not a posix one', () => {
    expect(bash.has('mapfile')).toBe(true);
    expect(posix.has('mapfile')).toBe(false);
  });

  it.each(['local', 'source', 'readarray', 'shopt', 'declare'])(
    'bash-only builtin %s is not a posix builtin',
    (name) => {
      expect(bash.has(name)).toBe(true);
      expect(posix.has(name)).toBe(false);
    },
  );

  it.each(['jq', 'curl', 'git', 'sed', 'grep', 'cat', 'time'])(
    '%s is an external command in both dialects',
    (name) => {
      expect(bash.has(name)).toBe(false);
      expect(posix.has(name)).toBe(false);
    },
  );

  it('posix includes all fifteen special built-ins of XCU §2.14', () => {
    expect([...POSIX_SPECIAL_BUILTINS].sort()).toEqual(
      [
        'break',
        ':',
        'continue',
        '.',
        'eval',
        'exec',
        'exit',
        'export',
        'readonly',
        'return',
        'set',
        'shift',
        'times',
        'trap',
        'unset',
      ].sort(),
    );
    for (const name of POSIX_SPECIAL_BUILTINS) expect(posix.has(name)).toBe(true);
  });

  it('posix includes the XCU §2.9.1.1 regular built-ins, with XSI type and ulimit', () => {
    expect([...POSIX_REGULAR_BUILTINS].sort()).toEqual(
      [
        'alias',
        'bg',
        'cd',
        'command',
        'false',
        'fc',
        'fg',
        'getopts',
        'hash',
        'jobs',
        'kill',
        'newgrp',
        'pwd',
        'read',
        'true',
        'umask',
        'unalias',
        'wait',
        'type',
        'ulimit',
      ].sort(),
    );
  });

  it('bats files use every bash builtin', () => {
    const bats = builtinsForVariant(LangBats);
    for (const name of bash) expect(bats.has(name)).toBe(true);
  });

  it.each([
    'run',
    'bats_pipe',
    'load',
    'bats_load_safe',
    'bats_load_library',
    'skip',
    'bats_require_minimum_version',
    'bats_test_function',
  ])('bats-core helper %s is provided under bats only', (name) => {
    expect(builtinsForVariant(LangBats).has(name)).toBe(true);
    expect(bash.has(name)).toBe(false);
    expect(posix.has(name)).toBe(false);
  });

  it.each(['setup', 'teardown', 'setup_file', 'assert_success'])(
    '%s is not a bats-core helper: a test file or a separate library defines it',
    (name) => {
      expect(builtinsForVariant(LangBats).has(name)).toBe(false);
    },
  );

  it.each([
    ['mksh', LangMirBSDKorn],
    ['zsh', LangZsh],
  ])('%s falls back to the posix list', (_label, variant) => {
    expect(builtinsForVariant(variant)).toBe(posix);
  });

  it.each([
    ['a bigint', BigInt(LangBash), 'unsupported sh-ast Variant for a command harvest: 1n'],
    ['a numeric string', '1', 'unsupported sh-ast Variant for a command harvest: "1"'],
    ['null', null, 'unsupported sh-ast Variant for a command harvest: null'],
  ])('rejects %s naming bash, rather than converting it', (_label, variant, message) => {
    expect(() => builtinsForVariant(variant)).toThrow(new RangeError(message));
  });

  it('rejects LangAuto (32), which names no single dialect', () => {
    expect(() => builtinsForVariant(32)).toThrow(RangeError);
  });
});
