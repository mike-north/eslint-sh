import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh, { defineShellRule } from '../src/index.js';
import { requireDisableJustification } from '../src/rules/require-disable-justification.js';
import { runShellRuleTests } from './rule-tester.js';

const ruleId = 'sh/require-disable-justification';
const ignoreUnusedDirectives: Pick<Linter.Config, 'linterOptions'> = {
  linterOptions: { reportUnusedDisableDirectives: 'off' },
};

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

const secondary = defineShellRule({
  meta: { schema: [] },
  create() {
    return {};
  },
});

function lint(source: string, rules?: string[], languageOptions?: Record<string, unknown>) {
  return new Linter().verify(
    source,
    {
      files: ['**/*.sh'],
      language: 'sh/sh',
      ...(languageOptions ? { languageOptions } : {}),
      ...ignoreUnusedDirectives,
      plugins: {
        sh,
        policy: { rules: { 'no-work': noWork } },
        other: { rules: { secondary } },
      },
      rules: {
        [ruleId]: rules === undefined ? 'error' : ['error', { rules }],
        'policy/no-work': 'error',
      },
    },
    { filename: 'test.sh' },
  );
}

// ESLint's configuration-comment syntax defines block, current-line and next-line
// suppression, comma-separated rule ids, and descriptions following a spaced "--".
describe(ruleId, () => {
  it('reports each unjustified directive at its comment, including a multi-rule directive', () => {
    const source = [
      '# eslint-disable policy/no-work',
      ':',
      '# eslint-enable policy/no-work',
      'echo "🐚 漢 e\u0301" # eslint-disable-line policy/no-work',
      '# eslint-disable-next-line other/secondary, policy/no-work --   ',
      ':',
      '# eslint-disable-next-line',
      ':',
    ].join('\r\n');

    expect(
      lint(source).map(({ ruleId: id, messageId, line, column, endLine, endColumn }) => [
        id,
        messageId,
        line,
        column,
        endLine,
        endColumn,
      ]),
    ).toEqual([
      [ruleId, 'missingJustification', 1, 1, 1, 32],
      [ruleId, 'missingJustification', 4, 16, 4, 52],
      [ruleId, 'missingJustification', 5, 1, 5, 65],
      [ruleId, 'missingJustification', 7, 1, 7, 27],
    ]);
  });

  it('accepts justified block, same-line, next-line and multi-rule directives', () => {
    const source = [
      '# eslint-disable policy/no-work -- Fixture exercises the legacy entry point.',
      'work',
      '# eslint-enable policy/no-work',
      'work # eslint-disable-line policy/no-work -- The wrapper is unavailable in recovery mode.',
      '# eslint-disable-next-line other/secondary, policy/no-work --- Fixture covers both rules.',
      'work',
    ].join('\n');

    expect(lint(source)).toEqual([]);
  });

  it('matches only configured rule ids and prefixes, once per comment', () => {
    const source = [
      '# eslint-disable-next-line other/secondary',
      ':',
      "# eslint-disable-next-line 'policy/no-work', other/secondary",
      ':',
      '# eslint-disable-next-line policy/no-work',
      ':',
    ].join('\n');

    for (const rules of [['policy/no-work'], ['policy/*'], ['policy/no-work', 'policy/*']]) {
      expect(lint(source, rules).map(({ ruleId: id, line }) => [id, line])).toEqual([
        [ruleId, 3],
        [ruleId, 5],
      ]);
    }
    expect(lint(source, ['policy/no'])).toEqual([]);
    expect(lint(source, [])).toEqual([]);
  });

  it('uses the configured directive prefix and skips ordinary comments', () => {
    const source = [
      '# eslint-disable policy/no-work',
      '# lint-disable-next-line policy/no-work',
      'work',
    ].join('\n');

    expect(
      lint(source, undefined, { directivePrefix: 'lint' }).map(({ ruleId: id, line }) => [
        id,
        line,
      ]),
    ).toEqual([[ruleId, 2]]);
  });

  it('reports missing reasons while the block, same-line and next-line directives suppress a local rule', () => {
    const source = [
      'work',
      '# eslint-disable policy/no-work',
      'work',
      '# eslint-enable policy/no-work',
      'work # eslint-disable-line policy/no-work',
      '# eslint-disable-next-line policy/no-work',
      'work',
      'work',
    ].join('\n');

    expect(lint(source, ['policy/*']).map(({ ruleId: id, line }) => [id, line])).toEqual([
      ['policy/no-work', 1],
      [ruleId, 2],
      [ruleId, 5],
      [ruleId, 6],
      ['policy/no-work', 8],
    ]);
  });
});

runShellRuleTests(ruleId, requireDisableJustification, {
  valid: [
    {
      code: '# eslint-disable sh/no-eval -- Fixture covers the legacy parser.',
      ...ignoreUnusedDirectives,
    },
  ],
  invalid: [
    {
      code: '# eslint-disable sh/no-eval',
      ...ignoreUnusedDirectives,
      errors: [{ messageId: 'missingJustification', line: 1, column: 1 }],
    },
  ],
});
