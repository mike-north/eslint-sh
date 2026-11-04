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
export type NoDeclareGMessageId = 'declareGlobal';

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
        '`{{command}} -g` needs {{required}}, but this file targets {{target}}. Assign the global with a plain `name=value` (a variable not declared `local` is global), or `export name=value` to also export it.',
    },
  },
  create(context, gate) {
    return declarationFlagVisitor(context.sourceCode, 'g', (node, command) => {
      context.report({ node, messageId: 'declareGlobal', data: { ...gate, command } });
    });
  },
});
