/** Bridges custom-rule analysis from ESLint view identity back to faithful syntax. *
 * ESLINT_SH_WORD_NODE rejects a missing source association; unresolved shell words remain ordinary analysis results.
 */
import { resolveWord as resolveSyntaxWord } from 'sh-ast/analyze';
import type { ResolveWordOptions, WordResolution } from 'sh-ast/analyze';
import { syntaxForNode, withoutCrlfCarriageReturn } from './syntax-view.js';
import type { ShellNodeOf } from './syntax-view.js';

/**
 * Resolves a parsed lint Word using the upstream-shaped syntax associated with it.
 * The view supplies locations and selector fields; sh-ast/analyze owns the word
 * interpretation. Fabricated or synthetic view nodes have no source syntax and
 * are rejected instead of being treated as known or unknown shell values.
 * A static word that ends a line of a CRLF file resolves without the line
 * terminator's carriage return, as it would on LF input.
 * @throws TypeError with `ESLINT_SH_WORD_NODE` for a word without original syntax.
 * @public
 */
export function resolveWord(
  word: ShellNodeOf<'Word'>,
  options?: ResolveWordOptions,
): WordResolution {
  const syntax = syntaxForNode(word);
  if (syntax?.Type !== 'Word') {
    throw Object.assign(
      new TypeError('resolveWord expects a parsed shell Word from this language adapter'),
      { code: 'ESLINT_SH_WORD_NODE' },
    );
  }
  return withoutCrlfCarriageReturn(syntax, resolveSyntaxWord(syntax, options));
}
