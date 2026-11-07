/**
 * `sh/compat/no-epoch-variables`: reports `$EPOCHSECONDS` and
 * `$EPOCHREALTIME` in files whose target shell lacks them, that is, Bash
 * older than 5.0 (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * On an older Bash the variable is simply unset: nothing fails, and the
 * script quietly gets an empty string (under `set -u` it aborts instead).
 * The message suggests the usual alternative, `$(date +%s)`. That is not
 * POSIX (`date`'s `%s` is a GNU, BSD and BusyBox extension), and it gives
 * whole seconds only, so `$EPOCHREALTIME`'s fraction has no equivalent.
 *
 * What is read: every parameter expansion of either name (`$EPOCHSECONDS`,
 * `${EPOCHSECONDS:-0}`, inside double quotes and unquoted here-documents),
 * and either name written bare as an operand in arithmetic
 * (`$(( EPOCHSECONDS - start ))`, `(( t = EPOCHREALTIME ))`). Text in single
 * quotes or a quoted here-document is not an expansion and is not reported.
 */
import type { ShellNode } from '../../language/syntax-view.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoEpochVariablesMessageId = 'epochSeconds' | 'epochRealtime';

/** The two variables, and the message each reports with. */
const EPOCH_VARIABLES: ReadonlyMap<string, NoEpochVariablesMessageId> = new Map([
  ['EPOCHSECONDS', 'epochSeconds'],
  ['EPOCHREALTIME', 'epochRealtime'],
]);

/** The arithmetic nodes whose `Word` operands name variables. */
const ARITHMETIC_PARENTS: ReadonlySet<string> = new Set([
  'ArithmCmd',
  'ArithmExp',
  'BinaryArithm',
  'UnaryArithm',
  'ParenArithm',
  'CStyleLoop',
]);

/**
 * The `sh/compat/no-epoch-variables` rule module.
 *
 * @internal
 */
export const noEpochVariables = createCompatRule<NoEpochVariablesMessageId>({
  name: 'compat/no-epoch-variables',
  feature: 'epochVariables',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow `$EPOCHSECONDS` and `$EPOCHREALTIME` when the target shell lacks them',
    },
    messages: {
      epochSeconds:
        '`$EPOCHSECONDS` needs {{required}}, but this file must support {{target}}, where it is unset. Use `$(date +%s)` instead (GNU, BSD and BusyBox `date`; POSIX `date` has no `%s`).',
      epochRealtime:
        '`$EPOCHREALTIME` needs {{required}}, but this file must support {{target}}, where it is unset. `$(date +%s)` gives whole seconds (GNU, BSD and BusyBox `date`); there is no portable source of the fraction.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;

    /** Reports `node` if `name` is one of the two variables. */
    function check(node: ShellNode, name: string | undefined): void {
      const messageId = name === undefined ? undefined : EPOCH_VARIABLES.get(name);
      if (messageId !== undefined) context.report({ node, messageId, data: { ...gate } });
    }

    return {
      ParamExp(node) {
        check(node, node.param?.value);
      },
      Word(node) {
        const parent = sourceCode.getParent(node);
        if (parent === undefined || !ARITHMETIC_PARENTS.has(parent.type)) return;
        const [part] = node.parts;
        if (node.parts.length !== 1 || part.type !== 'Lit') return;
        check(node, part.value);
      },
    };
  },
});
