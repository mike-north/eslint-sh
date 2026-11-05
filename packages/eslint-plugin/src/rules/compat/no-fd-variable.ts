/**
 * `sh/compat/no-fd-variable`: reports a `{varname}` redirection, which has
 * the shell pick a free file descriptor and store its number in the
 * variable (`exec {fd}>file`), in files whose target shell lacks it, that is,
 * Bash older than 4.1 (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 4.0 and older treat `{fd}` as an ordinary word: `exec {fd}>out` tries
 * to run a command named `{fd}`, which fails. The message suggests the
 * portable alternative: use a fixed descriptor number, such as
 * `exec 3>file`, `>&3`, then `exec 3>&-`.
 *
 * What is read: a `Redirect` whose descriptor is written as `{name}`, which
 * the parser records separately from the redirection's target; a numbered
 * descriptor (`3>file`) and a `{…}` word anywhere else (an argument, a brace
 * group, quoted text) are not reported. The report is on the whole
 * redirection.
 */
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoFdVariableMessageId = 'fdVariable';

/** A `{varname}` descriptor as the parser records it. */
const FD_VARIABLE = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/u;

/**
 * The `sh/compat/no-fd-variable` rule module.
 *
 * @internal
 */
export const noFdVariable = createCompatRule<NoFdVariableMessageId>({
  name: 'compat/no-fd-variable',
  feature: 'fdVariable',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow `{varname}` file-descriptor redirections (`exec {fd}>file`) when the target shell lacks them',
    },
    messages: {
      fdVariable:
        '`{{{name}}}` descriptor allocation needs {{required}}, but this file must support {{target}}. Use a fixed descriptor number instead, for example `exec 3>file`, then `>&3`, then `exec 3>&-`.',
    },
  },
  create(context, gate) {
    return {
      Redirect(node) {
        const match = node.n === undefined ? null : FD_VARIABLE.exec(node.n.value);
        if (match === null) return;
        context.report({ node, messageId: 'fdVariable', data: { ...gate, name: match[1] } });
      },
    };
  },
});
