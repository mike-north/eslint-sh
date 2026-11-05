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
  type ParseOptions,
} from 'sh-ast';
import type { File, FileError, Language, OkParseResult, ParseResult } from '@eslint/core';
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
 * The fatal message for text {@link findParseDepthViolation} refused, at the
 * position where the limit was first exceeded.
 */
function depthViolationError(violation: ParseDepthViolation, source: string): FileError {
  const { line, column } = new SourceCoordinates(source).atIndex(violation.index);
  const message =
    violation.kind === 'nesting'
      ? `This file nests too deeply for the shell parser: its estimated nesting depth passes ${String(violation.limit)} here. eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Reduce the nesting, for example by moving inner parts into functions or variables.`
      : `This file has more than ${String(violation.limit)} consecutive comment lines, counting from the first comment line of the run to here. Blank lines between them do not end the run. The shell parser recurses once per comment line in such a run, so eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Break the run with a statement, such as \`:\` on its own line, or split the file.`;
  return { message, line, column };
}

/**
 * Whether `error` is V8's stack overflow, which the WASM parser can still hit
 * on input the depth guards did not predict.
 */
function isStackOverflow(error: unknown): boolean {
  return error instanceof RangeError && error.message.includes('Maximum call stack size exceeded');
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

/** Preserve actual syntax positions while converting byte offsets into this source's UTF-16 diagnostics. */
function toFileError(error: unknown, source: string): FileError {
  if (isStackOverflow(error)) {
    return {
      message:
        'This file nests too deeply for the shell parser: it ran out of call stack while parsing (Maximum call stack size exceeded). Reduce the nesting, for example by moving inner parts into functions or variables.',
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
    const unsupported = endOfInputMarkerError(text, parseOptions);
    if (unsupported !== undefined) {
      return { ok: false, errors: [unsupported] };
    }

    // sh-ast's own depth guard misses some forms (issue #220); refuse those
    // before the text reaches the parser at all.
    const violation = findParseDepthViolation(text);
    if (violation !== undefined) {
      return { ok: false, errors: [depthViolationError(violation, text)] };
    }

    try {
      const parsed = parseWithPositionsSync(text, parseOptions);
      const ast = adaptSyntaxFile(parsed.File, text, parsed.Positions);
      return { ok: true, ast };
    } catch (error) {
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
