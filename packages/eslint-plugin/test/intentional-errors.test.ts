/** Hand-written public failure contracts: identities and paths are independent of diagnostic helpers. */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import plugin, { createWrapperRule } from '../src/index.js';
import type { ShellLanguageOptions, WrapperRuleConfig } from '../src/index.js';
import { validateShellLanguageOptions } from '../src/language/shell-language-options.js';
import { SourceCoordinates } from '../src/language/source-coordinates.js';
import { compileUserPattern } from '../src/rules/user-pattern.js';
import { validateWrapperSetting } from '../src/rules/resolve-network-wrapper.js';
import { resolveDeclarationConvention } from '../src/rules/resolve-declaration-convention.js';

/** Catch the actual failure without deriving expected identities from implementation data. */
function failure(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error('Expected the invalid call to fail');
}

describe('intentional configuration errors', () => {
  it.each([
    [{ dialect: '🐟' }, 'languageOptions.dialect', '"🐟"'],
    [{ shellVersion: undefined }, 'languageOptions.shellVersion', 'undefined'],
    [{ minBashVersion: 3.2 }, 'languageOptions.minBashVersion', '3.2'],
    [{ minBashVersion: 'no' }, 'languageOptions.minBashVersion', '"no"'],
    [{ dialect: 'posix', minBashVersion: '3.2' }, 'languageOptions.minBashVersion', '"3.2"'],
    [{ directivePrefix: 'UPPER' }, 'languageOptions.directivePrefix', '"UPPER"'],
  ] as const)('identifies language option %j', (options, path, received) => {
    const error = failure(() => {
      validateShellLanguageOptions(options);
    });
    expect(error.constructor).toBe(TypeError);
    expect(error).toHaveProperty('code', 'ESLINT_SH_LANGUAGE_OPTION');
    expect(error.message).toMatch(new RegExp(`^${path}: .+; received `, 'u'));
    expect(error.message).toContain(`; received ${received}.`);
  });

  it.each([1n, Symbol('fish'), { value: undefined }, () => 'fish'])(
    'renders non-JSON values without losing the intended code: %s',
    (dialect) => {
      const error = failure(() => {
        validateShellLanguageOptions({ dialect });
      });
      expect(error.constructor).toBe(TypeError);
      expect(error).toHaveProperty('code', 'ESLINT_SH_LANGUAGE_OPTION');
      expect(error.message).toMatch(/^languageOptions.dialect: .+; received .+\.$/u);
    },
  );

  it.each([
    [{ commands: undefined }, 'commands'],
    [{ docs: { url: '' } }, 'docs.url'],
    [{ docs: { description: 2 } }, 'docs.description'],
    [{ wrapper: '' }, 'wrapper'],
    [{ subcommands: { git: { names: [] } } }, 'subcommands.git.names'],
    [{ localInvocations: { run: 2 } }, 'localInvocations.run'],
    [{ localInvocations: { run: { argLists: [2] } } }, 'localInvocations.run.argLists'],
    [{ localInvocations: { run: { localOperand: 2 } } }, 'localInvocations.run.localOperand'],
    [
      { localInvocations: { run: { localOperand: { localPrefixes: [2] } } } },
      'localInvocations.run.localOperand.localPrefixes',
    ],
  ] as const)('identifies wrapper factory config %j', (invalid, field) => {
    // Invalid JavaScript inputs intentionally cross the typed factory boundary.
    const config = {
      commands: ['curl'],
      wrapper: 'net',
      ...invalid,
    } as unknown as WrapperRuleConfig;
    const error = failure(() => createWrapperRule(config));
    expect(error.constructor).toBe(TypeError);
    expect(error).toHaveProperty('code', 'ESLINT_SH_WRAPPER_CONFIG');
    expect(error.message).toContain(`createWrapperRule config.${field}: `);
    expect(error.message).toMatch(/; received .+\.$/u);
  });

  it.each([
    ['', 'settings.sh.networkWrapper'],
    [null, 'settings.sh.networkWrapper'],
    [{ names: [] }, 'settings.sh.networkWrapper.names'],
    [{ names: ['net'], unknown: undefined }, 'settings.sh.networkWrapper.unknown'],
    [{ names: ['net'], argFlags: 1n }, 'settings.sh.networkWrapper.argFlags'],
    [{ names: ['net'], shellBuiltin: 'yes' }, 'settings.sh.networkWrapper.shellBuiltin'],
    [
      { names: ['net'], positionalOperandsBeforeCommand: -1 },
      'settings.sh.networkWrapper.positionalOperandsBeforeCommand',
    ],
    [
      { names: ['net'], assignmentOperands: 'all' },
      'settings.sh.networkWrapper.assignmentOperands',
    ],
  ] as const)('identifies shared wrapper field %s', (value, path) => {
    const error = failure(() => validateWrapperSetting(value, 'settings.sh.networkWrapper'));
    expect(error.constructor).toBe(Error);
    expect(error).toHaveProperty('code', 'ESLINT_SH_WRAPPER_SETTING');
    expect(error.message.startsWith(`${path}: `)).toBe(true);
    expect(error.message).toMatch(/; received .+\.$/u);
  });

  it('identifies convention bindings and optional hooks', () => {
    for (const value of ['jq', { declaredCommands: () => [], removeDeclaration: 1 }]) {
      const error = failure(() =>
        resolveDeclarationConvention({
          settings: { sh: { declarationConvention: value } },
        }),
      );
      expect(error.constructor).toBe(Error);
      expect(error).toHaveProperty('code', 'ESLINT_SH_DECLARATION_CONVENTION');
      expect(error.message).toMatch(
        /^settings.sh.declarationConvention(?:.removeDeclaration)?: .+; received .+\.$/u,
      );
    }
  });

  it.each([
    ['[', 'ESLINT_SH_PATTERN_SYNTAX'],
    ['(a+)+', 'ESLINT_SH_PATTERN_REPETITION'],
  ])('identifies regex refusal %s', (pattern, code) => {
    const error = failure(() =>
      compileUserPattern('sh/no-secret-flags', 'patterns[0]', pattern, 'i'),
    );
    expect(error.constructor).toBe(TypeError);
    expect(error).toHaveProperty('code', code);
    expect(error.message).toMatch(/^rules\["sh\/no-secret-flags"\].patterns\[0\]: .+; received /u);
    expect(error.message).toContain(`; received ${JSON.stringify(pattern)}.`);
    if (code === 'ESLINT_SH_PATTERN_SYNTAX') {
      expect(error.cause).toBeInstanceOf(SyntaxError);
    } else {
      expect(error).not.toHaveProperty('cause');
    }
  });

  it('surfaces the same code through real ESLint rule loading', () => {
    const linter = new Linter();
    const error = failure(() =>
      linter.verify(
        'echo 漢字\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: plugin },
            language: 'sh/sh',
            settings: { sh: { networkWrapper: 42 } },
            rules: { 'sh/require-network-wrapper': 'error', 'sh/no-eval': 'error' },
          },
        ],
        { filename: 'probe.sh' },
      ),
    );
    expect(error).toHaveProperty('code', 'ESLINT_SH_WRAPPER_SETTING');
    expect(error.message).toContain('settings.sh.networkWrapper: ');
    expect(error.message).toContain('; received 42.');
  });
});

describe('intentional source coordinate errors', () => {
  it.each([
    ['interior UTF-8 byte', () => new SourceCoordinates('🎉\n').fromByteOffset(1)],
    ['UTF-16 extent', () => new SourceCoordinates('🎉\n').atIndex(4)],
    ['line extent', () => new SourceCoordinates('🎉\n').indexAt(3, 1)],
    ['column extent', () => new SourceCoordinates('🎉\n').indexAt(1, 5)],
  ] as const)('identifies %s', (_, run) => {
    const error = failure(run);
    expect(error.constructor).toBe(RangeError);
    expect(error).toHaveProperty('code', 'ESLINT_SH_SOURCE_RANGE');
    expect(error.message).toMatch(/source|line/u);
  });
});

/** Extension output and cross-setting contradictions are separate semantic categories from binding shape. */
describe('extension and shared policy failures through ESLint', () => {
  it.each([
    [
      { networkWrapper: 'net', transparentWrappers: 'net' },
      'ESLINT_SH_WRAPPER_SETTING',
      'settings.sh.transparentWrappers',
    ],
    [
      { transparentWrappers: ['net', 'net'] },
      'ESLINT_SH_WRAPPER_CONFLICT',
      'settings.sh.transparentWrappers[1]',
    ],
    [
      { networkWrapper: { names: ['net'], argFlags: ['-x'] }, transparentWrappers: ['net'] },
      'ESLINT_SH_WRAPPER_CONFLICT',
      'settings.sh.transparentWrappers[0]',
    ],
  ] as const)('identifies shared policy %s', (sh, code, path) => {
    const error = failure(() =>
      new Linter().verify(
        'curl https://example.test\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: plugin },
            language: 'sh/sh',
            settings: { sh },
            rules: { 'sh/require-network-wrapper': 'error', 'sh/no-eval': 'error' },
          },
        ],
        { filename: 'probe.sh' },
      ),
    );
    expect(error.constructor).toBe(Error);
    expect(error).toHaveProperty('code', code);
    expect(error.message).toContain(`${path}: `);
    expect(error.message).toMatch(/; received /u);
  });

  it('identifies a rule policy that contradicts the shared network policy', () => {
    const error = failure(() =>
      new Linter().verify(
        'curl x\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: plugin },
            language: 'sh/sh',
            settings: { sh: { networkWrapper: 'net' } },
            rules: { 'sh/require-network-wrapper': ['error', { wrapper: 'other' }] },
          },
        ],
        { filename: 'probe.sh' },
      ),
    );
    expect(error.constructor).toBe(Error);
    expect(error).toHaveProperty('code', 'ESLINT_SH_WRAPPER_CONFLICT');
    expect(error.message).toContain('rules["sh/require-network-wrapper"].wrapper: ');
    expect(error.message).toContain('; received "other".');
  });

  it.each([
    // Keep the deliberately invalid result explicit; contextual inference through Linter
    // would otherwise infer a recursive any return type before the runtime validation.
    [(): undefined => undefined, 'settings.sh.declarationConvention.declaredCommands'],
    [
      () => [{ name: 'tool', kind: 'unknown' }],
      'settings.sh.declarationConvention.declaredCommands[0]',
    ],
  ] as const)('identifies invalid declaration output %s', (declaredCommands, path) => {
    const error = failure(() =>
      new Linter().verify(
        'tool\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: plugin },
            language: 'sh/sh',
            settings: { sh: { declarationConvention: { declaredCommands } } },
            rules: { 'sh/no-undeclared-commands': 'error' },
          },
        ],
        { filename: 'probe.sh' },
      ),
    );
    expect(error.constructor).toBe(Error);
    expect(error).toHaveProperty('code', 'ESLINT_SH_DECLARATION_OUTPUT');
    expect(error.message).toContain(`${path}: `);
    expect(error.message).toMatch(/; received .+\./u);
  });

  it('identifies invalid declaration hints', () => {
    const error = failure(() =>
      new Linter().verify(
        'tool\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: plugin },
            language: 'sh/sh',
            settings: {
              sh: {
                declarationConvention: { declaredCommands: () => [], declarationHint: () => '\n' },
              },
            },
            rules: { 'sh/no-undeclared-commands': 'error' },
          },
        ],
        { filename: 'probe.sh' },
      ),
    );
    expect(error).toHaveProperty('code', 'ESLINT_SH_DECLARATION_OUTPUT');
    expect(error.message).toContain('settings.sh.declarationConvention.declarationHint: ');
    expect(error.message).toContain('; received "\\n".');
  });

  it('preserves consumer hook failures by object identity', () => {
    const original = new TypeError('consumer hook rejected input', { cause: 'consumer cause' });
    const error = failure(() =>
      new Linter().verify(
        'tool\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: plugin },
            language: 'sh/sh',
            settings: {
              sh: {
                declarationConvention: {
                  declaredCommands: () => {
                    throw original;
                  },
                },
              },
            },
            rules: { 'sh/no-undeclared-commands': 'error' },
          },
        ],
        { filename: 'probe.sh' },
      ),
    );
    expect(error).toBe(original);
    expect(error.cause).toBe('consumer cause');
  });
});

/** Shared prologue settings are project facts; ESLint still owns rule-option schema errors. */
describe('accepted strict-mode shared-setting errors', () => {
  it.each([
    [null, 'settings.sh.strictModePrologue', 'null'],
    [{ unknown: undefined }, 'settings.sh.strictModePrologue.unknown', 'undefined'],
    [{ allowShebangOnly: 'yes' }, 'settings.sh.strictModePrologue.allowShebangOnly', '"yes"'],
    [{ withinStatements: 0 }, 'settings.sh.strictModePrologue.withinStatements', '0'],
    [{ withinStatements: 1n }, 'settings.sh.strictModePrologue.withinStatements', '1n'],
  ] as const)(
    'identifies the shared prologue field %s in both consumers',
    (strictModePrologue, path, received) => {
      for (const rule of ['sh/require-strict-mode', 'sh/no-unchecked-cd']) {
        const error = failure(() =>
          new Linter().verify(
            'echo 漢字\ncd next\n',
            [
              {
                files: ['**/*.sh'],
                plugins: { sh: plugin },
                language: 'sh/sh',
                settings: { sh: { strictModePrologue } },
                rules: { [rule]: 'error' },
              },
            ],
            { filename: 'probe.sh' },
          ),
        );
        expect(error.constructor).toBe(Error);
        expect(error).toHaveProperty('code', 'ESLINT_SH_STRICT_MODE_SETTING');
        expect(error.message).toContain(`${path}: `);
        expect(error.message).toContain(`; received ${received}.`);
      }
    },
  );
});

it.each(['no-secret-flags', 'no-secret-env-reads'])(
  'identifies accepted additionalPatterns paths on %s before linting text',
  (name) => {
    const error = failure(() =>
      new Linter().verify(
        'echo 漢字\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: plugin },
            language: 'sh/sh',
            rules: { [`sh/${name}`]: ['error', { additionalPatterns: ['('] }] },
          },
        ],
        { filename: 'probe.sh' },
      ),
    );
    expect(error.constructor).toBe(TypeError);
    expect(error).toHaveProperty('code', 'ESLINT_SH_PATTERN_SYNTAX');
    expect(error.message).toContain(`rules["sh/${name}"].additionalPatterns[0]: `);
    expect(error.message).toContain('; received "(".');
    expect(error.cause).toBeInstanceOf(SyntaxError);
  },
);

it('exposes the language-option code on the public handle and preserves it as ESLint cause', () => {
  // Invalid JavaScript configuration intentionally crosses the public typed language boundary.
  const direct = failure(() => {
    plugin.languages.sh.validateLanguageOptions({
      dialect: '🐟',
    } as unknown as ShellLanguageOptions);
  });
  expect(direct.constructor).toBe(TypeError);
  expect(direct).toHaveProperty('code', 'ESLINT_SH_LANGUAGE_OPTION');
  const wrapped = failure(() =>
    new Linter().verify(
      'echo hi\n',
      [
        {
          files: ['**/*.sh'],
          plugins: { sh: plugin },
          language: 'sh/sh',
          languageOptions: { dialect: '🐟' },
        },
      ],
      { filename: 'probe.sh' },
    ),
  );
  expect(wrapped.constructor).toBe(TypeError);
  expect(wrapped.cause).toBeInstanceOf(TypeError);
  expect(wrapped.cause).toHaveProperty('code', 'ESLINT_SH_LANGUAGE_OPTION');
  expect(wrapped.message).toContain('languageOptions.dialect: ');
  expect(wrapped.message).toContain('; received "🐟".');
});
