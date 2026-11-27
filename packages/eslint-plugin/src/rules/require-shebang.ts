/**
 * `sh/require-shebang`: every shell file names its interpreter on line 1.
 *
 * A script without a shebang runs under whichever shell happens to invoke it,
 * so a bash script run as `sh script` fails in confusing ways far from the
 * real cause. This rule makes the interpreter explicit. It reports two things
 * and nothing else:
 *
 * - `missingShebang`: line 1 does not start with `#!`. Fixable: the fix
 *   inserts a shebang derived from `languageOptions.dialect` above line 1.
 * - `unrecognizedInterpreter`: line 1 is a shebang, but it does not run a
 *   recognized shell ({@link RECOGNIZED_SHELLS}) either by absolute path or
 *   through an absolute-path `env`. Not fixable: picking an interpreter for a
 *   file that names a different one is a human decision.
 *
 * Deliberately out of scope: whether a recognized shebang agrees with the
 * configured dialect (`#!/bin/sh` under `dialect: "bash"`). That mismatch is
 * owned by `shebang-matches-dialect`; reporting it here as well would
 * double-report one problem under two rule names.
 *
 * The shebang is a comment as far as the shell grammar is concerned, so this
 * rule reads the first line of `sourceCode.text` rather than the AST. ESLint
 * strips a UTF-8 byte order mark before the language sees the text, so a BOM
 * followed by `#!` is a shebang here; the rule also tolerates a BOM left in the
 * text in case a caller hands one through.
 */
import type { ShellDialect } from '../language/shell-language-options.js';
import { sourceHasBOM } from '../language/shell-language.js';
import { createRule } from './create-rule.js';
import { kernelShebangLine, RECOGNIZED_SHELLS, shebangShell } from './shebang-interpreter.js';

/**
 * How the fix spells the interpreter it inserts: `env` resolves the shell
 * through `PATH` (`#!/usr/bin/env bash`), `absolute` names a fixed location
 * (`#!/bin/bash`).
 *
 * @internal
 */
export type ShebangStyle = 'env' | 'absolute';

/**
 * The rule's single options object, as written in a config.
 *
 * @internal
 */
export interface RequireShebangOptions {
  readonly style?: ShebangStyle;
}

/**
 * The rule's report kinds: no shebang on line 1, or a shebang that does not run
 * a recognized shell.
 *
 * @internal
 */
export type RequireShebangMessageIds = 'missingShebang' | 'unrecognizedInterpreter';

/**
 * The interpreter the autofix names for each configured dialect. `posix` has
 * no shell of its own name, so it maps to `sh`.
 */
const SHELL_FOR_DIALECT: Readonly<Record<ShellDialect, string>> = {
  bash: 'bash',
  posix: 'sh',
  mksh: 'mksh',
  zsh: 'zsh',
  bats: 'bats',
};

/** The UTF-8 byte order mark as it appears in a decoded string. */
const BOM = '\uFEFF';

const WHITESPACE_ESCAPES = new Map([
  [' ', '\\x20'],
  ['\t', '\\t'],
  ['\v', '\\v'],
  ['\f', '\\f'],
  ['\r', '\\r'],
]);

function displayShebang(text: string): string {
  const line = kernelShebangLine(text);
  let end = line.length;
  while (end > 0 && /[\p{White_Space}\uFEFF]/u.test(line[end - 1])) end--;
  const suffix = Array.from(
    line.slice(end),
    (character) =>
      WHITESPACE_ESCAPES.get(character) ??
      '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'),
  ).join('');
  return line.slice(0, end).replaceAll('\r', '\\r') + suffix;
}

/** The shebang line the fix inserts for `dialect`, in the configured `style`. */
function shebangFor(dialect: ShellDialect, style: ShebangStyle): string {
  const shell = SHELL_FOR_DIALECT[dialect];
  return style === 'env' ? `#!/usr/bin/env ${shell}` : `#!/bin/${shell}`;
}

/**
 * The rule module registered as `require-shebang`.
 *
 * @internal
 */
export const requireShebang = createRule<[RequireShebangOptions], RequireShebangMessageIds>({
  name: 'require-shebang',
  meta: {
    type: 'problem',
    docs: {
      description: 'Require a shebang on line 1 that runs a recognized shell',
    },
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          style: { enum: ['env', 'absolute'] },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ style: 'env' }],
    messages: {
      missingShebang:
        "This file has no shebang, so it runs under whichever shell invokes it. Add one on line 1, such as '{{shebang}}'.",
      unrecognizedInterpreter:
        "The shebang '{{shebang}}' does not run a recognized shell. Name bash, sh, dash, ksh, mksh, zsh or bats by absolute path, or through env (such as /usr/bin/env).",
    },
  },
  create(context) {
    const { sourceCode } = context;
    // `defaultOptions` guarantees the options object; `style` may still be omitted in it.
    const [{ style = 'env' }] = context.options;
    return {
      File() {
        const text = sourceCode.text.startsWith(BOM) ? sourceCode.text.slice(1) : sourceCode.text;
        const firstLine = sourceCode.lines[0] ?? '';
        // Line 1 in full. The shell language numbers lines and columns from 1
        // (`ShellLanguage.lineStart`/`columnStart`).
        const loc = {
          start: { line: 1, column: 1 },
          end: { line: 1, column: firstLine.length + 1 },
        };

        if (text.startsWith('#!')) {
          const shell = shebangShell(text.slice('#!'.length));
          if (shell === undefined || !RECOGNIZED_SHELLS.has(shell)) {
            context.report({
              loc,
              messageId: 'unrecognizedInterpreter',
              data: { shebang: displayShebang(text) },
            });
          }
          return;
        }

        const shebang = shebangFor(sourceCode.dialect, style);
        context.report({
          loc,
          messageId: 'missingShebang',
          data: { shebang },
          // ESLint strips the BOM from source coordinates. A range crossing
          // zero tells its fixer to remove the BOM. The kernel needs LF here.
          fix: (fixer) =>
            fixer.replaceTextRange([sourceHasBOM(sourceCode) ? -1 : 0, 0], `${shebang}\n`),
        });
      },
    };
  },
});
