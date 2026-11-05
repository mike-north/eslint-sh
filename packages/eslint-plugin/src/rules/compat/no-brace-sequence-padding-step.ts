/**
 * `sh/compat/no-brace-sequence-padding-step`: reports a brace sequence that
 * is zero-padded (`{01..10}`) or stepped (`{1..10..2}`, `{a..e..2}`) in
 * files whose target shell lacks those forms, that is, Bash older than 4.0
 * (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Neither form is an error on Bash 3.2, which is what makes them easy to
 * miss. Bash 3.2 expands `{01..03}` to `1 2 3`, dropping the padding, and
 * leaves `{1..9..4}` as that literal word, so the script carries on with
 * different words. POSIX sh has no brace expansion at all, so under a POSIX
 * target every sequence stays literal (a plain `{1..3}` too, which this rule
 * does not report: only the Bash 4.0 additions are in its scope). The
 * message suggests the portable alternative: count in a `while` loop and
 * format with `printf`.
 *
 * What is read: the parser keeps a brace sequence as literal text inside a
 * word, so the rule scans the literal parts of words that the shell
 * brace-expands. A sequence is a `{` and `}` with nothing but the sequence
 * between them (so `{01..03,x}`, a comma list, is not one), where:
 *
 * - the endpoints are both integers (an optional sign and digits) or both
 *   single ASCII letters, with an optional third `..` field that is an
 *   integer step: that makes it stepped, for either kind of endpoint;
 * - integer endpoints are padded when either has more than one digit and
 *   starts with `0` after an optional `-` (`01`, `00`, `-01`, `1..03`; `0`,
 *   `-0` and `+01` are not).
 *
 * Anything that is not a sequence in Bash 4.0 and newer is left alone:
 * `{a..c}` and `{1..3}` (no padding, no step, the same on every Bash),
 * mixed endpoints (`{a..5..2}`), a variable endpoint (`{01..$n}`, which the
 * shell never expands), an unterminated or malformed one (`{01..}`), and a
 * `{` or `}` that is quoted or backslash-escaped, since quoted text is a
 * separate part of the word and an escape is skipped when scanning.
 *
 * Only words that are brace-expanded are read: command words and arguments,
 * `for`/`select` lists, the elements of an array literal without an index,
 * and the operands of `declare`, `local`, `export` and `readonly`. Not read,
 * because the shell does no brace expansion there: a plain assignment
 * (`a={01..03}`), a `case` subject or pattern, the operands of `[[ ]]`,
 * here-strings and here-documents, and parameter-expansion words. A
 * redirection target is not read either: a sequence yields several words
 * there, which is an "ambiguous redirect" error on every Bash. The report is
 * on the whole word, once per word.
 */
import { createCompatRule } from './create-compat-rule.js';
import type { ShellNode } from '../../language/syntax-view.js';

/**
 * Message ids this rule reports with: `padded` for a zero-padded sequence on
 * a Bash that expands it without the padding, `stepped` for a stepped one on
 * a Bash that leaves it literal, and `posix` for either under a POSIX target.
 *
 * @internal
 */
export type NoBraceSequencePaddingStepMessageId = 'padded' | 'stepped' | 'posix';

/** What makes a sequence need Bash 4.0. */
type SequenceKind = 'padded' | 'stepped';

/** One brace sequence found in a word. */
interface Sequence {
  /** The sequence as written, braces included, such as `{01..03}`. */
  readonly text: string;
  readonly kind: SequenceKind;
}

/** The sequence between braces: two endpoints and an optional step. */
const SEQUENCE = /^([+-]?\d+|[A-Za-z])\.\.([+-]?\d+|[A-Za-z])(?:\.\.([+-]?\d+))?$/u;

/**
 * An integer endpoint with leading zeros, which Bash 4.0 pads to. A `+` sign
 * does not count: Bash 5.3 expands `{+01..3}` as `1 2 3`, as 3.2 does.
 */
const ZERO_PADDED = /^-?0\d+$/u;

/** An integer endpoint. */
const INTEGER = /^[+-]?\d+$/u;

/**
 * `text` with every backslash escape (the backslash and the character it
 * quotes) replaced by `\0`, which no sequence contains, so an escaped brace
 * cannot open or close a sequence and an escape inside one disqualifies it.
 */
function maskEscapes(text: string): string {
  let masked = '';
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '\\') {
      masked += '\0\0';
      index++;
    } else {
      masked += text[index];
    }
  }
  return masked;
}

/**
 * The first brace sequence in the literal text `text` that needs Bash 4.0,
 * or `undefined`. Innermost brace pairs are the only candidates, which is
 * where Bash finds a sequence, including one nested in a comma list
 * (`{x,{01..03}}`).
 */
function findSequence(text: string): Sequence | undefined {
  const masked = maskEscapes(text);
  for (const pair of masked.matchAll(/\{([^{}]*)\}/gu)) {
    const match = SEQUENCE.exec(pair[1]);
    if (match === null) continue;
    const [, start, end] = match;
    const integers = INTEGER.test(start) && INTEGER.test(end);
    const letters = !INTEGER.test(start) && !INTEGER.test(end);
    if (!integers && !letters) continue;
    const written = text.slice(pair.index, pair.index + pair[0].length);
    // A third `..` field is the step (SEQUENCE has already checked its form).
    if (match[0].split('..').length === 3) return { text: written, kind: 'stepped' };
    if (integers && (ZERO_PADDED.test(start) || ZERO_PADDED.test(end))) {
      return { text: written, kind: 'padded' };
    }
  }
  return undefined;
}

/**
 * Whether the shell brace-expands `word`, a `Word` node whose parent is
 * `parent`. This is the complete list of such positions; anything not named
 * here is exempt.
 */
function isBraceExpanded(
  word: ShellNode,
  parent: ShellNode | undefined,
  grandparent: ShellNode | undefined,
): boolean {
  switch (parent?.type) {
    case 'CallExpr':
    case 'WordIter':
      return true;
    // An array literal element; a keyed element (`[k]=v`) is assigned like a
    // variable and is not expanded.
    case 'ArrayElem':
      return parent.index === undefined && parent.value === word;
    // A declaration's operands are arguments to the builtin, so both a bare
    // one and the value of `NAME=value` are expanded; a plain assignment is
    // not.
    case 'Assign':
      return grandparent?.type === 'DeclClause';
    default:
      return false;
  }
}

/**
 * The `sh/compat/no-brace-sequence-padding-step` rule module.
 *
 * @internal
 */
export const noBraceSequencePaddingStep = createCompatRule<NoBraceSequencePaddingStepMessageId>({
  name: 'compat/no-brace-sequence-padding-step',
  feature: 'braceSequencePaddingStep',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow zero-padded (`{01..10}`) and stepped (`{1..10..2}`) brace sequences when the target shell lacks them',
    },
    messages: {
      padded:
        '`{{sequence}}` needs {{required}}, but this file targets {{target}}, which expands it without the zero padding. Count in a loop and format with `printf` instead, for example `i=1; while [ "$i" -le 3 ]; do printf \'%02d\\n\' "$i"; i=$((i + 1)); done`.',
      stepped:
        '`{{sequence}}` needs {{required}}, but this file targets {{target}}, which leaves it as that literal word. Count in a loop instead, for example `i=1; while [ "$i" -le 9 ]; do echo "$i"; i=$((i + 4)); done`.',
      posix:
        '`{{sequence}}` needs {{required}}, but this file targets {{target}}, which has no brace expansion and leaves it as that literal word. Count in a loop and format with `printf` instead, for example `i=1; while [ "$i" -le 3 ]; do printf \'%02d\\n\' "$i"; i=$((i + 1)); done`.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    const posix = sourceCode.dialect === 'posix';
    return {
      Word(node) {
        const parent = sourceCode.getParent(node);
        const grandparent = parent === undefined ? undefined : sourceCode.getParent(parent);
        if (!isBraceExpanded(node, parent, grandparent)) return;
        for (const part of node.parts) {
          if (part.type !== 'Lit') continue;
          const sequence = findSequence(part.value);
          if (sequence === undefined) continue;
          context.report({
            node,
            messageId: posix ? 'posix' : sequence.kind,
            data: { ...gate, sequence: sequence.text },
          });
          return;
        }
      },
    };
  },
});
