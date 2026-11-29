/**
 * Shared detection of `shopt -s NAME`, for the compat rules that gate one
 * `shopt` option (`lastpipe`, `globstar`).
 *
 * What is read: a `shopt` command (after transparent wrappers such as
 * `builtin`) whose option words, up to the first operand, include `-s`
 * (possibly inside a cluster such as `-sq`). Its operands are the option
 * names it turns on. `shopt -u` turns options off (so does a `-u` beside the
 * `-s`), `shopt -o` names `set -o` options, and an operand that is not a
 * static word cannot be read, so none of those count.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import type { ShellNode } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import type { ShellRuleContext, ShellRuleVisitor } from '../define-shell-rule.js';

/**
 * The wrappers followed to find the `shopt` command: `sh-analysis`'s
 * defaults (which include `command`) plus Bash's `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/**
 * Builds the listeners that call `report(word)` for each operand word of a
 * `shopt -s` command whose static text is `option`.
 *
 * @internal
 */
export function shoptEnableVisitor<MessageIds extends string>(
  context: ShellRuleContext<[], MessageIds>,
  option: string,
  report: (word: ShellNode) => void,
): ShellRuleVisitor {
  const { sourceCode } = context;
  const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
  return {
    CallExpr(node) {
      const invoked = sourceCode.resolveInvokedCommand(node, {
        transparentWrappers,
      });
      if (invoked?.effective.static !== true || invoked.effective.text !== 'shopt') return;
      // `chainIndices` index `node.args` directly, so slice before filtering.
      const words = node.args.slice((invoked.chainIndices.at(-1) ?? 0) + 1);

      let enables = false;
      let disables = false;
      let namesShellOptions = false;
      let index = 0;
      for (; index < words.length; index++) {
        const text = resolveWordTextAtPosition(sourceCode, words[index]);
        if (text === null || !/^-./u.test(text)) break;
        if (text === '--') {
          index++;
          break;
        }
        enables ||= text.includes('s');
        disables ||= text.includes('u');
        namesShellOptions ||= text.includes('o');
      }
      if (!enables || disables || namesShellOptions) return;

      for (const word of words.slice(index)) {
        if (resolveWordTextAtPosition(sourceCode, word) === option) report(word);
      }
    },
  };
}
