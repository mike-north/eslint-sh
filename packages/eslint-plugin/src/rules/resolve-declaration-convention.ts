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
 * The resolver is public so a rule pack can write its own consumer of the
 * bound convention and get exactly the precedence, validation and error text
 * the built-in consumers (`sh/no-undeclared-commands`,
 * `sh/no-unused-declarations`) use, instead of re-implementing them.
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
 * Any rule `context` satisfies it, so a rule passes its own `context`.
 *
 * @public
 */
export interface DeclarationConventionBindingContext {
  /** The rule id as configured (`pack/my-rule`), named in an option-binding error. */
  readonly id: string;
  /** The rule's configured options; the first may carry `declarationConvention`. */
  readonly options: readonly unknown[];
  /** The shared settings; `settings.sh.declarationConvention` is the usual binding. */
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
 * `removeDeclaration` or `declarationHint` hook is present at all, a function
 * there too. Throws an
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
  for (const hook of ['removeDeclaration', 'declarationHint'] as const) {
    if (value[hook] !== undefined && typeof value[hook] !== 'function') {
      throw new Error(
        `Invalid ${setting}: its optional \`${hook}\` hook must be a function when present, but got ${typeof value[hook]}.`,
      );
    }
  }
}

/**
 * Resolves the declaration convention bound for the rule running in
 * `context`: the rule's `declarationConvention` option, else
 * `settings.sh.declarationConvention`, else `null` (the rule is inert).
 *
 * Throws an `Error` naming the offending setting when the configured value is
 * present but does not implement `declaredCommands` (or has a non-function
 * `removeDeclaration`). The message names where the value came from and what
 * it was, for example one beginning
 * `Invalid settings.sh.declarationConvention: expected a declaration convention`
 * and ending `but got string "jq".` Call it from `create()`, so the error
 * surfaces as ESLint's
 * configuration message for the file being linted.
 *
 * A rule that receives `null` should register no listeners: with no
 * convention bound, a convention consumer has nothing to check.
 *
 * @example
 * ```ts
 * import {
 *   defineShellRule,
 *   readDeclaredCommands,
 *   resolveDeclarationConvention,
 * } from '@eslint-sh/eslint-plugin';
 *
 * export const maxDeclaredCommands = defineShellRule({
 *   meta: { schema: [], messages: { tooMany: 'Declare at most 5 commands.' } },
 *   create(context) {
 *     const convention = resolveDeclarationConvention(context);
 *     if (convention === null) return {};
 *     return {
 *       File(node) {
 *         // Validated declarations for the file `context` is linting.
 *         if (readDeclaredCommands(convention, context).length > 5) {
 *           context.report({ node, messageId: 'tooMany' });
 *         }
 *       },
 *     };
 *   },
 * });
 * ```
 *
 * @public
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
