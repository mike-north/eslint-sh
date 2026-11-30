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
 * The language resolves command names and words in their AST positions. A
 * dynamic argument ends the reading of that
 * `set` statement, keeping the options it enabled before that argument.
 *
 * The suggestion inserts the prologue on its own line after the shebang (or
 * at the top of a file without one), using the file's own line ending. It is
 * offered when the insertion satisfies the check. Enabling strict options
 * can make an existing script exit early.
 */
import type { ShellDialect } from '../language/shell-language-options.js';
import { createRule } from './create-rule.js';
import { SET_OPTION_NAMES, formatSetCommand, shebangOptionChanges } from './set-options.js';
import {
  enabledAfter,
  resolveStrictModePrologue,
  setStatementArguments,
} from './strict-mode-prologue.js';
import { shellLineBreakOf } from '../language/line-breaks.js';

/** The policy's required options; prologue recognition is a shared project fact. @internal */
export interface RequireStrictModeOptions {
  /**
   * Nonempty, unique long option names from the existing `set -o` domain.
   * When absent, POSIX requires errexit/nounset and other dialects also require
   * pipefail. The formatter, rather than consumer text, owns the inserted spelling.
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
export const requireStrictMode = createRule<
  [RequireStrictModeOptions],
  'missingStrictMode' | 'enableStrictMode'
>({
  name: 'require-strict-mode',
  meta: {
    type: 'problem',
    docs: {
      description:
        'require the configured strict-mode options (`set -euo pipefail` by default, `set -eu` for POSIX) near the top of the file',
    },
    hasSuggestions: true,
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
      enableStrictMode: 'Insert `{{prologue}}` to change the shell options for this script.',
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
        const argumentsByStatement = statements.map((stmt) =>
          setStatementArguments(stmt, sourceCode),
        );
        const statementChanges = argumentsByStatement.map((args) => args?.changes ?? []);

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
        const insertionSatisfies =
          argumentsByStatement.every((args) => args?.stoppedBy !== 'unknown') &&
          required.every((option) => fixedEnabled.has(option));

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
          suggest: insertionSatisfies
            ? [
                {
                  messageId: 'enableStrictMode',
                  data: { prologue },
                  fix: (fixer) => {
                    let bodyStart = 0;
                    if (text.startsWith('#!')) {
                      const headerEnd = text.indexOf('\n');
                      if (headerEnd === -1) {
                        return fixer.insertTextAfterRange([0, text.length], '\n' + prologue);
                      }
                      bodyStart = headerEnd + 1;
                    }
                    const lineBreak = shellLineBreakOf(text, bodyStart);
                    return fixer.insertTextBeforeRange(
                      [bodyStart, bodyStart],
                      prologue + lineBreak,
                    );
                  },
                },
              ]
            : [],
        });
      },
    };
  },
});
