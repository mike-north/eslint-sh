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
 * The suggestion replaces a direct `mapfile -t` with a read loop when a
 * trailing here-string supplies stdin. Here-strings provide shell text, while
 * files, pipes and inherited stdin may contain NUL bytes that mapfile and read
 * handle differently. The loop intentionally sets `REPLY` to the empty string.
 * It is withheld when the file may give `REPLY` attributes: a `declare`,
 * `typeset`, `local` or `readonly` naming `REPLY`, or one with an operand that
 * is not static. An integer `REPLY` reads as `0` after the last line, so the
 * loop never ends, and other attributes (case conversion, `readonly`, a
 * nameref) change what the loop stores.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { WordHdoc } from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import { someShellNode } from '../../language/syntax-view.js';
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

/** The commands that can give a variable attributes. */
const DECLARATION_COMMANDS: ReadonlySet<string> = new Set([
  'declare',
  'typeset',
  'local',
  'readonly',
]);

/** A declaration operand that names `REPLY`, with or without a value or subscript. */
const REPLY_OPERAND = /^REPLY(?:$|[=+[])/u;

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
  const stmt = sourceCode.getParent(node);
  if (stmt?.type !== 'Stmt' || stmt.redirs.length !== 1) return undefined;
  const [input] = stmt.redirs;
  if (
    input.op !== WordHdoc ||
    (input.n !== undefined && !/^0+$/u.test(input.n.value)) ||
    input.range[0] < node.range[1]
  )
    return undefined;
  const words = node.args.slice(1).map((word) => resolveWordTextAtPosition(sourceCode, word));
  if (words.length === 0 || words.length > 2 || words[0] !== '-t') return undefined;
  const name = words.length === 2 ? words[1] : DEFAULT_ARRAY;
  return name !== null && name !== 'REPLY' && IDENTIFIER.test(name) ? name : undefined;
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
    let replyDeclared: boolean | undefined;
    /** Whether any declaration command in the file may set attributes on `REPLY`. */
    const mayDeclareReply = (): boolean =>
      (replyDeclared ??=
        someShellNode(
          sourceCode.ast,
          (part) =>
            part.type === 'DeclClause' &&
            DECLARATION_COMMANDS.has(part.variant?.value ?? '') &&
            part.args.some((arg) => {
              if (arg.name !== undefined) return arg.name.value === 'REPLY';
              if (arg.value === undefined) return false;
              const text = resolveWordTextAtPosition(sourceCode, arg.value);
              return text === null || REPLY_OPERAND.test(text);
            }),
        ) ||
        sourceCode.getCommandInventory().commands.some((site) => {
          const { effective, chainIndices } = site.resolveInvokedCommand({ transparentWrappers });
          return (
            (!effective.static || DECLARATION_COMMANDS.has(effective.text)) &&
            site.argv
              .slice((chainIndices.at(-1) ?? 0) + 1)
              .some((word) => !word.static || REPLY_OPERAND.test(word.text))
          );
        }));
    return {
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers,
        });
        if (invoked?.effective.static !== true) return;
        const command = invoked.effective.text;
        if (!MAPFILE_COMMANDS.has(command)) return;
        const array =
          arraysAvailable && !mayDeclareReply() ? rewritableArray(sourceCode, node) : undefined;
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
