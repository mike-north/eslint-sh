/**
 * Bridges lint-word identity to faithful syntax for source-code methods.
 * ESLINT_SH_WORD_NODE rejects a missing source association; dynamic words
 * remain ordinary analysis results rather than errors.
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
 * @internal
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
