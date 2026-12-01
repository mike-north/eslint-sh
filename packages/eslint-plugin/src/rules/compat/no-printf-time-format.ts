/**
 * `sh/compat/no-printf-time-format`: reports `printf`'s `%(fmt)T` date
 * format in files whose target shell lacks it, that is, Bash older than 4.2
 * (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 4.1 rejects the directive with "invalid format character", so
 * nothing is printed. The message suggests the portable alternative for the
 * current time: `date '+fmt'`, which takes the same `strftime` format.
 *
 * The rule reads the first format field of a `printf` invocation, after
 * optional `-v name` and `--` operands. A destination Bash rejects (such as
 * `a[1][2]`) stops `printf` before it reads the format, so nothing is
 * reported. A destination that is not known, separate (`-v "$name"`) or
 * attached to a literal `-v` (`"-v$name"`), is assumed to be valid. It scans exact text and known
 * literal edges for directives, honoring `%%`, flags, width and precision.
 * The report points to the format word.
 */
import { describeWordAtPosition, isSingleField } from '../../language/word-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import {
  canStartBashBuiltinDestination,
  isBashBuiltinDestination,
} from './bash-builtin-destination.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoPrintfTimeFormatMessageId = 'printfTime';

/**
 * The wrappers followed to find the `printf` command: `sh-analysis`'s
 * defaults (which include `command`) plus Bash's `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** A conversion's flags, width and precision, as `printf` accepts them. */
const DIRECTIVE_PREFIX = /^[-+ #0']*(?:\d+|\*)?(?:\.(?:\d+|\*)?)?/u;

/**
 * The `strftime` format of the first `%(fmt)T` directive in a `printf`
 * format string, or `undefined` when it has none.
 */
function timeFormatIn(format: string): string | undefined {
  for (let index = 0; index < format.length; index++) {
    if (format[index] !== '%') continue;
    if (format[index + 1] === '%') {
      index++;
      continue;
    }
    const rest = format.slice(index + 1);
    const prefix = DIRECTIVE_PREFIX.exec(rest)?.[0] ?? '';
    const afterPrefix = rest.slice(prefix.length);
    if (!afterPrefix.startsWith('(')) continue;
    const close = afterPrefix.indexOf(')');
    if (close !== -1 && afterPrefix[close + 1] === 'T') return afterPrefix.slice(1, close);
  }
  return undefined;
}

/**
 * The `sh/compat/no-printf-time-format` rule module.
 *
 * @internal
 */
export const noPrintfTimeFormat = createCompatRule<NoPrintfTimeFormatMessageId>({
  name: 'compat/no-printf-time-format',
  feature: 'printfTimeFormat',
  meta: {
    type: 'problem',
    docs: {
      description: "Disallow `printf`'s `%(fmt)T` date format when the target shell lacks it",
    },
    messages: {
      printfTime:
        "`printf '%({{format}})T'` needs {{required}}, but this file must support {{target}}. For the current time, run `date '+{{format}}'` instead.",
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
        if (invoked?.effective.static !== true || invoked.effective.text !== 'printf') return;
        // `chainIndices` index `node.args` directly, so slice before filtering.
        const words = node.args
          .slice((invoked.chainIndices.at(-1) ?? 0) + 1)
          .map((word) => ({ word, facts: describeWordAtPosition(sourceCode, word) }))
          .filter(({ facts }) => facts.fields.max !== 0);
        let index = 0;
        const first = words.at(0)?.facts.resolution;
        if (first?.static && first.text === '-v') {
          const destination = words.at(1)?.facts;
          if (destination === undefined || !isSingleField(destination)) return;
          if (
            destination.resolution.static &&
            !isBashBuiltinDestination(destination.resolution.text)
          )
            return;
          index = 2;
        } else if (first?.static && first.text.startsWith('-v')) {
          if (!isBashBuiltinDestination(first.text.slice(2))) return;
          index = 1;
        } else if (first !== undefined && !first.static) {
          // An expanded word with a literal `-v` prefix is an attached
          // destination: Bash takes the rest of the field as the variable
          // name. Expect the format next only when the known edges can
          // belong to a variable name or an array member.
          const facts = words[0].facts;
          const name = facts.knownPrefix.slice(2);
          if (
            isSingleField(facts) &&
            facts.knownPrefix.startsWith('-v') &&
            ((/^(?:[A-Za-z_][A-Za-z0-9_]*)?$/u.test(name) &&
              /^[A-Za-z0-9_]*$/u.test(facts.knownSuffix)) ||
              (canStartBashBuiltinDestination(name) && facts.knownSuffix.endsWith(']')))
          )
            index = 1;
        }
        const option = words.at(index)?.facts.resolution;
        if (option?.static && option.text === '--') index++;
        const entry = words.at(index);
        if (entry === undefined || !isSingleField(entry.facts)) return;
        const { word, facts } = entry;
        const text = facts.resolution.static ? facts.resolution.text : facts.knownPrefix;
        let format = timeFormatIn(text);
        if (
          format === undefined &&
          facts.features.every((feature) => feature === 'locale' || feature === 'tilde')
        ) {
          // The exact format can depend on encoding or a tilde directory.
          // Recognize the directive in the literal suffix of that format.
          format = timeFormatIn(facts.knownSuffix);
        }
        if (format === undefined) return;
        context.report({ node: word, messageId: 'printfTime', data: { ...gate, format } });
      },
    };
  },
});
