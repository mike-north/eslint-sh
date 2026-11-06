/**
 * The accepted wrapper contract compares effective matcher grammar and grants
 * sink exemptions only to arguments owned by the final command. These cases
 * keep complete overrides, JSON-only settings, and full network approval names
 * independent of the grammar comparison.
 */
import { Linter } from 'eslint';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { describe, expect, it } from 'vitest';
import umbrella from '../../eslint-sh/dist/index.js';
import plugin, { commentPragma } from '../src/index.js';
import { sameWrapperOptions, sameWrapperSpec } from '../src/rules/resolve-network-wrapper.js';

/** Both comparisons must normalize the same grammar when the approved names agree. */
function equivalent(left: WrapperSpec, right: WrapperSpec): void {
  expect(sameWrapperOptions(left, right)).toBe(true);
  expect(sameWrapperSpec(left, right)).toBe(true);
}

describe('published sh-ast 0.9.0 effective wrapper grammar', () => {
  it('omitted lists, utility matching, zero positional operands, and no assignments have explicit defaults', () => {
    equivalent(
      { names: ['runner'] },
      {
        names: ['runner'],
        noArgFlags: [],
        argFlags: [],
        unresolvableFlags: [],
        stopsChainFlags: [],
        shellBuiltin: false,
        positionalOperandsBeforeCommand: 0,
        skipAssignmentOperands: false,
      },
    );
  });

  it('the legacy assignment alias means shell-identifier and an explicit grammar wins', () => {
    equivalent(
      { names: ['runner'], skipAssignmentOperands: true },
      { names: ['runner'], assignmentOperands: 'shell-identifier' },
    );
    equivalent(
      { names: ['runner'], assignmentOperands: 'env', skipAssignmentOperands: true },
      { names: ['runner'], assignmentOperands: 'env' },
    );
    equivalent(
      { names: ['runner'], assignmentOperands: 'sudo', skipAssignmentOperands: false },
      { names: ['runner'], assignmentOperands: 'sudo' },
    );
  });

  it('the three assignment grammars and no grammar remain distinct', () => {
    for (const grammar of ['shell-identifier', 'env', 'sudo'] as const) {
      expect(
        sameWrapperOptions(
          { names: ['runner'] },
          { names: ['runner'], assignmentOperands: grammar },
        ),
      ).toBe(false);
    }
    expect(
      sameWrapperOptions(
        { names: ['runner'], assignmentOperands: 'env' },
        { names: ['runner'], assignmentOperands: 'sudo' },
      ),
    ).toBe(false);
    expect(
      sameWrapperOptions(
        { names: ['runner'], assignmentOperands: 'shell-identifier' },
        { names: ['runner'], assignmentOperands: 'env' },
      ),
    ).toBe(false);
    expect(
      sameWrapperOptions(
        { names: ['runner'], assignmentOperands: 'shell-identifier' },
        { names: ['runner'], assignmentOperands: 'sudo' },
      ),
    ).toBe(false);
  });

  it.each(['noArgFlags', 'argFlags', 'unresolvableFlags', 'stopsChainFlags'] as const)(
    '%s compares matcher membership independently of list order',
    (field) => {
      equivalent(
        { names: ['runner'], [field]: ['--one', '--two'] },
        { names: ['runner'], [field]: ['--two', '--one'] },
      );
      expect(
        sameWrapperOptions({ names: ['runner'] }, { names: ['runner'], [field]: ['--one'] }),
      ).toBe(false);
    },
  );

  it('non-default builtin matching and positional counts remain distinct', () => {
    expect(
      sameWrapperOptions({ names: ['runner'] }, { names: ['runner'], shellBuiltin: true }),
    ).toBe(false);
    expect(
      sameWrapperOptions(
        { names: ['runner'] },
        { names: ['runner'], positionalOperandsBeforeCommand: 1 },
      ),
    ).toBe(false);
  });

  it('internal flag patterns compare source and flags, including presence versus absence', () => {
    const nice = DEFAULT_TRANSPARENT_WRAPPERS.find((spec) => spec.names.includes('nice'));
    if (nice?.noArgFlagPattern === undefined)
      throw new Error('published nice grammar must include its numeric flag pattern');
    const pattern = nice.noArgFlagPattern;
    equivalent(nice, { ...nice, noArgFlagPattern: new RegExp(pattern.source, pattern.flags) });
    expect(sameWrapperOptions(nice, { names: nice.names, argFlags: nice.argFlags })).toBe(false);
    expect(
      sameWrapperOptions(nice, { ...nice, noArgFlagPattern: new RegExp(pattern.source, 'u') }),
    ).toBe(false);
    expect(sameWrapperOptions(nice, { ...nice, noArgFlagPattern: /^different$/ })).toBe(false);
  });

  it('shared shape comparison excludes aliases while policy comparison retains all approved names', () => {
    const plain = { names: ['runner'] };
    const alias = {
      names: ['runner', 'retry'],
      shellBuiltin: false,
      positionalOperandsBeforeCommand: 0,
    };
    expect(sameWrapperOptions(plain, alias)).toBe(true);
    expect(sameWrapperSpec(plain, alias)).toBe(false);
  });
});

/** Runs one real policy with shared wrapper facts and the reference declaration convention. */
function lint(sh: typeof plugin, code: string, facts: object, rule: string, options?: object) {
  return new Linter().verify(code, {
    plugins: { sh },
    language: 'sh/sh',
    settings: { sh: { declarationConvention: commentPragma, ...facts } },
    rules: { [`sh/${rule}`]: options === undefined ? 'error' : ['error', options] },
  });
}

for (const [name, sh] of [
  ['plugin', plugin],
  ['umbrella', umbrella],
] as const) {
  describe(`${name}: effective grammar and final-sink ownership`, () => {
    it.each([
      ['with-retry --log "$API_TOKEN" sink\n', ['secretEnvRead']],
      ['with-retry --log audit.log sink "$API_TOKEN"\n', []],
      ['env -u "$API_TOKEN" sink\n', ['secretEnvRead']],
      ['env -u ORDINARY sink "$API_TOKEN"\n', []],
    ])('only actual final-sink arguments are exempt: %s', (code, expected) => {
      const facts = { transparentWrappers: [{ names: ['with-retry'], argFlags: ['--log'] }] };
      expect(
        lint(sh, code, facts, 'no-secret-env-reads', { allowedSinks: ['sink'] }).map(
          (m) => m.messageId,
        ),
      ).toEqual(expected);
    });

    it('rejects a patternless replacement conflicting with an expanded nice default', () => {
      const explicit = { names: ['nice'], argFlags: ['-n', '--adjustment'] };
      expect(() =>
        lint(
          sh,
          '# uses: nice\nnice -19 curl x\n',
          { networkWrapper: 'nice', transparentWrappers: [explicit] },
          'no-undeclared-commands',
        ),
      ).toThrow(/conflicts.*networkWrapper/u);
      expect(() =>
        lint(sh, 'nice -19 curl x\n', { networkWrapper: 'nice' }, 'require-network-wrapper', {
          wrapper: explicit,
        }),
      ).toThrow(/wrapper.*networkWrapper/u);
    });

    it('the plain default nice grammar still exposes its numeric-priority wrapped command', () => {
      expect(
        lint(
          sh,
          '# uses: nice\nnice -19 curl x\n',
          { networkWrapper: 'nice' },
          'no-undeclared-commands',
        ).map((m) => m.message),
      ).toEqual([expect.stringContaining("'curl' is used but not declared")]);
    });

    it('two explicit patternless nice specs remain complete replacements without inheriting fields', () => {
      const explicit = { names: ['nice'], argFlags: ['-n', '--adjustment'] };
      const facts = { networkWrapper: explicit, transparentWrappers: [explicit] };
      expect(lint(sh, '# uses: nice\nnice -19 curl x\n', facts, 'no-undeclared-commands')).toEqual(
        [],
      );
      expect(
        lint(sh, 'nice -19 curl x\n', facts, 'no-dynamic-invocation').map((m) => m.messageId),
      ).toEqual(['dynamicInvocation']);
    });

    it.each([{ shellBuiltin: false }, { positionalOperandsBeforeCommand: 0 }])(
      'accepts explicit scalar defaults %j in both comparison paths',
      (defaults) => {
        const explicit = { names: ['with-retry'], ...defaults };
        expect(
          lint(
            sh,
            'with-retry curl x\n',
            { networkWrapper: 'with-retry' },
            'require-network-wrapper',
            { wrapper: explicit },
          ),
        ).toEqual([]);
        expect(
          lint(
            sh,
            'with-retry curl x\n',
            { networkWrapper: 'with-retry', transparentWrappers: [explicit] },
            'require-network-wrapper',
          ),
        ).toEqual([]);
      },
    );

    it.each([{ shellBuiltin: true }, { positionalOperandsBeforeCommand: 1 }])(
      'rejects real scalar grammar differences %j',
      (difference) => {
        const explicit = { names: ['with-retry'], ...difference };
        expect(() =>
          lint(
            sh,
            'with-retry curl x\n',
            { networkWrapper: 'with-retry' },
            'require-network-wrapper',
            { wrapper: explicit },
          ),
        ).toThrow(/wrapper.*networkWrapper/u);
        expect(() =>
          lint(
            sh,
            'with-retry curl x\n',
            { networkWrapper: 'with-retry', transparentWrappers: [explicit] },
            'require-network-wrapper',
          ),
        ).toThrow(/conflicts.*networkWrapper/u);
      },
    );

    it('settings still reject internal regex fields', () => {
      const spec = { names: ['nice'], noArgFlagPattern: /^-\d+$/ };
      expect(() => lint(sh, 'true\n', { transparentWrappers: [spec] }, 'no-eval')).toThrow(
        /settings\.sh\.transparentWrappers\[0\]\.noArgFlagPattern: unknown wrapper spec field/u,
      );
      expect(() => lint(sh, 'true\n', { networkWrapper: spec }, 'no-eval')).toThrow(
        /settings\.sh\.networkWrapper\.noArgFlagPattern: unknown wrapper spec field/u,
      );
    });
  });
}
