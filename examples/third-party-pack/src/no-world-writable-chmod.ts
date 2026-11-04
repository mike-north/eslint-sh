/**
 * A rule built on `ShellSourceCode` helpers: it reports `chmod` granting write access to everyone
 * (`777`, `666`, `a+w`, `o+w`), including when `chmod` is run through a transparent wrapper such as
 * `sudo`. It reads every command once from `getCommandSites()` and asks each site which command
 * really runs (`resolveInvokedCommand`), instead of tracking wrappers and nesting by hand.
 *
 * Only static mode words are judged; a mode built from an expansion is unknowable and not reported.
 */
import { SHELL_LANGUAGE_ID } from './rule-types.js';
import type { PackRule } from './rule-types.js';

/** Numeric modes whose "other" digit includes the write bit (2, 3, 6, 7). */
const NUMERIC_WORLD_WRITABLE = /^[0-7]{0,2}[2367]$/u;
/** Symbolic modes adding write for others or all (`o+w`, `a+rw`, `ugo+w`, `+w` is umask-bound). */
const SYMBOLIC_WORLD_WRITABLE = /(?:^|,)(?:[ugo]*o[ugo]*|a)\+[rxXst]*w/u;

function isWorldWritable(mode: string): boolean {
  return NUMERIC_WORLD_WRITABLE.test(mode) || SYMBOLIC_WORLD_WRITABLE.test(mode);
}

export const noWorldWritableChmod: PackRule<'worldWritable'> = {
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow `chmod` that makes a path writable by everyone',
      url: 'https://example.invalid/shell-rule-pack/no-world-writable-chmod',
    },
    languages: [SHELL_LANGUAGE_ID],
    schema: [],
    messages: {
      worldWritable: '`chmod {{mode}}` makes the path writable by everyone.',
    },
  },
  create(context) {
    return {
      File() {
        for (const site of context.sourceCode.getCommandSites()) {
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
};
