/**
 * The version-gate table every `compat/*` rule reads, and the one function
 * that decides whether a gated feature is available to a file.
 *
 * A gate is data: a feature name mapped to the oldest Bash release that has
 * it and whether POSIX sh has it. A new gate is a new row here, not new
 * decision logic in a rule. The semantics of `languageOptions.minBashVersion`
 * and `languageOptions.dialect` for gating are defined once, by
 * {@link isFeatureAvailable}, and documented for users in `docs/compat.md`.
 *
 * Every row is checked against real shells by `scripts/compat-matrix/run.sh`,
 * which builds each Bash release and dash from source and runs one probe per
 * feature on each; the observed results are the Evidence table in
 * `docs/compat.md`. A changed row needs a probe there that shows the new
 * boundary.
 *
 * @see https://tiswww.case.edu/php/chet/bash/NEWS — Bash release notes, the
 *   source of every minimum version below
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html
 *   — POSIX Shell Command Language: section 2.4 (reserved words) and section
 *   2.9.1.4 (command search) leave the results of the `doubleBracket`,
 *   `letCommand` and `sourceCommand` rows unspecified
 */
import type { ShellDialect, ShellLanguageOptions } from '../../language/shell-language-options.js';

/** Where one feature is available. */
interface FeatureGate {
  /**
   * The oldest Bash release (`MAJOR.MINOR`) that has the feature, or `null`
   * when every Bash release eslint-sh can target has it (so only a
   * non-Bash dialect can lack it).
   */
  readonly bash: string | null;
  /** Whether POSIX sh (`dialect: "posix"`) has the feature. */
  readonly posix: boolean;
}

/**
 * The name of a gated feature: a row of {@link FEATURE_GATES}.
 *
 * @internal
 */
export type CompatFeature =
  | 'appendAllRedirect'
  | 'associativeArrays'
  | 'braceSequencePaddingStep'
  | 'caseAttributes'
  | 'caseFallthrough'
  | 'caseModification'
  | 'coproc'
  | 'declareGlobal'
  | 'doubleBracket'
  | 'epochVariables'
  | 'fdVariable'
  | 'globstar'
  | 'lastpipe'
  | 'letCommand'
  | 'mapfile'
  | 'nameref'
  | 'negativeArrayIndex'
  | 'nounsetEmptyArray'
  | 'parameterTransformation'
  | 'parameterTransformationCase'
  | 'parameterTransformationKeys'
  | 'parameterTransformationQuotedKeys'
  | 'pipeAll'
  | 'printfTimeFormat'
  | 'sourceCommand'
  | 'testVariableSet'
  | 'unicodeEscape'
  | 'unicodeEscapeLatin1'
  | 'waitNext';

/**
 * Every gated feature, keyed by the name rules pass to
 * {@link isFeatureAvailable}.
 */
const FEATURE_GATES: Readonly<Record<CompatFeature, FeatureGate>> = Object.freeze({
  /**
   * The `&>>` redirection, appending both stdout and stderr: Bash 4.0 NEWS,
   * "the new `&>>` redirection operator". Bash 3.2 rejects it as a syntax
   * error, so the whole script fails to parse.
   */
  appendAllRedirect: Object.freeze({ bash: '4.0', posix: false }),
  /** `declare -A` / `typeset -A`: Bash 4.0 NEWS, "associative arrays". */
  associativeArrays: Object.freeze({ bash: '4.0', posix: false }),
  /**
   * Zero-padded (`{01..10}`) and stepped (`{1..10..2}`, `{a..e..2}`) brace
   * sequences: Bash 4.0 NEWS (brace expansion gained zero-padding and an
   * increment). Bash 3.2 expands the padded form without the padding and
   * leaves the stepped form as a literal word; POSIX sh has no brace
   * expansion.
   */
  braceSequencePaddingStep: Object.freeze({ bash: '4.0', posix: false }),
  /**
   * The case-modifying expansions `${v^}`, `${v^^}`, `${v,}`, `${v,,}`: Bash
   * 4.0 NEWS, "new case-modifying word expansions".
   */
  caseModification: Object.freeze({ bash: '4.0', posix: false }),
  /**
   * The case-converting attributes `declare -l` / `-u` (and through
   * `typeset` and `local`): Bash 4.0 NEWS, "new `-l` and `-u` options to
   * declare/typeset/local".
   */
  caseAttributes: Object.freeze({ bash: '4.0', posix: false }),
  /**
   * The `case` terminators `;&` (fall through) and `;;&` (test the next
   * pattern): Bash 4.0 NEWS. POSIX.1-2024 adds `;&`, but dash 0.5.12 still
   * rejects it, so a POSIX target does not have it.
   */
  caseFallthrough: Object.freeze({ bash: '4.0', posix: false }),
  /** The `coproc` reserved word: Bash 4.0 NEWS, "a new `coproc` reserved word". */
  coproc: Object.freeze({ bash: '4.0', posix: false }),
  /**
   * `declare -g` / `typeset -g`: Bash 4.2 NEWS, "declare/typeset has a new
   * `-g` option".
   */
  declareGlobal: Object.freeze({ bash: '4.2', posix: false }),
  /**
   * The `[[ … ]]` conditional. POSIX section 2.4 lists `[[` and `]]` among the
   * words whose results are unspecified; every Bash has it, and dash runs it
   * as a command that does not exist.
   */
  doubleBracket: Object.freeze({ bash: null, posix: false }),
  /** `$EPOCHSECONDS` and `$EPOCHREALTIME`: Bash 5.0 NEWS. */
  epochVariables: Object.freeze({ bash: '5.0', posix: false }),
  /**
   * A `{varname}` redirection that allocates a descriptor into a variable
   * (`exec {fd}>file`): Bash 4.1 NEWS. Bash 4.0 runs `{fd}` as a command.
   */
  fdVariable: Object.freeze({ bash: '4.1', posix: false }),
  /** `shopt -s globstar` (recursive `**`): Bash 4.0 NEWS. */
  globstar: Object.freeze({ bash: '4.0', posix: false }),
  /** `shopt -s lastpipe`: Bash 4.2 NEWS, "a new `lastpipe` shell option". */
  lastpipe: Object.freeze({ bash: '4.2', posix: false }),
  /**
   * The `let` builtin. POSIX section 2.9.1.4 lists `let` among the command
   * names whose results are unspecified; every Bash has it, and dash has no
   * such command.
   */
  letCommand: Object.freeze({ bash: null, posix: false }),
  /** The `mapfile` builtin and its `readarray` synonym: Bash 4.0 NEWS. */
  mapfile: Object.freeze({ bash: '4.0', posix: false }),
  /** Namerefs, `declare -n` / `typeset -n` / `local -n`: Bash 4.3 NEWS. */
  nameref: Object.freeze({ bash: '4.3', posix: false }),
  /**
   * Negative indexed-array subscripts (`${a[-1]}`, `a[-1]=x`): Bash 4.3 NEWS,
   * "assigning, referencing, and unsetting elements of indexed arrays using
   * negative subscripts". Bash 4.2 already reads `${a[-1]}`, but rejects the
   * element length `${#a[-1]}`, assignment and unset, so 4.3 is the first
   * release where every use works.
   */
  negativeArrayIndex: Object.freeze({ bash: '4.3', posix: false }),
  /**
   * Expanding an empty array (`"${a[@]}"`, `${a[*]}`) while `set -u` is on:
   * the syntax is in every Bash, but through 4.3 it aborts with "unbound
   * variable"; Bash 4.4 is the first release where it expands to nothing.
   */
  nounsetEmptyArray: Object.freeze({ bash: '4.4', posix: false }),
  /**
   * The parameter transformations `${v@Q}`, `${v@E}`, `${v@P}`, `${v@A}` and
   * `${v@a}`: Bash 4.4 NEWS.
   */
  parameterTransformation: Object.freeze({ bash: '4.4', posix: false }),
  /** The case transformations `${v@U}`, `${v@u}` and `${v@L}`: Bash 5.1 NEWS. */
  parameterTransformationCase: Object.freeze({ bash: '5.1', posix: false }),
  /** `${a[@]@k}`, key-value pairs as separate words: Bash 5.2 NEWS. */
  parameterTransformationKeys: Object.freeze({ bash: '5.2', posix: false }),
  /** `${a[@]@K}`, quoted key-value pairs: Bash 5.1 NEWS. */
  parameterTransformationQuotedKeys: Object.freeze({ bash: '5.1', posix: false }),
  /**
   * The `|&` pipe, shorthand for `2>&1 |`: Bash 4.0 NEWS. Bash 3.2 rejects
   * it as a syntax error.
   */
  pipeAll: Object.freeze({ bash: '4.0', posix: false }),
  /** `printf`'s `%(fmt)T` date format: Bash 4.2 NEWS. */
  printfTimeFormat: Object.freeze({ bash: '4.2', posix: false }),
  /**
   * The `source` builtin, Bash's name for `.`. POSIX section 2.9.1.4 lists
   * `source` among the command names whose results are unspecified; every Bash
   * has it, and dash has no such command.
   */
  sourceCommand: Object.freeze({ bash: null, posix: false }),
  /**
   * The `-v name` test (`[[ -v x ]]`, `test -v x`, `[ -v x ]`): Bash 4.2
   * NEWS. In older Bash, `[[ -v x ]]` is a syntax error.
   */
  testVariableSet: Object.freeze({ bash: '4.2', posix: false }),
  /**
   * The `\u`/`\U` escapes in `$'…'` strings: Bash 4.2 NEWS. Earlier releases
   * leave the escape as literal text. See `unicodeEscapeLatin1` for the one
   * range the 4.2 release decodes wrongly.
   */
  unicodeEscape: Object.freeze({ bash: '4.2', posix: false }),
  /**
   * A `\u`/`\U` escape for a code point from U+0080 to U+00FF: the Bash 4.2
   * release tarball writes these as a single Latin-1 byte even in a UTF-8
   * locale (observed: `e9` for U+00E9, where UTF-8 is `c3 a9`), while every
   * other code point is UTF-8. Bash 4.3 is the first release that writes all
   * of them as UTF-8.
   */
  unicodeEscapeLatin1: Object.freeze({ bash: '4.3', posix: false }),
  /** `wait -n`, waiting for the next job to finish: Bash 4.3 NEWS. */
  waitNext: Object.freeze({ bash: '4.3', posix: false }),
});

/**
 * The two `languageOptions` fields gating reads. Both the raw and the
 * normalized options satisfy it; an unset `dialect` means `"bash"`, as it
 * does for the parser.
 *
 * @internal
 */
export type GateLanguageOptions = Pick<ShellLanguageOptions, 'dialect' | 'minBashVersion'>;

/** A `MAJOR[.MINOR]` version split into numbers; a missing minor is `0`. */
type NumericVersion = readonly [major: number, minor: number];

/**
 * Splits a `MAJOR[.MINOR]` string into numbers, so `"4"` is `[4, 0]` and
 * `"3.10"` is `[3, 10]`. Returns `undefined` for any other shape; the
 * language's option validation already rejects those, so the gate never
 * sees one from a real config.
 */
function parseVersion(version: string): NumericVersion | undefined {
  if (!/^\d+(?:\.\d+)?$/u.test(version)) return undefined;
  const [major, minor = '0'] = version.split('.');
  return [Number(major), Number(minor)];
}

/**
 * Compares two `MAJOR[.MINOR]` versions numerically, major first, then minor:
 * negative when `a` is older, `0` when equal, positive when `a` is newer. So
 * `"3.10"` is newer than `"3.2"`, and `"4"` equals `"4.0"`.
 */
function compareVersions(a: NumericVersion, b: NumericVersion): number {
  return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1];
}

/**
 * The dialects whose `minBashVersion` is a Bash version. `bats` test files run
 * under Bash, so they are gated exactly like `bash` files.
 */
const BASH_DIALECTS: ReadonlySet<ShellDialect> = new Set(['bash', 'bats']);

/**
 * Whether `feature` is available to a file linted with `languageOptions`.
 *
 * - `dialect: "posix"`: available only when the gate's `posix` is `true`,
 *   regardless of Bash releases (a Bash-only feature is never available).
 * - `dialect: "bash"` (the default) or `"bats"`: an unset `minBashVersion`
 *   means no Bash version constraint, so every Bash feature is available. A set
 *   `minBashVersion` makes the feature available when it is the gate's `bash`
 *   minimum or newer, comparing major then minor numerically (`"4"` is
 *   `4.0`; `"3.10"` is newer than `"3.2"`). A `null` minimum is available at
 *   every version.
 * - `dialect: "mksh"` or `"zsh"`: the table carries no data for these
 *   shells. Config validation rejects `minBashVersion` for them; no Bash
 *   gate applies and every feature is available.
 *
 * @internal
 */
export function isFeatureAvailable(
  feature: CompatFeature,
  languageOptions: GateLanguageOptions,
): boolean {
  const gate = FEATURE_GATES[feature];
  const dialect = languageOptions.dialect ?? 'bash';
  if (dialect === 'posix') return gate.posix;
  if (!BASH_DIALECTS.has(dialect)) return true;
  const { minBashVersion } = languageOptions;
  if (minBashVersion === undefined || gate.bash === null) return true;
  const floor = parseVersion(minBashVersion);
  const minimum = parseVersion(gate.bash);
  if (floor === undefined || minimum === undefined) return true;
  return compareVersions(floor, minimum) >= 0;
}

/**
 * Human-readable words for a gate's report: what the feature needs
 * (`required`, such as `bash 4.0 or newer`) and what the file must support
 * (`target`, such as `bash 3.2` or `POSIX sh`). Compat rule messages
 * interpolate both as `{{required}}` and `{{target}}`.
 *
 * @internal
 */
export interface GateDescription {
  readonly required: string;
  readonly target: string;
}

/**
 * Describes why `feature` is unavailable under `languageOptions`, for a
 * report's message data. Call it only when {@link isFeatureAvailable} is
 * `false`.
 *
 * @internal
 */
export function describeGate(
  feature: CompatFeature,
  languageOptions: GateLanguageOptions,
): GateDescription {
  const gate = FEATURE_GATES[feature];
  const required = gate.bash === null ? 'bash' : `bash ${gate.bash} or newer`;
  const target =
    (languageOptions.dialect ?? 'bash') === 'posix'
      ? 'POSIX sh'
      : `bash ${languageOptions.minBashVersion ?? ''}`.trim();
  return { required, target };
}
