/**
 * `sh/compat/no-mapfile`: reports the `mapfile` builtin and its `readarray`
 * synonym in files whose target shell lacks them, that is, Bash older than
 * 4.0 (macOS's stock `/bin/bash` is 3.2) and POSIX sh. Under Bash 3.2 the
 * name is looked up as an external command, which does not exist, so the
 * array is never filled.
 *
 * The command is recognized as the effective command after following
 * transparent wrappers (`command mapfile …`, `builtin readarray …`), through
 * `ShellSourceCode.resolveInvokedCommand`.
 *
 * The suggestion rewrites the one shape whose array contents a loop
 * reproduces exactly, `mapfile -t [NAME]` written directly (no wrapper, no leading
 * `VAR=value` assignment) in a Bash-family file: it becomes a brace group
 * that empties the array and appends each line read by
 * `while IFS= read -r … || [ -n "$REPLY" ]`. The `|| [ -n "$REPLY" ]` keeps a
 * final line that has no trailing newline, as `mapfile -t` does. Reading with
 * no variable name keeps every byte of the line, but it assigns `REPLY`:
 * unlike `mapfile`, the loop leaves `REPLY` set to the empty string, whatever
 * it held (or whether it was set) before. `REPLY` is `read`'s own default
 * variable, so this is the narrowest side effect a read loop can have; the
 * alternatives (a named loop variable, or saving and restoring `REPLY` in
 * another variable) overwrite a name the script is likelier to use. The
 * suggestion message states the tradeoff. The brace group keeps the command a single
 * unit, so a redirection (`< file`) or pipeline (`cmd | mapfile -t a`) still
 * feeds the loop. Other options (`-d`, `-n`, `-O`, `-s`, `-u`, `-C`, or no
 * `-t`, which keeps each newline) and POSIX files, which have no arrays at
 * all, get the report without a suggestion.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import type { ShellNodeOf } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with: `mapfile` for the report and
 * `useReadLoop` for its suggestion.
 *
 * @internal
 */
export type NoMapfileMessageId = 'mapfile' | 'useReadLoop';

/** The builtin's two names. */
const MAPFILE_COMMANDS: ReadonlySet<string> = new Set(['mapfile', 'readarray']);

/** The array `mapfile` fills when no name is given. */
const DEFAULT_ARRAY = 'MAPFILE';

/** A shell variable name, the only operand shape the suggestion rewrites. */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/**
 * The wrappers followed to find the command an invocation runs:
 * `sh-analysis`'s defaults (which include `command`) plus Bash's
 * `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/**
 * The loop that fills `array` exactly as `mapfile -t array` does, wrapped in
 * a brace group so redirections and pipelines still apply to all of it.
 */
function readLoop(array: string): string {
  return `{ ${array}=(); while IFS= read -r || [ -n "$REPLY" ]; do ${array}+=("$REPLY"); done; }`;
}

/**
 * The array a directly written `mapfile -t [NAME]` fills, or `undefined` when
 * `node` has any other shape (see the module comment), so no suggestion is
 * offered.
 */
function rewritableArray(
  sourceCode: ShellSourceCode,
  node: ShellNodeOf<'CallExpr'>,
): string | undefined {
  const command = sourceCode.getCommandName(node);
  if (command === null || !MAPFILE_COMMANDS.has(command)) return undefined;
  if (node.assigns.length > 0) return undefined;
  const words = node.args.slice(1).map((word) => resolveWordTextAtPosition(sourceCode, word));
  if (words.length === 0 || words.length > 2 || words[0] !== '-t') return undefined;
  const name = words.length === 2 ? words[1] : DEFAULT_ARRAY;
  return name !== null && IDENTIFIER.test(name) ? name : undefined;
}

/**
 * The `sh/compat/no-mapfile` rule module.
 *
 * @internal
 */
export const noMapfile = createCompatRule<NoMapfileMessageId>({
  name: 'compat/no-mapfile',
  feature: 'mapfile',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    docs: {
      description: 'Disallow `mapfile` and `readarray` when the target shell lacks them',
    },
    messages: {
      mapfile:
        '`{{command}}` needs {{required}}, but this file must support {{target}}. Read the lines with a `while IFS= read -r` loop instead.',
      useReadLoop:
        'Replace with a `while IFS= read -r` loop that appends each line to `{{array}}` (the loop also sets `REPLY` to the empty string).',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
    const arraysAvailable = sourceCode.dialect !== 'posix';
    return {
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers,
        });
        if (invoked?.effective.static !== true) return;
        const command = invoked.effective.text;
        if (!MAPFILE_COMMANDS.has(command)) return;
        const array = arraysAvailable ? rewritableArray(sourceCode, node) : undefined;
        context.report({
          node,
          messageId: 'mapfile',
          data: { ...gate, command },
          suggest:
            array === undefined
              ? []
              : [
                  {
                    messageId: 'useReadLoop',
                    data: { array },
                    fix: (fixer) => fixer.replaceText(node, readLoop(array)),
                  },
                ],
        });
      },
    };
  },
});
