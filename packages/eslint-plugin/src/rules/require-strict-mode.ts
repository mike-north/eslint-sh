/**
 * `sh/require-strict-mode`: a script must turn on its strict-mode shell
 * options within its first few top-level statements. With no configured
 * `requiredOptions`, the required options depend on the file's dialect: `errexit`,
 * `nounset` and `pipefail` (`set -euo pipefail`) for `bash`, `bats`, `mksh`
 * and `zsh`, and only `errexit` and `nounset` (`set -eu`) for `posix`, whose
 * shells did not accept `pipefail` before POSIX.1-2024 (older `dash` and
 * BusyBox `ash` still reject it). Configured `requiredOptions` always win, whatever
 * the dialect.
 *
 * A script without strict mode keeps running after a failed command, an unset
 * variable, or a failed pipeline stage, turning one failed step into silent
 * corruption further down. This rule enforces the policy once, at the top of
 * the file, instead of warning about each consequence.
 *
 * What counts is the **set of options enabled**, not the literal prologue
 * text: `set -e; set -u; set -o pipefail` and
 * `set -o errexit -o nounset -o pipefail` both satisfy the default. The
 * options are tracked through the first `withinStatements` top-level
 * statements in order, using the shared project prologue definition. A
 * `set +e` inside that window undoes an earlier
 * `set -e`; the check is the state after the window. Only top-level, plain,
 * foreground `set` statements change that state: a `set` inside a function,
 * a compound command, a pipeline, an `&&`/`||` list, or a background job
 * does not.
 *
 * Words are read through `ShellSourceCode` (`getCommandName`,
 * `resolveWordText`); an argument that is not static ends the reading of that
 * `set` statement, keeping the options it enabled before that argument.
 *
 * The autofix inserts the prologue on its own line after the shebang (or at
 * the top of a file without one), using the file's own line ending. It is
 * offered only when that insertion would actually satisfy the check, so a
 * file whose window later disables an option (`set +e`) gets a report but no
 * fix, rather than a fix that repeats forever.
 */
import type { ShellDialect } from '../language/shell-language-options.js';
import { createRule } from './create-rule.js';
import { SET_OPTION_NAMES, formatSetCommand, shebangOptionChanges } from './set-options.js';
import {
  enabledAfter,
  resolveStrictModePrologue,
  setStatementChanges,
} from './strict-mode-prologue.js';
import { lineBreakOf } from '../language/line-breaks.js';

/** The policy's required options; prologue recognition is a shared project fact. @internal */
export interface RequireStrictModeOptions {
  /**
   * Nonempty, unique long option names from the existing `set -o` domain.
   * When absent, POSIX requires errexit/nounset and other dialects also require
   * pipefail. The formatter, rather than consumer text, owns autofix spelling.
   */
  readonly requiredOptions?: readonly string[];
}

/**
 * Dialect-aware policy defaults. Bats runs under Bash; POSIX omits pipefail
 * because older dash and BusyBox ash reject it. Explicit requirements win.
 */
function defaultRequiredOptions(dialect: ShellDialect): readonly string[] {
  return dialect === 'posix' ? ['errexit', 'nounset'] : ['errexit', 'nounset', 'pipefail'];
}

/** Built-in rule `sh/require-strict-mode`. @internal */
export const requireStrictMode = createRule<[RequireStrictModeOptions], 'missingStrictMode'>({
  name: 'require-strict-mode',
  meta: {
    type: 'problem',
    docs: {
      description:
        'require the configured strict-mode options (`set -euo pipefail` by default, `set -eu` for POSIX) near the top of the file',
    },
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          requiredOptions: {
            type: 'array',
            items: { enum: [...SET_OPTION_NAMES] },
            minItems: 1,
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
    // Absence must survive defaulting so each file's dialect selects its policy.
    defaultOptions: [{}],
    messages: {
      missingStrictMode:
        'Enable strict mode with `{{prologue}}` within {{window}}; not enabled: {{missing}}.',
    },
  },
  create(context) {
    const [options] = context.options;
    const { sourceCode } = context;
    const required = options.requiredOptions ?? defaultRequiredOptions(sourceCode.dialect);
    const prologue = formatSetCommand(required);
    const { allowShebangOnly, withinStatements } = resolveStrictModePrologue(context.settings);

    return {
      File(node) {
        const text = sourceCode.text;
        const shebangChanges = allowShebangOnly ? shebangOptionChanges(text) : [];
        const statements = node.stmts.slice(0, withinStatements);
        const statementChanges = statements.map((stmt) => setStatementChanges(stmt, sourceCode));

        const enabled = enabledAfter(shebangChanges, statementChanges);
        const missing = required.filter((option) => !enabled.has(option));
        if (missing.length === 0) return;

        // With the prologue inserted as the new first statement, the window
        // holds one fewer original statement. Fix only if that would pass.
        const prologueChanges = required.map((option) => ({ option, enable: true }));
        const fixedEnabled = enabledAfter(
          [...shebangChanges, ...prologueChanges],
          statementChanges.slice(0, withinStatements - 1),
        );
        const fixSatisfies = required.every((option) => fixedEnabled.has(option));

        context.report({
          loc: { line: 1, column: 1 },
          messageId: 'missingStrictMode',
          data: {
            prologue,
            window:
              withinStatements === 1
                ? 'the first statement'
                : `the first ${String(withinStatements)} statements`,
            missing: missing.join(', '),
          },
          fix: fixSatisfies
            ? (fixer) => {
                const eol = lineBreakOf(text);
                // A shell treats the carriage return in CRLF as part of a word.
                const line = eol === '\r\n' ? `${prologue} #` : prologue;
                if (!text.startsWith('#!')) return fixer.insertTextBeforeRange([0, 0], line + eol);
                const shebangBreak = /\r\n|\n|\r/u.exec(text);
                if (shebangBreak === null) {
                  return fixer.insertTextAfterRange([0, text.length], eol + prologue);
                }
                const bodyStart = shebangBreak.index + shebangBreak[0].length;
                return fixer.insertTextBeforeRange([bodyStart, bodyStart], line + eol);
              }
            : null,
        });
      },
    };
  },
});
