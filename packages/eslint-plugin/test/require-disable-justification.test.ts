import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh, { createDisableJustificationProcessor, defineShellRule } from '../src/index.js';

const processorId = 'sh/require-disable-justification';

const noWork = defineShellRule<[], 'forbidden'>({
  meta: { schema: [], messages: { forbidden: 'Use the dedicated entry point.' } },
  create(context) {
    return {
      CallExpr(node) {
        if (context.sourceCode.getCommandName(node) === 'work') {
          context.report({ node, messageId: 'forbidden' });
        }
      },
    };
  },
});

function config(rules?: readonly string[]): Linter.Config {
  return {
    files: ['**/*.sh'],
    language: 'sh/sh',
    processor: rules === undefined ? processorId : createDisableJustificationProcessor({ rules }),
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    plugins: {
      sh,
      policy: {
        rules: { 'no-work': noWork, 'with space': noWork, 'weird*name': noWork },
      },
    },
    rules: { 'policy/no-work': 'error' },
  };
}

const filename = 'test.sh';

describe(processorId, () => {
  it.each([
    ['# eslint-disable\nwork\n', 1, 17],
    ['work # eslint-disable-line\n', 6, 27],
  ])(
    'reports bare directives at the comment while suppressing the local rule (%j)',
    async (code, column, endColumn) => {
      for (const selection of [undefined, ['policy/*']]) {
        const eslint = new ESLint({
          overrideConfigFile: true,
          overrideConfig: [config(selection)],
        });
        const [result] = await eslint.lintText(code, { filePath: filename });
        expect(result.messages).toEqual([
          expect.objectContaining({
            ruleId: processorId,
            severity: 2,
            line: 1,
            column,
            endLine: 1,
            endColumn,
          }),
        ]);
        expect(result.suppressedMessages.map(({ ruleId }) => ruleId)).toEqual(['policy/no-work']);
      }
    },
  );

  it.each([
    ['# eslint-disable\n:\n', ' :\n'],
    [': # eslint-disable-line\n', ':  \n'],
  ])('preserves the native unused-directive error and fix (%j)', (code, output) => {
    const linter = new Linter();
    const messages = linter.verify(code, config(), filename);
    expect(messages.map(({ ruleId, severity }) => [ruleId, severity])).toEqual([
      [null, 2],
      [processorId, 2],
    ]);
    expect(messages[0].message).toMatch(/^Unused eslint-disable directive/);
    expect(linter.verifyAndFix(code, config(), filename)).toEqual({
      fixed: true,
      output,
      messages: [],
    });
  });

  it('checks next-line and multi-rule directives once each and accepts reasons', () => {
    const code = [
      '# eslint-disable-next-line',
      'work',
      '# eslint-disable-next-line policy/no-work, sh/no-eval',
      'work',
      'work # eslint-disable-line -- Temporary migration entry point.',
      '# eslint-disable -- Fixture exercises the legacy entry point.',
      'work',
      '# eslint-enable',
      '# eslint-disable-next-line policy/no-work, sh/no-eval -- Legacy API migration.',
      'work',
      'printf "%s" "# eslint-disable"',
    ].join('\n');
    const cfg = config();
    cfg.linterOptions = { reportUnusedDisableDirectives: 'off' };
    expect(
      new Linter().verify(code, cfg, filename).map(({ ruleId, line }) => [ruleId, line]),
    ).toEqual([
      [processorId, 1],
      [processorId, 3],
    ]);
  });

  it('matches literal IDs or prefixes, including spaces and interior stars in exact IDs', () => {
    const code = [
      "# eslint-disable-next-line 'policy/with space', policy/no-work",
      'work',
      '# eslint-disable-next-line policy/weird*name',
      'work',
      '# eslint-disable-next-line sh/no-eval',
      ':',
    ].join('\n');
    for (const [selection, lines] of [
      [
        ['policy/with space', 'policy/weird*name'],
        [1, 3],
      ],
      [
        ['policy/*', 'policy/with space'],
        [1, 3],
      ],
      [['policy/no'], []],
      [[], []],
    ] as const) {
      const cfg = config(selection);
      cfg.linterOptions = { reportUnusedDisableDirectives: 'off' };
      expect(
        new Linter()
          .verify(code, cfg, filename)
          .filter(({ ruleId }) => ruleId === processorId)
          .map(({ line }) => line),
      ).toEqual(lines);
    }
  });

  it('uses the configured directive prefix and reports the comment span on CRLF and multibyte input', async () => {
    const cfg = config();
    cfg.languageOptions = { directivePrefix: 'lint' };
    const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: [cfg] });
    const text =
      'work "🐚 漢 e\u0301" # lint-disable-line -- \t\u0085\r\nwork # lint-disable-line -- 正当\r\n';
    const [result] = await eslint.lintText(text, { filePath: filename });
    expect(result.messages).toEqual([
      expect.objectContaining({
        ruleId: processorId,
        line: 1,
        column: 16,
        endLine: 1,
        endColumn: 41,
      }),
    ]);
    expect(result.errorCount).toBe(1);
  });

  it('checks written directives even when ESLint disables inline configuration', () => {
    const cfg = config();
    cfg.linterOptions = { noInlineConfig: true, reportUnusedDisableDirectives: 'error' };
    const messages = new Linter().verify('# eslint-disable\nwork\n', cfg, filename);
    expect(messages.filter(({ severity }) => severity === 2).map(({ ruleId }) => ruleId)).toEqual([
      processorId,
      'policy/no-work',
    ]);
  });
});
