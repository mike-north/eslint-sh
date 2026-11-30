/**
 * `sh/no-dynamic-invocation`: reports every command whose effective command
 * cannot be statically enumerated, so a script's call graph can be read off
 * its source.
 *
 * This is the load-bearing rule for review-and-sign workflows: a reviewer
 * vouching for a script has to know every command it can run. A command word
 * that is only known at run time (`"$cmd" args`, `${tool} x`,
 * `$(pick-tool) x`, `"${cmd[@]}"`) defeats that, and so does a command
 * string handed to another shell (`bash -c "$x"`, `sh -c '…'`).
 *
 * The rule asks, never decides:
 *
 * - Represented commands come from `ShellSourceCode.getCommandInventory().commands`,
 *   so commands nested in command substitutions, process substitutions,
 *   pipelines and function bodies are all checked, each once.
 * - Which command each one runs comes from `resolveInvokedCommand`, which
 *   follows transparent wrappers (`exec`, `sudo`, `time`, `env`, …) and never
 *   guesses through a word it cannot know. A non-static effective command
 *   reports. `'embedded-command'` reports as `embeddedCommand`; every other
 *   reason (an expansion, a glob, a tilde, an unrecognized wrapper flag, …)
 *   reports as `dynamicInvocation`.
 * - Opaque executable syntax reports independently at the original construct.
 *   Dispatcher exemptions permit computed argv words, never embedded opaque code.
 * - The wrappers followed are `sh-analysis`'s defaults, Bash's `builtin`,
 *   shells invoked as commands (so `bash -c` is an embedded command and
 *   `bash script.sh` runs `script.sh`), and the shared project wrapper facts.
 *
 * The analysis is syntactic by design: `cmd=ls; "$cmd"` reports, because
 * resolving it would need dataflow. Aliases need no handling: they are not
 * expanded in non-interactive scripts, so an alias name is an ordinary static
 * command word. The rule offers no fix and no suggestion; choosing the
 * command is a human decision.
 */
import { functionNames } from '../command-harvest/harvest-commands.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import type { ShellNodeOf } from '../language/syntax-view.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from './resolve-transparent-wrappers.js';
import { createRule } from './create-rule.js';
import { BUILTIN_WRAPPER, SHELL_WRAPPER } from './transparent-wrappers.js';

/** The registry name of this rule (`sh/no-dynamic-invocation` in a user's config). */
const RULE_NAME = 'no-dynamic-invocation';

/**
 * Message ids this rule reports with: `dynamicInvocation` when the command
 * that runs is not statically known, and `embeddedCommand` when the command
 * runs code embedded in a string (`bash -c …`).
 *
 * @internal
 */
export type NoDynamicInvocationMessageId =
  'dynamicInvocation' | 'embeddedCommand' | 'opaqueExecutable';

/**
 * The rule's single options object.
 *
 * @internal
 */
export interface NoDynamicInvocationOptions {
  /**
   * Names of dispatcher functions. A dynamic invocation lexically inside a
   * function with one of these names, at any depth, does not report
   * `dynamicInvocation`. Embedded commands still report.
   */
  readonly allowInFunctions?: readonly string[];
}

/** Default scope for dynamic invocations, including builtin and shell entrypoints. */
const BUILT_IN_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
  SHELL_WRAPPER,
];

/** Schema for a list of distinct, non-empty names. */
const NAME_LIST_SCHEMA = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  uniqueItems: true,
} as const;

/** Whether the command is lexically inside an allowed dispatcher. */
function isInsideFunction(
  source: ShellSourceCode,
  node: ShellNodeOf<'CallExpr'>,
  names: ReadonlySet<string>,
): boolean {
  return source
    .getAncestors(node)
    .some(
      (ancestor) =>
        ancestor.type === 'FuncDecl' &&
        functionNames(source, ancestor).some((name) => names.has(name)),
    );
}

/**
 * The `sh/no-dynamic-invocation` rule module.
 *
 * @internal
 */
export const noDynamicInvocation = createRule<
  [NoDynamicInvocationOptions],
  NoDynamicInvocationMessageId
>({
  name: RULE_NAME,
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow commands whose executed command cannot be statically determined',
    },
    schema: [
      {
        type: 'object',
        properties: {
          allowInFunctions: NAME_LIST_SCHEMA,
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ allowInFunctions: [] }],
    messages: {
      opaqueExecutable:
        'This syntax contains opaque executable text, so its commands cannot be statically reviewed. Write the commands directly instead.',
      dynamicInvocation:
        'The command this runs is not known until run time, so the script cannot be statically reviewed. Name the command with a literal word instead.',
      embeddedCommand:
        'This runs shell code embedded in a string, which cannot be statically reviewed. Write the commands directly instead.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    // The options object exists by default; its dispatcher list may still be omitted.
    const [{ allowInFunctions = [] }] = context.options;
    const dispatchers = new Set(allowInFunctions);
    const transparentWrappers = resolveTransparentWrappers(context, BUILT_IN_WRAPPERS);

    return {
      File() {
        const inventory = sourceCode.getCommandInventory();
        // Dispatcher exemptions cover computed argv words, never opaque embedded code.
        for (const uncertainty of inventory.uncertainties) {
          context.report({ node: uncertainty.node, messageId: 'opaqueExecutable' });
        }
        for (const site of inventory.commands) {
          const { effective } = site.resolveInvokedCommand({ transparentWrappers });
          if (effective.static) continue;
          if (effective.reason === 'embedded-command') {
            context.report({ node: site.node, messageId: 'embeddedCommand' });
          } else if (!isInsideFunction(sourceCode, site.node, dispatchers)) {
            context.report({ node: site.node, messageId: 'dynamicInvocation' });
          }
        }
      },
    };
  },
});
