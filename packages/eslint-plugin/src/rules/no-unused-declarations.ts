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
 *   reports nothing in it. That is every command site whose effective command
 *   is not static (`"$cmd"`, `"$@"`, a loop variable, `${arr[@]}`, `$(…)` in
 *   command position, an unrecognized wrapper flag, and the embedded command
 *   strings of `bash -c`, `sh -c` and `env -S`, also when the shell or `env`
 *   is run by path), as `no-dynamic-invocation` finds them. It is also any
 *   command that passes a shell in its arguments a `-c` command string
 *   (`xargs sh -c '…'`, `find . -exec sh -c '…' \;`). It is also every
 *   `eval`, every `trap` whose action is a code string, every `.` or
 *   `source` of another file, and every shell run with no script operand
 *   and no `-c`, which reads its code from standard input
 *   (`curl x | bash`, `bash < script`). `no-dynamic-invocation` surfaces the
 *   first group.
 * - **Used commands** are the internal command harvest
 *   (`../command-harvest/harvest-commands.ts`), with the wrapper table built
 *   by the same `harvestWrapperTable` from the same inputs as
 *   `no-undeclared-commands`, so a command that rule calls used is never
 *   reported here.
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
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { Argv0Resolution, WordResolution, WrapperSpec } from 'sh-ast/analyze';
import { harvestCommands } from '../command-harvest/harvest-commands.js';
import { harvestWrapperTable } from '../command-harvest/wrapper-table.js';
import type { ShellCommandSite } from '../language/command-resolution.js';
import { createRule } from './create-rule.js';
import type {
  FileDeclaredCommand,
  DescribedDeclaredCommand,
} from '../declaration-conventions/declaration-convention.js';
import { readDeclaredCommands } from '../declaration-conventions/read-declared-commands.js';
import { resolveDeclarationConvention } from './resolve-declaration-convention.js';
import { networkWrapperSpec } from './resolve-network-wrapper.js';
import { SHELL_WRAPPER } from './transparent-wrappers.js';

/** The registry name of this rule (`sh/no-unused-declarations` in a user's config). */
const RULE_NAME = 'no-unused-declarations';

/**
 * The rule's single options object. It mirrors `no-undeclared-commands`'
 * options, so a project configures both rules with the same wrappers and
 * they compute the same usage.
 *
 * @internal
 */
export interface NoUnusedDeclarationsOptions {
  /**
   * Names of project-specific transparent wrappers (`with-retry`), added to
   * the default wrapper table (see `harvestWrapperTable`). The word after a
   * listed wrapper is the command it runs, so `with-retry curl` uses `curl`
   * as well as `with-retry`, and `with-retry "$tool"` runs a command the
   * file cannot name.
   */
  readonly transparentWrappers?: readonly string[];
}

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

/**
 * The wrappers whose path forms (`/bin/bash`, `/usr/bin/env`) the completeness
 * check also follows, by basename: shells invoked as commands and `env`,
 * the wrappers that can run an embedded command string. sh-ast already follows
 * absolute wrapper paths; these entries also preserve the policy for relative
 * paths such as `./bin/bash -c '…'`.
 */
const PATH_FOLLOWED_WRAPPERS: readonly WrapperSpec[] = [
  SHELL_WRAPPER,
  ...DEFAULT_TRANSPARENT_WRAPPERS.filter((spec) => spec.names.includes('env')),
];

/** The basename of `text` when it is a path (contains a slash), else `null`. */
function pathBasename(text: string): string | null {
  const slash = text.lastIndexOf('/');
  return slash === -1 ? null : text.slice(slash + 1);
}

/**
 * The effective command of `site` under `table`, also following a shell or
 * `env` named by path: while the effective command is a path whose basename
 * names one of {@link PATH_FOLLOWED_WRAPPERS}, that path is added as a
 * wrapper with the same spec and the site is resolved again. This mirrors how
 * `createWrapperRule` follows path-named wrappers. Each round adds a new
 * path, and a site has finitely many words, so the loop ends.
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
    const spec = PATH_FOLLOWED_WRAPPERS.find((entry) => entry.names.includes(base));
    if (spec === undefined) return resolution;
    current = [{ ...spec, names: [path] }, ...current];
  }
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
function passesShellCommandString(argv: readonly WordResolution[]): boolean {
  const shellIndex = argv.findIndex(
    (word, index) =>
      index > 0 && word.static && SHELL_NAMES.has(pathBasename(word.text) ?? word.text),
  );
  return (
    shellIndex !== -1 &&
    argv.slice(shellIndex + 1).some((word) => word.static && COMMAND_STRING_CLUSTER.test(word.text))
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
 *   (`curl x | bash`, `bash < script`, `bash -s`);
 * - it hands a command string to a shell named in its arguments (see
 *   {@link passesShellCommandString}).
 *
 * `completenessWrappers` is the table to follow (see the rule's `create`).
 */
function runsUnknownCode(
  site: ShellCommandSite,
  completenessWrappers: readonly WrapperSpec[],
): boolean {
  if (passesShellCommandString(site.argv)) return true;
  const resolution = resolveEffective(site, completenessWrappers);
  const { effective, chainIndices } = resolution;
  if (!effective.static) return true;
  const { text } = effective;
  if (text === 'eval') return true;
  if (SHELL_NAMES.has(pathBasename(text) ?? text)) return true;
  if (!SOURCE_COMMANDS.has(text) && text !== 'trap') return false;
  // `chainIndices` locates the effective command in argv; its operands follow it.
  const effectiveIndex = chainIndices.at(-1);
  const operands = effectiveIndex === undefined ? [] : site.argv.slice(effectiveIndex + 1);
  return text === 'trap' ? trapSetsCodeString(operands) : operands.length > 0;
}

/** `text`, and also its basename when `text` is a path (contains a slash). */
function namesFor(text: string): readonly string[] {
  const base = pathBasename(text);
  return base === null ? [text] : [text, base];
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
  [NoUnusedDeclarationsOptions?],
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
    schema: [
      {
        type: 'object',
        properties: {
          transparentWrappers: {
            type: 'array',
            items: { type: 'string', minLength: 1 },
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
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
    const transparentWrappers = harvestWrapperTable(
      sourceCode.dialect,
      context.options[0]?.transparentWrappers ?? [],
      networkWrapperSpec(context.settings),
    );
    // The completeness check follows the harvest's table plus shells
    // invoked as commands, so `bash -c '…'` and `sh -c '…'` resolve to an
    // embedded command (as in `no-dynamic-invocation`) instead of stopping
    // at the shell. `env -S` is already embedded in the defaults. Path
    // forms (`/bin/bash`, `/usr/bin/env`) are followed per site by
    // `resolveEffective`.
    const completenessWrappers: readonly WrapperSpec[] = [...transparentWrappers, SHELL_WRAPPER];
    // Bound once so the hook keeps its convention as `this`, however it is written.
    const removeDeclaration = convention.removeDeclaration?.bind(convention);

    return {
      File() {
        const sites = sourceCode.getCommandSites();
        if (sites.some((site) => runsUnknownCode(site, completenessWrappers))) return;

        const used = new Set<string>();
        for (const name of harvestCommands(sourceCode, { transparentWrappers }).keys()) {
          for (const each of namesFor(name)) used.add(each);
        }
        for (const site of sites) {
          for (const word of site.argv.slice(1)) {
            if (word.static) for (const each of namesFor(word.text)) used.add(each);
          }
        }

        for (const declared of readDeclaredCommands(convention, context)) {
          if (used.has(declared.name)) continue;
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
