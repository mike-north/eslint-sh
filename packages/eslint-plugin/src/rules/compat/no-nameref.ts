/**
 * `sh/compat/no-nameref`: reports namerefs (`declare -n`, `typeset -n`,
 * `local -n`) in files whose target shell lacks them, that is, Bash older
 * than 4.3 (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 4.2 and older reject `-n` as an invalid option, so the reference is
 * never made and every assignment through it lands in a variable of its own
 * name instead. The message suggests the portable alternative for the
 * target: in Bash, assign by name with `printf -v "$name" '%s' "$value"`
 * and read by name with `${!name}`, both available in Bash 3.2; in POSIX
 * sh, which has neither, use `eval`.
 *
 * What is read: `declare`/`typeset`/`local` option clusters containing `n`
 * (`-n`, `-rn`), found as `declarationFlagVisitor` defines. The report is on
 * the option word.
 */
import { createCompatRule } from './create-compat-rule.js';
import { DECLARATION_AND_LOCAL_COMMANDS, declarationFlagVisitor } from './declaration-options.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoNamerefMessageId = 'nameref' | 'namerefPosix';

/**
 * The `sh/compat/no-nameref` rule module.
 *
 * @internal
 */
export const noNameref = createCompatRule<NoNamerefMessageId>({
  name: 'compat/no-nameref',
  feature: 'nameref',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow namerefs (`declare -n`, `local -n`) when the target shell lacks them',
    },
    messages: {
      nameref:
        '`{{command}} -n` needs {{required}}, but this file must support {{target}}. Pass the variable name instead: assign through it with `printf -v "$name" \'%s\' "$value"` and read it with `${!name}`.',
      namerefPosix:
        '`{{command}} -n` needs {{required}}, but this file must support {{target}}. Pass the variable name instead and use `eval`: assign with `eval "$name=\\$value"` and read with `eval "value=\\$$name"`, after checking that the name is a valid identifier.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    const messageId = sourceCode.dialect === 'posix' ? 'namerefPosix' : 'nameref';
    return declarationFlagVisitor(
      sourceCode,
      'n',
      (node, command) => {
        context.report({ node, messageId, data: { ...gate, command } });
      },
      DECLARATION_AND_LOCAL_COMMANDS,
    );
  },
});
