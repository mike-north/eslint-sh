/**
 * The "report on an operator" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 6). Plain, directly-runnable
 * JavaScript; `test/custom-rule-tutorial.test.ts` imports this exact file and
 * asserts the tutorial's code fence matches it byte-for-byte.
 *
 * It reports `A && B || C`, which reads like if-then-else but is not: `C`
 * also runs when `A` succeeds and `B` fails. The report sits on the `&&`
 * itself. The lint view has no operator positions, so the rule reads the
 * original sh-ast record with `getSyntax` and converts its byte position
 * `OpPos` to ESLint coordinates with `getIndexFromSyntaxPos` and
 * `getLocFromSyntaxPos`.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';

const noAndOrAsIf = defineShellRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow `A && B || C` used as if-then-else',
    },
    schema: [],
    messages: {
      andOr: '`A && B || C` is not if-then-else: C also runs when B fails. Use `if A; then B; else C; fi`.',
    },
  },
  create(context) {
    const { sourceCode } = context;

    /** The two-character operator a `BinaryCmd` record's `OpPos` points at. */
    const operatorOf = (binaryCmd) => {
      const start = sourceCode.getIndexFromSyntaxPos(binaryCmd.OpPos);
      return sourceCode.text.slice(start, start + 2);
    };

    return {
      BinaryCmd(node) {
        // `a && b || c` parses as `(a && b) || c`: the `||` command's left
        // statement holds the `&&` command.
        const or = sourceCode.getSyntax(node);
        const and = or.X?.Cmd;
        if (operatorOf(or) !== '||' || and?.Type !== 'BinaryCmd' || operatorOf(and) !== '&&') {
          return;
        }

        const start = sourceCode.getIndexFromSyntaxPos(and.OpPos);
        context.report({
          loc: {
            start: sourceCode.getLocFromSyntaxPos(and.OpPos),
            end: sourceCode.getLocFromIndex(start + 2),
          },
          messageId: 'andOr',
        });
      },
    };
  },
});

export default noAndOrAsIf;
