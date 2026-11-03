/**
 * `sh/compat/shebang-matches-dialect`: the shebang and the configured
 * `languageOptions.dialect` must describe the same family of shell.
 *
 * Every other dialect-sensitive rule reads the dialect from configuration, not
 * from the file. When the two disagree, those rules advise for the wrong shell:
 * a `#!/bin/sh` script linted under the default `bash` dialect is told to add
 * `pipefail`, which dash and older BusyBox ash reject. This rule is the single
 * place that mismatch is reported, at the shebang, so the fix is one config
 * entry or one line rather than a pile of misleading downstream reports. It
 * reports two things and nothing else:
 *
 * - `posixShebangBashDialect`: the shebang runs a POSIX shell
 *   ({@link POSIX_SHELLS}) but the dialect is `bash`.
 * - `bashShebangPosixDialect`: the shebang runs `bash` but the dialect is
 *   `posix`.
 *
 * Other dialects (`mksh`, `zsh`, `bats`) and other interpreters are not
 * compared: the contract is about the bash/POSIX divide, where the wrong
 * guess breaks a working script. A file without a shebang is clean here;
 * `require-shebang` owns that.
 */
import type { ShellDialect } from '../../language/shell-language-options.js';
import { createRule } from '../create-rule.js';
import { shebangShell } from '../shebang-interpreter.js';

/**
 * The rule's report kinds, one per direction of the bash/POSIX mismatch.
 *
 * @internal
 */
export type ShebangMatchesDialectMessageIds = 'posixShebangBashDialect' | 'bashShebangPosixDialect';

/**
 * Interpreter basenames that are POSIX shells for this rule's purpose: they
 * implement the POSIX shell language and none of the bash extensions.
 */
const POSIX_SHELLS: ReadonlySet<string> = new Set(['sh', 'dash', 'ash']);

/** The UTF-8 byte order mark as it appears in a decoded string. */
const BOM = '\uFEFF';

/**
 * Which mismatch, if any, the shebang's shell and the dialect form. `undefined`
 * means the pair is consistent or outside this rule's bash/POSIX contract.
 */
function mismatchFor(
  shell: string | undefined,
  dialect: ShellDialect,
): ShebangMatchesDialectMessageIds | undefined {
  if (shell === undefined) {
    return undefined;
  }
  if (dialect === 'bash' && POSIX_SHELLS.has(shell)) {
    return 'posixShebangBashDialect';
  }
  if (dialect === 'posix' && shell === 'bash') {
    return 'bashShebangPosixDialect';
  }
  return undefined;
}

/**
 * The rule module registered as `compat/shebang-matches-dialect`.
 *
 * @internal
 */
export const compatShebangMatchesDialect = createRule<[], ShebangMatchesDialectMessageIds>({
  name: 'compat/shebang-matches-dialect',
  meta: {
    type: 'problem',
    docs: {
      description: 'Require the shebang to name the same kind of shell as languageOptions.dialect',
    },
    schema: [],
    messages: {
      posixShebangBashDialect:
        "The shebang '{{shebang}}' names a POSIX shell, but this file is linted as bash, so bash-only advice (such as pipefail) can break it. Set the dialect for these files with `languageOptions: { dialect: 'posix' }` in your eslint.config.js, or change the shebang to a bash one such as '#!/usr/bin/env bash'.",
      bashShebangPosixDialect:
        "The shebang '{{shebang}}' names bash, but this file is linted as posix, so bash syntax goes unchecked. Set the dialect for these files with `languageOptions: { dialect: 'bash' }` in your eslint.config.js, or change the shebang to a POSIX one such as '#!/bin/sh'.",
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      File() {
        const firstLine = sourceCode.lines[0] ?? '';
        const shebangLine = firstLine.startsWith(BOM) ? firstLine.slice(1) : firstLine;
        if (!shebangLine.startsWith('#!')) {
          return;
        }
        const messageId = mismatchFor(
          shebangShell(shebangLine.slice('#!'.length)),
          sourceCode.dialect,
        );
        if (messageId === undefined) {
          return;
        }
        // Line 1 in full, built directly: the root node starts at the first
        // statement, so `getLocFromIndex` would not anchor on 1:1.
        context.report({
          loc: {
            start: { line: 1, column: 1 },
            end: { line: 1, column: firstLine.length + 1 },
          },
          messageId,
          data: { shebang: shebangLine.trimEnd() },
        });
      },
    };
  },
});
