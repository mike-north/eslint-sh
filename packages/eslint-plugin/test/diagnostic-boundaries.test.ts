/** Caller-written rule paths and rejected numeric values remain truthful across plugin aliases. */
import { ESLint, Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh, { createWrapperRule } from '../src/index.js';
import type { ShellLanguageOptions } from '../src/index.js';

/** Capture the original object so codes, prototypes and causes are tested without translation. */
function failure(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error('Expected invalid configuration to fail');
}

/** A real aliased registration changes rule IDs, while project settings retain their own namespace. */
function config(
  rules: LinterNS.RulesRecord,
  settings: LinterNS.Config['settings'] = {},
): LinterNS.Config {
  return {
    files: ['**/*.sh'],
    plugins: { shell: sh },
    language: 'shell/sh',
    languageOptions: { dialect: 'posix' },
    settings,
    rules,
  };
}

/** Expected paths are hand-written consumer configuration, independent of diagnostic helpers. */
const regexSites = [
  {
    rule: 'shell/no-secret-flags',
    option: 'patterns',
    path: 'rules["shell/no-secret-flags"].patterns[0]',
  },
  {
    rule: 'shell/no-secret-flags',
    option: 'additionalPatterns',
    path: 'rules["shell/no-secret-flags"].additionalPatterns[0]',
  },
  {
    rule: 'shell/no-secret-env-reads',
    option: 'patterns',
    path: 'rules["shell/no-secret-env-reads"].patterns[0]',
  },
  {
    rule: 'shell/no-secret-env-reads',
    option: 'additionalPatterns',
    path: 'rules["shell/no-secret-env-reads"].additionalPatterns[0]',
  },
  {
    rule: 'shell/prefer-local',
    option: 'allowPattern',
    path: 'rules["shell/prefer-local"].allowPattern',
  },
] as const;

describe('configured rule IDs in diagnostics', () => {
  for (const { rule, option, path } of regexSites) {
    it.each([
      ['(', 'ESLINT_SH_PATTERN_SYNTAX'],
      ['(a+)+', 'ESLINT_SH_PATTERN_REPETITION'],
    ])(`${path} identifies %s before visiting source`, (source, code) => {
      const value = option === 'allowPattern' ? source : [source];
      // Empty source and POSIX still validate options in create(), including the inert prefer-local rule.
      const error = failure(() =>
        new Linter().verify('', config({ [rule]: ['error', { [option]: value }] }), {
          filename: 'probe.sh',
        }),
      );
      expect(error.constructor).toBe(TypeError);
      expect(error).toHaveProperty('code', code);
      expect(error.message).toContain(`${path}: `);
      expect(error.message).toContain(`; received ${JSON.stringify(source)}.`);
      if (code === 'ESLINT_SH_PATTERN_SYNTAX') {
        expect(error.cause).toBeInstanceOf(SyntaxError);
      } else {
        expect(error).not.toHaveProperty('cause');
      }
    });
  }

  it('uses the aliased wrapper option path and the canonical shared-setting path together', () => {
    const error = failure(() =>
      new Linter().verify(
        'curl x\n',
        config(
          { 'shell/require-network-wrapper': ['error', { wrapper: 'other' }] },
          { sh: { networkWrapper: 'net' } },
        ),
        { filename: 'probe.sh' },
      ),
    );
    expect(error.constructor).toBe(Error);
    expect(error).toHaveProperty('code', 'ESLINT_SH_WRAPPER_CONFLICT');
    expect(error.message).toContain('rules["shell/require-network-wrapper"].wrapper: ');
    expect(error.message).toContain('conflicts with settings.sh.networkWrapper');
    expect(error.message).toContain('; received "other".');
    expect(error.message).not.toContain('settings.shell');
    expect(error).not.toHaveProperty('cause');
  });

  it('retains first-lint regex validation after aliased configuration resolution', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [
        config({ 'shell/no-secret-flags': ['error', { additionalPatterns: ['('] }] }),
      ],
    });
    await expect(eslint.calculateConfigForFile('probe.sh')).resolves.toBeDefined();
    await expect(eslint.lintText('', { filePath: 'probe.sh' })).rejects.toMatchObject({
      code: 'ESLINT_SH_PATTERN_SYNTAX',
      message: expect.stringContaining(
        'rules["shell/no-secret-flags"].additionalPatterns[0]: ',
      ) as unknown,
      cause: expect.any(SyntaxError) as unknown,
    });
  });

  it('keeps standalone factory diagnostics at their standalone boundary', () => {
    // Standalone factory validation identifies its own config rather than any rule registration.
    const error = failure(() => createWrapperRule({ commands: [''], wrapper: 'net' }));
    expect(error.constructor).toBe(TypeError);
    expect(error).toHaveProperty('code', 'ESLINT_SH_WRAPPER_CONFIG');
    expect(error.message).toContain('createWrapperRule config.commands: ');
    expect(error.message).not.toContain('rules[');
  });
});

describe('rejected configuration values', () => {
  it.each([
    [NaN, 'NaN'],
    [Infinity, 'Infinity'],
    [-Infinity, '-Infinity'],
  ] as const)('identifies %s through a public language call', (value, received) => {
    // Public language types reject these values statically; JavaScript callers still receive the intended error.
    const direct = failure(() => {
      sh.languages.sh.validateLanguageOptions({
        minBashVersion: value,
      } as unknown as ShellLanguageOptions);
    });
    expect(direct.constructor).toBe(TypeError);
    expect(direct).toHaveProperty('code', 'ESLINT_SH_LANGUAGE_OPTION');
    expect(direct.message).toContain('languageOptions.minBashVersion: ');
    expect(direct.message).toContain(`; received ${received}.`);
  });

  for (const rule of ['shell/require-strict-mode', 'shell/no-unchecked-cd']) {
    it.each([
      [NaN, 'NaN'],
      [Infinity, 'Infinity'],
      [-Infinity, '-Infinity'],
    ] as const)(
      `${rule} identifies rejected %s in canonical shared settings`,
      (value, received) => {
        const error = failure(() =>
          new Linter().verify(
            'echo 漢字\n',
            config(
              { [rule]: 'error' },
              { sh: { strictModePrologue: { withinStatements: value } } },
            ),
            { filename: 'probe.sh' },
          ),
        );
        expect(error.constructor).toBe(Error);
        expect(error).toHaveProperty('code', 'ESLINT_SH_STRICT_MODE_SETTING');
        expect(error.message).toContain('settings.sh.strictModePrologue.withinStatements: ');
        expect(error.message).toContain(`; received ${received}.`);
        expect(error.message).not.toContain('settings.shell');
      },
    );
  }

  it.each([
    [null, 'null'],
    [3.2, '3.2'],
    ['漢字', '"漢字"'],
    [{ value: undefined, label: '漢字' }, '{"label":"漢字"}'],
    [undefined, 'undefined'],
    [1n, '1n'],
    [Symbol('value'), 'Symbol(value)'],
  ] as const)(
    'preserves short rendering for ordinary and existing non-JSON values: %s',
    (value, received) => {
      // A removed key is always rejected, including undefined, so every rendering uses the public boundary.
      const error = failure(() => {
        sh.languages.sh.validateLanguageOptions({ shellVersion: value });
      });
      expect(error.constructor).toBe(TypeError);
      expect(error).toHaveProperty('code', 'ESLINT_SH_LANGUAGE_OPTION');
      expect(error.message).toContain('languageOptions.shellVersion: ');
      expect(error.message).toContain(`; received ${received}.`);
    },
  );
});
