/**
 * `sh/compat/no-negative-array-index`: reports negative indexed-array
 * subscripts written as a literal (`${arr[-1]}`, `arr[-2]=x`, `${#arr[-1]}`)
 * in files whose target shell lacks them, that is, Bash older than 4.3
 * (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 evaluates `-1` as the arithmetic value minus one and fails with
 * "bad array subscript", so the read yields nothing and the assignment is
 * refused. The message suggests the portable alternative: count from the
 * array length, `${arr[$((${#arr[@]}-1))]}`.
 *
 * The suggestion rewrites exactly a bare `${NAME[-N]}` read to
 * `${NAME[$((${#NAME[@]}-N))]}`. Negative subscripts count back from the
 * highest assigned index plus one, while `${#NAME[@]}` counts set elements,
 * so the two agree only for arrays without holes; the suggestion message says
 * so. Assignments and other expansion forms are reported without a suggestion.
 *
 * What is read: an `Index` that is a unary minus applied to a static decimal
 * integer, on a `ParamExp` or an `Assign`. A computed subscript such as
 * `-$n` is not a literal and is not reported, and neither is `-0`, which is
 * zero. A `ParamExp` or `Assign` subscript is read from the syntax tree, so
 * its operand can be any arithmetic node (`-(1)` holds a parenthesized one);
 * only a plain word is resolved.
 *
 * Unsetting an element (`unset arr[-1]`, quoted or not) is reported from the
 * `unset` command's operand text, since the parser keeps that operand as an
 * ordinary word; option words (`-v`) never match an element name.
 */
import { Minus } from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import { isShellNode } from '../../language/syntax-view.js';
import type { ShellNode } from '../../language/syntax-view.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with: `negativeIndex` for the report and
 * `useArrayLength` for its suggestion.
 *
 * @internal
 */
export type NoNegativeArrayIndexMessageId = 'negativeIndex' | 'useArrayLength';

/** A bare negative-subscript read, the only shape the suggestion rewrites. */
const BARE_READ = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\[\s*-\s*(\d+)\s*\]\}$/u;

/**
 * The wrappers followed to find an `unset` command: `sh-ast/analyze`'s
 * defaults (which include `command`) plus Bash's `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** An `unset` operand naming an element by a literal negative subscript. */
const UNSET_NEGATIVE = /^[A-Za-z_][A-Za-z0-9_]*\[\s*-\s*\d+\s*\]$/u;

/**
 * The `sh/compat/no-negative-array-index` rule module.
 *
 * @internal
 */
export const noNegativeArrayIndex = createCompatRule<NoNegativeArrayIndexMessageId>({
  name: 'compat/no-negative-array-index',
  feature: 'negativeArrayIndex',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    docs: {
      description:
        'Disallow negative array subscripts (`${arr[-1]}`) when the target shell lacks them',
    },
    messages: {
      negativeIndex:
        'Negative array subscripts need {{required}}, but this file targets {{target}}. Count from the length instead, for example `${arr[$((${#arr[@]}-1))]}`.',
      useArrayLength:
        'Replace with `${{{name}}[$((${#{{name}}[@]}-{{n}}))]}` (the two differ only for an array with unset elements).',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;

    /** Whether `index` is a unary minus on a static decimal integer. */
    function isNegativeLiteral(index: unknown): boolean {
      if (!isShellNode(index) || index.type !== 'UnaryArithm' || index.op !== Minus) return false;
      const operand = index.x;
      // The operand may be any arithmetic node (`-(1)` holds a ParenArithm);
      // only a Word can be resolved, and `-0` is zero, not a negative index.
      if (!isShellNode(operand) || operand.type !== 'Word') return false;
      const digits = sourceCode.resolveWordText(operand) ?? '';
      return /^\d+$/u.test(digits) && /[1-9]/u.test(digits);
    }

    return {
      CallExpr(node: ShellNode) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers: TRANSPARENT_WRAPPERS,
        });
        if (invoked?.effective.static !== true || invoked.effective.text !== 'unset') return;
        // `chainIndices` index `node.args` directly, so slice before filtering.
        const args: readonly unknown[] = Array.isArray(node.args) ? node.args : [];
        for (const word of args.slice((invoked.chainIndices.at(-1) ?? 0) + 1).filter(isShellNode)) {
          // An unquoted `a[-1]` holds a glob bracket, so it is not "static"; its
          // written text is what names the element.
          const text = sourceCode.resolveWordText(word) ?? sourceCode.getText(word);
          if (text === '--') continue;
          if (UNSET_NEGATIVE.test(text) && /[1-9]/u.test(text)) {
            context.report({ node: word, messageId: 'negativeIndex', data: { ...gate } });
          }
        }
      },
      ParamExp(node: ShellNode) {
        if (!isNegativeLiteral(node.index)) return;
        const match = BARE_READ.exec(sourceCode.getText(node));
        context.report({
          node,
          messageId: 'negativeIndex',
          data: { ...gate },
          suggest:
            match === null
              ? []
              : [
                  {
                    messageId: 'useArrayLength',
                    data: { name: match[1], n: match[2] },
                    fix: (fixer) =>
                      fixer.replaceText(
                        node,
                        `\${${match[1]}[$((\${#${match[1]}[@]}-${match[2]}))]}`,
                      ),
                  },
                ],
        });
      },
      Assign(node: ShellNode) {
        if (!isNegativeLiteral(node.index)) return;
        context.report({ node, messageId: 'negativeIndex', data: { ...gate } });
      },
    };
  },
});
