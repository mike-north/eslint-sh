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
 * `require-strict-mode` is configured, not merely enabled. Its default under
 * `posix` is already `set -eu`, but the preset states `mode: 'set -eu'`
 * explicitly so that neither a later edit to that default nor an inherited
 * `recommended` severity-only entry can make the pack demand `pipefail`,
 * which POSIX gained only in POSIX.1-2024 and which dash and older BusyBox
 * ash reject. A pack that asked for `pipefail` would make its own autofix
 * break a working `#!/bin/sh` script.
 *
 * It follows the shape contract in `./recommended.ts`, extended with
 * `languageOptions` for the reason given in `./bash-3-2.ts`. It composes
 * through `extends: [sh.configs.recommended, sh.configs['posix-portable']]`;
 * the later entry's `require-strict-mode` options win.
 *
 * Rule membership follows the **Configs** column of the rule catalog (rows
 * marked `P`), which a test checks against this module.
 */
import type { ConfigObject, Plugin, RulesConfig } from '@eslint/core';

/**
 * The rules `sh/posix-portable` enables, all at `error`, keyed as a user
 * writes them (`sh/<rule-name>`): every `compat/*` rule (each reports under
 * `dialect: 'posix'` whatever the version), including the POSIX-only gates
 * `bash-3.2` has no use for, the shebang/dialect check, and strict mode in its
 * POSIX spelling.
 *
 * @internal
 */
const posixPortableRules: Readonly<RulesConfig> = {
  'sh/require-strict-mode': ['error', { mode: 'set -eu' }],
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
  'sh/compat/no-nounset-empty-array': 'error',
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
