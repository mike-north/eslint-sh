import {
  ShBridgeError,
  ShParseError,
  parseSync,
  visitorKeys as shellVisitorKeys,
} from '@eslint-sh/bridge';
import type { ShFile, ShellDialect, ShNode } from '@eslint-sh/bridge';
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
 * `@eslint-sh/bridge`'s `visitorKeys` is deep-frozen and typed with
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
 * Converts a caught `parseSync` failure into the `FileError` ESLint expects
 * from a `NotOkParseResult`. A `ShParseError` carries mvdan/sh's *real*
 * reported position (`.line`/`.column`, already UTF-16 — see
 * `@eslint-sh/bridge`'s `ShParseError` doc comment) and is used verbatim;
 * this is the fix for the retired spike's known flaw (`spike/language.mjs`
 * hardcoded `{ line: 1, column: 1 }` for every parse failure, discarding the
 * position mvdan/sh actually reported).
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
    return { message: error.message, line: error.line, column: error.column };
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
   * dialects, if present) and `languageOptions.shellVersion` (must be a
   * string, if present). Unknown keys are silently ignored, per the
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
   * `"text"`) via `@eslint-sh/bridge`'s `parseSync`, mapping the result to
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
