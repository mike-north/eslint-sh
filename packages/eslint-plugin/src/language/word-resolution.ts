/**
 * Bridges lint-word identity to faithful syntax for source-code methods.
 * ESLINT_SH_WORD_NODE rejects a missing source association; dynamic words
 * remain ordinary analysis results rather than errors.
 */
import { DashHdoc, Hdoc, WordHdoc } from 'sh-ast';
import { describeWord, resolveWord as resolveSyntaxWord } from 'sh-analysis';
import type {
  DescribeWordOptions,
  ResolveWordOptions,
  WordFacts,
  WordResolution,
} from 'sh-analysis';
import type { ShellDialect } from './shell-language-options.js';
import type { ShellSourceCode } from './shell-source-code.js';
import { syntaxForNode, withoutCrlfCarriageReturn } from './syntax-view.js';
import type { ShellNodeOf } from './syntax-view.js';

/** Bats shares Bash expansion rules. @internal */
export function analysisDialect(dialect: ShellDialect): DescribeWordOptions['dialect'] {
  return dialect === 'bats' ? 'bash' : dialect;
}

/** A word whose expansion occupies exactly one argv position. @internal */
export function isSingleField({ fields }: WordFacts): boolean {
  return fields.min === 1 && fields.max === 1;
}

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
  if (parent?.type === 'Redirect' && (parent.op === Hdoc || parent.op === DashHdoc)) {
    // An isolated word does not establish a heredoc's quoting rules.
    return { filenameGeneration: false, braceExpansion: false };
  }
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
      // POSIX non-interactive redirections and Bash here-strings suppress filename generation.
      if (parent.word !== word) return undefined;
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
function resolveWordAtPosition(source: ShellSourceCode, word: ShellNodeOf<'Word'>): WordResolution {
  return describeWordAtPosition(source, word).resolution;
}

/** Describes a built-in rule's word at its original AST position. @internal */
export function describeWordAtPosition(
  source: ShellSourceCode,
  word: ShellNodeOf<'Word'>,
): WordFacts {
  const parent = source.getParent(word);
  if (parent?.type === 'CallExpr') {
    const observed = source.getCommandArgumentFacts(parent)?.[parent.args.indexOf(word)];
    if (observed !== undefined) return observed;
  }
  const syntax = originalWord(word);
  return withLfWordFacts(
    syntax,
    describeWord(syntax, {
      ...optionsAtPosition(source, word),
      dialect: analysisDialect(source.dialect),
    }),
  );
}

/** Quote removal for a function declaration's parser-provided literal name. @internal */
export function resolveFunctionName(
  source: ShellSourceCode,
  name: ShellNodeOf<'Lit'>,
): string | null {
  if (source.dialect !== 'zsh') return name.value;
  const part = syntaxForNode(name);
  if (part?.Type !== 'Lit') return null;
  const result = resolveSyntaxWord(
    { Type: 'Word', Parts: [part] },
    {
      context: 'command-argument',
      dialect: analysisDialect(source.dialect),
      filenameGeneration: false,
      braceExpansion: false,
    },
  );
  return result.static ? result.text : null;
}

/** Projects word facts into the same CRLF view as the word resolver. @internal */
export function withLfWordFacts(
  syntax: Parameters<typeof withoutCrlfCarriageReturn>[0],
  facts: WordFacts,
): WordFacts {
  const suffix = withoutCrlfCarriageReturn(syntax, { static: true, text: facts.knownSuffix });
  if (!suffix.static || suffix.text === facts.knownSuffix) return facts;
  const basename = facts.basename.known ? facts.basename.text.slice(0, -1) : '';
  const removedOnlyLiteral = suffix.text === '' && !facts.resolution.static;
  return {
    ...facts,
    resolution: withoutCrlfCarriageReturn(syntax, facts.resolution),
    fields:
      suffix.text === '' && !facts.quoted
        ? { min: 0, max: facts.resolution.static ? 0 : facts.fields.max }
        : removedOnlyLiteral
          ? { ...facts.fields, min: 0 }
          : facts.fields,
    knownPrefix: facts.resolution.static ? suffix.text : facts.knownPrefix,
    knownSuffix: suffix.text,
    basename: basename === '' ? { known: false } : { known: true, text: basename },
  };
}

/** The known text of a built-in rule's word at its original AST position. @internal */
export function resolveWordTextAtPosition(
  source: ShellSourceCode,
  word: ShellNodeOf<'Word'>,
): string | null {
  const result = resolveWordAtPosition(source, word);
  return result.static ? result.text : null;
}

/** Preserves the public helper's context defaults using the source dialect. @internal */
export function resolvePublicWord(
  source: ShellSourceCode,
  word: ShellNodeOf<'Word'>,
  options?: ResolveWordOptions,
): WordResolution {
  return resolveWord(word, {
    ...(options ?? optionsAtPosition(source, word, true)),
    dialect: analysisDialect(source.dialect),
  });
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
function resolveWord(word: ShellNodeOf<'Word'>, options: DescribeWordOptions): WordResolution {
  const syntax = originalWord(word);
  return withoutCrlfCarriageReturn(syntax, resolveSyntaxWord(syntax, options));
}

function originalWord(word: ShellNodeOf<'Word'>) {
  const syntax = syntaxForNode(word);
  if (syntax?.Type !== 'Word') {
    throw Object.assign(
      new TypeError('resolveWord expects a parsed shell Word from this language adapter'),
      { code: 'ESLINT_SH_WORD_NODE' },
    );
  }
  return syntax;
}
