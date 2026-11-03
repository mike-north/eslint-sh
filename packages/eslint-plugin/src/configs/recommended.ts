/**
 * The `sh/recommended` shared config: the preset most users extend to adopt
 * eslint-sh.
 *
 * Its job is to take `language: 'sh/sh'` out of the user's hands. A config
 * that forgets that key makes ESLint parse shell scripts as JavaScript, and
 * none of this plugin's code runs to explain why. Extending this preset
 * supplies the key, together with the plugin registration it resolves
 * against.
 *
 * Shape contract (binding for every config this plugin ships):
 *
 * - A single config object, not an array, so it composes through
 *   `extends: [sh.configs.recommended, ...]` and through object spread.
 * - No `files`, `ignores` or `languageOptions`. ESLint intersects an extended
 *   config's `files` with the extending entry's `files`, so a preset that
 *   carried its own globs would silently drop any path the user matched
 *   outside them (extensionless scripts such as `scripts/deploy` in
 *   particular). Without `files`, the preset inherits exactly the globs the
 *   user wrote. Shell paths are the user's knowledge; the preset never
 *   guesses them.
 * - The plugin is registered under the key `sh`, because `language: 'sh/sh'`
 *   resolves against the config's plugin key, not `meta.namespace`. The
 *   registered value is the plugin's own default export, so a user who also
 *   writes `plugins: { sh }` registers the identical object and ESLint
 *   accepts it.
 *
 * Rule membership follows the **Configs** column of the rule catalog
 * (rules marked `R`): safe defaults that assume no project
 * conventions. A rule joins this preset only by appearing in that column; a
 * test parses the catalog and fails when the two drift apart.
 */
import type { ConfigObject, Plugin, RulesConfig } from '@eslint/core';

/**
 * The rules `sh/recommended` enables, with their severities, keyed as a user
 * writes them (`sh/<rule-name>`).
 *
 * `no-secret-flags` is a heuristic screen with documented false positives, and
 * `quote-expansions` duplicates shellcheck's SC2086 for teams that also run
 * shellcheck, so both report at `warn` here; every other member is `error`. `agent-authored`
 * extends this record, so a rule added here is enabled there too.
 *
 * @internal
 */
export const recommendedRules: Readonly<RulesConfig> = {
  'sh/require-strict-mode': 'error',
  'sh/require-shebang': 'error',
  'sh/no-eval': 'error',
  'sh/no-secret-flags': 'warn',
  'sh/no-unchecked-cd': 'error',
  'sh/compat/shebang-matches-dialect': 'error',
  'sh/quote-expansions': 'warn',
};

/**
 * Builds the `sh/recommended` config bound to `plugin`, which must be this
 * package's default export (the preset registers it under `plugins.sh`).
 *
 * @internal
 */
export function createRecommendedConfig(plugin: Plugin): ConfigObject {
  return {
    name: 'sh/recommended',
    plugins: { sh: plugin },
    language: 'sh/sh',
    rules: { ...recommendedRules },
  };
}
