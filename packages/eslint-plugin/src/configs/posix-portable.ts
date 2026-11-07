/**
 * The `sh/posix-portable` shared config: the preset for scripts meant for a
 * POSIX `sh` rather than for Bash.
 *
 * It sets `languageOptions.dialect: 'posix'`, which makes every Bash-only
 * feature unavailable at any `minBashVersion`, and enables the `compat/*` rules
 * that report those features. The dialect is also what every dialect-aware
 * rule reads, so the preset is one switch rather than a list of settings that
 * could drift apart.
 *
 * The preset is not a proof of portability. Its rules report named constructs
 * that really fail on dash, and the parser rejects some others; it deliberately
 * leaves `local`, `echo -e` and the rest of shellcheck's SC3xxx catalog to
 * shellcheck, which is why it does not promise "any POSIX `sh`". The scope and
 * the shell behaviour behind it are stated for users in `docs/compat.md`.
 *
 * Target presets carry only target facts and findings that depend on them.
 * The shebang check belongs here because it verifies the declared interpreter
 * against the configured target. Error-handling policy belongs to recommended:
 * `extends: [sh.configs.recommended, sh.configs['posix-portable']]` requires
 * the dialect-aware POSIX default, `set -eu`.
 *
 * It follows the shape contract in `./recommended.ts`, extended with
 * `languageOptions` because the target is the preset's meaning.
 *
 * Rule membership follows the **Configs** column of the rule catalog (rows
 * marked `P`), which a test checks against this module.
 */
import type { ConfigObject, Plugin, RulesConfig } from '@eslint/core';

/**
 * The rules `sh/posix-portable` enables, all at `error`, keyed as a user
 * writes them (`sh/<rule-name>`): the effective `compat/*` rules under
 * `dialect: 'posix'`, including the POSIX-only gates
 * `bash-3.2` has no use for, and the shebang/dialect check. The empty-array
 * nounset rule is omitted because it checks Bash targets and cannot report under POSIX.
 *
 * @internal
 */
const posixPortableRules: Readonly<RulesConfig> = {
  'sh/shebang-matches-dialect': 'error',
  'sh/compat/no-append-all-redirect': 'error',
  'sh/compat/no-associative-arrays': 'error',
  'sh/compat/no-brace-sequence-padding-step': 'error',
  'sh/compat/no-case-attributes': 'error',
  'sh/compat/no-case-fallthrough': 'error',
  'sh/compat/no-case-modification': 'error',
  'sh/compat/no-coproc': 'error',
  'sh/compat/no-declare-g': 'error',
  'sh/compat/no-double-bracket': 'error',
  'sh/compat/no-epoch-variables': 'error',
  'sh/compat/no-fd-variable': 'error',
  'sh/compat/no-globstar': 'error',
  'sh/compat/no-lastpipe-semantics': 'error',
  'sh/compat/no-let': 'error',
  'sh/compat/no-mapfile': 'error',
  'sh/compat/no-nameref': 'error',
  'sh/compat/no-negative-array-index': 'error',
  'sh/compat/no-parameter-transformation': 'error',
  'sh/compat/no-pipe-all': 'error',
  'sh/compat/no-printf-time-format': 'error',
  'sh/compat/no-source': 'error',
  'sh/compat/no-test-v': 'error',
  'sh/compat/no-unicode-escape': 'error',
  'sh/compat/no-wait-n': 'error',
};

/**
 * Builds the `sh/posix-portable` config bound to `plugin`, which must be this
 * package's default export (the preset registers it under `plugins.sh`).
 *
 * @internal
 */
export function createPosixPortableConfig(plugin: Plugin): ConfigObject {
  return {
    name: 'sh/posix-portable',
    plugins: { sh: plugin },
    language: 'sh/sh',
    languageOptions: { dialect: 'posix' },
    rules: { ...posixPortableRules },
  };
}
