/**
 * The complete "flag `rm -rf`" custom rule from the custom-rule tutorial
 * (`docs/custom-rule-tutorial.md`). This file is the single source of
 * truth for the tutorial's rule module: the tutorial's code fence is a
 * byte-for-byte copy of this file's body, and
 * `custom-rule-tutorial.test.ts` asserts that equality on every run, so the
 * doc cannot silently drift from the rule it teaches.
 *
 * Built on the `:command` launch class from the selector cookbook
 * (`docs/selectors.md`) — `:command` matches every `CallExpr`, so
 * `create()` narrows further by inspecting the command word and its flag
 * arguments, exactly the pattern the cookbook's intro describes ("writing a
 * rule as a selector string rather than a `create()` full of manual type
 * checks" — here the selector does the node-type narrowing, `create()`
 * only does the domain-specific check).
 *
 * @see ../../docs/custom-rule-tutorial.md — the tutorial this rule backs
 * @see ../../docs/selectors.md — the `:command` launch class
 *
 * The region between the `tutorial:start`/`tutorial:end` markers below is
 * quoted verbatim (byte-for-byte, markers stripped) in the tutorial's code
 * fence; `custom-rule-tutorial.test.ts` reads both this file and the
 * tutorial and asserts they're identical.
 */
// tutorial:start
import type { ShNode } from 'sh-ast';

interface RuleContext {
  report(descriptor: { node: ShNode; loc?: ShNode['loc']; messageId: string }): void;
}

const noRmRf = {
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow `rm -rf`/`rm -fr` invocations',
    },
    schema: [],
    messages: {
      rmRf: 'Avoid `rm -rf`; it silently deletes data with no confirmation. Prefer a scoped, reviewed removal.',
    },
  },
  create(context: RuleContext) {
    return {
      ':command'(node: ShNode) {
        const args = (node.args as ShNode[] | undefined) ?? [];
        const words = args.map((arg) => {
          const parts = (arg.parts as ShNode[] | undefined) ?? [];
          return parts.map((part) => (part.type === 'Lit' ? String(part.value) : '')).join('');
        });

        if (words[0] !== 'rm') {
          return;
        }

        const isRecursiveForce = words
          .slice(1)
          .some(
            (word) =>
              /^-[a-z]*r[a-z]*f[a-z]*$/i.test(word) || /^-[a-z]*f[a-z]*r[a-z]*$/i.test(word),
          );

        if (isRecursiveForce) {
          context.report({ node, loc: node.loc, messageId: 'rmRf' });
        }
      },
    };
  },
};

export default noRmRf;
// tutorial:end
