/**
 * `sh/compat/no-wait-n`: reports `wait -n` in files whose target shell lacks
 * it, that is, Bash older than 4.3 (macOS's stock `/bin/bash` is 3.2) and
 * POSIX sh.
 *
 * Bash 4.2 and older reject `-n` as an invalid option and return 2 at once,
 * so a job pool that throttles itself with `wait -n` stops waiting and runs
 * every job together. The message suggests the portable alternative: keep
 * each job's `$!` and wait for one job at a time with `wait "$pid"`, which
 * returns that job's exit status.
 *
 * What is read: a `wait` command (after transparent wrappers such as
 * `builtin`) whose option words, up to the first operand or `--`, include a
 * cluster containing `n` (`-n`, `-fn`). The value after a `-p` cluster
 * (Bash 5.1's `wait -p var`) is its operand, not an option. The report is on
 * the option word.
 */
import { describeWordAtPosition, isSingleField } from '../../language/word-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import type { ShellNodeOf } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import { isBashBuiltinDestination } from './bash-builtin-destination.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoWaitNMessageId = 'waitNext';

/**
 * The wrappers followed to find the `wait` command: `sh-analysis`'s
 * defaults (which include `command`) plus Bash's `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/**
 * The `sh/compat/no-wait-n` rule module.
 *
 * @internal
 */
export const noWaitN = createCompatRule<NoWaitNMessageId>({
  name: 'compat/no-wait-n',
  feature: 'waitNext',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow `wait -n` when the target shell lacks it',
    },
    messages: {
      waitNext:
        '`wait -n` needs {{required}}, but this file must support {{target}}. Wait for one job at a time instead: keep each job\'s `$!` and run `wait "$pid"`, which returns that job\'s exit status.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
    return {
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers,
        });
        if (invoked?.effective.static !== true || invoked.effective.text !== 'wait') return;
        // `chainIndices` index `node.args` directly, so slice before filtering.
        const words = node.args
          .slice((invoked.chainIndices.at(-1) ?? 0) + 1)
          .map((word) => ({ word, facts: describeWordAtPosition(sourceCode, word) }))
          .filter(({ facts }) => facts.fields.max !== 0);
        let nextOption: ShellNodeOf<'Word'> | undefined;
        options: for (let index = 0; index < words.length; index++) {
          const { word, facts } = words[index];
          if (!facts.resolution.static || !isSingleField(facts)) break;
          const { text } = facts.resolution;
          if (!text.startsWith('-') || text === '-' || text === '--') break;
          for (let flag = 1; flag < text.length; flag++) {
            if (text[flag] === 'n') {
              nextOption ??= word;
              continue;
            }
            if (text[flag] === 'p') {
              const attached = text.slice(flag + 1);
              if (attached === '') {
                const destination = words.at(++index)?.facts;
                if (destination === undefined) return;
                // The next source word could supply the destination and more
                // fields (such as --). Keep any -n already encountered.
                if (!isSingleField(destination)) break options;
                if (
                  destination.resolution.static &&
                  !isBashBuiltinDestination(destination.resolution.text)
                )
                  return;
              } else if (!isBashBuiltinDestination(attached)) {
                return;
              }
              break;
            }
            if (text[flag] !== 'f') return;
          }
        }
        if (nextOption !== undefined) {
          context.report({ node: nextOption, messageId: 'waitNext', data: { ...gate } });
        }
      },
    };
  },
});
