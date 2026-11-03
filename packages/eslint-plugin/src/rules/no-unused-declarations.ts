/**
 * `sh/no-unused-declarations`: reports declared commands a script never
 * uses, and removes the stale declaration through the convention's own edit
 * hook.
 *
 * A declaration that outlives the command it names makes the script's stated
 * dependencies lie: an installer provisions a tool nothing runs, and a
 * reviewer trusts a list that is no longer the script's real surface. This
 * rule is the converse of `no-undeclared-commands`, and the two split the
 * question the same way:
 *
 * - **Usage** comes from the same internal command harvest
 *   (`../command-harvest/harvest-commands.ts`), with the wrapper table built
 *   by the same `harvestWrapperTable` from the same inputs. The two rules
 *   therefore cannot disagree about what a file uses: a command one rule
 *   calls used, the other never calls unused.
 * - **Declaration** is the consumer's `DeclarationConvention`, bound in
 *   `settings.sh.declarationConvention` and resolved with
 *   `resolveDeclarationConvention`. With no convention bound the rule is
 *   inert.
 *
 * The convention is bound through settings only. The rule has no
 * `declarationConvention` option, because ESLint copies rule options with
 * `structuredClone`, which cannot carry a convention's methods.
 *
 * Each declaration of an unused command reports once, at that declaration's
 * `range`. The autofix belongs to the convention, since only the convention
 * knows its syntax: when it provides `removeDeclaration`, each report carries
 * the edit that hook returns; without the hook, or when the hook returns
 * `null`, the report carries no fix.
 */
import type { RuleTextEditor } from '@eslint/core';
import { harvestCommands } from '../command-harvest/harvest-commands.js';
import { harvestWrapperTable } from '../command-harvest/wrapper-table.js';
import { createRule } from './create-rule.js';
import { resolveDeclarationConvention } from './resolve-declaration-convention.js';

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
   * as well as `with-retry`, and a declaration of `curl` is not stale.
   */
  readonly transparentWrappers?: readonly string[];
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
      // Bound once so the hook keeps its convention as `this`, however it is written.
      const removeDeclaration = convention.removeDeclaration?.bind(convention);

      return {
        File() {
          const used = harvestCommands(sourceCode, { transparentWrappers });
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
