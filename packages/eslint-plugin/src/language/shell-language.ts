/** Adapts upstream parsing and diagnostics to ESLint's synchronous Language contract. */
import {
  LangBash,
  LangBats,
  LangError,
  LangMirBSDKorn,
  LangPOSIX,
  LangZsh,
  ParseError,
  parseWithPositionsSync,
  ShParseMaxDepthError,
  type ParseOptions,
} from 'sh-ast';
import type { File, FileError, Language, OkParseResult, ParseResult } from '@eslint/core';
import { ShAnalyzeMaxDepthError } from 'sh-ast/analyze';
import { buildCommandSiteIndex } from './command-resolution.js';
import { firstDroppedTextIndex } from './end-of-input-marker.js';
import { nonShellFileError } from './non-shell-file-guard.js';
import { findParseDepthViolation, type ParseDepthViolation } from './parse-depth-guard.js';
import { matchesSelectorClass as matchesShellSelectorClass } from './selector-classes.js';
import { ShellSourceCode } from './shell-source-code.js';
import { SourceCoordinates } from './source-coordinates.js';
import { adaptSyntaxFile, shellVisitorKeys } from './syntax-view.js';
import type { ShellFile, ShellNode } from './syntax-view.js';
import {
  normalizeShellLanguageOptions,
  validateShellLanguageOptions,
  type NormalizedShellLanguageOptions,
  type ShellDialect,
  type ShellLanguageOptions,
} from './shell-language-options.js';

/** Configuration labels map to exact upstream constants; no shell-version policy is added to parsing. */
const DIALECT_VARIANTS: Readonly<Record<ShellDialect, number>> = {
  bash: LangBash,
  posix: LangPOSIX,
  mksh: LangMirBSDKorn,
  bats: LangBats,
  zsh: LangZsh,
};

/** ESLint declares mutable visitor arrays; give it its own copy of the shared consumer relationships. */
const mutableShellVisitorKeys: Record<string, string[]> = Object.fromEntries(
  Object.entries(shellVisitorKeys).map(([type, keys]) => [type, [...keys]]),
);

/**
 * Strip the exact upstream filename/position prefix ESLint renders separately.
 * Upstream formats saturated line/column components as `?`; the source byte
 * offset can still provide an exact UTF-16 location independently of that text.
 */
function stripPositionPrefix(message: string, filename: string): string {
  const escaped = filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return message.replace(new RegExp(`^${escaped}:(?:\\d+|\\?):(?:\\d+|\\?):\\s*`), '');
}

/**
 * Starts the message of a parse failure that is not a syntax error: the parser
 * runtime aborted or the bridge to it failed, so nothing is known about the
 * input. A syntax error never carries it. ESLint itself puts `Parsing error: `
 * in front of every message a language returns from `parse`; this prefix is
 * what tells the two kinds apart after that, for users and for tooling such as
 * the corpus soak.
 */
const PARSER_RUNTIME_FAILURE_PREFIX =
  'eslint-sh parser runtime failure (not a syntax error in this file): ';

/**
 * The fatal message for text {@link findParseDepthViolation} refused, at the
 * position where the limit was first exceeded. A refusal is not a runtime
 * failure: the parser never ran, and the reason is a property of this text.
 */
function depthViolationError(violation: ParseDepthViolation, source: string): FileError {
  const { line, column } = new SourceCoordinates(source).atIndex(violation.index);
  const limit = String(violation.limit);
  const message = {
    nesting: `This file nests too deeply for the shell parser: its estimated nesting depth passes ${limit} here. eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Reduce the nesting, for example by moving inner parts into functions or variables.`,
    chain: `This file nests too deeply for the shell parser: one chain passes ${limit} links here (arithmetic operators, \`elif\` branches, \`!\`, \`time\` or \`coproc\` prefixes, or function headers with no body of their own). eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Split the chain, for example into several statements or a \`case\`.`,
    'comment-run': `This file has more than ${limit} consecutive comment lines, counting from the first comment line of the run to here. Blank lines between them do not end the run. The shell parser recurses once per comment line in such a run, so eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Break the run with a statement, such as \`:\` on its own line, or split the file.`,
  }[violation.kind];
  return { message, line, column };
}

/**
 * The fatal message for a file `enumerateCommands` refuses. Rules reach that
 * analysis through {@link buildCommandSiteIndex}, and an exception thrown from a
 * rule ends the whole ESLint run, so the refusal has to happen here, while one
 * file can still fail on its own. There is no position: the analysis reports
 * only that the limit was passed.
 */
function analysisDepthError(error: ShAnalyzeMaxDepthError): FileError {
  return {
    message: `This file nests too deeply for eslint-sh's command analysis: it passes ${String(error.maxDepth)} levels, with each \`elif\` counting as one. eslint-sh refuses to lint it rather than report on only part of it. Reduce the nesting, for example by turning a long \`elif\` chain into a \`case\`, or by moving inner parts into functions.`,
    line: 1,
    column: 1,
  };
}

/**
 * Whether `error` is V8's stack overflow, which reading a parse can still hit
 * on input the depth guards did not predict.
 */
function isStackOverflow(error: unknown): error is RangeError {
  return error instanceof RangeError && error.message.includes('Maximum call stack size exceeded');
}

/**
 * Whether a stack overflow unwound through the WASM parser, as opposed to the
 * JavaScript that reads its finished result. Only the first harms the parser:
 * see {@link parserLostTo}. Without a trace to read (`Error.stackTraceLimit`
 * can be 0) the answer is yes: wrongly stopping costs one run, and wrongly
 * continuing risks a crash.
 */
function overflowedInsideParser(error: RangeError): boolean {
  const stack = error.stack ?? '';
  return !stack.includes('\n') || /wasm-function\[|wasm:\/\//u.test(stack);
}

/**
 * The file whose parse overflowed the stack inside the WASM parser, once one
 * has. `sh-ast` keeps one parser instance per thread and offers no way to
 * replace it, and the parser can crash on later, ordinary files after such an
 * overflow. So from then on no file in this thread reaches the parser, and each
 * says why instead of risking that.
 */
let parserLostTo: string | undefined;

/** The fatal message for the file whose parse just cost this thread its parser. */
function parserLostError(): FileError {
  return {
    message: `${PARSER_RUNTIME_FAILURE_PREFIX}this file nests too deeply for the shell parser, which ran out of call stack (Maximum call stack size exceeded) and cannot be reused, so eslint-sh parses no more files in this process. Reduce the nesting, for example by moving inner parts into functions or variables.`,
    line: 1,
    column: 1,
  };
}

/** The fatal message for a file that was not parsed because an earlier one cost this thread its parser. */
function parserAlreadyLostError(path: string): FileError {
  return {
    message: `${PARSER_RUNTIME_FAILURE_PREFIX}this file was not parsed, because the shell parser ran out of call stack on ${path} earlier in this process and cannot be reused. Reduce the nesting in that file or exclude it, then run eslint again.`,
    line: 1,
    column: 1,
  };
}

/** Preserve actual syntax positions while converting byte offsets into this source's UTF-16 diagnostics. */
function toFileError(error: unknown, source: string): FileError {
  if (isStackOverflow(error)) {
    // The parser finished: only reading its result ran out of stack, so it is
    // still sound and later files can use it.
    return {
      message: `${PARSER_RUNTIME_FAILURE_PREFIX}this file nests too deeply for eslint-sh to read its parse: it ran out of call stack (Maximum call stack size exceeded). Reduce the nesting, for example by moving inner parts into functions or variables.`,
      line: 1,
      column: 1,
    };
  }
  if (error instanceof ParseError || error instanceof LangError) {
    const filename =
      typeof error.Filename === 'string'
        ? error.Filename
        : new TextDecoder('utf-8', { fatal: true }).decode(error.Filename);
    const location =
      error.Pos.IsValid && !error.Pos.IsRecovered
        ? new SourceCoordinates(source).fromByteOffset(error.Pos.Offset)
        : { line: 1, column: 1 };
    return {
      message: stripPositionPrefix(error.message, filename),
      line: location.line,
      column: location.column,
    };
  }
  // Bridge/input failures carry no asserted syntax position. The fallback is an ESLint presentation policy.
  const detail = error instanceof Error ? error.message : String(error);
  return { message: `${PARSER_RUNTIME_FAILURE_PREFIX}${detail}`, line: 1, column: 1 };
}

/**
 * The fatal parse error for a source in which the parser drops text at a U+0080, at that
 * character, or `undefined` when nothing is dropped. Checked before parsing so a silently
 * truncated tree never reaches the rules. A U+0080 the parser reads as an ordinary character
 * (inside a quoted-delimiter heredoc body, after a backslash) is not an error; one the parser
 * rejects (inside quotes or an expansion) is reported by the parser itself.
 */
function endOfInputMarkerError(source: string, options: ParseOptions): FileError | undefined {
  const index = firstDroppedTextIndex(source, options);
  if (index === undefined) return undefined;
  const location = new SourceCoordinates(source).atIndex(index);
  return {
    message: 'the character U+0080 is not supported: the parser reads it as end of input',
    line: location.line,
    column: location.column,
  };
}

/**
 * `ShellLanguage` — the `@eslint/core` `Language` implementation for shell
 * scripts. Registered by the plugin as `languages.sh`, so consumers select
 * it via `language: "sh/sh"`.
 *
 * Implements `matchesSelectorClass` (the six launch esquery selector
 * classes — see `./selector-classes.js`), so rules and end users can write
 * class-based selectors (`:command`, `:loop`, `:conditional`, `:expansion`,
 * `:quoted`, `:function`) against shell trees. The `SourceCode` directive
 * members (`getDisableDirectives`, `getInlineConfigNodes`,
 * `applyInlineConfig`) are implemented on `ShellSourceCode` itself; see
 * shell-source-code.ts.
 *
 * @public
 */
export class ShellLanguage implements Language {
  readonly fileType = 'text' as const;
  readonly lineStart = 1 as const;
  readonly columnStart = 1 as const;
  readonly nodeTypeKey: string = 'type';
  readonly visitorKeys: Record<string, string[]> = mutableShellVisitorKeys;
  readonly defaultLanguageOptions: ShellLanguageOptions = { dialect: 'bash' };

  /**
   * Validates `languageOptions.dialect` (must be one of the five supported
   * dialects, if present), `languageOptions.shellVersion` (must be a
   * string matching the `MAJOR[.MINOR]` numeric shape, if present), and
   * `languageOptions.directivePrefix` (must be a valid directive-comment
   * label, if present). Unknown keys are silently ignored, per the
   * `Language` contract. See `shell-language-options.ts`'s
   * `validateShellLanguageOptions` for the full rationale.
   */
  validateLanguageOptions(languageOptions: ShellLanguageOptions): void {
    validateShellLanguageOptions(languageOptions);
  }

  /**
   * Resolves `dialect` to its default (`"bash"`) when unset and attaches a
   * `toJSON()` method with a fixed key order, so that ESLint's config
   * caching (keyed off serializing `languageOptions`) is stable regardless
   * of the key order a user's config happened to use. See
   * `shell-language-options.ts`'s `normalizeShellLanguageOptions`.
   */
  normalizeLanguageOptions(languageOptions: ShellLanguageOptions): NormalizedShellLanguageOptions {
    return normalizeShellLanguageOptions(languageOptions);
  }

  /**
   * `@eslint/core`'s esquery hook: lets a selector's leading `:` "class"
   * (e.g. `:command` in `CallExpr[args.0.parts.0.value='jq']` isn't even
   * needed there, but `:loop :command` is) match a whole family of node
   * types instead of one literal type name. Delegates to
   * `./selector-classes.js`'s `SELECTOR_CLASS_NODE_TYPES` table for the six
   * launch classes; `ancestry` is unused today because none of the six launch
   * classes need ancestor context, but the parameter is accepted to match
   * `Language.matchesSelectorClass`'s signature exactly.
   */
  matchesSelectorClass(className: string, node: ShellNode, _ancestry: ShellNode[]): boolean {
    return matchesShellSelectorClass(className, node);
  }

  /**
   * Parses `file.body` (guaranteed to be a `string`, since `fileType` is
   * `"text"`) with one synchronous parse and its original-position snapshot,
   * mapping the result to
   * the `{ok: true, ast}` / `{ok: false, errors}` shape `Language.parse` is
   * required to return. Never throws — parse failures are reported as
   * fatal lint messages, per the `Language` contract.
   *
   * A file whose extension marks it as a known non-shell source type (for
   * example `.js` or `.json`) is never shell-parsed: it fails with a single
   * diagnostic explaining that a `language: 'sh/sh'` config entry without
   * `files` reached it, and how to scope that entry. A source in which
   * the parser silently drops text at a U+0080 fails at that character; a
   * U+0080 the parser reads as an ordinary character does not.
   *
   * A file too deep for the parser or for command analysis fails here too, with
   * a message that says so, so that one file can never end the run for the rest.
   * Once the parser has run out of call stack inside its own code, it is not used
   * again in this process, and each later file fails with a message naming the
   * file that caused it.

   */
  parse(file: File, context: { languageOptions: ShellLanguageOptions }): ParseResult<ShellFile> {
    const misappliedError = nonShellFileError(file.path);
    if (misappliedError !== undefined) {
      return { ok: false, errors: [misappliedError] };
    }

    const text = file.body as string;
    const dialect: ShellDialect = context.languageOptions.dialect ?? 'bash';
    const parseOptions: ParseOptions = {
      Variant: DIALECT_VARIANTS[dialect],
      Filename: file.path,
      KeepComments: true,
    };

    // sh-ast's own depth guard misses some forms (issue #220); refuse those
    // before the text reaches the parser at all.
    const violation = findParseDepthViolation(text);
    if (violation !== undefined) {
      return { ok: false, errors: [depthViolationError(violation, text)] };
    }

    if (parserLostTo !== undefined) {
      return { ok: false, errors: [parserAlreadyLostError(parserLostTo)] };
    }

    try {
      const unsupported = endOfInputMarkerError(text, parseOptions);
      if (unsupported !== undefined) {
        return { ok: false, errors: [unsupported] };
      }
      const parsed = parseWithPositionsSync(text, parseOptions);
      const ast = adaptSyntaxFile(parsed.File, text, parsed.Positions);
      buildCommandSiteIndex(ast);
      return { ok: true, ast };
    } catch (error) {
      if (error instanceof ShAnalyzeMaxDepthError) {
        return { ok: false, errors: [analysisDepthError(error)] };
      }
      if (error instanceof ShParseMaxDepthError) {
        // sh-ast's own guard, on the rare form it counts higher than ours.
        const violation = { kind: 'nesting', limit: error.maxDepth, index: 0 } as const;
        return { ok: false, errors: [depthViolationError(violation, text)] };
      }
      if (isStackOverflow(error) && overflowedInsideParser(error)) {
        parserLostTo = file.path;
        return { ok: false, errors: [parserLostError()] };
      }
      return { ok: false, errors: [toFileError(error, text)] };
    }
  }

  /**
   * Creates the `ShellSourceCode` ESLint uses to run rules against `ast`.
   * `context.languageOptions` is ESLint's already-normalized copy (see
   * `packages/eslint-plugin/test/language-options.test.ts` and
   * `eslint`'s `Config#finalize`, which replaces `languageOptions` with
   * `normalizeLanguageOptions`'s return value before either `parse` or
   * `createSourceCode` is called) — `directivePrefix` is therefore always
   * present, but `?? 'eslint'` stays as an explicit, honest fallback for
   * direct construction (e.g. tests that skip the `Language` normalization
   * step), mirroring `parse()`'s `dialect` default above. `dialect` and
   * `shellVersion` are forwarded so rules read the same normalized values
   * through `sourceCode.dialect` / `sourceCode.shellVersion`.
   */
  createSourceCode(
    file: File,
    parseResult: OkParseResult<ShellFile>,
    context: { languageOptions: ShellLanguageOptions },
  ): ShellSourceCode {
    return new ShellSourceCode({
      text: file.body as string,
      ast: parseResult.ast,
      directivePrefix: context.languageOptions.directivePrefix ?? 'eslint',
      dialect: context.languageOptions.dialect ?? 'bash',
      ...(context.languageOptions.shellVersion === undefined
        ? {}
        : { shellVersion: context.languageOptions.shellVersion }),
    });
  }
}
