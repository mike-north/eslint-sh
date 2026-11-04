/**
 * The TypeScript example rule from "Reading nodes" (`../reading-nodes.md`).
 * `test/reading-nodes-doc.test.ts` asserts the page's code fence matches this
 * file byte-for-byte, type-checks it against the package's published
 * declarations, and runs it, with its fix, through a real `eslint` `Linter`.
 *
 * It reports an `rm` argument that is a lone, unquoted variable (`rm -rf $dir`)
 * and quotes it. Every field it reads is typed by `ShellNode`: narrowing on
 * `type` is the only thing between a listener's node and its fields.
 *
 * @see ../reading-nodes.md — the page this rule backs
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';

const noUnquotedRmVariable = defineShellRule({
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: { description: 'require the variable operands of `rm` to be quoted' },
    schema: [],
    messages: {
      unquoted: 'Quote `${{name}}`: unquoted, it is split and globbed before `rm` runs.',
    },
  },
  create(context) {
    return {
      CallExpr(node) {
        // A listener receives any `ShellNode`; narrowing on `type` gives `args`, `assigns`, ….
        if (node.type !== 'CallExpr') return;
        if (context.sourceCode.getCommandName(node) !== 'rm') return;

        // `args` is always an array of `Word`s (the command word first), never null.
        for (const word of node.args.slice(1)) {
          // A `Word` is a list of parts; a lone `$name` is a single `ParamExp` part.
          const [part] = word.parts;
          if (word.parts.length !== 1 || part.type !== 'ParamExp') continue;

          context.report({
            node: word,
            messageId: 'unquoted',
            // `param` is optional: a `ParamExp` with no name (rare) has no `param` child.
            data: { name: part.param?.value ?? '' },
            // `word.range` is the tuple ESLint's fixer methods take, so it needs no cast.
            fix: (fixer) => [
              fixer.insertTextBeforeRange(word.range, '"'),
              fixer.insertTextAfterRange(word.range, '"'),
            ],
          });
        }
      },
    };
  },
});

export default noUnquotedRmVariable;
