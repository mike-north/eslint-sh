/**
 * `sh/compat/no-associative-arrays`: reports associative-array declarations
 * (`declare -A`, `typeset -A`) in files whose target shell lacks them, that
 * is, Bash older than 4.0 (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 rejects `-A` as an invalid option, so the script fails where the
 * array is declared, and every later `${map[key]}` silently indexes an
 * ordinary array by the arithmetic value of `key`. The message suggests the
 * portable alternative: move the keyed lookup into `jq` over a JSON object.
 *
 * What is read: `declare`/`typeset` option clusters containing `A` (`-A`,
 * `-gA`, `-Ar`), found as `declarationFlagVisitor` defines. `local -A`,
 * `readonly -A` and `export -A` are outside this rule's scope.
 */
import { createCompatRule } from './create-compat-rule.js';
import { declarationFlagVisitor } from './declaration-options.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoAssociativeArraysMessageId = 'associativeArray';

/**
 * The `sh/compat/no-associative-arrays` rule module.
 *
 * @internal
 */
export const noAssociativeArrays = createCompatRule<NoAssociativeArraysMessageId>({
  name: 'compat/no-associative-arrays',
  feature: 'associativeArrays',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow associative arrays (`declare -A`, `typeset -A`) when the target shell lacks them',
    },
    messages: {
      associativeArray:
        'Associative arrays (`{{command}} -A`) need {{required}}, but this file must support {{target}}. Consider moving the keyed lookup into `jq`, for example `jq -r --arg k "$key" \'.[$k]\' map.json`.',
    },
  },
  create(context, gate) {
    return declarationFlagVisitor(context.sourceCode, 'A', (node, command) => {
      context.report({ node, messageId: 'associativeArray', data: { ...gate, command } });
    });
  },
});
