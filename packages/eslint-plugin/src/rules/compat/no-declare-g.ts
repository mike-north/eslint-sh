/**
 * `sh/compat/no-declare-g`: reports `declare -g` and `typeset -g` in files
 * whose target shell lacks the `-g` option, that is, Bash older than 4.2
 * (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 rejects `-g` as an invalid option, so the declaration fails and the
 * variable is never created. The message suggests the portable alternative:
 * in Bash before 4.2 a plain `name=value` assignment inside a function already
 * sets the global, as long as the function has not declared the name `local`.
 *
 * What is read: `declare`/`typeset` option clusters containing `g` (`-g`,
 * `-gx`, `-Ag`), found as `declarationFlagVisitor` defines. `local` and
 * `export` are outside this rule's scope.
 */
import { createCompatRule } from './create-compat-rule.js';
import { declarationFlagVisitor } from './declaration-options.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoDeclareGMessageId = 'declareGlobal' | 'declareGlobalWithAttributes';

/**
 * Whether a plain assignment can stand in for a command's options, which
 * contain `g`: only when every option word is a `-` cluster of `g` and `x`
 * letters (`-g`, `-gx`, `-g -x`), since `export name=value` expresses `x`. Any
 * other option sets an attribute (`-A`, `-i`, `-r`, …) that an assignment
 * cannot, whether it is joined to the `g` (`-Ag`) or a word of its own
 * (`-g -A`).
 */
function isPlainAssignmentEquivalent(options: readonly string[]): boolean {
  return options.every((option) => /^-[gx]+$/u.test(option));
}

/**
 * The `sh/compat/no-declare-g` rule module.
 *
 * @internal
 */
export const noDeclareG = createCompatRule<NoDeclareGMessageId>({
  name: 'compat/no-declare-g',
  feature: 'declareGlobal',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow `declare -g` and `typeset -g` when the target shell lacks the option',
    },
    messages: {
      declareGlobal:
        '`{{command}} -g` needs {{required}}, but this file must support {{target}}. Assign the global with a plain `name=value` (a variable not declared `local` is global), or `export name=value` to also export it.',
      declareGlobalWithAttributes:
        '`{{command}} {{flags}}` needs {{required}}, but this file must support {{target}}. A plain `name=value` cannot express its other options, so dropping `g` is not enough: declare the variable outside any function, or raise the minimum Bash version.',
    },
  },
  create(context, gate) {
    return declarationFlagVisitor(context.sourceCode, 'g', (node, command, options) => {
      if (!isPlainAssignmentEquivalent(options)) {
        context.report({
          node,
          messageId: 'declareGlobalWithAttributes',
          data: { ...gate, command, flags: options.join(' ') },
        });
        return;
      }
      context.report({ node, messageId: 'declareGlobal', data: { ...gate, command } });
    });
  },
});
