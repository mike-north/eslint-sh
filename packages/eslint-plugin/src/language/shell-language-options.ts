/** Validates ESLint-specific language options before parsing; shared vocabulary owns the grammar labels. */
import { configurationMessage } from '../configuration-message.js';

import { isShellDialect, SUPPORTED_SHELL_DIALECTS } from '../shell-dialect.js';
import type { ShellDialect } from '../shell-dialect.js';
export type { ShellDialect } from '../shell-dialect.js';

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
 * The Bash floor accepts numeric MAJOR[.MINOR] values, including future
 * releases. Validation checks shape rather than a release allowlist;
 * compatibility rules compare the floor with each feature's first release.
 */
const MIN_BASH_VERSION_PATTERN = /^\d+(?:\.\d+)?$/u;

/** Whether a Bash floor has the numeric shape required for comparison. */
function isValidMinBashVersionShape(value: string): boolean {
  return MIN_BASH_VERSION_PATTERN.test(value);
}

/**
 * `languageOptions` accepted by {@link ShellLanguage}: `dialect` selects
 * mvdan/sh's `LangVariant` through a consumer-owned mapping (default `"bash"`); `minBashVersion`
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
   * The minimum Bash version (`MAJOR[.MINOR]`, such as `"3.2"`) the
   * script must support, including every newer Bash. Only valid with the
   * `bash` or `bats` dialect (the default is `bash`). The parser ignores
   * it; `compat/*` rules report features unavailable at this floor. Unset
   * means no Bash version constraint. Versions compare numerically by
   * major then minor, with no upper version limit.
   */
  readonly minBashVersion?: string;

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
 * `dialect` and `directivePrefix` always present (both defaulted), `minBashVersion`
 * present only when the caller supplied one. Keys are always emitted in this
 * fixed order so that two logically-identical inputs serialize identically
 * regardless of the key order the caller happened to use — the property this
 * type exists to guarantee for cache-key stability (see
 * {@link NormalizedShellLanguageOptions}). `directivePrefix` is included
 * unconditionally (like `dialect`, unlike `minBashVersion`) because — like
 * `dialect` and unlike `minBashVersion` — it always has a concrete effect on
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
  readonly minBashVersion?: string;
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
  readonly minBashVersion?: string;
  toJSON(): ShellLanguageOptionsJSON;
}

/**
 * Validates `languageOptions` for {@link ShellLanguage}. Throws a
 * `TypeError` when `dialect` is present but not one of the five supported
 * dialects, when `minBashVersion` is present but not a string or does not
 * match the `MAJOR[.MINOR]` numeric shape (see {@link MIN_BASH_VERSION_PATTERN};
 * e.g. `''` and `'not-a-version'` are rejected, but a shape-valid,
 * nonexistent version like `'99.99'` is accepted — shape is validated, not
 * membership in a known-versions list), or when `directivePrefix` is present
 * but not a valid directive-comment label (see {@link DIRECTIVE_PREFIX_PATTERN}).
 * The Bash floor is rejected for dialects other than `bash` and `bats`.
 * The removed `shellVersion` key throws with migration guidance, even if
 * its value is undefined. Other unknown keys are silently ignored.
 *
 * The parameter is treated as `Record<string, unknown>` internally (rather
 * than trusting {@link ShellLanguageOptions}'s declared field types) because
 * this function's entire job is validating an untrusted boundary: the
 * caller-supplied object may not actually match the declared shape.
 *
 * @throws TypeError with `ESLINT_SH_LANGUAGE_OPTION` for an invalid project binding.
 * @public
 */
export function validateShellLanguageOptions(languageOptions: Record<string, unknown>): void {
  // ESLINT_SH_LANGUAGE_OPTION means a project language option cannot be honored,
  // including combinations whose individual values would otherwise be valid.
  // A removed key must not disappear during normalization: that would
  // silently disable the consumer's compatibility requirement.
  if ('shellVersion' in languageOptions) {
    throw Object.assign(
      new TypeError(
        configurationMessage(
          'languageOptions.shellVersion',
          'has been removed; use languageOptions.minBashVersion with dialect "bash" or "bats" instead',
          languageOptions.shellVersion,
        ),
      ),
      { code: 'ESLINT_SH_LANGUAGE_OPTION' },
    );
  }
  const { dialect, minBashVersion, directivePrefix } = languageOptions;
  if (dialect !== undefined && !isShellDialect(dialect)) {
    throw Object.assign(
      new TypeError(
        configurationMessage(
          'languageOptions.dialect',
          `must be one of ${SUPPORTED_SHELL_DIALECTS.join(', ')}`,
          dialect,
        ),
      ),
      { code: 'ESLINT_SH_LANGUAGE_OPTION' },
    );
  }
  if (
    minBashVersion !== undefined &&
    dialect !== undefined &&
    dialect !== 'bash' &&
    dialect !== 'bats'
  ) {
    throw Object.assign(
      new TypeError(
        configurationMessage(
          'languageOptions.minBashVersion',
          `applies only to bash and bats; dialect is "${dialect}". Remove minBashVersion or set dialect to "bash" or "bats"`,
          minBashVersion,
        ),
      ),
      { code: 'ESLINT_SH_LANGUAGE_OPTION' },
    );
  }
  if (minBashVersion !== undefined && typeof minBashVersion !== 'string') {
    throw Object.assign(
      new TypeError(
        configurationMessage(
          'languageOptions.minBashVersion',
          'must be a string (e.g. "3.2")',
          minBashVersion,
        ),
      ),
      { code: 'ESLINT_SH_LANGUAGE_OPTION' },
    );
  }
  if (typeof minBashVersion === 'string' && !isValidMinBashVersionShape(minBashVersion)) {
    throw Object.assign(
      new TypeError(
        configurationMessage(
          'languageOptions.minBashVersion',
          'must match the shape MAJOR[.MINOR] (e.g. "3.2", "5")',
          minBashVersion,
        ),
      ),
      { code: 'ESLINT_SH_LANGUAGE_OPTION' },
    );
  }
  if (directivePrefix !== undefined && !isValidDirectivePrefix(directivePrefix)) {
    throw Object.assign(
      new TypeError(
        configurationMessage(
          'languageOptions.directivePrefix',
          'must be one or more lowercase, hyphen-separated words (e.g. "eslint", "shellcheck-sh")',
          directivePrefix,
        ),
      ),
      { code: 'ESLINT_SH_LANGUAGE_OPTION' },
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
  const minBashVersion = languageOptions.minBashVersion as string | undefined;
  return {
    dialect,
    directivePrefix,
    // `exactOptionalPropertyTypes` forbids assigning `undefined` to an
    // optional property directly — omit the key entirely rather than set it
    // to `undefined` when the caller didn't supply a minBashVersion.
    ...(minBashVersion === undefined ? {} : { minBashVersion }),
    toJSON(): ShellLanguageOptionsJSON {
      return minBashVersion === undefined
        ? { dialect, directivePrefix }
        : { dialect, directivePrefix, minBashVersion };
    },
  };
}
