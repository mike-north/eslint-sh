import {
  ShBridgeError,
  ShParseError,
  parseSync,
  visitorKeys as shellVisitorKeys,
} from '@eslint-sh/bridge';
import type { ShFile, ShellDialect } from '@eslint-sh/bridge';
import type { File, FileError, Language, OkParseResult, ParseResult } from '@eslint/core';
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
 * Deliberately does not implement `matchesSelectorClass` (selector classes)
 * or the `SourceCode` directive members (`getDisableDirectives`, etc.) —
 * both are separate, later milestones (see design/MILESTONES.md and the
 * issue that introduced this class).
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
   */
  createSourceCode(file: File, parseResult: OkParseResult<ShFile>): ShellSourceCode {
    return new ShellSourceCode({ text: file.body as string, ast: parseResult.ast });
  }
}
