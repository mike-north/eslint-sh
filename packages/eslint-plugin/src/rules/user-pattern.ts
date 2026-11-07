/**
 * Compiling regular-expression sources that a rule takes from its options and
 * tests against text from the linted script. Every source uses Unicode (`u`)
 * semantics; callers choose whether matching also ignores case.
 *
 * The configuration is trusted, but the subject is not: when the plugin lints
 * a repository it does not control, the script's author picks the names a
 * pattern runs against. V8's backtracking engine takes time exponential in the
 * subject's length for a pattern that repeats a group which itself repeats,
 * such as `^([A-Z]+_?)*_KEY$` against `AAAA…Ax`. {@link compileUserPattern}
 * rejects the common form of such a pattern as a configuration error, so the
 * accident of writing one is caught. It is not a proof that an accepted
 * pattern is safe.
 *
 * The check is a static star-height test: a quantifier that repeats (`*`, `+`,
 * `{n,}` or `{n,m}` with `m > 1`) applied to a group that already contains a
 * repeating quantifier is rejected. It is conservative. A nested repetition
 * that happens to be linear, such as `(a*b)*`, is rejected too; a rewrite
 * without the nesting exists only for some such patterns. It does not detect every
 * super-linear pattern: an alternation whose branches overlap under a
 * repetition (`^([A-Z]|[A-Z0-9])+_KEY$`, `(a|a)+$`) passes, and so do
 * adjacent quantifiers that can match the same text (`.*.*.*x`), whose cost is
 * polynomial in the name's length. The rule docs list these limits.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/221
 */

import { configurationMessage } from '../configuration-message.js';

/**
 * Where in a source a rejected nested repetition was found, for the error message.
 *
 * @internal
 */
interface NestedRepetition {
  /** The outer repeating quantifier as written, such as `*` or `{2,}`. */
  readonly outer: string;
  /** The text of the group the outer quantifier repeats, such as `([A-Z]+_?)`. */
  readonly group: string;
}

/** Matches a `{n}`, `{n,}` or `{n,m}` quantifier at the start of the string. */
const BRACE_QUANTIFIER = /^\{\d+(?:,\d*)?\}/u;

/**
 * One open group while scanning a source: where it starts, and whether
 * anything inside it (at any depth) carries a repeating quantifier.
 */
interface Frame {
  readonly start: number;
  containsRepetition: boolean;
}

/**
 * Reads the quantifier starting at `source[i]`, if there is one. Returns its
 * length in characters, including a trailing lazy `?`, and whether it can
 * match its atom more than once.
 */
function readQuantifier(
  source: string,
  i: number,
): { readonly length: number; readonly repeats: boolean } | undefined {
  const char = source[i];
  let length: number;
  let repeats: boolean;
  if (char === '*' || char === '+') {
    length = 1;
    repeats = true;
  } else if (char === '?') {
    length = 1;
    repeats = false;
  } else if (char === '{') {
    const match = BRACE_QUANTIFIER.exec(source.slice(i));
    // Without the `u` flag a `{` that does not form a quantifier is a literal.
    if (match === null) return undefined;
    length = match[0].length;
    // `{n}` repeats at most n times, `{n,}` without bound, `{n,m}` at most m times.
    const bounds = match[0].slice(1, -1);
    const comma = bounds.indexOf(',');
    const upper =
      comma === -1
        ? Number(bounds)
        : comma === bounds.length - 1
          ? Infinity
          : Number(bounds.slice(comma + 1));
    repeats = upper > 1;
  } else {
    return undefined;
  }
  // A lazy quantifier (`*?`, `{2,}?`) backtracks the same way.
  if (source[i + length] === '?') length++;
  return { length, repeats };
}

/**
 * Returns the index just past the escape sequence starting at `source[i]`
 * (which is `\`). Braced and angled forms (`\u{…}`, `\p{…}`, `\k<…>`) are
 * consumed whole, so their braces are not read as a quantifier.
 */
function skipEscape(source: string, i: number): number {
  const next = source[i + 1];
  const close = next === 'k' ? '>' : '}';
  const open = next === 'k' ? '<' : '{';
  if ((next === 'u' || next === 'p' || next === 'P' || next === 'k') && source[i + 2] === open) {
    const end = source.indexOf(close, i + 3);
    if (end !== -1) return end + 1;
  }
  return i + 2;
}

/** Returns the index just past the character class starting at `source[i]` (which is `[`). */
function skipClass(source: string, i: number): number {
  let j = i + 1;
  if (source[j] === '^') j++;
  while (j < source.length && source[j] !== ']') {
    j = source[j] === '\\' ? j + 2 : j + 1;
  }
  return j + 1;
}

/**
 * Finds a repeating quantifier applied to a group that already contains one,
 * the shape that makes a backtracking engine exponential. Returns the first
 * such nesting, or `undefined` when the source has star height of at most one.
 *
 * The source is assumed to be a valid regular expression; the caller compiles
 * it first.
 *
 * @internal
 */
function findNestedRepetition(source: string): NestedRepetition | undefined {
  const stack: Frame[] = [{ start: 0, containsRepetition: false }];

  let i = 0;
  while (i < source.length) {
    const char = source[i];
    // The atom just read: where it starts, where it ends, and whether it
    // already contains a repetition (only a group can).
    let atomStart = i;
    let atomEnd: number;
    let atomRepeats = false;

    if (char === '\\') {
      atomEnd = skipEscape(source, i);
    } else if (char === '[') {
      atomEnd = skipClass(source, i);
    } else if (char === '(') {
      stack.push({ start: i, containsRepetition: false });
      i++;
      continue;
    } else if (char === ')') {
      const frame = stack.pop();
      // An unbalanced `)` is a syntax error the caller already rejected.
      if (frame === undefined || stack.length === 0) return undefined;
      atomStart = frame.start;
      atomEnd = i + 1;
      atomRepeats = frame.containsRepetition;
    } else {
      atomEnd = i + 1;
    }

    const quantifier = readQuantifier(source, atomEnd);
    if (quantifier?.repeats === true && atomRepeats) {
      return {
        outer: source.slice(atomEnd, atomEnd + quantifier.length),
        group: source.slice(atomStart, atomEnd),
      };
    }
    const top = stack.at(-1);
    if (top !== undefined && (atomRepeats || quantifier?.repeats === true)) {
      top.containsRepetition = true;
    }
    i = atomEnd + (quantifier?.length ?? 0);
  }
  return undefined;
}

/**
 * Compiles a regular-expression source from a rule option that will be tested
 * against script-controlled text. Throws a `TypeError` naming the rule and the
 * option and source when it is not a valid Unicode expression, or when it nests one
 * repetition inside another (see {@link findNestedRepetition}). ESLint reports
 * the error from the rule's `create()`, so it surfaces on the first file linted
 * with the rule ("Occurred while linting <file>"), not when the config loads.
 *
 * @param rule - The configured rule ID (context.id), including the caller's plugin namespace.
 * @param option - The option as the user wrote it, such as `patterns[0]`.
 * @param source - The regular-expression source.
 * @param flags - Rule-specific flags. Unicode semantics are always added;
 * case-insensitivity is preserved without changing the subject or source.
 *
 * @internal
 */
export function compileUserPattern(
  rule: string,
  option: string,
  source: string,
  flags: string,
): RegExp {
  let pattern: RegExp;
  try {
    pattern = new RegExp(source, flags.includes('u') ? flags : `${flags}u`);
  } catch (cause) {
    // Syntax and policy refusal are separate identities: only syntax has a compiler cause.
    throw Object.assign(
      new TypeError(
        configurationMessage(
          `rules[${JSON.stringify(rule)}].${option}`,
          'must be a valid regular expression',
          source,
        ),
        { cause },
      ),
      { code: 'ESLINT_SH_PATTERN_SYNTAX' },
    );
  }
  const nested = findNestedRepetition(source);
  if (nested !== undefined) {
    throw Object.assign(
      new TypeError(
        configurationMessage(
          `rules[${JSON.stringify(rule)}].${option}`,
          `repeats ${nested.group} with \`${nested.outer}\`, and that group already repeats. ` +
            'The pattern runs against names the linted script chooses, and a nested repetition can take exponential time on a long name. ' +
            'Rewrite it with one level of repetition, for example `[A-Z0-9_]*` instead of `([A-Z]+_?)*`',
          source,
        ),
      ),
      { code: 'ESLINT_SH_PATTERN_REPETITION' },
    );
  }
  return pattern;
}

export { findNestedRepetition };
