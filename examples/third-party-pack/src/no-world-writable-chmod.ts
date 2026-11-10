/**
 * A rule built on `ShellSourceCode` helpers: it reports `chmod` granting write access to everyone
 * (`777`, `666`, `a+w`, `o+w`), including when `chmod` is run through a transparent wrapper such as
 * `sudo`. It reads every command once from `getCommandInventory().commands` and asks each site which command
 * really runs (`resolveInvokedCommand`), instead of tracking wrappers and nesting by hand.
 *
 * Only static mode words are judged; a mode built from an expansion is unknowable and not reported.
 * Numeric modes of any length and symbolic `+`/`=` clauses for others or all are judged; a clause
 * with no "who" (`+w`) depends on the umask and is not.
 *
 * This policy checks represented, statically identified commands. Opaque executable
 * syntax is outside that named-command scope; no-dynamic-invocation reports those
 * inventory limits when a project requires execution completeness.
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';

/**
 * Numeric modes whose last ("other") digit includes the write bit (2, 3, 6, 7). Any number of
 * leading digits is allowed: `0777` and `1777` (sticky) are as writable as `777`, and `0002` is
 * writable although every digit before the last is zero.
 */
const NUMERIC_WORLD_WRITABLE = /^[0-7]*[2367]$/u;
/**
 * Symbolic clauses that give write to others or to all: `o+w`, `a+rw`, `ugo+w`, `o=w`, `a=rwx`.
 * A clause with no "who" (`+w`) is bound by the umask and is deliberately not judged, nor is
 * `a-w` or `go-w`, which remove write.
 */
const SYMBOLIC_WORLD_WRITABLE = /(?:^|,)(?:[ugo]*o[ugo]*|a)[+=][rxXst]*w/u;

function isWorldWritable(mode: string): boolean {
  return NUMERIC_WORLD_WRITABLE.test(mode) || SYMBOLIC_WORLD_WRITABLE.test(mode);
}

/** Reports chmod modes that grant write access to other users. @public */
export const noWorldWritableChmod = defineShellRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow `chmod` that makes a path writable by everyone',
      url: 'https://example.invalid/shell-rule-pack/no-world-writable-chmod',
    },
    schema: [],
    messages: {
      worldWritable: '`chmod {{mode}}` makes the path writable by everyone.',
    },
  },
  create(context) {
    return {
      File() {
        for (const site of context.sourceCode.getCommandInventory().commands) {
          const resolution = site.resolveInvokedCommand();
          const { effective, chainIndices } = resolution;
          if (!effective.static || effective.text !== 'chmod') continue;

          // `chainIndices` locates chmod's own word within the site's argv, after any wrappers.
          const chmodIndex = chainIndices.at(-1);
          if (chmodIndex === undefined) continue;
          const operands = site.argv.slice(chmodIndex + 1);
          const mode = operands.find((word) => word.static && !word.text.startsWith('-'));
          if (mode?.static && isWorldWritable(mode.text)) {
            context.report({
              node: site.node,
              messageId: 'worldWritable',
              data: { mode: mode.text },
            });
          }
        }
      },
    };
  },
});
