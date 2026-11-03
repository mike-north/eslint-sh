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
 * What is read: the option words of a `declare` or `typeset` command, up to
 * its first operand (a name, `--`, or a word that is not static), exactly as
 * the builtin's option parser stops. An option word reports when it is a
 * `-` cluster containing `A` (`-A`, `-gA`, `-Ar`). The command is found
 * both as Bash's declaration clause and as an ordinary command (POSIX mode
 * parses `declare -A m` as one, and so does a wrapper such as
 * `builtin declare -A m`). `local -A`, `readonly -A` and `export -A` are
 * outside this rule's scope.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import { isShellNode } from '../../language/syntax-view.js';
import type { ShellNode } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoAssociativeArraysMessageId = 'associativeArray';

/** The declaration commands whose `-A` option declares an associative array. */
const DECLARATION_COMMANDS: ReadonlySet<string> = new Set(['declare', 'typeset']);

/**
 * The wrappers followed to find a declaration command written as an ordinary
 * command: `sh-ast/analyze`'s defaults (which include `command`) plus Bash's
 * `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** A `-` option cluster that includes the `A` (associative array) flag. */
const ASSOCIATIVE_OPTION = /^-[a-zA-Z]*A[a-zA-Z]*$/u;

/**
 * Finds the option word that declares an associative array among a
 * declaration command's arguments (the words after the command name), or
 * `undefined`. Each entry is an argument's node to report plus the word to
 * resolve; option processing stops at the first operand, at `--`, and at a
 * word that is not static, because what follows it may not be an option.
 */
function findAssociativeOption(
  sourceCode: ShellSourceCode,
  args: readonly { readonly report: ShellNode; readonly word: ShellNode | undefined }[],
): ShellNode | undefined {
  for (const { report, word } of args) {
    if (word === undefined) return undefined;
    const text = sourceCode.resolveWordText(word);
    if (text === null || text === '--') return undefined;
    if (ASSOCIATIVE_OPTION.test(text)) return report;
    if (!/^[-+]./u.test(text)) return undefined;
  }
  return undefined;
}

/**
 * The arguments of a `DeclClause` as report/word pairs. An option such as
 * `-A` is an `Assign` with no `name` and the option word as its `value`; an
 * `Assign` that has a `name` is an operand and contributes no word.
 */
function declClauseArgs(node: ShellNode) {
  const args = Array.isArray(node.args) ? node.args.filter(isShellNode) : [];
  return args.map((assign) => {
    const value = assign.value;
    const word = assign.name === undefined && isShellNode(value) ? value : undefined;
    return { report: word ?? assign, word };
  });
}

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
        'Associative arrays (`{{command}} -A`) need {{required}}, but this file targets {{target}}. Consider moving the keyed lookup into `jq`, for example `jq -r --arg k "$key" \'.[$k]\' map.json`.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    const report = (node: ShellNode, command: string): void => {
      context.report({ node, messageId: 'associativeArray', data: { ...gate, command } });
    };

    return {
      DeclClause(node) {
        const variant = node.variant;
        const command = isShellNode(variant) ? variant.value : undefined;
        if (typeof command !== 'string' || !DECLARATION_COMMANDS.has(command)) return;
        const option = findAssociativeOption(sourceCode, declClauseArgs(node));
        if (option !== undefined) report(option, command);
      },
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers: TRANSPARENT_WRAPPERS,
        });
        if (invoked?.effective.static !== true) return;
        const command = invoked.effective.text;
        if (!DECLARATION_COMMANDS.has(command)) return;
        // `chainIndices` index `node.args` directly, so slice before filtering.
        const args: readonly unknown[] = Array.isArray(node.args) ? node.args : [];
        const operands = args
          .slice((invoked.chainIndices.at(-1) ?? 0) + 1)
          .filter(isShellNode)
          .map((word) => ({ report: word, word }));
        const option = findAssociativeOption(sourceCode, operands);
        if (option !== undefined) report(option, command);
      },
    };
  },
});
