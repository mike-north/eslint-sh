/**
 * `sh/no-eval`: reports shell code whose text is only assembled at run time,
 * and therefore cannot be reviewed before it runs.
 *
 * Two constructs break eslint-sh's review contract this way:
 *
 * - **`eval`**, in any form. The arguments `eval` runs are re-parsed as shell
 *   code when the line executes, so the code a reviewer reads is not the code
 *   that runs. Even `eval "literal"` is reported: the literal is still a second
 *   layer of shell parsing that tooling (this linter included) never sees as
 *   commands. `eval` is recognized as the *effective* command, after following
 *   transparent wrappers (`command eval …`, `builtin eval …`, `exec eval …`)
 *   through `ShellSourceCode.resolveInvokedCommand`.
 * - **`source` / `.` of a non-static path.** Loading a file whose path is only
 *   known at run time (`source "$DIR/lib.sh"`, `. $(pick)`) runs code the
 *   reviewer cannot locate. A path word is static exactly when
 *   `ShellSourceCode.resolveWordText` resolves it; this rule never decides
 *   static-ness itself.
 *
 * Out of scope, by design: a command word that is itself dynamic
 * (`$cmd args`) and embedded command strings (`bash -c "$x"`) belong to
 * `no-dynamic-invocation`. The rule has no options and offers no fix or
 * suggestion, because no mechanical rewrite of `eval` preserves behavior.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { isShellNode } from '../language/syntax-view.js';
import { createRule } from './create-rule.js';

/** The registry name of this rule (`sh/no-eval` in a user's config). */
const RULE_NAME = 'no-eval';

/**
 * Message ids this rule reports with: `noEval` for any `eval`, and
 * `dynamicSource` for a `source` / `.` whose path word is not static.
 *
 * @internal
 */
export type NoEvalMessageId = 'noEval' | 'dynamicSource';

/**
 * Bash's `builtin [shell-builtin [args …]]`: runs the named builtin, bypassing
 * any function of the same name. It takes no options of its own, so the word
 * after it is the command it runs.
 *
 * `sh-ast/analyze`'s default wrapper table leaves `builtin` out; this rule adds
 * it so `builtin eval …` is recognized as `eval`.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bash-Builtins — `builtin`
 */
const BUILTIN_WRAPPER: WrapperSpec = { names: ['builtin'] };

/**
 * The wrappers followed to find the command an invocation actually runs:
 * `sh-ast/analyze`'s defaults (`command`, `exec`, `env`, `sudo`, …) plus
 * {@link BUILTIN_WRAPPER}.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** The command names that load and run another file in the current shell. */
const SOURCE_COMMANDS: ReadonlySet<string> = new Set(['source', '.']);

/**
 * The `sh/no-eval` rule module.
 *
 * @internal
 */
export const noEval = createRule<[], NoEvalMessageId>({
  name: RULE_NAME,
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow `eval`, and `source` or `.` of a path that is not a static literal',
    },
    schema: [],
    messages: {
      noEval:
        '`eval` runs text as shell code at run time, so the code it executes cannot be statically reviewed. Write the commands directly instead.',
      dynamicSource:
        '`{{command}}` loads a path that is not a static literal, so the code it runs cannot be statically reviewed. Use a literal path instead.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers: TRANSPARENT_WRAPPERS,
        });
        if (invoked?.effective.static === true && invoked.effective.text === 'eval') {
          context.report({ node, messageId: 'noEval' });
          return;
        }

        // `source`/`.` is checked only when it is the command word as written:
        // its path is the next word, which is only locatable without a wrapper
        // chain in front of it.
        const command = sourceCode.getCommandName(node);
        if (command === null || !SOURCE_COMMANDS.has(command)) {
          return;
        }
        const args = Array.isArray(node.args) ? node.args : [];
        const path: unknown = args[1];
        if (isShellNode(path) && sourceCode.resolveWordText(path) === null) {
          context.report({ node: path, messageId: 'dynamicSource', data: { command } });
        }
      },
    };
  },
});
