import { ShBridgeError, ShParseError, parseSync, visitorKeys as shellVisitorKeys } from 'sh-ast';
import type { ShFile, ShellDialect, ShNode } from 'sh-ast';
import type { File, FileError, Language, OkParseResult, ParseResult } from '@eslint/core';
import { matchesSelectorClass as matchesShellSelectorClass } from './selector-classes.js';
import { ShellSourceCode } from './shell-source-code.js';
import {
  normalizeShellLanguageOptions,
  validateShellLanguageOptions,
  type NormalizedShellLanguageOptions,
  type ShellLanguageOptions,
} from './shell-language-options.js';

/**
 * `sh-ast`'s `visitorKeys` is deep-frozen and typed with
 * `readonly string[]` arrays (a shared, immutable table safe to hand to any
 * number of consumers). `@eslint/core`'s `Language.visitorKeys` types this
 * property as mutable `Record<string, string[]>` for historical reasons,
 * even though ESLint itself only ever reads it. Rather than cast away the
 * mismatch, build one genuinely mutable (if still logically frozen-in-spirit)
 * copy at module load — a one-time, small-object cost.
 */
const mutableShellVisitorKeys: Record<string, string[]> = Object.fromEntries(
  Object.entries(shellVisitorKeys).map(([type, keys]) => [type, [...keys]]),
);

/**
 * Escapes every regex-special character in `value` so it can be embedded
 * literally inside a `RegExp` source string. Used by
 * {@link stripPositionPrefix} to build a filename-specific prefix pattern
 * without the filename's own characters (e.g. `.` in `b.sh`, or any
 * sandbox-path characters) being interpreted as regex metacharacters.
 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips mvdan/sh's own `<filename>:<line>:<col>: ` prefix from a
 * `ShParseError.message`, if present. mvdan/sh's `.message` is its own
 * formatted error string (`sh-ast`'s `parse.ts` passes
 * `result.parseError.message` to `ShParseError` verbatim — see that file's
 * doc comment), which already embeds the same `filename:line:col` ESLint's
 * own fatal-message header prints from `FileError.line`/`.column` — see
 * issue #36. Left un-stripped, ESLint's console formatter (and any other
 * consumer that reads `message.message`) shows the position twice and
 * exposes the sandbox-absolute `file.path` a second time inside the message
 * body.
 *
 * Only strips a prefix that names *this exact* `filename` (escaped, so the
 * filename's own characters can't be misread as regex syntax), matched
 * against `\d+:\d+` for line/column — mvdan/sh's message uses its own raw
 * byte column, which is not always numerically identical to
 * `ShParseError.column` (UTF-16-converted; see `ShParseErrorInfo.column`'s
 * doc comment). A message that doesn't start with that exact prefix (e.g.
 * mvdan/sh changes its format, or `filename` doesn't appear verbatim) is
 * returned unchanged rather than mangled.
 */
function stripPositionPrefix(message: string, filename: string): string {
  const prefixPattern = new RegExp(`^${escapeRegExp(filename)}:\\d+:\\d+:\\s*`);
  return message.replace(prefixPattern, '');
}

/**
 * Converts a caught `parseSync` failure into the `FileError` ESLint expects
 * from a `NotOkParseResult`. A `ShParseError` carries mvdan/sh's *real*
 * reported position (`.line`/`.column`, already UTF-16 — see
 * `sh-ast`'s `ShParseError` doc comment) and is used verbatim;
 * this is the fix for the retired spike's known flaw (`spike/language.mjs`
 * hardcoded `{ line: 1, column: 1 }` for every parse failure, discarding the
 * position mvdan/sh actually reported). The message text has its duplicated
 * `filename:line:col:` prefix stripped (see {@link stripPositionPrefix}) —
 * ESLint already renders that position from `.line`/`.column` in its own
 * fatal-message header, so embedding it again in the message body is both
 * noisy and, for absolute `file.path` values, an unwanted disclosure of the
 * sandbox-absolute path (issue #36).
 *
 * Any other error reaching here (`ShInvalidDialectError` — unreachable in
 * practice, since `validateLanguageOptions` rejects a bad dialect before
 * ESLint ever calls `parse()`; or `ShBridgeInternalError` — a shim contract
 * violation) has no real source position to report, so `1:1` is used as an
 * explicit, honest fallback for the "no position available" case — not a
 * stand-in for an actual parse error's position.
 */
function toFileError(error: unknown): FileError {
  if (error instanceof ShParseError) {
    return {
      message: stripPositionPrefix(error.message, error.filename),
      line: error.line,
      column: error.column,
    };
  }
  const message =
    error instanceof ShBridgeError || error instanceof Error ? error.message : String(error);
  return { message, line: 1, column: 1 };
}

/**
 * `ShellLanguage` — the `@eslint/core` `Language` implementation for shell
 * scripts (design/ARCHITECTURE.md, "SourceCode and Language objects";
 * design/PACKAGES.md, `@eslint-sh/eslint-plugin`). Registered by the plugin
 * as `languages.sh`, so consumers select it via `language: "sh/sh"`.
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
   * launch classes (design/ARCHITECTURE.md, "SourceCode and Language
   * objects"); `ancestry` is unused today because none of the six launch
   * classes need ancestor context, but the parameter is accepted to match
   * `Language.matchesSelectorClass`'s signature exactly.
   */
  matchesSelectorClass(className: string, node: ShNode, _ancestry: ShNode[]): boolean {
    return matchesShellSelectorClass(className, node);
  }

  /**
   * Parses `file.body` (guaranteed to be a `string`, since `fileType` is
   * `"text"`) via `sh-ast`'s `parseSync`, mapping the result to
   * the `{ok: true, ast}` / `{ok: false, errors}` shape `Language.parse` is
   * required to return. Never throws — parse failures are reported as
   * fatal lint messages, per the `Language` contract
   * (design/ARCHITECTURE.md, "Parse errors and dialects").
   */
  parse(file: File, context: { languageOptions: ShellLanguageOptions }): ParseResult<ShFile> {
    const text = file.body as string;
    const dialect: ShellDialect = context.languageOptions.dialect ?? 'bash';

    try {
      const ast = parseSync(text, { dialect, filename: file.path });
      return { ok: true, ast };
    } catch (error) {
      return { ok: false, errors: [toFileError(error)] };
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
   * step), mirroring `parse()`'s `dialect` default above.
   */
  createSourceCode(
    file: File,
    parseResult: OkParseResult<ShFile>,
    context: { languageOptions: ShellLanguageOptions },
  ): ShellSourceCode {
    return new ShellSourceCode({
      text: file.body as string,
      ast: parseResult.ast,
      directivePrefix: context.languageOptions.directivePrefix ?? 'eslint',
    });
  }
}
