/**
 * Shared detection of an option flag on `declare` / `typeset`, for the compat
 * rules that gate one flag of those builtins (`-A` associative arrays, `-g`
 * global scope).
 *
 * What is read: the option words of a `declare` or `typeset` command, up to
 * its first operand (a name, `--`, or a word that is not static), exactly as
 * the builtin's option parser stops. An option word matches when it is a `-`
 * cluster containing the flag (`-A`, `-gA`, `-Ar`). The command is found both
 * as Bash's declaration clause and as an ordinary command (POSIX mode parses
 * `declare -A m` as one, and so does a wrapper such as `builtin declare -A m`).
 * By default `local`, `readonly` and `export` are outside scope; a caller
 * gating an option `local` shares (`-n`, `-l`, `-u`) adds `local` with
 * {@link DECLARATION_AND_LOCAL_COMMANDS}.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import type { TransparentWrappersBindingContext } from '../resolve-transparent-wrappers.js';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import type { ShellNode, ShellNodeOf } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import type { ShellRuleVisitor } from '../define-shell-rule.js';

/** The declaration commands that take option clusters. */
const DECLARATION_COMMANDS: ReadonlySet<string> = new Set(['declare', 'typeset']);

/**
 * `declare`, `typeset` and `local`: the commands for an option that `local`
 * accepts as well, which is every `declare` option except `-g`, `-f` and
 * `-F`.
 *
 * @internal
 */
export const DECLARATION_AND_LOCAL_COMMANDS: ReadonlySet<string> = new Set([
  'declare',
  'typeset',
  'local',
]);

/**
 * The wrappers followed to find a declaration command written as an ordinary
 * command: `sh-analysis`'s defaults (which include `command`) plus Bash's
 * `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** A command argument paired with the word to resolve. */
interface OptionCandidate {
  /** The node to report if this argument is the matching option. */
  readonly report: ShellNode;
  /** The argument's word, or `undefined` when it is an operand. */
  readonly word: ShellNodeOf<'Word'> | undefined;
}

/** What {@link findFlagOptions} found: the matching option word and every option word of the command. */
interface FlagOptionMatch {
  /** The node to report for this matching option word. */
  readonly report: ShellNode;
  /** The resolved text of that option. */
  readonly text: string;
  /** The text of every option word before the first operand, in order (`['-g', '-A']`). */
  readonly options: readonly string[];
}

/**
 * Finds every word carrying the flag among a declaration command's
 * arguments. Each match shares the list of the command's option words.
 * Option processing stops at the first operand, at `--`, and at a word that
 * is not static, because what follows it may not be an option.
 */
function findFlagOptions(
  sourceCode: ShellSourceCode,
  flagPattern: RegExp,
  args: readonly OptionCandidate[],
): FlagOptionMatch[] {
  const matches: Pick<FlagOptionMatch, 'report' | 'text'>[] = [];
  const options: string[] = [];
  for (const { report: node, word } of args) {
    if (word === undefined) break;
    const text = resolveWordTextAtPosition(sourceCode, word);
    if (text === null || text === '--' || !/^[-+]./u.test(text)) break;
    options.push(text);
    if (flagPattern.test(text)) matches.push({ report: node, text });
  }
  return matches.map((match) => ({ ...match, options }));
}

/**
 * The arguments of a `DeclClause` as candidates. An option such as `-A` is an
 * `Assign` with no `name` and the option word as its `value`; an `Assign` that
 * has a `name` is an operand and contributes no word.
 */
function declClauseArgs(node: ShellNodeOf<'DeclClause'>): OptionCandidate[] {
  return node.args.map((assign) => {
    const word = assign.name === undefined ? assign.value : undefined;
    return { report: word ?? assign, word };
  });
}

/** Reports the selected matching option words of one command. */
function optionReporter(
  sourceCode: ShellSourceCode,
  flagPattern: RegExp,
  report: (node: ShellNode, command: string, options: readonly string[], text: string) => void,
  reportEveryOption: boolean,
): (command: string, args: readonly OptionCandidate[]) => void {
  return (command, args) => {
    const matches = findFlagOptions(sourceCode, flagPattern, args);
    for (const option of reportEveryOption ? matches : matches.slice(0, 1)) {
      report(option.report, command, option.options, option.text);
    }
  };
}

/**
 * Builds the listeners that call `report(node, command, options, text)` for each
 * `declare` / `typeset` (or each of `commands`) whose option cluster contains
 * `flag`: one letter, or a character class such as `[lu]` for either of two.
 *
 * @internal
 */
export function declarationFlagVisitor(
  context: TransparentWrappersBindingContext,
  flag: string,
  report: (node: ShellNode, command: string, options: readonly string[], text: string) => void,
  commands: ReadonlySet<string> = DECLARATION_COMMANDS,
  reportEveryOption = false,
): ShellRuleVisitor {
  const { sourceCode } = context;
  const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
  const flagPattern = new RegExp(`^-[a-zA-Z]*${flag}[a-zA-Z]*$`, 'u');
  const reportOptions = optionReporter(sourceCode, flagPattern, report, reportEveryOption);

  return {
    DeclClause(node) {
      const command = node.variant?.value;
      if (command === undefined || !commands.has(command)) return;
      reportOptions(command, declClauseArgs(node));
    },
    CallExpr(node) {
      const invoked = sourceCode.resolveInvokedCommand(node, {
        transparentWrappers,
      });
      if (invoked?.effective.static !== true) return;
      const command = invoked.effective.text;
      if (!commands.has(command)) return;
      // `chainIndices` index `node.args` directly, so slice before filtering.
      const operands = node.args
        .slice((invoked.chainIndices.at(-1) ?? 0) + 1)
        .map((word) => ({ report: word, word }));
      reportOptions(command, operands);
    },
  };
}
