/**
 * The shared `settings.sh.networkWrapper` binding: the one place a project
 * names the wrapper its network commands must run through, so every rule
 * whose findings depend on that wrapper reads the same declaration.
 *
 * Two different statements are involved, and this setting makes only one of
 * them:
 *
 * - **Policy:** network commands must run through this wrapper. That is what
 *   `sh/require-network-wrapper` enforces, and this setting states it.
 * - **Fact:** this wrapper runs the command named after it. The policy implies
 *   the fact (a wrapper that encloses `curl` runs `curl`), so
 *   `sh/no-undeclared-commands` and `sh/no-unused-declarations` look through
 *   the network wrapper when it is set here. The converse does not hold: a
 *   transparent wrapper such as `with-lock` is not the network wrapper, and
 *   stays in those rules' `transparentWrappers` option.
 *
 * ESLint gives a rule no way to read another rule's options, so a wrapper set
 * only as `require-network-wrapper`'s `wrapper` option is invisible to the
 * declaration rules. Shared settings are visible to every rule; that is why
 * the one declaration lives here.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';

/** The setting's dotted path, as error messages name it. */
const SETTING = 'settings.sh.networkWrapper';

/**
 * The `WrapperSpec` fields the setting accepts: the JSON-expressible ones,
 * the same set `sh/require-network-wrapper`'s `wrapper` option schema allows.
 */
const STRING_LIST_FIELDS = ['noArgFlags', 'argFlags', 'unresolvableFlags', 'stopsChainFlags'];
const ASSIGNMENT_OPERANDS = ['shell-identifier', 'env', 'sudo'];
const KNOWN_FIELDS = new Set([
  'names',
  ...STRING_LIST_FIELDS,
  'positionalOperandsBeforeCommand',
  'assignmentOperands',
  'shellBuiltin',
]);

/** `true` when `value` is an array of non-empty strings. */
function isStringList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === 'string' && item.length > 0)
  );
}

/** Throws the setting's configuration error with `detail`. */
function invalid(detail: string): never {
  throw new Error(`Invalid ${SETTING}: ${detail}`);
}

/**
 * Checks a configured value and returns it typed: a non-empty command name,
 * or a `WrapperSpec` object made of the JSON-expressible fields.
 */
function validate(value: unknown): string | WrapperSpec {
  if (typeof value === 'string') {
    if (value.length === 0) invalid('expected a command name or a wrapper spec, but got "".');
    return value;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    const got = value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value;
    invalid(`expected a command name or a wrapper spec ({ names: [...] }), but got ${got}.`);
  }
  const spec = value as Record<string, unknown>;
  for (const key of Object.keys(spec)) {
    if (!KNOWN_FIELDS.has(key)) invalid(`unknown wrapper spec field \`${key}\`.`);
  }
  if (!isStringList(spec.names) || spec.names.length === 0) {
    invalid('`names` must be a non-empty array of non-empty strings.');
  }
  for (const field of STRING_LIST_FIELDS) {
    if (spec[field] !== undefined && !isStringList(spec[field])) {
      invalid(`\`${field}\` must be an array of non-empty strings.`);
    }
  }
  if (spec.shellBuiltin !== undefined && typeof spec.shellBuiltin !== 'boolean') {
    invalid('`shellBuiltin` must be a boolean.');
  }
  const positional = spec.positionalOperandsBeforeCommand;
  if (positional !== undefined && !(Number.isInteger(positional) && (positional as number) >= 0)) {
    invalid('`positionalOperandsBeforeCommand` must be a non-negative integer.');
  }
  const assignment = spec.assignmentOperands;
  if (assignment !== undefined && !ASSIGNMENT_OPERANDS.includes(assignment as string)) {
    invalid(`\`assignmentOperands\` must be one of ${ASSIGNMENT_OPERANDS.join(', ')}.`);
  }
  return spec as unknown as WrapperSpec;
}

/**
 * Reads `settings.sh.networkWrapper`: the configured name or `WrapperSpec`,
 * or `undefined` when it is not set. Throws an error that starts
 * `Invalid settings.sh.networkWrapper:` when the value is malformed. Call it
 * from `create()`, so the error surfaces as ESLint's configuration message.
 *
 * @internal
 */
export function readNetworkWrapperSetting(
  settings: Readonly<Record<string, unknown>>,
): string | WrapperSpec | undefined {
  const sh = settings.sh;
  if (typeof sh !== 'object' || sh === null) return undefined;
  const value = (sh as Record<string, unknown>).networkWrapper;
  return value === undefined ? undefined : validate(value);
}

/**
 * The `WrapperSpec` for the network wrapper set in `settings.sh.networkWrapper`,
 * for a rule that looks through wrappers, or `null` when none is set. A name
 * that is one of `sh-ast/analyze`'s default wrappers (`timeout`) keeps that
 * entry's known options; any other name is a wrapper with no options.
 *
 * @internal
 */
export function networkWrapperSpec(
  settings: Readonly<Record<string, unknown>>,
): WrapperSpec | null {
  const wrapper = readNetworkWrapperSetting(settings);
  if (wrapper === undefined) return null;
  if (typeof wrapper !== 'string') return wrapper;
  return (
    DEFAULT_TRANSPARENT_WRAPPERS.find((spec) => spec.names.includes(wrapper)) ?? {
      names: [wrapper],
    }
  );
}
