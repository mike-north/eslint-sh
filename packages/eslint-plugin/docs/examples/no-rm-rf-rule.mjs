/**
 * The complete "flag `rm -rf`" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`). Plain, directly-runnable JavaScript (no
 * compile step) — this file *is* the tutorial's rule-module code fence,
 * copy-paste-verbatim; `test/custom-rule-tutorial.test.ts` imports this
 * exact file (not a reconstruction) and asserts the markdown fence matches
 * it byte-for-byte, so the two can't silently drift.
 *
 * Built with `defineShellRule`, which declares `meta.languages: ['sh/sh']`
 * for it, so ESLint refuses to run the rule on a file of any other language.
 *
 * Built on the `:command` launch class from the selector cookbook
 * (`../selectors.md`) — `:command` matches every `CallExpr`, so `create()`
 * narrows further by inspecting the command word and its flag arguments,
 * exactly the pattern the cookbook's intro describes ("writing a rule as a
 * selector string rather than a `create()` full of manual type checks" —
 * here the selector does the node-type narrowing, `create()` only does the
 * domain-specific check).
 *
 * Flag words are resolved with `@eslint-sh/eslint-plugin`'s view-aware
 * `resolveWord` (backed by `sh-ast/analyze`) rather than a
 * hand-rolled scan: a word is only treated as a short-option cluster
 * when it is *statically* that string (bare or
 * quoted literal concatenations). Recursive (`r`/`R`) and force (`f`)
 * flags accumulate across words before `--`; uppercase `F` is not force.
 * Options are matched anywhere before `--`, GNU-style, even after operands.
 * This teaching example does not model long options or option precedence.
 * A word containing a `ParamExp`/`CmdSubst`/`ArithmExp`/
 * `ProcSubst` resolves to `{ static: false, reason }` (`'expansion'`,
 * `'tilde'`, `'glob'`, …) rather than being silently erased into a static
 * match — see `resolveWord`'s API docs. Importing
 * it from the plugin package (rather than `sh-ast/analyze` directly) means
 * a project that installs only `@eslint-sh/eslint-plugin` has everything
 * this rule needs, with no separate `sh-ast` install or npm-hoisting
 * reliance.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 * @see ../selectors.md — the `:command` launch class
 */
import { defineShellRule, resolveWord } from '@eslint-sh/eslint-plugin';

const noRmRf = defineShellRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow recursive-force `rm` invocations',
    },
    schema: [],
    messages: {
      rmRf: 'Avoid `rm -rf`; it silently deletes data with no confirmation. Prefer a scoped, reviewed removal.',
    },
  },
  create(context) {
    return {
      ':command'(node) {
        const args = node.args ?? [];
        const words = args.map((arg) => {
          const resolved = resolveWord(arg, { context: 'command-argument' });
          return resolved.static ? resolved.text : null;
        });

        if (words[0] !== 'rm') {
          return;
        }

        // `rm -- -rf` and `rm build -- -rf` are not `rm -rf` — everything
        // after a `--` end-of-options marker is an operand (a filename),
        // never a flag (POSIX Utility Syntax Guidelines, guideline 10).
        const endOfOptions = words.indexOf('--');
        const flagCandidates = words.slice(1, endOfOptions === -1 ? undefined : endOfOptions);

        // Only static short-option clusters contribute flags; operands,
        // long options, and unresolved words supply no evidence. Recursive
        // and force may occur in the same word or in separate words.
        const shortOptions = flagCandidates.filter(
          (word) => word !== null && /^-[a-zA-Z]+$/.test(word),
        );
        const hasRecursive = shortOptions.some((word) => /[rR]/.test(word));
        const hasForce = shortOptions.some((word) => word.includes('f'));
        const isRecursiveForce = hasRecursive && hasForce;

        if (isRecursiveForce) {
          context.report({ node, loc: node.loc, messageId: 'rmRf' });
        }
      },
    };
  },
});

export default noRmRf;
