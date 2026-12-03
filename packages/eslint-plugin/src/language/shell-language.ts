/** Adapts upstream parsing and diagnostics to ESLint's synchronous Language contract. */
import {
  LangError,
  ParseError,
  ShParseMaxDepthError,
  parseWithPositionsSync,
  type ParseOptions,
} from 'sh-ast';
import type { File, FileError, Language, OkParseResult, ParseResult } from '@eslint/core';
import { collectDisableJustificationFindings } from '../processors/disable-justification.js';
import { SHELL_VARIANTS } from '../shell-dialect.js';
import { nonShellFileError } from './non-shell-file-guard.js';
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

/** ESLint declares mutable visitor arrays; give it its own copy of the shared consumer relationships. */
const mutableShellVisitorKeys: Record<string, string[]> = Object.fromEntries(
  Object.entries(shellVisitorKeys).map(([type, keys]) => [type, [...keys]]),
);

/** ESLint tracks the BOM separately from the source text and its coordinates. */
const sourcesWithBOM = new WeakSet<ShellSourceCode>();

/** Whether the file had a BOM before ESLint stripped it. @internal */
export function sourceHasBOM(sourceCode: ShellSourceCode): boolean {
  return sourcesWithBOM.has(sourceCode);
}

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

/** Preserve actual syntax positions while converting byte offsets into this source's UTF-16 diagnostics. */
function toFileError(error: unknown, source: string): FileError {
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
  // A native budget refusal carries no partial tree or source position. It is
  // an input resource limit, not a broken parser runtime; later files may parse.
  if (error instanceof ShParseMaxDepthError) {
    return { message: error.message, line: 1, column: 1 };
  }
  // Bridge/input failures carry no asserted syntax position. The fallback is an ESLint presentation policy.
  const detail = error instanceof Error ? error.message : String(error);
  return { message: `${PARSER_RUNTIME_FAILURE_PREFIX}${detail}`, line: 1, column: 1 };
}

/**
 * `ShellLanguage` — the `@eslint/core` `Language` implementation for shell
 * scripts. Registered by the plugin as `languages.sh`, so consumers select
 * it via `language: "sh/sh"`. Its root export is type-only: `plugin.languages.sh`
 * is the single runtime language handle, and the language pipeline owns source construction.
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
   * dialects, if present), `languageOptions.minBashVersion` (must be a
   * string matching the `MAJOR[.MINOR]` numeric shape, if present, and
   * applies only to `bash` and `bats`), and
   * `languageOptions.directivePrefix` (must be a valid directive-comment
   * label, if present). The removed `shellVersion` key throws with
   * migration guidance; other unknown keys are silently ignored. See `shell-language-options.ts`'s
   * `validateShellLanguageOptions` for the full rationale.
   * @throws TypeError with `ESLINT_SH_LANGUAGE_OPTION` for an invalid project binding.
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
   * `files` reached it, and how to scope that entry. Unicode characters remain
   * source text. A native nesting-budget refusal returns no partial tree and
   * becomes a fatal resource diagnostic at 1:1.
   */
  parse(file: File, context: { languageOptions: ShellLanguageOptions }): ParseResult<ShellFile> {
    const misappliedError = nonShellFileError(file.path);
    if (misappliedError !== undefined) {
      return { ok: false, errors: [misappliedError] };
    }

    const text = file.body as string;
    const dialect: ShellDialect = context.languageOptions.dialect ?? 'bash';
    const parseOptions: ParseOptions = {
      Variant: SHELL_VARIANTS[dialect],
      Filename: file.path,
      KeepComments: true,
    };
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
   * `minBashVersion` are forwarded so rules read the same normalized values
   * through `sourceCode.dialect` / `sourceCode.minBashVersion`.
   */
  createSourceCode(
    file: File,
    parseResult: OkParseResult<ShellFile>,
    context: { languageOptions: ShellLanguageOptions },
  ): ShellSourceCode {
    const sourceCode = new ShellSourceCode({
      text: file.body as string,
      ast: parseResult.ast,
      directivePrefix: context.languageOptions.directivePrefix ?? 'eslint',
      dialect: context.languageOptions.dialect ?? 'bash',
      ...(context.languageOptions.minBashVersion === undefined
        ? {}
        : { minBashVersion: context.languageOptions.minBashVersion }),
    });
    if (file.bom) sourcesWithBOM.add(sourceCode);
    collectDisableJustificationFindings(file.path, sourceCode);
    return sourceCode;
  }
}
