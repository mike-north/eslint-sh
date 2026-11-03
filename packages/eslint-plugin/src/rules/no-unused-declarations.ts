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
 * - **Complete usage.** If any command in the file runs something that
 *   cannot be known from the source, the file could run any declared name,
 *   and the rule reports nothing in it. That is every command site whose
 *   effective command is not static (`"$cmd"`, `"$@"`, a loop variable,
 *   `${arr[@]}`, `$(…)` in command position, an unrecognized wrapper flag,
 *   and the embedded command strings of `bash -c`, `sh -c` and `env -S`), as
 *   `no-dynamic-invocation` finds them, plus every `eval` and every `trap`
 *   whose action is a code string. `no-dynamic-invocation` is the rule that
 *   surfaces those sites.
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
 * (`ssh host 'jq …'`) and commands a sourced file runs.
 *
 * **Declaration** is the consumer's `DeclarationConvention`, bound in
 * `settings.sh.declarationConvention` and resolved with
 * `resolveDeclarationConvention`. With no convention bound the rule is inert.
 * The rule has no `declarationConvention` option, because ESLint copies rule
 * options with `structuredClone`, which cannot carry a convention's methods.
 *
 * Each declaration of an unused command reports once, at that declaration's
 * `range`. The autofix belongs to the convention, since only the convention
 * knows its syntax: when it provides `removeDeclaration`, each report carries
 * the edit that hook returns; without the hook, or when the hook returns
 * `null`, the report carries no fix.
 */
import type { RuleTextEditor } from '@eslint/core';
import type { WordResolution, WrapperSpec } from 'sh-ast/analyze';
import { harvestCommands } from '../command-harvest/harvest-commands.js';
import { harvestWrapperTable } from '../command-harvest/wrapper-table.js';
import type { ShellCommandSite } from '../language/command-resolution.js';
import { createRule } from './create-rule.js';
import { resolveDeclarationConvention } from './resolve-declaration-convention.js';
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

/**
 * Whether `site` may run a command that cannot be known from the source:
 * its effective command is not static (including an embedded command
 * string), or it is `eval`, or it is a `trap` that sets a code string.
 * `completenessWrappers` is the table to follow (see the rule's `create`).
 */
function runsUnknownCommand(
  site: ShellCommandSite,
  completenessWrappers: readonly WrapperSpec[],
): boolean {
  const { effective } = site.resolveInvokedCommand({ transparentWrappers: completenessWrappers });
  if (!effective.static) return true;
  if (effective.text === 'eval') return true;
  if (effective.text !== 'trap') return false;
  // A static chain word is one of `site.argv`'s own (identity-stable) resolutions.
  const trapIndex = site.argv.findIndex((word) => word === effective);
  return trapSetsCodeString(site.argv.slice(trapIndex + 1));
}

/** `text`, and also its basename when `text` is a path (contains a slash). */
function namesFor(text: string): readonly string[] {
  const slash = text.lastIndexOf('/');
  return slash === -1 ? [text] : [text, text.slice(slash + 1)];
}

/**
 * The `sh/no-unused-declarations` rule module.
 *
 * @internal
 */
export const noUnusedDeclarations = createRule<[NoUnusedDeclarationsOptions?], 'unusedDeclaration'>(
  {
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
      );
      // The completeness check follows the harvest's table plus shells
      // invoked as commands, so `bash -c '…'` and `sh -c '…'` resolve to an
      // embedded command (as in `no-dynamic-invocation`) instead of stopping
      // at the shell. `env -S` is already embedded in the defaults.
      const completenessWrappers: readonly WrapperSpec[] = [...transparentWrappers, SHELL_WRAPPER];
      // Bound once so the hook keeps its convention as `this`, however it is written.
      const removeDeclaration = convention.removeDeclaration?.bind(convention);

      return {
        File() {
          const sites = sourceCode.getCommandSites();
          if (sites.some((site) => runsUnknownCommand(site, completenessWrappers))) return;

          const used = new Set<string>();
          for (const name of harvestCommands(sourceCode, { transparentWrappers }).keys()) {
            for (const each of namesFor(name)) used.add(each);
          }
          for (const site of sites) {
            for (const word of site.argv.slice(1)) {
              if (word.static) for (const each of namesFor(word.text)) used.add(each);
            }
          }

          for (const declared of convention.declaredCommands(sourceCode)) {
            if (used.has(declared.name)) continue;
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
          }
        },
      };
    },
  },
);
