import type { ShellDialect } from '@eslint-sh/bridge';

/**
 * The full set of dialects {@link ShellLanguage.validateLanguageOptions}
 * accepts, in the order surfaced by its error message. Mirrors
 * `@eslint-sh/bridge`'s `SUPPORTED_SHELL_DIALECTS` (see
 * design/ARCHITECTURE.md, "Parse errors and dialects", and
 * design/PACKAGES.md's `languageOptions` schema) — kept as an independent
 * constant here (rather than imported) because the bridge does not export
 * its internal list; both lists are exercised by tests that pin the same
 * five dialect names.
 */
const SUPPORTED_SHELL_DIALECTS: readonly ShellDialect[] = ['bash', 'posix', 'mksh', 'bats', 'zsh'];

function isShellDialect(value: unknown): value is ShellDialect {
  return (
    typeof value === 'string' && (SUPPORTED_SHELL_DIALECTS as readonly string[]).includes(value)
  );
}

/**
 * `languageOptions` accepted by {@link ShellLanguage} (design/PACKAGES.md's
 * `languageOptions` schema): `dialect` selects mvdan/sh's `LangVariant` by
 * string name (default `"bash"`); `shellVersion` is consumed by the
 * rule layer (e.g. the bash-3.2 compatibility pack), never by the parser
 * itself (see design/ARCHITECTURE.md, "A verified nuance worth stating
 * loudly").
 *
 * Extends `Record<string, unknown>` (rather than a bare interface) so this
 * type satisfies the `@eslint/core` package's `LanguageOptions` bound
 * (itself `Record<string, unknown>`) wherever it is used as a
 * `Language`/`SourceCode` type parameter — ESLint's own contract for
 * language options is that they are arbitrary user-supplied records, not a
 * closed shape.
 *
 * @public
 */
export interface ShellLanguageOptions extends Record<string, unknown> {
  readonly dialect?: ShellDialect;
  readonly shellVersion?: string;
}

/**
 * The plain-data shape {@link NormalizedShellLanguageOptions.toJSON} returns:
 * `dialect` always present (defaulted), `shellVersion` present only when the
 * caller supplied one. Keys are always emitted in this fixed order so that
 * two logically-identical inputs serialize identically regardless of the
 * key order the caller happened to use — the property this type exists to
 * guarantee for cache-key stability (see
 * {@link NormalizedShellLanguageOptions}).
 *
 * @public
 */
export interface ShellLanguageOptionsJSON {
  readonly dialect: ShellDialect;
  readonly shellVersion?: string;
}

/**
 * The result of {@link ShellLanguage.normalizeLanguageOptions}: `dialect` is
 * always resolved to a concrete value (defaulted to `"bash"` when the
 * caller didn't specify one), and `toJSON()` provides the "custom
 * serialization" ESLint's languages guide recommends
 * (https://eslint.org/docs/latest/extend/languages, "normalizeLanguageOptions")
 * so that config caching keyed off `JSON.stringify(languageOptions)` is
 * stable irrespective of the input object's own key order — `JSON.stringify`
 * calls `toJSON()` automatically when present.
 *
 * @public
 */
export interface NormalizedShellLanguageOptions extends Record<string, unknown> {
  readonly dialect: ShellDialect;
  readonly shellVersion?: string;
  toJSON(): ShellLanguageOptionsJSON;
}

/**
 * Validates `languageOptions` for {@link ShellLanguage}. Throws a
 * `TypeError` when `dialect` is present but not one of the five supported
 * dialects, or when `shellVersion` is present but not a string. Unknown
 * keys are silently ignored, per the ESLint `Language` contract
 * (design/ARCHITECTURE.md's `languageOptions` schema comment).
 *
 * The parameter is treated as `Record<string, unknown>` internally (rather
 * than trusting {@link ShellLanguageOptions}'s declared field types) because
 * this function's entire job is validating an untrusted boundary: the
 * caller-supplied object may not actually match the declared shape.
 *
 * @public
 */
export function validateShellLanguageOptions(languageOptions: Record<string, unknown>): void {
  const { dialect, shellVersion } = languageOptions;
  if (dialect !== undefined && !isShellDialect(dialect)) {
    throw new TypeError(
      `@eslint-sh/eslint-plugin: languageOptions.dialect must be one of ${SUPPORTED_SHELL_DIALECTS.join(
        ', ',
      )}; received ${JSON.stringify(dialect)}.`,
    );
  }
  if (shellVersion !== undefined && typeof shellVersion !== 'string') {
    throw new TypeError(
      `@eslint-sh/eslint-plugin: languageOptions.shellVersion must be a string (e.g. "3.2"); received ${JSON.stringify(
        shellVersion,
      )}.`,
    );
  }
}

/**
 * Normalizes `languageOptions` for {@link ShellLanguage}: resolves `dialect`
 * to its default (`"bash"`) when unset, and attaches a `toJSON()` method
 * whose key order never depends on the input object's own key order (see
 * {@link NormalizedShellLanguageOptions}). Callers are expected to have
 * already run {@link validateShellLanguageOptions} — this function does not
 * re-validate.
 *
 * @public
 */
export function normalizeShellLanguageOptions(
  languageOptions: Record<string, unknown>,
): NormalizedShellLanguageOptions {
  const dialect = (languageOptions.dialect as ShellDialect | undefined) ?? 'bash';
  const shellVersion = languageOptions.shellVersion as string | undefined;
  return {
    dialect,
    // `exactOptionalPropertyTypes` forbids assigning `undefined` to an
    // optional property directly — omit the key entirely rather than set it
    // to `undefined` when the caller didn't supply a shellVersion.
    ...(shellVersion === undefined ? {} : { shellVersion }),
    toJSON(): ShellLanguageOptionsJSON {
      return shellVersion === undefined ? { dialect } : { dialect, shellVersion };
    },
  };
}
