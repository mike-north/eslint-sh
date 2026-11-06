/**
 * `sh/no-undeclared-commands`: reports external commands a script uses but
 * does not declare.
 *
 * A script silently depends on every external command it runs, and any of
 * them may be missing on the machine it lands on. When a project states a
 * script's dependencies up front, this rule keeps that statement complete.
 *
 * The rule splits the question in two:
 *
 * - **Usage** is a fact about the syntax tree, computed by the internal
 *   command harvest (`../command-harvest/harvest-commands.ts`): every static
 *   command name, minus the dialect's builtins and the file's own functions,
 *   following transparent wrappers.
 * - **Declaration** is project policy, answered by the consumer's
 *   `DeclarationConvention`, bound in `settings.sh.declarationConvention`
 *   and resolved with `resolveDeclarationConvention`. With no convention
 *   bound the rule is inert: shipping a default would impose one project's
 *   declaration syntax on every project.
 *
 * The convention is bound through settings only. The rule has no
 * `declarationConvention` option, because ESLint copies rule options with
 * `structuredClone`, which cannot carry a convention's methods.
 *
 * Each undeclared command reports once, at the word naming it in its first
 * use. The rule offers no fix: adding a dependency is a decision for the
 * author. The report instead says how to declare the command, in the
 * convention's own words when it has a `declarationHint` hook, since only the
 * convention knows its syntax.
 */
import { configurationMessage } from '../configuration-message.js';
import { harvestCommands } from '../command-harvest/harvest-commands.js';
import { harvestWrapperTable } from '../command-harvest/wrapper-table.js';
import { createRule } from './create-rule.js';
import {
  getDeclaredCommands,
  toLintedFile,
} from '../declaration-conventions/get-declared-commands.js';
import { resolveDeclarationConvention } from './resolve-declaration-convention.js';
import { resolveTransparentWrappers } from './resolve-transparent-wrappers.js';
import type {
  DeclarationConvention,
  LintedFile,
} from '../declaration-conventions/declaration-convention.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';

/** The registry name of this rule (`sh/no-undeclared-commands` in a user's config). */
const RULE_NAME = 'no-undeclared-commands';

/** The report's second sentence when the convention offers no hint for a command. */
const GENERIC_HINT = "Declare it with the project's declaration convention.";

/**
 * The convention's hint for `command`, or {@link GENERIC_HINT} when it has
 * none. Throws when the hook returns something other than `null` or a
 * non-empty single-line string, so a broken hook surfaces as a readable
 * configuration error instead of a garbled report.
 */
function howToDeclare(
  convention: DeclarationConvention,
  command: string,
  sourceCode: ShellSourceCode,
  file: LintedFile,
): string {
  if (convention.declarationHint === undefined) return GENERIC_HINT;
  const hint: unknown = convention.declarationHint(command, sourceCode, file);
  if (hint === null) return GENERIC_HINT;
  if (typeof hint !== 'string' || hint.trim() === '' || /[\r\n\u2028\u2029]/u.test(hint)) {
    throw Object.assign(
      new Error(
        configurationMessage(
          'settings.sh.declarationConvention.declarationHint',
          `must return null or a non-empty single-line string for ${JSON.stringify(command)}`,
          hint,
        ),
      ),
      { code: 'ESLINT_SH_DECLARATION_OUTPUT' },
    );
  }
  return hint;
}

/**
 * The `sh/no-undeclared-commands` rule module.
 *
 * @internal
 */
export const noUndeclaredCommands = createRule<[], 'undeclaredCommand'>({
  name: RULE_NAME,
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require every external command a script uses to be declared by the configured declaration convention',
    },
    schema: [],
    messages: {
      undeclaredCommand: "'{{command}}' is used but not declared. {{howToDeclare}}",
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

    return {
      File() {
        // Only names matter here, so every kind of declaration counts the same.
        const declarations = getDeclaredCommands(context);
        if (declarations === null) {
          return;
        }
        const declared = new Set(declarations.map(({ name }) => name));
        // Report known dependencies even when opaque syntax prevents an exhaustive harvest.
        for (const { name, node } of harvestCommands(sourceCode, {
          transparentWrappers,
        }).commands.values()) {
          if (declared.has(name)) continue;
          context.report({
            node,
            messageId: 'undeclaredCommand',
            data: {
              command: name,
              howToDeclare: howToDeclare(convention, name, sourceCode, toLintedFile(context)),
            },
          });
        }
      },
    };
  },
});
