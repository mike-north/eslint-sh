/**
 * Binding resolution for the declaration-convention extension point: the one
 * place a rule finds out which {@link DeclarationConvention} the consumer has
 * bound, if any.
 *
 * Every rule that consumes a convention calls
 * {@link resolveDeclarationConvention} from its `create()`, so all of them
 * agree on precedence, on what "not configured" means, and on how a
 * misconfiguration is reported. The precedence is:
 *
 * 1. the rule's own `declarationConvention` option (its first options
 *    object), so one rule can be pointed at a different convention. ESLint
 *    flat config copies rule options with `structuredClone`, so a convention
 *    whose methods are own properties is rejected there by ESLint itself
 *    ("could not be cloned"), and a class instance arrives with its methods
 *    stripped and fails the check below. In practice consumers bind through
 *    settings;
 * 2. the shared `settings.sh.declarationConvention`, bound once for every
 *    consuming rule;
 * 3. otherwise `null`: no convention is bound and the consuming rule is
 *    inert — it reports nothing. Shipping a default would smuggle one
 *    project's declaration policy into every project.
 *
 * Only an absent (`undefined`) value falls through to the next source. Any
 * other value is the consumer's explicit choice and must be a convention; if
 * it is not, resolution throws an error that names the offending setting, so
 * the misconfiguration surfaces as a readable configuration message rather
 * than a `TypeError` from deep inside a rule.
 *
 * This module is internal: rules shipped in this package use it.
 */
import type { SettingsConfig } from '@eslint/core';
import type { DeclarationConvention } from '../declaration-conventions/declaration-convention.js';

/**
 * The key a convention is bound under, both in a consuming rule's options
 * object and in the plugin's `settings.sh` namespace.
 */
const DECLARATION_CONVENTION_KEY = 'declarationConvention';

/**
 * The slice of an ESLint rule context that binding resolution reads: the rule
 * id (for error messages), its configured options, and the shared settings.
 * Any rule `context` satisfies it.
 *
 * @internal
 */
export interface DeclarationConventionBindingContext {
  readonly id: string;
  readonly options: readonly unknown[];
  readonly settings: SettingsConfig;
}

/** `value` is an object (not `null`) whose properties can be read. */
function isObjectLike(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null;
}

/** A short description of a value that is not a convention, for an error message. */
function describeValue(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  if (isObjectLike(value)) {
    return typeof value.declaredCommands === 'undefined'
      ? 'an object with no `declaredCommands` method'
      : `an object whose \`declaredCommands\` is ${typeof value.declaredCommands}, not a function`;
  }
  switch (typeof value) {
    case 'string':
      return `string ${JSON.stringify(value)}`;
    case 'number':
    case 'boolean':
    case 'bigint':
    case 'symbol':
      return `${typeof value} ${String(value)}`;
    default:
      return typeof value;
  }
}

/**
 * Checks that `value`, configured at `setting`, implements
 * {@link DeclarationConvention}: a `declaredCommands` function, and, when a
 * `removeDeclaration` hook is present at all, a function there too. Throws an
 * error naming `setting` otherwise.
 */
function assertDeclarationConvention(
  value: unknown,
  setting: string,
): asserts value is DeclarationConvention {
  const expected =
    'expected a declaration convention: an object with a `declaredCommands(sourceCode)` method';
  if (!isObjectLike(value) || typeof value.declaredCommands !== 'function') {
    throw new Error(`Invalid ${setting}: ${expected}, but got ${describeValue(value)}.`);
  }
  if (value.removeDeclaration !== undefined && typeof value.removeDeclaration !== 'function') {
    throw new Error(
      `Invalid ${setting}: its optional \`removeDeclaration\` hook must be a function when present, but got ${typeof value.removeDeclaration}.`,
    );
  }
}

/**
 * Resolves the declaration convention bound for the rule running in
 * `context`: the rule's `declarationConvention` option, else
 * `settings.sh.declarationConvention`, else `null` (the rule is inert).
 *
 * Throws an `Error` naming the offending setting when the configured value is
 * present but does not implement `declaredCommands` (or has a non-function
 * `removeDeclaration`).
 *
 * @internal
 */
export function resolveDeclarationConvention(
  context: DeclarationConventionBindingContext,
): DeclarationConvention | null {
  const ruleOptions = context.options[0];
  if (isObjectLike(ruleOptions) && ruleOptions[DECLARATION_CONVENTION_KEY] !== undefined) {
    const fromOption = ruleOptions[DECLARATION_CONVENTION_KEY];
    assertDeclarationConvention(
      fromOption,
      `option \`${DECLARATION_CONVENTION_KEY}\` of rule "${context.id}"`,
    );
    return fromOption;
  }

  const shSettings = context.settings.sh;
  if (isObjectLike(shSettings) && shSettings[DECLARATION_CONVENTION_KEY] !== undefined) {
    const fromSettings = shSettings[DECLARATION_CONVENTION_KEY];
    assertDeclarationConvention(fromSettings, `settings.sh.${DECLARATION_CONVENTION_KEY}`);
    return fromSettings;
  }

  return null;
}
