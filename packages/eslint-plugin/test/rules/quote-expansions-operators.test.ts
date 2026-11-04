/**
 * `sh/quote-expansions`: further report and suggestion cases from the rule's
 * specification that the main fixture file does not cover.
 *
 * - A single-word special stays exempt only while bare: an operator that can
 *   substitute other text (`${?:+$x}`, `${?/0/$x}`) makes the expansion
 *   arbitrary text again, so it reports like any other parameter.
 * - Only a backquoted substitution containing `"` or `\` loses its
 *   suggestion; a `$(…)` substitution or a parameter expansion with quotes
 *   inside still gets the wrap suggestion.
 *
 * Expected positions are counted by hand from the fixture text (1-based
 * columns, `endColumn` exclusive), and every suggestion output is the fixture
 * with the reported expansion wrapped in `"…"`.
 *
 * @see design/RULES.md — Hygiene rules, `quote-expansions`
 * @see packages/eslint-plugin/docs/rules/quote-expansions.md
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_06_02 — parameter expansion operators
 */
import { describe } from 'vitest';
import { quoteExpansions } from '../../src/rules/quote-expansions.js';
import { runShellRuleTests } from '../rule-tester.js';

/** A bash-dialect case, for the `${var/pattern/repl}` operator POSIX sh lacks. */
const BASH = { dialect: 'bash' } as const;

/**
 * The one error a fixture with a single unquoted expansion on line 1 reports,
 * with its one wrap suggestion's full output.
 */
function unquoted(expansion: string, column: number, endColumn: number, output: string) {
  return {
    messageId: 'unquotedExpansion',
    data: { expansion },
    line: 1,
    column,
    endLine: 1,
    endColumn,
    suggestions: [{ messageId: 'wrapInQuotes', data: { expansion }, output }],
  };
}

describe('sh/quote-expansions operators on specials and suggestion eligibility', () => {
  runShellRuleTests('quote-expansions', quoteExpansions, {
    valid: [],
    invalid: [
      {
        name: 'a special with an alternative-value operator can substitute other text, so it reports',
        code: 'echo ${?:+$x}\n',
        errors: [unquoted('${?:+$x}', 6, 14, 'echo "${?:+$x}"\n')],
      },
      {
        name: 'a special with a replacement operator can substitute other text, so it reports',
        code: 'echo ${?/0/$x}\n',
        languageOptions: BASH,
        errors: [unquoted('${?/0/$x}', 6, 15, 'echo "${?/0/$x}"\n')],
      },
      {
        name: 'a $(…) substitution containing double quotes keeps its suggestion',
        code: 'echo $(printf "%s" x)\n',
        errors: [unquoted('$(printf "%s" x)', 6, 22, 'echo "$(printf "%s" x)"\n')],
      },
      {
        name: 'a parameter expansion with a quoted default keeps its suggestion',
        code: 'echo ${a:-"x"}\n',
        errors: [unquoted('${a:-"x"}', 6, 15, 'echo "${a:-"x"}"\n')],
      },
    ],
  });
});
