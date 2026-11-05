/**
 * Issue #282: `settings.sh.networkWrapper` declares the project's network
 * wrapper once. That one declaration activates `sh/require-network-wrapper`
 * and makes `sh/no-undeclared-commands` and `sh/no-unused-declarations` look
 * through the wrapper, so all three agree on what `with-retry curl x` runs.
 *
 * Every case runs a real ESLint `Linter` with flat config. Expected findings
 * are written out by hand from the fixture text (1-based columns,
 * `endColumn` exclusive).
 *
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#configuring-shared-settings
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../../src/index.js';

type RuleEntry = string | [string, ...unknown[]];

/** Lints `code` with `rules` and `settings.sh` = `{ declarationConvention: commentPragma, ...sh }`. */
function lint(code: string, sh: Record<string, unknown>, rules: Record<string, RuleEntry>) {
  return new Linter()
    .verify(
      code,
      {
        files: ['**/*.sh'],
        plugins: { sh: shPlugin },
        language: 'sh/sh',
        settings: { sh: { declarationConvention: commentPragma, ...sh } },
        rules,
      },
      { filename: 'script.sh' },
    )
    .map(({ ruleId, messageId, line, column, endColumn }) => ({
      ruleId,
      messageId,
      line,
      column,
      endColumn,
    }));
}

const ALL_THREE = {
  'sh/require-network-wrapper': 'error',
  'sh/no-undeclared-commands': 'error',
  'sh/no-unused-declarations': 'error',
} as const;

const undeclared = (line: number, column: number, endColumn: number) => ({
  ruleId: 'sh/no-undeclared-commands',
  messageId: 'undeclaredCommand',
  line,
  column,
  endColumn,
});

describe('settings.sh.networkWrapper', () => {
  describe('one declaration is enough', () => {
    it('activates require-network-wrapper with no rule option', () => {
      const code = '# uses: with-retry curl\nwith-retry curl x\ncurl y\n';
      expect(lint(code, { networkWrapper: 'with-retry' }, ALL_THREE)).toEqual([
        {
          ruleId: 'sh/require-network-wrapper',
          messageId: 'unwrappedCommand',
          line: 3,
          column: 1,
          endColumn: 7,
        },
      ]);
    });

    it('makes no-undeclared-commands count the wrapped command as used', () => {
      // `curl` runs behind the wrapper and is not declared.
      const code = '# uses: with-retry\nwith-retry curl x\n';
      expect(lint(code, { networkWrapper: 'with-retry' }, ALL_THREE)).toEqual([
        undeclared(2, 12, 16),
      ]);
    });

    it('makes no-unused-declarations count the wrapped command as used', () => {
      const code = '# uses: with-retry curl zip\nwith-retry curl x\n';
      expect(lint(code, { networkWrapper: 'with-retry' }, ALL_THREE)).toEqual([
        {
          ruleId: 'sh/no-unused-declarations',
          messageId: 'unusedDeclaration',
          line: 1,
          column: 25,
          endColumn: 28,
        },
      ]);
    });

    it('a fully declared, fully wrapped script is clean under all three rules', () => {
      const code = '# uses: with-retry curl jq\nwith-retry curl -fsS x | jq .\n';
      expect(lint(code, { networkWrapper: 'with-retry' }, ALL_THREE)).toEqual([]);
    });

    it("a WrapperSpec's options are followed by the declaration rules too", () => {
      const code = '# uses: with-retry\nwith-retry -n 3 curl x\n';
      const spec = { names: ['with-retry'], argFlags: ['-n'] };
      expect(lint(code, { networkWrapper: spec }, ALL_THREE)).toEqual([undeclared(2, 17, 21)]);
    });

    it('the agent-authored preset needs only the two settings', () => {
      const preset = shPlugin.configs['agent-authored'] as { rules: Record<string, RuleEntry> };
      const code =
        '#!/usr/bin/env bash\n# uses: with-retry\nset -euo pipefail\nwith-retry curl -fsS x\n';
      expect(
        lint(code, { networkWrapper: 'with-retry' }, preset.rules).filter(
          ({ ruleId }) => ruleId === 'sh/no-undeclared-commands',
        ),
      ).toEqual([undeclared(4, 12, 16)]);
    });
  });

  describe('what the setting does not change', () => {
    it('without the setting, the rule option alone does not reach the declaration rules', () => {
      // The reproduction from #282: `curl` is undeclared but nothing reports it,
      // because a rule cannot read another rule's options.
      const code = '# uses: with-retry\nwith-retry curl x\n';
      expect(
        lint(
          code,
          {},
          { ...ALL_THREE, 'sh/require-network-wrapper': ['error', { wrapper: 'with-retry' }] },
        ),
      ).toEqual([]);
    });

    it('with neither the setting nor the option, require-network-wrapper stays inert', () => {
      expect(lint('curl x\n', {}, { 'sh/require-network-wrapper': 'error' })).toEqual([]);
    });

    it('the rule option wins over the setting for require-network-wrapper', () => {
      // `sudo` is a known transparent wrapper, so `sudo curl x` is wrapped exactly
      // when `sudo` is the configured wrapper. Here the option names `audit-run`.
      const code = 'audit-run curl y\nsudo curl x\n';
      const rules = { 'sh/require-network-wrapper': ['error', { wrapper: 'audit-run' }] } as const;
      expect(lint(code, { networkWrapper: 'sudo' }, rules)).toEqual([
        {
          ruleId: 'sh/require-network-wrapper',
          messageId: 'unwrappedCommand',
          line: 2,
          column: 1,
          endColumn: 12,
        },
      ]);
      // With the setting alone, `sudo` is the wrapper and the same line is clean.
      expect(lint('sudo curl x\n', { networkWrapper: 'sudo' }, ALL_THREE)).toEqual([
        undeclared(1, 1, 5),
        undeclared(1, 6, 10),
      ]);
    });

    it('transparentWrappers still adds other wrappers alongside the network wrapper', () => {
      const code = '# uses: with-retry with-lock\nwith-lock jq . f\nwith-retry curl x\n';
      expect(
        lint(
          code,
          { networkWrapper: 'with-retry' },
          { 'sh/no-undeclared-commands': ['error', { transparentWrappers: ['with-lock'] }] },
        ),
      ).toEqual([undeclared(2, 11, 13), undeclared(3, 12, 16)]);
    });

    it('a wrapper that is not the network wrapper is not followed without transparentWrappers', () => {
      const code = '# uses: with-lock\nwith-lock jq . f\n';
      expect(
        lint(code, { networkWrapper: 'with-retry' }, { 'sh/no-undeclared-commands': 'error' }),
      ).toEqual([]);
    });
  });

  describe('a malformed setting stops linting with a named error', () => {
    for (const [label, value, detail] of [
      [
        'a number',
        42,
        'expected a command name or a wrapper spec ({ names: [...] }), but got number.',
      ],
      ['an empty string', '', 'expected a command name or a wrapper spec, but got "".'],
      [
        'an array',
        ['with-retry'],
        'expected a command name or a wrapper spec ({ names: [...] }), but got an array.',
      ],
      ['empty names', { names: [] }, '`names` must be a non-empty array of non-empty strings.'],
      ['an unknown field', { names: ['r'], retries: 3 }, 'unknown wrapper spec field `retries`.'],
      [
        'a non-string flag',
        { names: ['r'], argFlags: [1] },
        '`argFlags` must be an array of non-empty strings.',
      ],
      [
        'a negative operand count',
        { names: ['r'], positionalOperandsBeforeCommand: -1 },
        '`positionalOperandsBeforeCommand` must be a non-negative integer.',
      ],
      [
        'an unknown assignment mode',
        { names: ['r'], assignmentOperands: 'all' },
        '`assignmentOperands` must be one of shell-identifier, env, sudo.',
      ],
    ] as const) {
      it(label, () => {
        for (const rule of Object.keys(ALL_THREE)) {
          expect(() => lint('curl x\n', { networkWrapper: value }, { [rule]: 'error' })).toThrow(
            `Invalid settings.sh.networkWrapper: ${detail}`,
          );
        }
      });
    }
  });
});
