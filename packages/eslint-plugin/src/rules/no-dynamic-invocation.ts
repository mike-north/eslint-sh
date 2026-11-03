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
 * - Every command in the file comes from `ShellSourceCode.getCommandSites`,
 *   so commands nested in command substitutions, process substitutions,
 *   pipelines and function bodies are all checked, each once.
 * - Which command each one runs comes from `resolveInvokedCommand`, which
 *   follows transparent wrappers (`exec`, `sudo`, `time`, `env`, …) and never
 *   guesses through a word it cannot know. A non-static effective command
 *   reports. `'embedded-command'` reports as `embeddedCommand`; every other
 *   reason (an expansion, a glob, a tilde, an unrecognized wrapper flag, …)
 *   reports as `dynamicInvocation`.
 * - The wrappers followed are `sh-ast/analyze`'s defaults, Bash's `builtin`,
 *   shells invoked as commands (so `bash -c` is an embedded command and
 *   `bash script.sh` runs `script.sh`), and the names in `allowWrappers`.
 *
 * The analysis is syntactic by design: `cmd=ls; "$cmd"` reports, because
 * resolving it would need dataflow. Aliases need no handling: they are not
 * expanded in non-interactive scripts, so an alias name is an ordinary static
 * command word. The rule offers no fix and no suggestion; choosing the
 * command is a human decision.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { CommandContext, WrapperSpec } from 'sh-ast/analyze';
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
export type NoDynamicInvocationMessageId = 'dynamicInvocation' | 'embeddedCommand';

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
  /**
   * Command names to treat as transparent wrappers, in addition to the
   * built-in list: the word after one is the command that runs. Each is
   * followed by name only, with no options of its own, so a flag after it
   * makes the effective command unknown. A name already in the built-in list
   * keeps its built-in option handling.
   */
  readonly allowWrappers?: readonly string[];
}

/**
 * The wrappers every invocation is followed through before any configured in
 * `allowWrappers`: `sh-ast/analyze`'s defaults, then Bash's `builtin`, then
 * shells invoked as commands. `resolveArgv0` uses the first entry whose name
 * matches, so the built-in entries take precedence over a user's.
 */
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

/**
 * Whether `context` places a command inside a function named in `names`, at
 * any depth. A function name that is not valid UTF-8 reaches analysis as
 * bytes (`Uint8Array`), and a configured name is always a string, so such a
 * function never matches.
 */
function isInsideFunction(context: readonly CommandContext[], names: ReadonlySet<string>): boolean {
  return context.some(
    (frame) => frame.kind === 'function' && typeof frame.name === 'string' && names.has(frame.name),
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
          allowWrappers: NAME_LIST_SCHEMA,
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ allowInFunctions: [], allowWrappers: [] }],
    messages: {
      dynamicInvocation:
        'The command this runs is not known until run time, so the script cannot be statically reviewed. Name the command with a literal word instead.',
      embeddedCommand:
        'This runs shell code embedded in a string, which cannot be statically reviewed. Write the commands directly instead.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    // `defaultOptions` guarantees the options object; either list may still be omitted in it.
    const [{ allowInFunctions = [], allowWrappers = [] }] = context.options;
    const dispatchers = new Set(allowInFunctions);
    const transparentWrappers: readonly WrapperSpec[] = [
      ...BUILT_IN_WRAPPERS,
      ...allowWrappers.map((name): WrapperSpec => ({ names: [name] })),
    ];

    return {
      File() {
        for (const site of sourceCode.getCommandSites()) {
          const { effective } = site.resolveInvokedCommand({ transparentWrappers });
          if (effective.static) continue;
          if (effective.reason === 'embedded-command') {
            context.report({ node: site.node, messageId: 'embeddedCommand' });
          } else if (!isInsideFunction(site.context, dispatchers)) {
            context.report({ node: site.node, messageId: 'dynamicInvocation' });
          }
        }
      },
    };
  },
});
