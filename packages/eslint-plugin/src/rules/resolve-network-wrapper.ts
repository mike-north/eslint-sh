/**
 * Reads the shared network policy and validates JSON-expressible wrapper specs.
 * A network wrapper also supplies a transparent-wrapper fact to every consumer.
 */
import { configurationMessage } from '../configuration-message.js';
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

/**
 * Checks a configured value and returns it typed: a non-empty command name,
 * or a `WrapperSpec` object made of the JSON-expressible fields.
 * @internal
 */
export function validateWrapperSetting(value: unknown, setting: string): string | WrapperSpec {
  /** Names the configuration binding instead of exposing an analysis failure. */
  function invalid(detail: string, field?: string): never {
    // The setting owns malformed JSON specs; analysis errors keep their own identity.
    const where = field === undefined ? setting : `${setting}.${field}`;
    const received = field === undefined ? value : (value as Record<string, unknown>)[field];
    throw Object.assign(new Error(configurationMessage(where, detail, received)), {
      code: 'ESLINT_SH_WRAPPER_SETTING',
    });
  }
  if (typeof value === 'string') {
    if (value.length === 0) invalid('expected a command name or a wrapper spec');
    return value;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid('expected a command name or a wrapper spec ({ names: [...] })');
  }
  const spec = value as Record<string, unknown>;
  for (const key of Object.keys(spec)) {
    if (!KNOWN_FIELDS.has(key)) invalid('unknown wrapper spec field', key);
  }
  if (!isStringList(spec.names) || spec.names.length === 0) {
    invalid('must be a non-empty array of non-empty strings', 'names');
  }
  for (const field of STRING_LIST_FIELDS) {
    if (spec[field] !== undefined && !isStringList(spec[field])) {
      invalid('must be an array of non-empty strings', field);
    }
  }
  if (spec.shellBuiltin !== undefined && typeof spec.shellBuiltin !== 'boolean') {
    invalid('must be a boolean', 'shellBuiltin');
  }
  const positional = spec.positionalOperandsBeforeCommand;
  if (positional !== undefined && !(Number.isInteger(positional) && (positional as number) >= 0)) {
    invalid('must be a non-negative integer', 'positionalOperandsBeforeCommand');
  }
  const assignment = spec.assignmentOperands;
  if (assignment !== undefined && !ASSIGNMENT_OPERANDS.includes(assignment as string)) {
    invalid(`must be one of ${ASSIGNMENT_OPERANDS.join(', ')}`, 'assignmentOperands');
  }
  return spec as unknown as WrapperSpec;
}

/**
 * Reads `settings.sh.networkWrapper`: the configured name or `WrapperSpec`,
 * or `undefined` when it is not set. Throws `Error` with `ESLINT_SH_WRAPPER_SETTING` and the offending path when the value is malformed. Call it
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
  return value === undefined ? undefined : validateWrapperSetting(value, SETTING);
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

/**
 * Canonical effective grammar from sh-ast 0.9.0's WrapperSpec matcher, excluding
 * the names that select it. Flags are membership sets; omitted lists are empty,
 * shellBuiltin defaults to false (utility matching), and positional count
 * defaults to zero. An explicit assignment grammar supersedes the legacy
 * shell-identifier alias; otherwise there is no assignment grammar.
 *
 * Expanded built-ins may contain a flag pattern even though JSON settings may
 * not. Compare its source and flags structurally, including absence, rather
 * than attempting regex-language equivalence or inheriting omitted fields.
 */
function canonicalWrapperGrammar(spec: WrapperSpec): string {
  /** Stable membership representation for the matcher's four flag lists. */
  const flags = (values: readonly string[] | undefined): readonly string[] =>
    [...new Set(values ?? [])].sort();
  const pattern = spec.noArgFlagPattern;
  return JSON.stringify({
    noArgFlags: flags(spec.noArgFlags),
    argFlags: flags(spec.argFlags),
    unresolvableFlags: flags(spec.unresolvableFlags),
    stopsChainFlags: flags(spec.stopsChainFlags),
    shellBuiltin: spec.shellBuiltin ?? false,
    positionalOperandsBeforeCommand: spec.positionalOperandsBeforeCommand ?? 0,
    assignmentOperands:
      spec.assignmentOperands ?? (spec.skipAssignmentOperands === true ? 'shell-identifier' : null),
    noArgFlagPattern:
      pattern === undefined ? null : { source: pattern.source, flags: pattern.flags },
  });
}

/**
 * Whether overlapping wrapper names receive the same effective matcher grammar.
 * Extra aliases are independent facts, not a conflict for the shared names.
 * @internal
 */
export function sameWrapperOptions(left: WrapperSpec, right: WrapperSpec): boolean {
  return canonicalWrapperGrammar(left) === canonicalWrapperGrammar(right);
}

/**
 * Whether both specs approve the same names with the same effective grammar.
 * Network policy compares the full name set: a transparent alias alone must
 * not become an approved network wrapper. Name and flag order do not matter.
 * @internal
 */
export function sameWrapperSpec(left: WrapperSpec, right: WrapperSpec): boolean {
  return (
    JSON.stringify([...left.names].sort()) === JSON.stringify([...right.names].sort()) &&
    sameWrapperOptions(left, right)
  );
}
