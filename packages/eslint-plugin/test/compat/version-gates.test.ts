/**
 * The compat gate's semantics (issue #151 criteria 1 and 2): how
 * `languageOptions.shellVersion` and `dialect` decide whether a gated
 * feature is available. Every expected value is written by hand from the
 * rules stated in `docs/compat.md` and the Bash release notes (associative
 * arrays and `mapfile` both arrived in Bash 4.0).
 *
 * @see ../../docs/compat.md
 */
import { describe, expect, it } from 'vitest';
import { describeGate, isFeatureAvailable } from '../../src/rules/compat/version-gates.js';
import type { GateLanguageOptions } from '../../src/rules/compat/version-gates.js';

describe('isFeatureAvailable: gate table rows (criterion 1)', () => {
  it.each([
    ['associativeArrays', '3.2', false],
    ['associativeArrays', '4.0', true],
    ['mapfile', '3.2', false],
    ['mapfile', '4.0', true],
    ['caseModification', '3.2', false],
    ['caseModification', '4.0', true],
    ['coproc', '3.2', false],
    ['coproc', '4.0', true],
    ['declareGlobal', '4.1', false],
    ['declareGlobal', '4.2', true],
    ['lastpipe', '4.1', false],
    ['lastpipe', '4.2', true],
    ['negativeArrayIndex', '4.2', false],
    ['negativeArrayIndex', '4.3', true],
  ] as const)('%s at bash %s is available: %s', (feature, shellVersion, expected) => {
    expect(isFeatureAvailable(feature, { dialect: 'bash', shellVersion })).toBe(expected);
  });
});

describe('isFeatureAvailable: POSIX-only gates (issue #210)', () => {
  const POSIX_ONLY = ['doubleBracket', 'letCommand', 'sourceCommand'] as const;

  it.each(POSIX_ONLY)('%s is unavailable under posix at any shellVersion', (feature) => {
    expect(isFeatureAvailable(feature, { dialect: 'posix' })).toBe(false);
    expect(isFeatureAvailable(feature, { dialect: 'posix', shellVersion: '5.2' })).toBe(false);
  });

  it.each(POSIX_ONLY)('%s is available on every bash, including 3.2', (feature) => {
    expect(isFeatureAvailable(feature, {})).toBe(true);
    expect(isFeatureAvailable(feature, { dialect: 'bash', shellVersion: '3.2' })).toBe(true);
    expect(isFeatureAvailable(feature, { dialect: 'bats', shellVersion: '3.2' })).toBe(true);
  });

  it.each(POSIX_ONLY)('%s is not gated for mksh or zsh', (feature) => {
    expect(isFeatureAvailable(feature, { dialect: 'mksh' })).toBe(true);
    expect(isFeatureAvailable(feature, { dialect: 'zsh' })).toBe(true);
  });

  it.each(POSIX_ONLY)('%s describes its target as POSIX sh', (feature) => {
    expect(describeGate(feature, { dialect: 'posix' })).toEqual({
      required: 'bash',
      target: 'POSIX sh',
    });
  });
});

describe('isFeatureAvailable: shellVersion semantics (criterion 2)', () => {
  it('treats an unset shellVersion as the newest Bash', () => {
    expect(isFeatureAvailable('mapfile', {})).toBe(true);
    expect(isFeatureAvailable('mapfile', { dialect: 'bash' })).toBe(true);
  });

  it.each([
    ['3', false],
    ['3.9', false],
    ['3.10', false],
    ['4', true],
    ['4.0', true],
    ['4.4', true],
    ['5.2', true],
    ['10', true],
  ])('compares numerically, major then minor: bash %s against 4.0 is available: %s', (v, ok) => {
    expect(isFeatureAvailable('associativeArrays', { shellVersion: v })).toBe(ok);
  });

  it('defaults an unset dialect to bash', () => {
    expect(isFeatureAvailable('mapfile', { shellVersion: '3.2' })).toBe(false);
  });

  it('gates bats files as bash', () => {
    expect(isFeatureAvailable('mapfile', { dialect: 'bats', shellVersion: '3.2' })).toBe(false);
    expect(isFeatureAvailable('mapfile', { dialect: 'bats', shellVersion: '4.0' })).toBe(true);
  });
});

describe('isFeatureAvailable: dialect semantics (criterion 2)', () => {
  it.each<GateLanguageOptions>([
    { dialect: 'posix' },
    { dialect: 'posix', shellVersion: '3.2' },
    { dialect: 'posix', shellVersion: '5.2' },
    { dialect: 'posix', shellVersion: '99' },
  ])('makes Bash-only features unavailable under posix at any version: %o', (options) => {
    expect(isFeatureAvailable('associativeArrays', options)).toBe(false);
    expect(isFeatureAvailable('mapfile', options)).toBe(false);
  });

  it.each<GateLanguageOptions>([
    { dialect: 'mksh', shellVersion: '3.2' },
    { dialect: 'zsh', shellVersion: '3.2' },
  ])('applies no gate to a dialect the table has no data for: %o', (options) => {
    expect(isFeatureAvailable('mapfile', options)).toBe(true);
  });
});

describe('describeGate', () => {
  it('names the minimum Bash and the configured Bash target', () => {
    expect(describeGate('mapfile', { dialect: 'bash', shellVersion: '3.2' })).toEqual({
      required: 'bash 4.0 or newer',
      target: 'bash 3.2',
    });
  });

  it('names POSIX sh as the target under the posix dialect', () => {
    expect(describeGate('associativeArrays', { dialect: 'posix' })).toEqual({
      required: 'bash 4.0 or newer',
      target: 'POSIX sh',
    });
  });
});
