/**
 * The common Bash 3.2+ intrinsic profile distinguishes numeric output from
 * special assignment behavior: writable intrinsic setters are not ordinary
 * string bindings. Numeric output alone does not imply arithmetic evaluation. Unknown/newer names stay outside
 * this minimum-version profile.
 */
import { describe, expect, it } from 'vitest';
import {
  hasSpecialBashIntegerSetter,
  isBashIntegerVariable,
} from '../src/rules/bash-variable-semantics.js';

describe('common Bash intrinsic variable semantics', () => {
  it.each(['RANDOM', 'SECONDS', 'OPTIND'])('%s has a special writable integer setter', (name) => {
    expect(isBashIntegerVariable(name)).toBe(true);
    expect(hasSpecialBashIntegerSetter(name)).toBe(true);
  });
  it.each(['LINENO', 'PPID', 'BASH_SUBSHELL'])(
    '%s is numeric without a writable intrinsic setter',
    (name) => {
      expect(isBashIntegerVariable(name)).toBe(true);
      expect(hasSpecialBashIntegerSetter(name)).toBe(false);
    },
  );
  it.each(['UID', 'EUID', 'COLUMNS', 'BASHPID', 'SRANDOM', 'name', 'constructor', 'toString'])(
    '%s has no guaranteed property in this profile',
    (name) => {
      expect(isBashIntegerVariable(name)).toBe(false);
      expect(hasSpecialBashIntegerSetter(name)).toBe(false);
    },
  );
});
