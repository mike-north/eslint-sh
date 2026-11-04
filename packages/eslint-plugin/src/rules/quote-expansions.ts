/**
 * `sh/quote-expansions`: reports an unquoted parameter expansion (`$var`,
 * `${var}`, `$@`) or command substitution (`$(…)`, `` `…` ``) in a word the
 * shell word-splits and pathname-expands.
 *
 * An unquoted expansion in such a word is split on `IFS` and each piece is
 * glob-matched against the filesystem, so `rm $file` with
 * `file='my notes.txt'` removes two files. Quoting the expansion
 * (`rm "$file"`) keeps its result one word, which is almost always the intent.
 *
 * The rule decides from the expansion's position alone:
 *
 * - **Reported positions** (the word list contexts): command words and
 *   arguments of a simple command (including a declaration's bare operands
 *   such as `local $x`), the words of a `for`/`select … in` list, unkeyed
 *   array literal elements, and redirection targets other than here-documents
 *   (here-strings included, since bash before 4.4 split them).
 * - **Exempt positions**, by construction: every other place a word can occur
 *   (`[[ ]]` operands, assignment values and keyed array elements
 *   (`arr=([k]=$v)`), `case` subjects and patterns,
 *   arithmetic, here-document delimiters and bodies), an expansion that is a
 *   part inside double quotes, and an expansion nested inside another
 *   parameter expansion (`${a:-$b}`, judged as the outer one).
 * - **Exempt expansions**: the specials that always expand to one word with no
 *   glob characters (`$#`, `$?`, `$$`, `$!`, `$-`) and length expansions
 *   (`${#var}`).
 *
 * - **zsh**: under `dialect: "zsh"`, parameter expansions are not reported,
 *   because zsh neither splits nor globs an unquoted parameter by default.
 *   Command substitutions still report there, since zsh does split them. A
 *   zsh script that enables `SH_WORD_SPLIT` or `GLOB_SUBST` is not detected.
 *
 * Only the syntactic position counts: the rule does no dataflow, so
 * `n=3; seq $n` reports even though `$n` cannot split. Each report carries a
 * suggestion that wraps the one expansion in double quotes; it is never an
 * autofix, because a script may rely on the splitting (for example
 * `$CFLAGS` holding several flags), and only its author can say so.
 */
import { DashHdoc, Hdoc } from 'sh-ast/analyze';
import { isShellNode } from '../language/syntax-view.js';
import type { ShellNode } from '../language/syntax-view.js';
import { createRule } from './create-rule.js';
import { messageExcerpt } from '../language/line-breaks.js';

/** The registry name of this rule (`sh/quote-expansions` in a user's config). */
const RULE_NAME = 'quote-expansions';

/**
 * Message ids this rule reports with: `unquotedExpansion` for the problem,
 * `wrapInQuotes` for its suggestion.
 *
 * @internal
 */
export type QuoteExpansionsMessageId = 'unquotedExpansion' | 'wrapInQuotes';

/**
 * Special parameters whose expansion is always a single word with no glob
 * characters: the argument count, exit status, shell and background PIDs,
 * and the option-flag letters. Positional and named parameters are not here:
 * their values are arbitrary text.
 */
const SINGLE_WORD_SPECIALS: ReadonlySet<string> = new Set(['#', '?', '$', '!', '-']);

/** Redirection operators that introduce a here-document (`<<`, `<<-`). */
const HEREDOC_OPERATORS: ReadonlySet<unknown> = new Set([Hdoc, DashHdoc]);

/**
 * Whether the parameter expansion `node` always yields one word: a length
 * expansion (`${#var}`, `${#arr[@]}`), or a bare single-word special
 * (`$?`, `${#}`) with no operator that could substitute other text.
 */
function isSingleWordParamExp(node: ShellNode): boolean {
  if (node.length === true) {
    return true;
  }
  const param = node.param;
  const name = isShellNode(param) ? param.value : undefined;
  return (
    typeof name === 'string' &&
    SINGLE_WORD_SPECIALS.has(name) &&
    node.exp === undefined &&
    node.repl === undefined &&
    node.slice === undefined &&
    node.index === undefined
  );
}

/**
 * The declaration utilities whose `NAME=value` operands are assignments. Under
 * `dialect: "bash"` the parser gives them a declaration node with `Assign`
 * children; under `dialect: "posix"` it leaves them as ordinary commands, so
 * the same operand arrives as a plain argument word and is recognized by
 * {@link isAssignmentOperand} instead.
 */
const DECLARATION_UTILITIES: ReadonlySet<string> = new Set([
  'export',
  'readonly',
  'local',
  'declare',
  'typeset',
]);

/** The literal start of an assignment operand: a variable name and `=`. */
const ASSIGNMENT_PREFIX = /^[A-Za-z_][A-Za-z0-9_]*=/u;

/**
 * Whether `word`, an argument of the plain command `callExpr`, is the
 * `NAME=value` operand of a declaration utility written directly as the
 * command (`local x=$y` parsed as a plain command). Its value is assigned, not
 * split, exactly as in the declaration node the bash dialect produces; a bare
 * operand (`local $names`) is not an assignment and still reports.
 */
function isAssignmentOperand(word: ShellNode, callExpr: ShellNode): boolean {
  const args = callExpr.args as readonly ShellNode[];
  if (args.indexOf(word) < 1) {
    return false;
  }
  const command = (args[0].parts as readonly ShellNode[])[0];
  const [first] = word.parts as readonly ShellNode[];
  return (
    (args[0].parts as readonly ShellNode[]).length === 1 &&
    command.type === 'Lit' &&
    DECLARATION_UTILITIES.has(command.value as string) &&
    first.type === 'Lit' &&
    ASSIGNMENT_PREFIX.test(first.value as string)
  );
}

/**
 * Whether `word`, a `Word` node whose parent is `parent`, is in a position the
 * shell word-splits and pathname-expands. This is the complete list of such
 * positions; anything not named here is exempt.
 */
function isSplitWord(word: ShellNode, parent: ShellNode | undefined): boolean {
  switch (parent?.type) {
    // Command words and arguments, except a declaration utility's assignment
    // operand; also each element of a `for`/`select` list.
    case 'CallExpr':
      return !isAssignmentOperand(word, parent);
    case 'WordIter':
      return true;
    // A plain array literal element (`arr=($x)`). A keyed element
    // (`arr=([k]=$x)`) is assigned like a variable, without splitting.
    case 'ArrayElem':
      return parent.index === undefined && parent.value === word;
    // A bare declaration operand (`local $x`, `export $names`) is an ordinary
    // argument to the builtin; an assignment value (`local x=$y`) is not split.
    case 'Assign':
      return parent.naked === true && parent.value === word;
    // A redirection target, except a here-document's delimiter and body.
    case 'Redirect':
      return !HEREDOC_OPERATORS.has(parent.op) && parent.word === word;
    default:
      return false;
  }
}

/**
 * The `sh/quote-expansions` rule module.
 *
 * @internal
 */
export const quoteExpansions = createRule<[], QuoteExpansionsMessageId>({
  name: RULE_NAME,
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require double quotes around parameter expansions and command substitutions in words the shell splits and globs',
    },
    hasSuggestions: true,
    schema: [],
    messages: {
      unquotedExpansion:
        'Unquoted `{{expansion}}` undergoes field splitting on `IFS` and pathname expansion. Quote it unless the splitting is intended.',
      wrapInQuotes: 'Wrap `{{expansion}}` in double quotes.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    // zsh splits command substitutions but not parameters (absent
    // `SH_WORD_SPLIT`/`GLOB_SUBST`), so only `CmdSubst` is checked there.
    const checkParamExp = sourceCode.dialect !== 'zsh';

    /**
     * Reports `node` (a `ParamExp` or `CmdSubst`) when it is a direct,
     * unquoted part of a word in a split position. A part inside `"…"` has a
     * `DblQuoted` parent instead of the `Word`, so it never matches here.
     */
    function check(node: ShellNode): void {
      const word = sourceCode.getParent(node);
      if (word?.type !== 'Word' || !isSplitWord(word, sourceCode.getParent(word))) {
        return;
      }
      if (node.type === 'ParamExp' && isSingleWordParamExp(node)) {
        return;
      }
      const expansion = sourceCode.text.slice(node.range[0], node.range[1]);
      // Inside double quotes, POSIX leaves a backquoted substitution containing
      // `"` undefined, and `\` changes meaning; such a substitution is reported
      // without a suggestion rather than with one that may change behavior.
      const quotable = !(node.backquotes === true && /["\\]/.test(expansion));
      context.report({
        node,
        messageId: 'unquotedExpansion',
        data: { expansion: messageExcerpt(expansion) },
        suggest: quotable
          ? [
              {
                messageId: 'wrapInQuotes',
                data: { expansion: messageExcerpt(expansion) },
                fix: (fixer) => fixer.replaceText(node, `"${expansion}"`),
              },
            ]
          : [],
      });
    }

    return checkParamExp ? { ParamExp: check, CmdSubst: check } : { CmdSubst: check };
  },
});
