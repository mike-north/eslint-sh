import type { ShellDialect } from 'sh-ast';

/**
 * The full set of dialects {@link ShellLanguage.validateLanguageOptions}
 * accepts, in the order surfaced by its error message. Mirrors
 * `sh-ast`'s `SUPPORTED_SHELL_DIALECTS` (see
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
 * Default for {@link ShellLanguageOptions.directivePrefix} — the
 * ESLint-conventional spelling (design/ARCHITECTURE.md, "SourceCode and
 * Language objects": "The directive prefix is configurable but defaults to
 * the ESLint-conventional spelling").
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
 * accepted, per this issue's acceptance criteria and non-goals (deciding
 * `shellVersion`'s consumption semantics, and per-dialect known-version
 * allowlists, are separate concerns left to the rule layer).
 */
const SHELL_VERSION_PATTERN = /^\d+(?:\.\d+)?$/u;

function isValidShellVersionShape(value: string): boolean {
  return SHELL_VERSION_PATTERN.test(value);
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

  /**
   * The prefix directive/inline-config comments must start with — e.g. the
   * default `"eslint"` recognizes `# eslint-disable-next-line ...` and
   * `# eslint <rule-config>`. Consumers who embed shell-linting inside a
   * larger toolchain that already overloads `#eslint-*` comments for
   * something else can configure a different prefix (design/ARCHITECTURE.md,
   * "SourceCode and Language objects").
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
 * A note on what this function *cannot* do: it is only ever invoked for a
 * *resolved* config whose `language` key is `"sh/sh"`
 * ({@link ShellLanguage.validateLanguageOptions} only runs for a config's
 * resolved language — see `eslint`'s own `Config` constructor,
 * `lib/config/config.js`, which picks the language from the resolved
 * `language` key before calling into it). Flat-config entries that match
 * the same file are merged, not either-or, so `language: "sh/sh"` can be
 * set by a *different* matching entry than the one registering
 * `plugins: { sh }` or the sh `languageOptions` keys — in that case this
 * function still runs normally. What this function cannot do is validate a
 * config whose *resolved* matching config never sets `language` to
 * `"sh/sh"` at all: when every entry matching a file that references this
 * plugin (`plugins: { sh }`) omits `language: "sh/sh"` and no other matching
 * entry selects a different custom language either, the resolved config
 * remains on ESLint's own default `"@/js"` `Language`, which owns
 * `languageOptions` validation and `parse()` for that file instead, and
 * either throws `Unexpected key "dialect"` (when `languageOptions` uses
 * this plugin's keys) or fails with a misleading `Parsing error` (when it
 * doesn't) — entirely inside `eslint` core, before any of `ShellLanguage`'s
 * own `Language` hooks ever run. (If a different matching entry selects some
 * *other* custom language, that language owns validation/parsing instead;
 * either way this function is unreachable.) Investigated in
 * https://github.com/mike-north/eslint-sh/issues/63 (see
 * `packages/eslint-plugin/test/missing-language-diagnostic.test.ts` for the
 * reproductions and direct hook-spy proof: none of `ShellLanguage.prototype`'s
 * four `Language` hooks are ever called in either failure mode). A draft
 * upstream proposal for `eslint` core to name the missing `language` key in
 * both failure modes lives at `design/upstream/missing-language-diagnostic.md`
 * — core, not a plugin, has the information to do this. Until something like
 * that lands, the `eslint-sh` README's Troubleshooting section documents both
 * failure modes and the one-line fix.
 *
 * Validates `languageOptions` for {@link ShellLanguage}. Throws a
 * `TypeError` when `dialect` is present but not one of the five supported
 * dialects, when `shellVersion` is present but not a string or does not
 * match the `MAJOR[.MINOR]` numeric shape (see {@link SHELL_VERSION_PATTERN};
 * e.g. `''` and `'not-a-version'` are rejected, but a shape-valid,
 * nonexistent version like `'99.99'` is accepted — shape is validated, not
 * membership in a known-versions list), or when `directivePrefix` is present
 * but not a valid directive-comment label (see {@link DIRECTIVE_PREFIX_PATTERN}).
 * Unknown keys are silently ignored, per the ESLint `Language` contract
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
