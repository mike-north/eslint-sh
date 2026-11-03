/**
 * `sh/require-strict-mode`: a script must turn on its strict-mode shell
 * options within its first few top-level statements. With no configured
 * `mode`, the required options depend on the file's dialect: `errexit`,
 * `nounset` and `pipefail` (`set -euo pipefail`) for `bash`, `bats`, `mksh`
 * and `zsh`, and only `errexit` and `nounset` (`set -eu`) for `posix`, whose
 * shells did not accept `pipefail` before POSIX.1-2024 (older `dash` and
 * BusyBox `ash` still reject it). A configured `mode` always wins, whatever
 * the dialect.
 *
 * A script without strict mode keeps running after a failed command, an unset
 * variable, or a failed pipeline stage, turning one failed step into silent
 * corruption further down. This rule enforces the policy once, at the top of
 * the file, instead of warning about each consequence.
 *
 * What counts is the **set of options enabled**, not the literal prologue
 * text: `set -e; set -u; set -o pipefail` and
 * `set -o errexit -o nounset -o pipefail` both satisfy the default. The
 * options are tracked through the first `withinStatements` top-level
 * statements in order, so a `set +e` inside that window undoes an earlier
 * `set -e`; the check is the state after the window. Only top-level, plain,
 * foreground `set` statements change that state: a `set` inside a function,
 * a compound command, a pipeline, an `&&`/`||` list, or a background job
 * does not.
 *
 * Words are read through `ShellSourceCode` (`getCommandName`,
 * `resolveWordText`); an argument that is not static ends the reading of that
 * `set` statement, keeping the options it enabled before that argument.
 *
 * The autofix inserts the prologue on its own line after the shebang (or at
 * the top of a file without one), using the file's own line ending. It is
 * offered only when that insertion would actually satisfy the check, so a
 * file whose window later disables an option (`set +e`) gets a report but no
 * fix, rather than a fix that repeats forever.
 */
import type { ShellDialect } from '../language/shell-language-options.js';
import type { ShellNode } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { createRule } from './create-rule.js';
import {
  SET_OPTION_NAMES,
  applySetOptionChanges,
  formatSetCommand,
  parseSetArguments,
} from './set-options.js';
import type { SetOptionChange } from './set-options.js';

/**
 * The rule's single options object.
 *
 * @internal
 */
export interface RequireStrictModeOptions {
  /**
   * The required prologue: either a `set` command (`"set -euo pipefail"`),
   * whose enabled options become the requirement and whose text is what the
   * autofix inserts, or the list of required long option names
   * (`["errexit", "nounset"]`), for which the autofix inserts a `set` command
   * spelled from that list. When omitted, it is `"set -eu"` for a file
   * whose dialect is `posix` and `"set -euo pipefail"` for every other
   * dialect.
   */
  readonly mode?: string | readonly string[];
  /**
   * When `true`, options passed to the shell on the shebang line
   * (`#!/bin/bash -e`, `#!/usr/bin/env -S bash -euo pipefail`) count as
   * enabled, so a shebang alone can satisfy the rule. Off by default, because
   * those options are ignored when the script is run as `bash script.sh`.
   */
  readonly allowShebangOnly?: boolean;
  /** How many top-level statements, from the top, the prologue may take to appear. */
  readonly withinStatements?: number;
}

/**
 * The prologue an unconfigured `mode` falls back to for every dialect except
 * `posix`.
 */
const DEFAULT_PROLOGUE = 'set -euo pipefail';

/**
 * The prologue an unconfigured `mode` falls back to under the `posix`
 * dialect: strict mode without `pipefail`, so the autofix never inserts a
 * line that a pre-POSIX.1-2024 `sh` rejects. `pipefail` stays available
 * there by configuring `mode`.
 */
const POSIX_DEFAULT_PROLOGUE = 'set -eu';

/**
 * The prologue used when `mode` is not configured, chosen by the file's
 * dialect. Only `posix` differs; `bats` files run under Bash and keep the
 * Bash default.
 */
function defaultPrologueFor(dialect: ShellDialect): string {
  return dialect === 'posix' ? POSIX_DEFAULT_PROLOGUE : DEFAULT_PROLOGUE;
}

/** How many top-level statements `withinStatements` defaults to. */
const DEFAULT_WITHIN_STATEMENTS = 5;

/**
 * The requirement a `mode` option describes: which options must end up
 * enabled, and the exact `set` command text the autofix inserts.
 */
interface StrictModeRequirement {
  readonly required: readonly string[];
  readonly prologue: string;
}

/**
 * Turns the `mode` option into a {@link StrictModeRequirement}. A string mode
 * must be a `set` command whose arguments only enable known options (no `+`
 * flags, no positional parameters); anything else is a configuration error,
 * reported by throwing so ESLint surfaces it instead of linting against a
 * requirement nobody wrote.
 */
function resolveRequirement(mode: string | readonly string[]): StrictModeRequirement {
  if (typeof mode !== 'string') {
    return { required: [...new Set(mode)], prologue: formatSetCommand(mode) };
  }
  const prologue = mode.trim();
  const [command, ...args] = prologue.split(/\s+/u);
  const parsed = parseSetArguments(args);
  if (
    command !== 'set' ||
    parsed.stoppedBy !== undefined ||
    parsed.changes.length === 0 ||
    parsed.changes.some((change) => !change.enable)
  ) {
    throw new TypeError(
      `sh/require-strict-mode: \`mode\` must be a \`set\` command that only enables options ` +
        `(for example "${DEFAULT_PROLOGUE}") or a list of option names; got ${JSON.stringify(mode)}.`,
    );
  }
  return { required: [...new Set(parsed.changes.map((change) => change.option))], prologue };
}

/**
 * The option changes the shebang line passes to the shell, for
 * `allowShebangOnly`. Only spellings the kernel hands to the shell as written
 * are read:
 *
 * - `#!/path/to/shell <word>`: the kernel passes everything after the
 *   interpreter as one argument, so exactly one flag word is read
 *   (`#!/bin/bash -eu`); more than one word (`#!/bin/bash -e -u`) arrives as a
 *   single argument the shell rejects, and counts as nothing.
 * - `#!/usr/bin/env -S <shell> <words…>`: `env -S` splits the rest into words,
 *   so every word after the shell name is read.
 *
 * Plain `#!/usr/bin/env <shell> <flags>` counts as nothing: without `-S`,
 * Linux passes `<shell> <flags>` to `env` as one command name.
 */
function shebangOptionChanges(text: string): readonly SetOptionChange[] {
  if (!text.startsWith('#!')) return [];
  const lineEnd = text.search(/\r?\n|\r/u);
  const words = text
    .slice(2, lineEnd === -1 ? undefined : lineEnd)
    .trim()
    .split(/\s+/u);
  const [interpreter = '', ...rest] = words;
  const isEnv = interpreter === 'env' || interpreter.endsWith('/env');
  let flagWords: readonly string[];
  if (isEnv) {
    const [split, , ...shellArgs] = rest;
    if (split !== '-S' && split !== '--split-string') return [];
    flagWords = shellArgs;
  } else {
    if (rest.length !== 1) return [];
    flagWords = rest;
  }
  return parseSetArguments(flagWords).changes;
}

/**
 * Whether `stmt` is a plain, foreground, top-level `set` command, and if so
 * the option changes its arguments make (read through `sourceCode`, so a
 * non-static argument ends the reading).
 */
function setStatementChanges(
  stmt: ShellNode,
  sourceCode: ShellSourceCode,
): readonly SetOptionChange[] {
  if (stmt.background === true) return [];
  const cmd = stmt.cmd as ShellNode | null | undefined;
  if (cmd?.type !== 'CallExpr' || sourceCode.getCommandName(cmd) !== 'set') return [];
  const args = (cmd.args as readonly ShellNode[]).slice(1);
  return parseSetArguments(args.map((word) => sourceCode.resolveWordText(word))).changes;
}

/**
 * The options enabled after applying `seed`, then each statement's `set`
 * changes in order.
 */
function enabledAfter(
  seed: readonly SetOptionChange[],
  statementChanges: readonly (readonly SetOptionChange[])[],
): Set<string> {
  const enabled = applySetOptionChanges(new Set(), seed);
  for (const changes of statementChanges) applySetOptionChanges(enabled, changes);
  return enabled;
}

/**
 * The options a file's prologue leaves enabled: the state after the first
 * `withinStatements` top-level statements of `file`, plus the shebang's
 * options when `allowShebangOnly` is set. This is the single definition of
 * "what the prologue enables", shared with other rules (such as
 * `no-unchecked-cd`) that need to know whether strict mode is in force.
 *
 * @internal
 */
export function prologueEnabledOptions(
  file: ShellNode,
  sourceCode: ShellSourceCode,
  config: { readonly allowShebangOnly?: boolean; readonly withinStatements?: number } = {},
): ReadonlySet<string> {
  const shebangChanges =
    config.allowShebangOnly === true ? shebangOptionChanges(sourceCode.text) : [];
  const statements = (file.stmts as readonly ShellNode[]).slice(
    0,
    config.withinStatements ?? DEFAULT_WITHIN_STATEMENTS,
  );
  return enabledAfter(
    shebangChanges,
    statements.map((stmt) => setStatementChanges(stmt, sourceCode)),
  );
}

/**
 * The line ending the autofix writes: the file's first line break, so a CRLF
 * file stays CRLF, or `\n` for a single-line file.
 */
function lineEndingOf(text: string): string {
  return /\r\n|\n|\r/u.exec(text)?.[0] ?? '\n';
}

/** Built-in rule `sh/require-strict-mode`. @internal */
export const requireStrictMode = createRule<[RequireStrictModeOptions], 'missingStrictMode'>({
  name: 'require-strict-mode',
  meta: {
    type: 'problem',
    docs: {
      description:
        'require the configured strict-mode options (`set -euo pipefail` by default, `set -eu` for POSIX) near the top of the file',
    },
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          mode: {
            oneOf: [
              { type: 'string', minLength: 1 },
              {
                type: 'array',
                items: { enum: [...SET_OPTION_NAMES] },
                minItems: 1,
                uniqueItems: true,
              },
            ],
          },
          allowShebangOnly: { type: 'boolean' },
          withinStatements: { type: 'integer', minimum: 1 },
        },
        additionalProperties: false,
      },
    ],
    // `mode` has no static default: an unconfigured `mode` resolves per file
    // from the dialect (see `defaultPrologueFor`), so it must stay absent here
    // for the rule to tell "not configured" apart from a configured value.
    defaultOptions: [
      {
        allowShebangOnly: false,
        withinStatements: DEFAULT_WITHIN_STATEMENTS,
      },
    ],
    messages: {
      missingStrictMode:
        'Enable strict mode with `{{prologue}}` within {{window}}; not enabled: {{missing}}.',
    },
  },
  create(context) {
    const [options] = context.options;
    const { sourceCode } = context;
    const { required, prologue } = resolveRequirement(
      options.mode ?? defaultPrologueFor(sourceCode.dialect),
    );
    const withinStatements = options.withinStatements ?? DEFAULT_WITHIN_STATEMENTS;

    return {
      File(node) {
        const text = sourceCode.text;
        const shebangChanges = options.allowShebangOnly === true ? shebangOptionChanges(text) : [];
        const statements = (node.stmts as readonly ShellNode[]).slice(0, withinStatements);
        const statementChanges = statements.map((stmt) => setStatementChanges(stmt, sourceCode));

        const enabled = enabledAfter(shebangChanges, statementChanges);
        const missing = required.filter((option) => !enabled.has(option));
        if (missing.length === 0) return;

        // With the prologue inserted as the new first statement, the window
        // holds one fewer original statement. Fix only if that would pass.
        const prologueChanges = required.map((option) => ({ option, enable: true }));
        const fixedEnabled = enabledAfter(
          [...shebangChanges, ...prologueChanges],
          statementChanges.slice(0, withinStatements - 1),
        );
        const fixSatisfies = required.every((option) => fixedEnabled.has(option));

        context.report({
          loc: { line: 1, column: 1 },
          messageId: 'missingStrictMode',
          data: {
            prologue,
            window:
              withinStatements === 1
                ? 'the first statement'
                : `the first ${String(withinStatements)} statements`,
            missing: missing.join(', '),
          },
          fix: fixSatisfies
            ? (fixer) => {
                const eol = lineEndingOf(text);
                if (!text.startsWith('#!'))
                  return fixer.insertTextBeforeRange([0, 0], prologue + eol);
                const shebangEnd = text.search(/\r\n|\n|\r/u);
                return shebangEnd === -1
                  ? fixer.insertTextAfterRange([0, text.length], eol + prologue)
                  : fixer.insertTextAfterRange([0, shebangEnd], eol + prologue);
              }
            : null,
        });
      },
    };
  },
});
