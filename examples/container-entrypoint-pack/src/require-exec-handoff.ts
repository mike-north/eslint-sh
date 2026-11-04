/**
 * `require-exec-handoff`: the last command of a container entrypoint must be `exec`.
 *
 * A container's main process is the entrypoint script. If the script finishes by running the
 * service as a child, the shell stays PID 1: it does not forward `SIGTERM`, so the container is
 * killed after the grace period instead of shutting down, and the service's exit status is
 * reported through the shell. Ending with `exec service …` replaces the shell with the service.
 *
 * "Last command" means the script's last top-level statement. A statement that is not a plain
 * invocation (an `if`, a pipeline, `a && b`) is never a hand-off, even when a branch of it ends in
 * `exec`, because the rule cannot tell which branch the container takes. `exec` with no command
 * (`exec >log`) only rewires file descriptors and hands nothing off. A backgrounded last command
 * leaves the shell running.
 *
 * Where inserting `exec` is safe the report carries a suggestion, never an autofix: `exec` changes
 * the process tree and cannot run a shell function or most builtins.
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';
import type { ShellNode } from '@eslint-sh/eslint-plugin';
import { invocationOf, wordsOf } from './lint-view.js';

/**
 * Builtins and reserved words that `exec` cannot launch: `exec cd` fails with "not found" because
 * `exec` looks the word up as a program, not as a builtin. Inserting `exec` before one of these
 * would turn a sloppy ending into a broken one, so no suggestion is offered for them.
 */
const NOT_EXECUTABLE: ReadonlySet<string> = new Set([
  '.',
  ':',
  'alias',
  'cd',
  'eval',
  'exit',
  'export',
  'read',
  'return',
  'set',
  'shift',
  'source',
  'trap',
  'unset',
  'wait',
]);

/** The names of the shell functions declared at the top level of the script. */
function topLevelFunctionNames(statements: readonly ShellNode[]): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of statements) {
    const { cmd } = statement;
    const name =
      (cmd as ShellNode | undefined)?.type === 'FuncDecl' ? (cmd as ShellNode).name : null;
    const value = (name as ShellNode | null)?.value;
    if (typeof value === 'string') names.add(value);
  }
  return names;
}

const requireExecHandoff = defineShellRule({
  meta: {
    type: 'problem',
    hasSuggestions: true,
    docs: {
      description: 'require a container entrypoint to finish by handing off with `exec`',
    },
    schema: [],
    messages: {
      missingHandoff:
        'The last command of an entrypoint must be `exec`, so the service replaces the shell as PID 1 and receives signals.',
      insertExec: 'Run the last command with `exec`.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      File() {
        const statements = sourceCode.ast.stmts;
        const last = statements.at(-1);
        if (last === undefined) return;

        const call = invocationOf(last);
        const words = call === null ? [] : wordsOf(call);
        const background = last.background === true;
        if (call !== null && !background && sourceCode.getCommandName(call) === 'exec') {
          // `exec` alone, with only redirections, replaces nothing.
          if (words.length > 1) return;
        }

        const commandName = call === null ? null : sourceCode.getCommandName(call);
        const commandWord = words.at(0);
        const canSuggest =
          call !== null &&
          commandWord !== undefined &&
          commandName !== null &&
          commandName !== 'exec' &&
          !background &&
          last.negated !== true &&
          !NOT_EXECUTABLE.has(commandName) &&
          !topLevelFunctionNames(statements).has(commandName);

        context.report({
          node: last,
          messageId: 'missingHandoff',
          suggest: canSuggest
            ? [
                {
                  messageId: 'insertExec',
                  // The command word, not the statement, is where `exec` goes: leading
                  // assignments (`PORT=80 exec server`) stay in front of it.
                  fix: (fixer) =>
                    fixer.insertTextBeforeRange(
                      [commandWord.range[0], commandWord.range[1]],
                      'exec ',
                    ),
                },
              ]
            : [],
        });
      },
    };
  },
});

export { requireExecHandoff };
