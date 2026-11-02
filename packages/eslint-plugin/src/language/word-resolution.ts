/** Bridges custom-rule analysis from ESLint view identity back to faithful syntax. */
import { resolveWord as resolveSyntaxWord } from 'sh-ast/analyze';
import type { ResolveWordOptions, WordResolution } from 'sh-ast/analyze';
import { syntaxForNode } from './syntax-view.js';
import type { ShellNode } from './syntax-view.js';

/**
 * Resolves a parsed lint Word using the upstream-shaped syntax associated with it.
 * The view supplies locations and selector fields; sh-ast/analyze owns the word
 * interpretation. Fabricated or synthetic view nodes have no source syntax and
 * are rejected instead of being treated as known or unknown shell values.
 * @public
 */
export function resolveWord(word: ShellNode, options?: ResolveWordOptions): WordResolution {
  const syntax = syntaxForNode(word);
  if (syntax?.Type !== 'Word') {
    throw new TypeError('resolveWord expects a parsed shell Word from this language adapter');
  }
  return resolveSyntaxWord(syntax, options);
}
