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
 * owned by `compat/shebang-matches-dialect`; reporting it here as well would
 * double-report one problem under two rule names.
 *
 * The shebang is a comment as far as the shell grammar is concerned, so this
 * rule reads the first line of `sourceCode.text` rather than the AST. ESLint
 * strips a UTF-8 byte order mark before the language sees the text, so a BOM
 * followed by `#!` is a shebang here; the rule also tolerates a BOM left in the
 * text in case a caller hands one through.
 */
import type { ShellDialect } from '../language/shell-language-options.js';
import { createRule } from './create-rule.js';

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
 * Interpreter basenames this rule accepts in a shebang. Any of them makes the
 * file's interpreter explicit; which one is right for the configured dialect
 * is a separate rule's question.
 */
const RECOGNIZED_SHELLS: ReadonlySet<string> = new Set([
  'bash',
  'sh',
  'dash',
  'ksh',
  'mksh',
  'zsh',
  'bats',
]);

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

/**
 * `env` options that consume the following word as their argument
 * (GNU coreutils and BSD spellings). Skipping that word keeps it from being
 * mistaken for the command `env` runs.
 */
const ENV_OPTIONS_WITH_ARGUMENT: ReadonlySet<string> = new Set([
  '-u',
  '--unset',
  '-C',
  '--chdir',
  '-P',
]);

/** A `NAME=value` word, which `env` treats as an environment assignment. */
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;

/** The UTF-8 byte order mark as it appears in a decoded string. */
const BOM = '\uFEFF';

/** The final path segment of `path` (`/usr/local/bin/bash` → `bash`). */
function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * The command an `env` shebang runs, given the words after `env`, or
 * `undefined` when there is none. Options, their arguments, and `NAME=value`
 * assignments are skipped. `-S` (split string) is transparent here because
 * the shebang's words are already split on whitespace, so `env -S bash -e`
 * runs `bash`.
 */
function envCommand(words: readonly string[]): string | undefined {
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (word === '--') {
      return words[index + 1];
    }
    if (word === '-S' || word === '--split-string') {
      continue;
    }
    if (word.startsWith('--split-string=')) {
      return word.slice('--split-string='.length) || words[index + 1];
    }
    if (word.startsWith('-S')) {
      return word.slice('-S'.length);
    }
    if (ENV_OPTIONS_WITH_ARGUMENT.has(word)) {
      index++;
      continue;
    }
    if (word.startsWith('-') || ENV_ASSIGNMENT.test(word)) {
      continue;
    }
    return word;
  }
  return undefined;
}

/**
 * Whether the shebang line's interpreter part (everything after `#!`) runs a
 * recognized shell: either an absolute path whose basename is a recognized
 * shell (`/usr/local/bin/bash`), or an absolute path to `env` whose command is
 * one (`/usr/bin/env bash`, `/usr/bin/env -S bash -e`). A relative
 * interpreter (`#!bash`) is not recognized: the kernel would resolve it
 * against the caller's working directory, not `PATH`.
 */
function runsRecognizedShell(interpreterSpec: string): boolean {
  const [interpreter, ...args] = interpreterSpec.trim().split(/\s+/u);
  if (!interpreter.startsWith('/')) {
    return false;
  }
  const name = basename(interpreter);
  if (name !== 'env') {
    return RECOGNIZED_SHELLS.has(name);
  }
  const command = envCommand(args);
  return command !== undefined && RECOGNIZED_SHELLS.has(basename(command));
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
        // (`ShellLanguage.lineStart`/`columnStart`). Built directly rather than
        // through `getLocFromIndex`, which anchors on the root node's start and
        // the root starts at the first statement, not necessarily at 1:1.
        const loc = {
          start: { line: 1, column: 1 },
          end: { line: 1, column: firstLine.length + 1 },
        };

        if (text.startsWith('#!')) {
          const shebangLine = firstLine.startsWith(BOM) ? firstLine.slice(1) : firstLine;
          if (!runsRecognizedShell(shebangLine.slice('#!'.length))) {
            context.report({
              loc,
              messageId: 'unrecognizedInterpreter',
              data: { shebang: shebangLine.trimEnd() },
            });
          }
          return;
        }

        const shebang = shebangFor(sourceCode.dialect, style);
        // Keep the file's own line-ending style: a CRLF file gets a CRLF shebang.
        const lineBreak = /^[^\n]*\r\n/u.test(sourceCode.text) ? '\r\n' : '\n';
        context.report({
          loc,
          messageId: 'missingShebang',
          data: { shebang },
          fix: (fixer) => fixer.insertTextBeforeRange([0, 0], `${shebang}${lineBreak}`),
        });
      },
    };
  },
});
