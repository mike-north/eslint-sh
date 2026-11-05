/**
 * `sh/compat/no-case-attributes`: reports the case-converting attributes
 * `declare -l` and `declare -u` (also through `typeset` and `local`) in files
 * whose target shell lacks them, that is, Bash older than 4.0 (macOS's stock
 * `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 rejects the option, so the declaration fails and the variable is
 * left unset. The message suggests the portable alternative: convert the
 * value with `tr` when assigning it.
 *
 * What is read: `declare`/`typeset`/`local` option clusters containing `l`
 * or `u` (`-l`, `-u`, `-lx`), found as `declarationFlagVisitor` defines. The
 * report is on the option word. A cluster with both letters (`-lu`) reports
 * once, with its own message: on every Bash that has the attributes, `-l`
 * and `-u` together cancel out and leave the value as written (observed on
 * Bash 4.0 and 5.3), so no `tr` conversion matches it.
 */
import { createCompatRule } from './create-compat-rule.js';
import { DECLARATION_AND_LOCAL_COMMANDS, declarationFlagVisitor } from './declaration-options.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoCaseAttributesMessageId = 'caseAttribute' | 'caseAttributesBoth';

/** The `tr` conversion that gives each attribute's result. */
const TR_FOR: Readonly<Record<'l' | 'u', string>> = {
  l: "tr '[:upper:]' '[:lower:]'",
  u: "tr '[:lower:]' '[:upper:]'",
};

/**
 * The `sh/compat/no-case-attributes` rule module.
 *
 * @internal
 */
export const noCaseAttributes = createCompatRule<NoCaseAttributesMessageId>({
  name: 'compat/no-case-attributes',
  feature: 'caseAttributes',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow the case attributes `declare -l` and `declare -u` when the target shell lacks them',
    },
    messages: {
      caseAttribute:
        '`{{command}} -{{flag}}` needs {{required}}, but this file must support {{target}}. Convert the value when you assign it instead, for example `v=$(printf \'%s\' "$v" | {{tr}})`.',
      caseAttributesBoth:
        '`{{command}} {{option}}` needs {{required}}, but this file must support {{target}}. Where it is supported, `-l` and `-u` together cancel out and leave the value as written, so drop both letters.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    return declarationFlagVisitor(
      sourceCode,
      '[lu]',
      (node, command) => {
        const option = (node.type === 'Word' ? sourceCode.resolveWordText(node) : null) ?? '';
        if (option.includes('l') && option.includes('u')) {
          context.report({
            node,
            messageId: 'caseAttributesBoth',
            data: { ...gate, command, option },
          });
          return;
        }
        const flag = option.includes('l') ? 'l' : 'u';
        context.report({
          node,
          messageId: 'caseAttribute',
          data: { ...gate, command, flag, tr: TR_FOR[flag] },
        });
      },
      DECLARATION_AND_LOCAL_COMMANDS,
    );
  },
});
