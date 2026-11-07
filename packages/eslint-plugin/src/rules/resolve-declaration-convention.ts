/**
 * Resolves the project-wide declaration policy from shared ESLint settings.
 * Every consuming rule must use the same convention: rule options are cloned by
 * ESLint and cannot carry the convention's methods. No implicit convention is
 * supplied, because declaration policy belongs to the project.
 *
 * ESLINT_SH_DECLARATION_CONVENTION identifies a malformed binding, distinct
 * from a bound hook returning invalid declarations or throwing its own error.
 */
import { configurationMessage } from '../configuration-message.js';
import type { SettingsConfig } from '@eslint/core';
import type { DeclarationConvention } from '../declaration-conventions/declaration-convention.js';

/** The shared setting key that names the project's declaration policy. */
const DECLARATION_CONVENTION_KEY = 'declarationConvention';

/** `value` is an object (not `null`) whose properties can be read. */
function isObjectLike(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null;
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
    throw Object.assign(new Error(configurationMessage(setting, expected, value)), {
      code: 'ESLINT_SH_DECLARATION_CONVENTION',
    });
  }
  for (const hook of ['removeDeclaration', 'declarationHint'] as const) {
    if (value[hook] !== undefined && typeof value[hook] !== 'function') {
      throw Object.assign(
        new Error(
          configurationMessage(
            `${setting}.${hook}`,
            'optional hook must be a function when present',
            value[hook],
          ),
        ),
        { code: 'ESLINT_SH_DECLARATION_CONVENTION' },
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
 * @throws Error with `ESLINT_SH_DECLARATION_CONVENTION` for malformed bindings or optional hooks.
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
