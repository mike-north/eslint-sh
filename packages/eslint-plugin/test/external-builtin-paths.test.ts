/**
 * Only exact shell builtin names have in-process semantics. An executable
 * named command, exec or builtin receives arguments without turning those
 * arguments into shell commands, directory changes or dependency declarations.
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh, { commentPragma } from '../src/index.js';
import { createWrapperRule } from '../src/rules/create-wrapper-rule.js';
import { verifyShell } from './helpers.js';

/** Command policies whose target words must remain opaque arguments of an external program. */
const POLICIES = [
  ['no-eval', 'eval "$x"'],
  ['no-unchecked-cd', 'cd /tmp'],
  ['no-dynamic-invocation', '"$cmd" x'],
  ['compat/no-test-v', 'test -v x'],
  ['compat/no-mapfile', 'mapfile x'],
  ['compat/no-source', 'source ./lib'],
] as const;

describe.each(['command', 'exec', 'builtin'])('external program named %s', (basename) => {
  const program = `/private/tmp/external/${basename}`;

  it.each(POLICIES)('does not acquire %s semantics from its arguments', (rule, args) => {
    expect(
      verifyShell(`${program} ${args}`, {
        languageOptions:
          rule === 'compat/no-source'
            ? { dialect: 'posix' }
            : { dialect: 'bash', minBashVersion: '3.2' },
        rules: { [`sh/${rule}`]: 'error' },
      }),
    ).toEqual([]);
  });

  it('does not turn an external program into a transparent wrapper in a wrapper policy', () => {
    const policy = createWrapperRule({ commands: ['curl'], wrapper: 'audit' });
    expect(
      verifyShell(`${program} curl x`, {
        plugins: { policy: { rules: { network: policy } } },
        rules: { 'policy/network': 'error' },
      }),
    ).toEqual([]);
  });

  it('does not harvest argument words as another command dependency', () => {
    expect(
      new Linter().verify(
        `# uses: ${program}\n${program} foo\n`,
        {
          files: ['**/*.sh'],
          plugins: { sh },
          language: 'sh/sh',
          settings: { sh: { declarationConvention: commentPragma } },
          rules: { 'sh/no-undeclared-commands': 'error' },
        },
        { filename: 'external.sh' },
      ),
    ).toEqual([]);
  });
});

it.each([true, false])(
  'accepts the JSON wrapper shellBuiltin field %j in settings and rule options',
  (shellBuiltin) => {
    const wrapper = { names: ['audit'], shellBuiltin };
    expect(
      new Linter().verify(
        'audit curl x',
        {
          files: ['**/*.sh'],
          plugins: { sh },
          language: 'sh/sh',
          settings: { sh: { networkWrapper: wrapper } },
          rules: { 'sh/require-network-wrapper': 'error' },
        },
        { filename: 'setting.sh' },
      ),
    ).toEqual([]);
    expect(
      verifyShell('audit curl x', {
        rules: { 'sh/require-network-wrapper': ['error', { wrapper }] },
      }),
    ).toEqual([]);
  },
);

it('rejects a non-boolean shellBuiltin field with a configuration error', () => {
  expect(() =>
    new Linter().verify(
      'curl x',
      {
        files: ['**/*.sh'],
        plugins: { sh },
        language: 'sh/sh',
        settings: { sh: { networkWrapper: { names: ['audit'], shellBuiltin: 'yes' } } },
        rules: { 'sh/require-network-wrapper': 'error' },
      },
      { filename: 'invalid.sh' },
    ),
  ).toThrow('settings.sh.networkWrapper.shellBuiltin: must be a boolean; received "yes".');
  expect(() =>
    verifyShell('curl x', {
      rules: {
        'sh/require-network-wrapper': [
          'error',
          { wrapper: { names: ['audit'], shellBuiltin: 'yes' } },
        ],
      },
    }),
  ).toThrow(/boolean/u);
});
