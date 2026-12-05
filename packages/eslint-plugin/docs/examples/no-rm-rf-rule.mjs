import { defineShellRule } from '@eslint-sh/eslint-plugin';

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
      File() {
        for (const site of context.sourceCode.getCommandInventory().commands) {
          const { effective, chainIndices } = site.resolveInvokedCommand();
          const index = chainIndices.at(-1);
          if (index === undefined || (!effective.static && chainIndices.length > 1)) continue;

          const facts = site.argvFacts.at(index);
          if (facts?.resolution !== effective) continue;

          const text = effective.static ? effective.text : undefined;
          const name = facts.basename.known
            ? facts.basename.text
            : text?.slice(text.lastIndexOf('/') + 1);
          const command = site.node.args.at(index);
          if (name !== 'rm' || !command) continue;

          const words = site.argv.slice(index + 1).map((word) => (word.static ? word.text : null));

          // `rm -- -rf` and `rm build -- -rf` are not `rm -rf` — everything
          // after a `--` end-of-options marker is an operand (a filename),
          // never a flag (POSIX Utility Syntax Guidelines, guideline 10).
          const endOfOptions = words.indexOf('--');
          const flagCandidates = words.slice(0, endOfOptions === -1 ? undefined : endOfOptions);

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
            context.report({ node: command, messageId: 'rmRf' });
          }
        }
      },
    };
  },
});

export default noRmRf;
