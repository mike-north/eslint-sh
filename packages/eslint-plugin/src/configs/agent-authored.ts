/**
 * The `sh/agent-authored` shared config: the strict preset for scripts that
 * are machine-written and human-reviewed.
 *
 * Such a script is only as trustworthy as a reviewer's ability to vouch for
 * it mechanically, so this preset adds the contract rules on top of
 * `sh/recommended`: every command a script runs must be statically
 * enumerable, declared, and (for network access) routed through the
 * project's wrapper, and no script may stop to prompt a terminal that may not
 * exist (`require-tty-guard`). Each contract rule reports at `error`, and so
 * do `no-secret-flags` and `quote-expansions`, which `recommended` keeps at
 * `warn`.
 *
 * It follows the same shape contract as `sh/recommended` (see
 * `./recommended.ts`): one files-less config object that registers this
 * plugin under `sh` and selects `language: 'sh/sh'`, so the two presets are
 * interchangeable inside a user's `extends`.
 *
 * `max-script-complexity` keeps a machine-written script small enough for a
 * reviewer to read in one sitting.
 *
 * Three members are inert until configured: `no-undeclared-commands` and
 * `no-unused-declarations` need a declaration convention bound in
 * `settings.sh.declarationConvention`, and `require-network-wrapper` needs a
 * wrapper, set once in `settings.sh.networkWrapper` (which the declaration
 * rules also read) or as the rule's `wrapper` option. They are enabled here so that binding the convention or
 * wrapper is the only step a project takes; shipping a default convention or
 * wrapper would impose one project's policy on every project.
 *
 * Rule membership follows the **Configs** column of the rule catalog
 * (rules marked `A`), which a test checks against this
 * module.
 */
import type { ConfigObject, Plugin, RulesConfig } from '@eslint/core';
import { recommendedRules } from './recommended.js';

/**
 * The rules `sh/agent-authored` enables: every `sh/recommended` rule, then
 * the contract rules, all at `error`.
 */
const agentAuthoredRules: Readonly<RulesConfig> = {
  ...recommendedRules,
  'sh/no-secret-flags': 'error',
  'sh/quote-expansions': 'error',
  'sh/no-dynamic-invocation': 'error',
  'sh/no-masked-exit-status': 'error',
  'sh/max-script-complexity': 'error',
  'sh/no-secret-env-reads': 'error',
  'sh/no-undeclared-commands': 'error',
  'sh/no-unused-declarations': 'error',
  'sh/prefer-local': 'error',
  'sh/require-network-wrapper': 'error',
  'sh/require-tty-guard': 'error',
};

/**
 * Builds the `sh/agent-authored` config bound to `plugin`, which must be this
 * package's default export (the preset registers it under `plugins.sh`).
 *
 * @internal
 */
export function createAgentAuthoredConfig(plugin: Plugin): ConfigObject {
  return {
    name: 'sh/agent-authored',
    plugins: { sh: plugin },
    language: 'sh/sh',
    rules: { ...agentAuthoredRules },
  };
}
