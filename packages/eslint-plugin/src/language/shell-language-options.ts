/** Owns ESLint configuration labels and validates their consumer-facing meaning before parsing. */
/** The dialect labels understood by ESLint configuration, mapped to upstream numeric variants when parsing. @public */
export type ShellDialect = 'bash' | 'posix' | 'mksh' | 'bats' | 'zsh';

/**
 * The full set of dialects {@link ShellLanguage.validateLanguageOptions}
 * accepts, in the order surfaced by its error message. Mirrors
 * the consumer's configuration labels; the syntax interface itself accepts
 * upstream numeric constants rather than these configuration strings.
 */
const SUPPORTED_SHELL_DIALECTS: readonly ShellDialect[] = ['bash', 'posix', 'mksh', 'bats', 'zsh'];

/** Narrows configuration labels without treating arbitrary strings as parser variants. */
function isShellDialect(value: unknown): value is ShellDialect {
  return (
    typeof value === 'string' && (SUPPORTED_SHELL_DIALECTS as readonly string[]).includes(value)
  );
}

/**
 * Default for {@link ShellLanguageOptions.directivePrefix} — the
 * ESLint-conventional spelling. The directive prefix is configurable but
 * defaults to the ESLint-conventional spelling.
 */
const DEFAULT_DIRECTIVE_PREFIX = 'eslint';

/**
 * Matches `@eslint/plugin-kit`'s `ConfigCommentParser` internal
 * `directivesPattern` (`/^([a-z]+(?:-[a-z]+)*)(?:\s|$)/u`) for the label
 * portion alone: a `directivePrefix` that doesn't fit this shape could never
 * combine with a `-disable`/`-enable`/`-disable-line`/`-disable-next-line`
 * suffix into a label that parser can ever recognize, so rejecting it here
 * (rather than silently accepting a prefix that can never match anything)
 * is a strict improvement.
 */
const DIRECTIVE_PREFIX_PATTERN = /^[a-z]+(?:-[a-z]+)*$/u;

/** Requires a label that the directive parser can recognize once a command suffix is appended. */
function isValidDirectivePrefix(value: unknown): value is string {
  return typeof value === 'string' && DIRECTIVE_PREFIX_PATTERN.test(value);
}

/**
 * Matches the `MAJOR[.MINOR]` numeric shape {@link validateShellLanguageOptions}
 * requires `shellVersion` to have (issue #34: the sibling `dialect` option throws
 * an exemplary enum-listing TypeError, while `shellVersion` accepted any
 * string — including `''` and `'not-a-version'` — with zero feedback). This
 * validates *shape only*, not membership in a known-versions list: a
 * shape-valid but nonexistent version like `'99.99'` is intentionally
 * accepted, per this issue's acceptance criteria and non-goals (per-dialect
 * known-version allowlists are out of scope). How rules consume
 * `shellVersion` is defined by the `compat/*` rules' gate
 * (`src/rules/compat/version-gates.ts`, documented in `docs/compat.md`).
 */
const SHELL_VERSION_PATTERN = /^\d+(?:\.\d+)?$/u;

function isValidShellVersionShape(value: string): boolean {
  return SHELL_VERSION_PATTERN.test(value);
}

/**
 * `languageOptions` accepted by {@link ShellLanguage}: `dialect` selects
 * mvdan/sh's `LangVariant` through a consumer-owned mapping (default `"bash"`); `shellVersion`
 * is consumed by the rule layer (e.g. the bash-3.2 compatibility pack),
 * never by the parser itself.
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

  /**
   * The Bash version (`MAJOR[.MINOR]`, such as `"3.2"`) the scripts must run
   * on. The parser ignores it. The `compat/*` rules read it: unset means the
   * newest version, versions compare numerically by major then minor, and
   * under `dialect: "posix"` Bash-only features are unavailable at any
   * version.
   */
  readonly shellVersion?: string;

  /**
   * The prefix directive/inline-config comments must start with — e.g. the
   * default `"eslint"` recognizes `# eslint-disable-next-line ...` and
   * `# eslint <rule-config>`. Consumers who embed shell-linting inside a
   * larger toolchain that already overloads `#eslint-*` comments for
   * something else can configure a different prefix.
   * @defaultValue `"eslint"`
   */
  readonly directivePrefix?: string;
}

/**
 * The plain-data shape {@link NormalizedShellLanguageOptions.toJSON} returns:
 * `dialect` and `directivePrefix` always present (both defaulted), `shellVersion`
 * present only when the caller supplied one. Keys are always emitted in this
 * fixed order so that two logically-identical inputs serialize identically
 * regardless of the key order the caller happened to use — the property this
 * type exists to guarantee for cache-key stability (see
 * {@link NormalizedShellLanguageOptions}). `directivePrefix` is included
 * unconditionally (like `dialect`, unlike `shellVersion`) because — like
 * `dialect` and unlike `shellVersion` — it always has a concrete effect on
 * linting results (which comments the `SourceCode` recognizes as directives)
 * whether or not the caller supplied one, so two configs that differ only in
 * an *implicit* default vs. an *explicit* `directivePrefix: "eslint"` must
 * still cache-key identically.
 *
 * @public
 */
export interface ShellLanguageOptionsJSON {
  readonly dialect: ShellDialect;
  readonly directivePrefix: string;
  readonly shellVersion?: string;
}

/**
 * The result of {@link ShellLanguage.normalizeLanguageOptions}: `dialect` and
 * `directivePrefix` are always resolved to concrete values (defaulted when
 * the caller didn't specify them), and `toJSON()` provides the "custom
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
  readonly directivePrefix: string;
  readonly shellVersion?: string;
  toJSON(): ShellLanguageOptionsJSON;
}

/**
 * Validates `languageOptions` for {@link ShellLanguage}. Throws a
 * `TypeError` when `dialect` is present but not one of the five supported
 * dialects, when `shellVersion` is present but not a string or does not
 * match the `MAJOR[.MINOR]` numeric shape (see {@link SHELL_VERSION_PATTERN};
 * e.g. `''` and `'not-a-version'` are rejected, but a shape-valid,
 * nonexistent version like `'99.99'` is accepted — shape is validated, not
 * membership in a known-versions list), or when `directivePrefix` is present
 * but not a valid directive-comment label (see {@link DIRECTIVE_PREFIX_PATTERN}).
 * Unknown keys are silently ignored, per the ESLint `Language` contract.
 *
 * The parameter is treated as `Record<string, unknown>` internally (rather
 * than trusting {@link ShellLanguageOptions}'s declared field types) because
 * this function's entire job is validating an untrusted boundary: the
 * caller-supplied object may not actually match the declared shape.
 *
 * @public
 */
export function validateShellLanguageOptions(languageOptions: Record<string, unknown>): void {
  const { dialect, shellVersion, directivePrefix } = languageOptions;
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
  if (typeof shellVersion === 'string' && !isValidShellVersionShape(shellVersion)) {
    throw new TypeError(
      `@eslint-sh/eslint-plugin: languageOptions.shellVersion must match the shape MAJOR[.MINOR] (e.g. "3.2", "5"); received ${JSON.stringify(
        shellVersion,
      )}.`,
    );
  }
  if (directivePrefix !== undefined && !isValidDirectivePrefix(directivePrefix)) {
    throw new TypeError(
      `@eslint-sh/eslint-plugin: languageOptions.directivePrefix must be one or more lowercase, hyphen-separated words (e.g. "eslint", "shellcheck-sh"); received ${JSON.stringify(
        directivePrefix,
      )}.`,
    );
  }
}

/**
 * Normalizes `languageOptions` for {@link ShellLanguage}: resolves `dialect`
 * and `directivePrefix` to their defaults (`"bash"` / `"eslint"`) when
 * unset, and attaches a `toJSON()` method whose key order never depends on
 * the input object's own key order (see {@link NormalizedShellLanguageOptions}).
 * Callers are expected to have already run {@link validateShellLanguageOptions}
 * — this function does not re-validate.
 *
 * @public
 */
export function normalizeShellLanguageOptions(
  languageOptions: Record<string, unknown>,
): NormalizedShellLanguageOptions {
  const dialect = (languageOptions.dialect as ShellDialect | undefined) ?? 'bash';
  const directivePrefix =
    (languageOptions.directivePrefix as string | undefined) ?? DEFAULT_DIRECTIVE_PREFIX;
  const shellVersion = languageOptions.shellVersion as string | undefined;
  return {
    dialect,
    directivePrefix,
    // `exactOptionalPropertyTypes` forbids assigning `undefined` to an
    // optional property directly — omit the key entirely rather than set it
    // to `undefined` when the caller didn't supply a shellVersion.
    ...(shellVersion === undefined ? {} : { shellVersion }),
    toJSON(): ShellLanguageOptionsJSON {
      return shellVersion === undefined
        ? { dialect, directivePrefix }
        : { dialect, directivePrefix, shellVersion };
    },
  };
}
