/**
 * Resolves the project-wide declaration policy from shared ESLint settings.
 * Every consuming rule must use the same convention: rule options are cloned by
 * ESLint and cannot carry the convention's methods. No implicit convention is
 * supplied, because declaration policy belongs to the project.
 */
import type { SettingsConfig } from '@eslint/core';
import type { DeclarationConvention } from '../declaration-conventions/declaration-convention.js';

/** The shared setting key that names the project's declaration policy. */
const DECLARATION_CONVENTION_KEY = 'declarationConvention';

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
 * Returns the convention bound in `settings.sh.declarationConvention`, or `null`
 * when absent. Present invalid values throw an error naming the shared setting.
 *
 * Use {@link getDeclaredCommands} to read validated declarations. This narrow
 * resolver exists for consumers that also need a convention hook, such as
 * `removeDeclaration`; it never exposes rule-specific binding policy.
 *
 * @public
 */
export function resolveDeclarationConvention(context: {
  readonly settings: SettingsConfig;
}): DeclarationConvention | null {
  const shSettings = context.settings.sh;
  if (isObjectLike(shSettings) && shSettings[DECLARATION_CONVENTION_KEY] !== undefined) {
    const fromSettings = shSettings[DECLARATION_CONVENTION_KEY];
    assertDeclarationConvention(fromSettings, `settings.sh.${DECLARATION_CONVENTION_KEY}`);
    return fromSettings;
  }

  return null;
}
