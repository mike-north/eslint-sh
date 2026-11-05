/**
 * `sh/compat/no-globstar`: reports `shopt -s globstar` in files whose target
 * shell lacks the option, that is, Bash older than 4.0 (macOS's stock
 * `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 has no such option: `shopt` prints "invalid shell option name"
 * and the script carries on, and `**` then matches like `*`, so a recursive
 * glob silently matches fewer files (often none). The message suggests the
 * portable alternative: search the tree with `find`.
 *
 * What is read: a `shopt -s` command naming `globstar`, as
 * `shoptEnableVisitor` defines (`shopt -u`, `shopt -o` and a name that is not
 * a static word do not count). The report is on the `globstar` word.
 */
import { createCompatRule } from './create-compat-rule.js';
import { shoptEnableVisitor } from './shopt-options.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoGlobstarMessageId = 'globstar';

/**
 * The `sh/compat/no-globstar` rule module.
 *
 * @internal
 */
export const noGlobstar = createCompatRule<NoGlobstarMessageId>({
  name: 'compat/no-globstar',
  feature: 'globstar',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow `shopt -s globstar` when the target shell lacks the option',
    },
    messages: {
      globstar:
        "`shopt -s globstar` needs {{required}}, but this file must support {{target}}, where `**` matches like `*`. Search the tree with `find` instead, for example `find dir -name '*.txt'`.",
    },
  },
  create(context, gate) {
    return shoptEnableVisitor(context, 'globstar', (word) => {
      context.report({ node: word, messageId: 'globstar', data: { ...gate } });
    });
  },
});
