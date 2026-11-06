/**
 * Resolves project wrapper facts once per consuming rule. Shared facts precede
 * the rule's built-in table, so an explicit option shape replaces the default
 * for that name. Rules retain their distinct built-in scopes, but never their
 * own interpretation of a configured project wrapper.
 *
 * ESLINT_SH_WRAPPER_SETTING rejects malformed bindings; ESLINT_SH_WRAPPER_CONFLICT rejects contradictory shared facts instead of choosing a policy by list order.
 */
import { configurationMessage } from '../configuration-message.js';
import type { SettingsConfig } from '@eslint/core';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import {
  networkWrapperSpec,
  sameWrapperOptions,
  validateWrapperSetting,
} from './resolve-network-wrapper.js';

/** The rule-context fields needed to resolve shared wrappers and their path spellings. @public */
export interface TransparentWrappersBindingContext {
  /** Shared ESLint configuration containing the project's shell facts. */
  readonly settings: SettingsConfig;
  /** The current file supplies path spellings without filesystem inspection or execution. */
  readonly sourceCode: ShellSourceCode;
}

/** The user-written setting path, extended with indices and fields in configuration errors. */
const SETTING = 'settings.sh.transparentWrappers';

/** A name-only entry preserves a known utility's default flag handling. */
function asSpec(value: string | WrapperSpec): WrapperSpec {
  if (typeof value !== 'string') {
    return value;
  }
  return (
    DEFAULT_TRANSPARENT_WRAPPERS.find((spec) => spec.names.includes(value)) ?? { names: [value] }
  );
}

/**
 * Returns the shared project wrappers followed by `builtIns` (defaults when
 * omitted). Entries accept command names or JSON-expressible `WrapperSpec`s
 * in `settings: { sh: { transparentWrappers: [...] } }`. The shared network
 * wrapper is also transparent; conflicting specs for the same project name
 * throw rather than allowing policies to disagree. Shared specs compare effective
 * grammars for overlapping names, normalizing matcher defaults and retaining
 * expanded built-in flag patterns; an extra transparent alias does not acquire
 * network approval. Explicit specs remain complete replacements. Duplicate project
 * names are rejected so list order cannot silently choose their meaning.
 *
 * Utility wrappers match absolute and relative paths by basename. Path words
 * remain unchanged in analysis results. `shellBuiltin: true` entries match
 * exact names only: an executable path cannot acquire in-process semantics.
 * An explicit path spec takes precedence over a basename fallback regardless
 * of configuration order.
 * Aliases are built even when only `builtIns` are supplied. Overridden names
 * are removed from lower-priority entries, preserving their unrelated aliases
 * and preventing a utility entry from undoing an exact-name builtin override.
 * The input tables are never mutated.
 *
 * @param context - The consuming rule's context.
 * @param builtIns - The rule's own built-in wrapper scope.
 * @throws Error with `ESLINT_SH_WRAPPER_SETTING` for malformed bindings, or
 * `ESLINT_SH_WRAPPER_CONFLICT` for duplicate names or contradictory shared policies.
 * @public
 */
export function resolveTransparentWrappers(
  context: TransparentWrappersBindingContext,
  builtIns: readonly WrapperSpec[] = DEFAULT_TRANSPARENT_WRAPPERS,
): readonly WrapperSpec[] {
  const sh = context.settings.sh;
  const value: unknown =
    typeof sh === 'object' && sh !== null
      ? (sh as Record<string, unknown>).transparentWrappers
      : undefined;
  if (value !== undefined && !Array.isArray(value)) {
    throw Object.assign(
      new Error(
        configurationMessage(SETTING, 'expected an array of command names or wrapper specs', value),
      ),
      { code: 'ESLINT_SH_WRAPPER_SETTING' },
    );
  }
  const configured: readonly WrapperSpec[] = (value ?? []).map((entry: unknown, index: number) =>
    asSpec(validateWrapperSetting(entry, `${SETTING}[${String(index)}]`)),
  );
  const names = new Set<string>();
  for (const [index, spec] of configured.entries()) {
    for (const name of spec.names) {
      if (names.has(name)) {
        throw Object.assign(
          new Error(
            configurationMessage(
              `${SETTING}[${String(index)}]`,
              `duplicate wrapper name ${JSON.stringify(name)}`,
              value?.[index],
            ),
          ),
          { code: 'ESLINT_SH_WRAPPER_CONFLICT' },
        );
      }
      names.add(name);
    }
  }
  const network = networkWrapperSpec(context.settings);
  for (const [index, spec] of configured.entries()) {
    if (
      network !== null &&
      spec.names.some((name) => network.names.includes(name)) &&
      !sameWrapperOptions(spec, network)
    ) {
      throw Object.assign(
        new Error(
          configurationMessage(
            `${SETTING}[${String(index)}]`,
            'wrapper spec conflicts with settings.sh.networkWrapper',
            value?.[index],
          ),
        ),
        { code: 'ESLINT_SH_WRAPPER_CONFLICT' },
      );
    }
  }
  // Precedence applies to names, including their path-matching semantics.
  // Keeping a shadowed utility name could recreate an alias that a higher
  // priority shellBuiltin entry explicitly excludes.
  const table: WrapperSpec[] = [];
  const claimed = new Set<string>();
  for (const spec of [...configured, ...(network === null ? [] : [network]), ...builtIns]) {
    const remaining = spec.names.filter((name) => !claimed.has(name));
    if (remaining.length === 0) {
      continue;
    }
    table.push(remaining.length === spec.names.length ? spec : { ...spec, names: remaining });
    for (const name of remaining) {
      claimed.add(name);
    }
  }
  // Relative utility paths need exact aliases in sh-ast. Derive them only from
  // static argv words in this file; no path is resolved or executed here.
  const paths = new Map<string, WrapperSpec>();
  for (const site of context.sourceCode.getCommandInventory().commands) {
    for (const word of site.argv) {
      if (!word.static || !word.text.includes('/') || paths.has(word.text)) {
        continue;
      }
      const base = word.text.slice(word.text.lastIndexOf('/') + 1);
      const spec =
        table.find((entry) => entry.names.includes(word.text)) ??
        table.find((entry) => entry.shellBuiltin !== true && entry.names.includes(base));
      // Keep the selected exact spelling ahead of generic entries; deriving
      // an alias from an earlier basename would erase an explicit path's flags.
      if (spec !== undefined) {
        paths.set(word.text, { ...spec, names: [word.text] });
      }
    }
  }
  return [...paths.values(), ...table];
}
