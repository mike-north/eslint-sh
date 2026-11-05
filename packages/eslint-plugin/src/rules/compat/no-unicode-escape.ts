/**
 * `sh/compat/no-unicode-escape`: reports the `\uXXXX` and `\UXXXXXXXX`
 * escapes in a `$'…'` string in files whose target shell does not decode
 * them to UTF-8. The minimum Bash depends on the code point:
 *
 * - Bash 4.1 and older leave every such escape as literal text, with no
 *   error: Bash 4.2 is the first release that decodes them;
 * - the Bash 4.2 release writes a code point from U+0080 to U+00FF as a
 *   single Latin-1 byte even in a UTF-8 locale (observed: `e9` for U+00E9,
 *   where UTF-8 is `c3 a9`), while every other code point is UTF-8. Bash 4.3
 *   is the first release that writes them all as UTF-8.
 *
 * The message suggests the portable alternative: write the character's
 * UTF-8 bytes as octal escapes, which every Bash decodes in `$'…'` (for
 * example `$'\303\251'` for U+00E9). Under `dialect: "posix"` the parser
 * reads `$'…'` as a literal `$` followed by an ordinary single-quoted string,
 * as dash does, so there is no `$'…'` string to report; the gate's
 * `posix: false` records that POSIX sh does not decode these escapes.
 *
 * What is read: a `$'…'` string's text, scanned as Bash decodes it: `\\` is a
 * backslash, `\cX` is one control character (so in `\cu00e9` the `u`
 * belongs to `\c`), and `\u` takes one to four hex digits, `\U` one to
 * eight. A `\u` with no hex digit after it is literal text. Plain `'…'`
 * and `"…"` strings do not decode escapes and are not read. The report is on
 * the whole string, once per string.
 */
import { createMultiFeatureCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with: `unicodeEscape` when the target leaves
 * the escape undecoded, `unicodeEscapeLatin1` when it decodes it to a
 * Latin-1 byte.
 *
 * @internal
 */
export type NoUnicodeEscapeMessageId = 'unicodeEscape' | 'unicodeEscapeLatin1';

/** One unicode escape found in a `$'…'` string. */
interface UnicodeEscape {
  /** The escape as written, such as `\u00e9`. */
  readonly text: string;
  /** The code point it names. */
  readonly codePoint: number;
}

/** The backslash that starts every escape. */
const BACKSLASH = '\\';

/** The unicode escapes of a `$'…'` string's text, in order. */
function unicodeEscapes(text: string): UnicodeEscape[] {
  const found: UnicodeEscape[] = [];
  let index = 0;
  while (index < text.length) {
    if (text[index] !== BACKSLASH) {
      index++;
      continue;
    }
    const letter = text[index + 1];
    if (letter === 'c') {
      index += 3;
      continue;
    }
    const maxDigits = letter === 'u' ? 4 : letter === 'U' ? 8 : 0;
    if (maxDigits === 0) {
      index += 2;
      continue;
    }
    const digits = /^[0-9A-Fa-f]+/u.exec(text.slice(index + 2, index + 2 + maxDigits))?.[0];
    if (digits === undefined) {
      index += 2;
      continue;
    }
    const length = 2 + digits.length;
    found.push({ text: text.slice(index, index + length), codePoint: parseInt(digits, 16) });
    index += length;
  }
  return found;
}

/** Whether a code point is one the Bash 4.2 release writes as a Latin-1 byte. */
function isLatin1Upper(codePoint: number): boolean {
  return codePoint >= 0x80 && codePoint <= 0xff;
}

/**
 * The UTF-8 bytes of `codePoint` as octal escapes (`\303\251`), or
 * `undefined` for a value that is not a Unicode scalar value.
 */
function octalBytes(codePoint: number): string | undefined {
  if (codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return undefined;
  const bytes = new TextEncoder().encode(String.fromCodePoint(codePoint));
  return [...bytes].map((byte) => BACKSLASH + byte.toString(8).padStart(3, '0')).join('');
}

/**
 * The `sh/compat/no-unicode-escape` rule module.
 *
 * @internal
 */
export const noUnicodeEscape = createMultiFeatureCompatRule<NoUnicodeEscapeMessageId>({
  name: 'compat/no-unicode-escape',
  features: ['unicodeEscape', 'unicodeEscapeLatin1'],
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow `\\u`/`\\U` escapes in `$'…'` strings when the target shell does not decode them to UTF-8",
    },
    messages: {
      unicodeEscape:
        "`{{escape}}` in `$'…'` needs {{required}}, but this file must support {{target}}, which leaves it as literal text. Write the UTF-8 bytes as octal escapes instead, for example `$'{{octal}}'`.",
      unicodeEscapeLatin1:
        "`{{escape}}` in `$'…'` needs {{required}}, but this file must support {{target}}, which writes U+0080 to U+00FF as a single Latin-1 byte, not UTF-8. Write the UTF-8 bytes as octal escapes instead, for example `$'{{octal}}'`.",
    },
  },
  create(context, gates) {
    const escapeGate = gates.get('unicodeEscape');
    const latin1Gate = gates.get('unicodeEscapeLatin1');
    return {
      SglQuoted(node) {
        if (!node.dollar) return;
        const escapes = unicodeEscapes(node.value);
        const latin1 = escapes.find((escape) => isLatin1Upper(escape.codePoint));
        // The escape the message names, and the gate it needs: a Latin-1
        // escape needs the newer release, so it decides when present.
        const shown = latin1 ?? escapes.at(0);
        const gate = latin1 === undefined ? escapeGate : latin1Gate;
        if (shown === undefined || gate === undefined) return;
        const messageId: NoUnicodeEscapeMessageId =
          escapeGate === undefined ? 'unicodeEscapeLatin1' : 'unicodeEscape';
        context.report({
          node,
          messageId,
          data: {
            ...gate,
            escape: shown.text,
            octal: octalBytes(shown.codePoint) ?? '\\NNN',
          },
        });
      },
    };
  },
});
