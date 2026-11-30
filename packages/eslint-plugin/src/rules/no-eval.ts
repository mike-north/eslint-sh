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
 *   reviewer cannot locate. Like `eval`, it is recognized as the effective
 *   command, so `command source "$p"` and `builtin . "$p"` report too; the
 *   path is the word after the effective command in the call's arguments.
 *   The language's position-aware resolver determines whether it is static.
 *
 * Out of scope, by design: a command word that is itself dynamic
 * (`$cmd args`) and embedded command strings (`bash -c "$x"`) belong to
 * `no-dynamic-invocation`. The rule has no options and offers no fix or
 * suggestion, because no mechanical rewrite of `eval` preserves behavior.
 *
 * This policy checks represented, statically identified commands. Opaque executable
 * syntax is outside that named-command scope; no-dynamic-invocation reports those
 * inventory limits when a project requires execution completeness.
 */
import { describeWordAtPosition, isSingleField } from '../language/word-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from './resolve-transparent-wrappers.js';
import { createRule } from './create-rule.js';
import { BUILTIN_WRAPPER } from './transparent-wrappers.js';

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
 * The wrappers followed to find the command an invocation actually runs:
 * `sh-analysis`'s defaults (`command`, `exec`, `env`, `sudo`, …) plus
 * Bash's `builtin`, so `builtin eval …` is recognized as `eval`.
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
    const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
    return {
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers,
        });
        if (!invoked?.effective.static) {
          return;
        }
        const command = invoked.effective.text;
        if (command === 'eval') {
          context.report({ node, messageId: 'noEval' });
          return;
        }
        if (!SOURCE_COMMANDS.has(command)) {
          return;
        }

        // The operand follows the command and an optional end-of-options word.
        const effectiveIndex = invoked.chainIndices.at(-1);
        if (effectiveIndex === undefined) return;
        let firstOperand = true;
        for (const path of node.args.slice(effectiveIndex + 1)) {
          const facts = describeWordAtPosition(sourceCode, path);
          if (facts.fields.max === 0) continue;
          if (firstOperand && facts.resolution.static && facts.resolution.text === '--') {
            firstOperand = false;
            continue;
          }
          if (!facts.resolution.static || !isSingleField(facts)) {
            context.report({ node: path, messageId: 'dynamicSource', data: { command } });
          }
          break;
        }
      },
    };
  },
});
