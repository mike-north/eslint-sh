/**
 * The `sh/bash-3.2` shared config: the preset for scripts that must run on the
 * Bash 3.2 that macOS ships as `/bin/bash`.
 *
 * The parser accepts every construct its grammar knows whatever floor is
 * configured, so required Bash 3.2 support is enforced only by the `compat/*` rules.
 * This preset names that floor once (`languageOptions.minBashVersion: '3.2'`)
 * and enables the version gates except the opt-in empty-array nounset check,
 * so a project states its minimum supported Bash as a config choice instead of
 * enumerating rules.
 *
 * It follows the shape contract in `./recommended.ts`, with one deliberate
 * extension: it carries `languageOptions`, because the minimum supported version is the
 * preset's whole meaning and a pack that left it to the user would enable
 * rules that report nothing. It still carries no `files` or `ignores`, so it
 * inherits the user's globs, and it composes with the other presets through
 * `extends: [sh.configs.recommended, sh.configs['bash-3.2']]`.
 *
 * Rule membership follows the **Configs** column of the rule catalog (rows
 * marked `3.2`), which a test checks against this module.
 */
import type { ConfigObject, Plugin, RulesConfig } from '@eslint/core';

/**
 * The rules `sh/bash-3.2` enables: twenty-one version-gated `compat/*` rules, all at
 * `error`, keyed as a user writes them (`sh/<rule-name>`). Each reports a
 * feature that Bash 3.2 lacks and names the portable alternative.
 * `compat/no-nounset-empty-array` is opt-in: caller and helper contracts can
 * guarantee non-empty arrays beyond the rule's local safety proofs.
 * `shebang-matches-dialect` is not a version gate and belongs to the
 * presets whose catalog row names it. The POSIX-only gates
 * (`compat/no-double-bracket`, `compat/no-let`, `compat/no-source`) are not
 * version gates either: every Bash has those features, so they could never
 * report here.
 *
 * @internal
 */
const bash32Rules: Readonly<RulesConfig> = {
  'sh/compat/no-append-all-redirect': 'error',
  'sh/compat/no-associative-arrays': 'error',
  'sh/compat/no-brace-sequence-padding-step': 'error',
  'sh/compat/no-case-attributes': 'error',
  'sh/compat/no-case-fallthrough': 'error',
  'sh/compat/no-case-modification': 'error',
  'sh/compat/no-coproc': 'error',
  'sh/compat/no-declare-g': 'error',
  'sh/compat/no-epoch-variables': 'error',
  'sh/compat/no-fd-variable': 'error',
  'sh/compat/no-globstar': 'error',
  'sh/compat/no-lastpipe-semantics': 'error',
  'sh/compat/no-mapfile': 'error',
  'sh/compat/no-nameref': 'error',
  'sh/compat/no-negative-array-index': 'error',
  'sh/compat/no-parameter-transformation': 'error',
  'sh/compat/no-pipe-all': 'error',
  'sh/compat/no-printf-time-format': 'error',
  'sh/compat/no-test-v': 'error',
  'sh/compat/no-unicode-escape': 'error',
  'sh/compat/no-wait-n': 'error',
};

/**
 * Builds the `sh/bash-3.2` config bound to `plugin`, which must be this
 * package's default export (the preset registers it under `plugins.sh`).
 *
 * @internal
 */
export function createBash32Config(plugin: Plugin): ConfigObject {
  return {
    name: 'sh/bash-3.2',
    plugins: { sh: plugin },
    language: 'sh/sh',
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
    rules: { ...bash32Rules },
  };
}
