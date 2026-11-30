/**
 * `sh/no-unused-declarations`: reports declared commands a script never
 * uses, and removes the stale declaration through the convention's own edit
 * hook.
 *
 * A declaration that outlives the command it names makes the script's stated
 * dependencies lie: an installer provisions a tool nothing runs, and a
 * reviewer trusts a list that is no longer the script's real surface. This
 * rule is the converse of `no-undeclared-commands`.
 *
 * Its autofix deletes declarations, so it errs toward silence: a report must
 * mean the name is certainly not run by this file. The rule therefore reports
 * only when the file's usage is **complete**, and counts a name as used on
 * more evidence than the command harvest alone:
 *
 * - **Complete usage.** If any command in the file runs code that cannot be
 *   read from the source, the file could run any declared name, and the rule
 *   reports nothing in it. This includes command sites without a known name
 *   or basename (`"$cmd"`, `"$@"`, a loop variable, `${arr[@]}`, `$(…)` in
 *   command position, an unrecognized wrapper flag, and the embedded command
 *   strings of `bash -c`, `sh -c` and `env -S`, also when the shell or `env`
 *   is run by path), as `no-dynamic-invocation` finds them. It is also any
 *   command that passes a shell in its arguments a `-c` command string
 *   (`xargs sh -c '…'`, `find . -exec sh -c '…' \;`). It is also every
 *   `eval`, every `trap` whose action is a code string, every `.` or
 *   `source` of another file, and every shell run with no script operand
 *   and no `-c`, which reads its code from standard input
 *   (`curl x | bash`, `bash < script`). `no-dynamic-invocation` surfaces the
 *   first group. An argument with no known text or basename can name any
 *   dependency, so it also prevents reporting.
 * - **Used commands** are the internal command harvest
 *   (`../command-harvest/harvest-commands.ts`), with the wrapper table built
 *   by the same `harvestWrapperTable` from the same inputs as
 *   `no-undeclared-commands`, so a command that rule calls used is never
 *   reported here. A function namesake also counts as possibly external
 *   unless a direct top-level definition precedes the direct top-level call
 *   and the script has no observed command that can remove definitions.
 * - **Used as an argument.** A name is also used when it is the complete
 *   static text of any argument word of any command, because many commands
 *   run their arguments (`xargs jq`, `find -exec jq {} \;`, `watch jq`).
 * - **By basename.** A used word written as a path counts as a use of its
 *   basename too (`/usr/bin/jq` and `./bin/jq` use `jq`), the policy
 *   `createWrapperRule` applies to command words.
 *
 * Still out of reach, by design: commands a remote host runs
 * (`ssh host 'jq …'`).
 *
 * **Declaration** is the consumer's `DeclarationConvention`, bound in
 * `settings.sh.declarationConvention` and resolved with
 * `resolveDeclarationConvention`. With no convention bound the rule is inert.
 * The rule has no `declarationConvention` option, because ESLint copies rule
 * options with `structuredClone`, which cannot carry a convention's methods.
 *
 * Each declaration of an unused command reports once, according to where the
 * declaration lives:
 *
 * - **In the script** (`kind: 'script'`): message
 *   `unusedDeclaration`, at the declaration's `range`. The autofix belongs to
 *   the convention, since only the convention knows its syntax: when it
 *   provides `removeDeclaration`, the report carries the edit that hook
 *   returns; without the hook, or when the hook returns `null`, it carries no
 *   fix.
 * - **In another file, or in a described source**: message `unusedFileDeclaration`
 *   or `unusedDescribedDeclaration`, naming the source (`path:line`, or the
 *   source's description), with no fix, because a fix can only edit
 *   the linted script. ESLint can only report inside the linted file, so the
 *   report sits at a zero-width position at the file's start: a location that
 *   belongs to the file as a whole, which does not underline the shebang as if
 *   it were the stale text. The message says where to look. No comment in a
 *   script that starts with a shebang can reach that position, so these
 *   reports are silenced by configuration (a `files` override, or ESLint's
 *   bulk suppressions) or by fixing the declaration.
 */
import type { RuleTextEditor } from '@eslint/core';
import type { Argv0Resolution, WordResolution, WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from './resolve-transparent-wrappers.js';
import { functionNames, harvestCommands } from '../command-harvest/harvest-commands.js';
import { harvestWrapperTable } from '../command-harvest/wrapper-table.js';
import { commandBasename } from '../language/command-resolution.js';
import type { ShellCommandSite } from '../language/command-resolution.js';
import type { ShellDialect } from '../language/shell-language-options.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { createRule } from './create-rule.js';
import type {
  FileDeclaredCommand,
  DescribedDeclaredCommand,
} from '../declaration-conventions/declaration-convention.js';
import { getDeclaredCommands } from '../declaration-conventions/get-declared-commands.js';
import { resolveDeclarationConvention } from './resolve-declaration-convention.js';
import { BUILTIN_WRAPPER, SHELL_WRAPPER } from './transparent-wrappers.js';

/** The registry name of this rule (`sh/no-unused-declarations` in a user's config). */
const RULE_NAME = 'no-unused-declarations';

/**
 * A shell name (`cleanup`, `_on_exit`): the form of a `trap` action that
 * names a single function or command rather than a code string.
 *
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/basedefs/V1_chap03.html#tag_03_235 — Name
 */
const SHELL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/** A `trap` option cluster that lists or prints traps instead of setting one (`-l`, `-p`, `-P`). */
const TRAP_PRINT_OPTIONS = /^-[lpP]+$/u;

/** A decimal integer: as `trap`'s first operand, it makes every operand a condition to reset. */
const UNSIGNED_INTEGER = /^[0-9]+$/u;

/**
 * Whether `trap`'s `operands` (the words after `trap`) set an action that is a
 * code string, which the shell evaluates later and this rule cannot read.
 *
 * Not a code string: no action at all (`trap`, `trap -p`, `trap -l`); the
 * reset action `-` and the ignore action `''`; a leading integer, which POSIX
 * treats as a condition to reset; and a plain name (`trap cleanup EXIT`),
 * which runs that function or command. A name used as an action is an
 * argument word, so it already counts as used. An action that is not static
 * is a code string the rule cannot know.
 *
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#trap
 * @see https://www.gnu.org/software/bash/manual/bash.html#index-trap
 */
function trapSetsCodeString(operands: readonly WordResolution[]): boolean {
  let index = 0;
  if (operands.length > 0 && operands[0].static) {
    const { text } = operands[0];
    if (TRAP_PRINT_OPTIONS.test(text)) return false;
    if (text === '--') index = 1;
  }
  if (index >= operands.length) return false;
  const action = operands[index];
  if (!action.static) return true;
  const { text } = action;
  return !(text === '' || text === '-' || UNSIGNED_INTEGER.test(text) || SHELL_NAME.test(text));
}

/** Shell names, from {@link SHELL_WRAPPER}: a shell with no script operand reads code from stdin. */
const SHELL_NAMES: ReadonlySet<string> = new Set(SHELL_WRAPPER.names);

/** The builtins that run another file's code in this shell: POSIX `.` and Bash's `source`. */
const SOURCE_COMMANDS: ReadonlySet<string> = new Set(['.', 'source']);

/** The basename of `text` when it is a path (contains a slash), else `null`. */
function pathBasename(text: string): string | null {
  const slash = text.lastIndexOf('/');
  return slash === -1 ? null : text.slice(slash + 1);
}

/**
 * The effective command of `site` under the resolved completeness `table`.
 * Relative utility paths use only specs already in that table, including its
 * shell-interpreter entries. Recreating a built-in spec here would undo a
 * project's exact-name override and make completeness disagree with usage.
 * Each round adds a new path from the finite argv, so the loop ends.
 */
function resolveEffective(site: ShellCommandSite, table: readonly WrapperSpec[]): Argv0Resolution {
  let current = table;
  for (;;) {
    const resolution = site.resolveInvokedCommand({ transparentWrappers: current });
    const { effective } = resolution;
    if (!effective.static) return resolution;
    const path = effective.text;
    const base = pathBasename(path);
    if (base === null || current.some((spec) => spec.names.includes(path))) return resolution;
    const spec = current.find((entry) => entry.shellBuiltin !== true && entry.names.includes(base));
    if (spec === undefined) return resolution;
    current = [{ ...spec, names: [path] }, ...current];
  }
}

/** Whether a resolved command can remove a function from command lookup. */
function canRemoveFunctions(
  site: ShellCommandSite,
  resolution: Argv0Resolution,
  dialect: ShellDialect,
): boolean {
  const { effective, chainIndices } = resolution;
  if (!effective.static) return false;
  const command = effective.text;
  if (dialect === 'zsh' && command === 'unfunction') return true;
  if (command !== 'unset' && !(dialect === 'zsh' && command === 'disable')) return false;

  let flags = '';
  const args = site.argv.slice((chainIndices.at(-1) ?? 0) + 1);
  let index = 0;
  let unknownOptions = false;
  for (; index < args.length; index++) {
    const word = args[index];
    if (!word.static) {
      unknownOptions = true;
      break;
    }
    if (word.text === '--') {
      index++;
      break;
    }
    if (!/^-[a-z]+$/iu.test(word.text)) break;
    flags += word.text.slice(1);
  }
  if (index === args.length) return false;
  // Bash rejects combining -v with -f, including when an expansion supplies -f.
  if (command === 'unset' && dialect === 'bash' && flags.includes('v')) return false;
  return unknownOptions || flags.includes('f') || (command === 'unset' && !flags.includes('v'));
}

/** A short-option cluster that includes `c` (`-c`, `-ec`, `-xc`): a shell's command-string flag. */
const COMMAND_STRING_CLUSTER = /^-[A-Za-z]*c[A-Za-z]*$/u;

/**
 * Whether `argv` names a shell as an argument and later passes it a command
 * string: some word after argv0 is statically a shell name, by name or by
 * basename (`sh`, `/bin/bash`), and a later word is a short-option cluster
 * containing `c`. Many commands run their arguments as a command line
 * (`xargs sh -c '…'`, `find . -exec sh -c '…' \;`, `setsid -f bash -c …`,
 * `busybox sh -c …`), and they are not wrappers this rule follows, so the
 * shell never becomes the effective command. Matching the words directly
 * catches them without modeling each command's options.
 */
function passesShellCommandString(site: ShellCommandSite): boolean {
  const shellIndex = site.argvFacts.findIndex(
    ({ basename }, index) => index > 0 && basename.known && SHELL_NAMES.has(basename.text),
  );
  return (
    shellIndex !== -1 &&
    site.argvFacts
      .slice(shellIndex + 1)
      .some((facts) =>
        facts.resolution.static
          ? COMMAND_STRING_CLUSTER.test(facts.resolution.text)
          : facts.fields.max !== 0,
      )
  );
}

/**
 * Whether `site` may run code that cannot be read from the source:
 *
 * - its effective command is not static, including an embedded command
 *   string;
 * - it is `eval`;
 * - it is a `trap` that sets a code string;
 * - it is `.` or `source` with an operand, which runs another file;
 * - it is a shell, by name or path, that is the effective command itself.
 *   With {@link SHELL_WRAPPER} followed, a script operand would be the
 *   effective command and `-c` would be an embedded command, so a shell that
 *   is still the effective command reads its code from standard input
 *   (`curl x | bash`, `bash < script`, `bash -s`).
 */
function runsUnknownCode(
  site: ShellCommandSite,
  resolution: Argv0Resolution,
  wrapperBasenames: ReadonlySet<string>,
): boolean {
  const { effective, chainIndices } = resolution;
  if (!effective.static) {
    const index = chainIndices.at(-1);
    const base = index === undefined ? null : commandBasename(site, effective, index);
    return base === null || wrapperBasenames.has(base);
  }
  const { text } = effective;
  if (text === 'eval') return true;
  if (SHELL_NAMES.has(pathBasename(text) ?? text)) return true;
  if (!SOURCE_COMMANDS.has(text) && text !== 'trap') return false;
  // `chainIndices` locates the effective command in argv; its operands follow it.
  const effectiveIndex = chainIndices.at(-1);
  const operands =
    effectiveIndex === undefined
      ? []
      : site.argvFacts
          .slice(effectiveIndex + 1)
          .filter(({ fields }) => fields.max !== 0)
          .map(({ resolution }) => resolution);
  return text === 'trap' ? trapSetsCodeString(operands) : operands.length > 0;
}

/** `text`, and also its basename when `text` is a path (contains a slash). */
function namesFor(text: string): readonly string[] {
  const base = pathBasename(text);
  return base === null ? [text] : [text, base];
}

/** Only direct, synchronous top-level definitions give us a source-order guarantee. */
function topLevelFunctionEnds(sourceCode: ShellSourceCode): ReadonlyMap<string, number> {
  const ends = new Map<string, number>();
  for (const stmt of sourceCode.ast.stmts) {
    if (stmt.cmd?.type !== 'FuncDecl' || stmt.background || stmt.coprocess || stmt.disown) continue;
    for (const name of functionNames(sourceCode, stmt.cmd)) {
      if (!ends.has(name)) ends.set(name, stmt.range[1]);
    }
  }
  return ends;
}

/**
 * How a report names where an out-of-script declaration lives: `path:line`
 * (or `path` when the line is unknown) for a file, the description for a
 * described source.
 */
function sourceText(declared: FileDeclaredCommand | DescribedDeclaredCommand): string {
  if (declared.kind === 'described') return declared.description;
  return declared.line === undefined ? declared.path : `${declared.path}:${String(declared.line)}`;
}

/**
 * The `sh/no-unused-declarations` rule module.
 *
 * @internal
 */
export const noUnusedDeclarations = createRule<
  [],
  'unusedDeclaration' | 'unusedFileDeclaration' | 'unusedDescribedDeclaration'
>({
  name: RULE_NAME,
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow declaring external commands that a script never uses, per the configured declaration convention',
    },
    fixable: 'code',
    schema: [],
    messages: {
      unusedDeclaration:
        "'{{command}}' is declared but never used. Remove the declaration so the script's stated dependencies match what it runs.",
      unusedFileDeclaration:
        "'{{command}}' is declared in {{source}} but this script never uses it. Remove it there so the script's stated dependencies match what it runs.",
      unusedDescribedDeclaration:
        "'{{command}}' is declared in {{source}} but this script never uses it. Remove it there so the script's stated dependencies match what it runs.",
    },
  },
  create(context) {
    const convention = resolveDeclarationConvention(context);
    if (convention === null) {
      return {};
    }
    const { sourceCode } = context;
    const transparentWrappers = resolveTransparentWrappers(
      context,
      harvestWrapperTable(sourceCode.dialect),
    );
    // The completeness check follows the harvest's table plus `builtin` and shells
    // invoked as commands, so `bash -c '…'` and `sh -c '…'` resolve to an
    // embedded command (as in `no-dynamic-invocation`) instead of stopping
    // at the shell. `env -S` is already embedded in the defaults. Path
    // forms (`/bin/bash`, `/usr/bin/env`) are followed per site by
    // `resolveEffective`.
    const completenessWrappers: readonly WrapperSpec[] = [
      ...transparentWrappers,
      BUILTIN_WRAPPER,
      SHELL_WRAPPER,
    ];
    // Bound once so the hook keeps its convention as `this`, however it is written.
    const removeDeclaration = convention.removeDeclaration?.bind(convention);
    const wrapperBasenames = new Set(
      completenessWrappers.flatMap((wrapper) =>
        wrapper.names.map((name) => pathBasename(name) ?? name),
      ),
    );

    return {
      File() {
        const inventory = sourceCode.getCommandInventory();
        // Opaque syntax may use any declaration, so absence cannot justify deletion.
        if (inventory.uncertainties.length > 0) {
          return;
        }
        const sites = inventory.commands;
        const used = new Set<string>();
        const possiblePaths = new Set<string>();
        let mayRemoveFunctions = false;
        for (const site of sites) {
          // Any argument can name a program that the command runs. An unresolved
          // word can still have a matching basename even when only its directory varies.
          for (const { resolution, basename, fields } of site.argvFacts.slice(1)) {
            if (fields.max === 0) continue;
            if (resolution.static) {
              used.add(resolution.text);
              if (basename.known) used.add(basename.text);
            } else {
              if (!basename.known) return;
              possiblePaths.add(basename.text);
            }
          }
          if (passesShellCommandString(site)) return;
          const resolution = resolveEffective(site, completenessWrappers);
          if (runsUnknownCode(site, resolution, wrapperBasenames)) return;
          if (!resolution.effective.static) {
            const index = resolution.chainIndices.at(-1);
            const base =
              index === undefined ? null : commandBasename(site, resolution.effective, index);
            if (base !== null) possiblePaths.add(base);
          }
          // A removal in a function or a trap can happen at a later call site.
          mayRemoveFunctions ||= canRemoveFunctions(site, resolution, sourceCode.dialect);
        }

        const functionEnds = mayRemoveFunctions ? undefined : topLevelFunctionEnds(sourceCode);
        const harvest = harvestCommands(sourceCode, {
          transparentWrappers,
          excludeFunction(name, site) {
            const end = functionEnds?.get(name);
            if (end === undefined || end > site.node.range[0]) return false;
            // A nested call can run earlier than its source position suggests.
            const stmt = sourceCode.getParent(site.node);
            return stmt?.type === 'Stmt' && sourceCode.getParent(stmt) === sourceCode.ast;
          },
        });
        for (const name of harvest.commands.keys()) {
          for (const each of namesFor(name)) used.add(each);
        }
        const declarations = getDeclaredCommands(context);
        if (declarations === null) {
          return;
        }
        for (const declared of declarations) {
          if (
            used.has(declared.name) ||
            possiblePaths.has(pathBasename(declared.name) ?? declared.name)
          ) {
            continue;
          }
          if (declared.kind === 'script') {
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(declared.range[0]),
                end: sourceCode.getLocFromIndex(declared.range[1]),
              },
              messageId: 'unusedDeclaration',
              data: { command: declared.name },
              fix: removeDeclaration
                ? (fixer: RuleTextEditor) => removeDeclaration(sourceCode, declared, fixer)
                : null,
            });
            continue;
          }
          context.report({
            // A start with no end: the file as a whole, not any text in it.
            loc: sourceCode.getLocFromIndex(0),
            messageId:
              declared.kind === 'file' ? 'unusedFileDeclaration' : 'unusedDescribedDeclaration',
            data: { command: declared.name, source: sourceText(declared) },
          });
        }
      },
    };
  },
});
