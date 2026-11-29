/**
 * Bridges lint-word identity to faithful syntax for source-code methods.
 * ESLINT_SH_WORD_NODE rejects a missing source association; dynamic words
 * remain ordinary analysis results rather than errors.
 */
import { DashHdoc, Hdoc, WordHdoc } from 'sh-ast';
import { resolveWord as resolveSyntaxWord } from 'sh-analysis';
import type { ResolveWordOptions, WordResolution } from 'sh-analysis';
import type { ShellSourceCode } from './shell-source-code.js';
import { syntaxForNode, withoutCrlfCarriageReturn } from './syntax-view.js';
import type { ShellNodeOf } from './syntax-view.js';

const COMMAND_WORD: ResolveWordOptions = { context: 'command-argument' };
const WORD_WITHOUT_FILENAME_GENERATION: ResolveWordOptions = {
  context: 'command-argument',
  filenameGeneration: false,
};
const ASSIGNMENT_VALUE: ResolveWordOptions = {
  context: 'assignment-value',
  filenameGeneration: false,
};

/** Options supported by the analyzer for an unquoted position established by the lint tree. */
function optionsAtPosition(
  source: ShellSourceCode,
  word: ShellNodeOf<'Word'>,
  commandArgumentsOnly = false,
): ResolveWordOptions | undefined {
  const parent = source.getParent(word);
  if (parent?.type === 'CallExpr' && parent.args.includes(word)) return COMMAND_WORD;
  if (commandArgumentsOnly) return undefined;

  switch (parent?.type) {
    case 'Assign':
      if (parent.value !== word) return undefined;
      if (parent.name !== undefined) return ASSIGNMENT_VALUE;
      return source.getParent(parent)?.type === 'DeclClause' ? COMMAND_WORD : undefined;
    case 'ArrayElem':
      return parent.value === word && parent.index === undefined ? COMMAND_WORD : undefined;
    case 'BinaryTest':
    case 'UnaryTest':
    case 'TestClause':
    case 'ParenTest':
    case 'CaseClause':
    case 'CaseItem':
      return WORD_WITHOUT_FILENAME_GENERATION;
    case 'WordIter':
      return COMMAND_WORD;
    case 'Redirect':
      // A heredoc body or delimiter has quoting rules the analyzer cannot infer
      // from an isolated word. POSIX non-interactive redirections and Bash
      // here-strings suppress filename generation.
      if (parent.word !== word || parent.op === Hdoc || parent.op === DashHdoc) return undefined;
      return source.dialect === 'posix' ||
        (parent.op === WordHdoc && (source.dialect === 'bash' || source.dialect === 'bats'))
        ? WORD_WITHOUT_FILENAME_GENERATION
        : COMMAND_WORD;
    default:
      // In particular, arithmetic subscripts and parameter-expansion operands
      // cannot use a stand-alone unquoted word's escape rules.
      return undefined;
  }
}

/** Resolves a built-in rule's word using its original AST position. @internal */
export function resolveWordAtPosition(
  source: ShellSourceCode,
  word: ShellNodeOf<'Word'>,
): WordResolution {
  return resolveWord(word, optionsAtPosition(source, word));
}

/** The known text of a built-in rule's word at its original AST position. @internal */
export function resolveWordTextAtPosition(
  source: ShellSourceCode,
  word: ShellNodeOf<'Word'>,
): string | null {
  const result = resolveWordAtPosition(source, word);
  return result.static ? result.text : null;
}

/** Preserves the public helper's defaults and forwards explicit options verbatim. @internal */
export function resolvePublicWord(
  source: ShellSourceCode,
  word: ShellNodeOf<'Word'>,
  options?: ResolveWordOptions,
): WordResolution {
  return resolveWord(word, options ?? optionsAtPosition(source, word, true));
}

/**
 * Resolves a parsed lint Word using the upstream-shaped syntax associated with it.
 * The view supplies locations and selector fields; sh-analysis owns the word
 * interpretation. Fabricated or synthetic view nodes have no source syntax and
 * are rejected instead of being treated as known or unknown shell values.
 * A static word that ends a line of a CRLF file resolves without the line
 * terminator's carriage return, as it would on LF input.
 * @throws TypeError with `ESLINT_SH_WORD_NODE` for a word without original syntax.
 * @internal
 */
function resolveWord(word: ShellNodeOf<'Word'>, options?: ResolveWordOptions): WordResolution {
  const syntax = syntaxForNode(word);
  if (syntax?.Type !== 'Word') {
    throw Object.assign(
      new TypeError('resolveWord expects a parsed shell Word from this language adapter'),
      { code: 'ESLINT_SH_WORD_NODE' },
    );
  }
  return withoutCrlfCarriageReturn(syntax, resolveSyntaxWord(syntax, options));
}
