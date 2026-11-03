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
 * use. The rule offers no fix: only the convention knows its syntax, and
 * adding a dependency is a decision for the author.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { harvestCommands } from '../command-harvest/harvest-commands.js';
import { createRule } from './create-rule.js';
import { resolveDeclarationConvention } from './resolve-declaration-convention.js';

/** The registry name of this rule (`sh/no-undeclared-commands` in a user's config). */
const RULE_NAME = 'no-undeclared-commands';

/**
 * The rule's single options object.
 *
 * @internal
 */
export interface NoUndeclaredCommandsOptions {
  /**
   * Names of project-specific transparent wrappers (`with-retry`), added to
   * `sh-ast/analyze`'s default wrapper table. The word after a listed
   * wrapper is the command it runs, so `with-retry curl` uses `curl` as well
   * as `with-retry`.
   */
  readonly transparentWrappers?: readonly string[];
}

/**
 * The wrapper table the harvest follows: the defaults plus one name-only
 * entry per configured wrapper. A name-only entry recognizes no flags, so
 * `with-retry -n 3 curl` stops at `-n` rather than guessing past it.
 */
function wrapperTable(names: readonly string[]): readonly WrapperSpec[] {
  return [
    ...DEFAULT_TRANSPARENT_WRAPPERS,
    ...names.map((name): WrapperSpec => ({ names: [name] })),
  ];
}

/**
 * The `sh/no-undeclared-commands` rule module.
 *
 * @internal
 */
export const noUndeclaredCommands = createRule<[NoUndeclaredCommandsOptions?], 'undeclaredCommand'>(
  {
    name: RULE_NAME,
    meta: {
      type: 'problem',
      docs: {
        description:
          'Require every external command a script uses to be declared by the configured declaration convention',
      },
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
        undeclaredCommand:
          "'{{command}}' is used but not declared. Declare it with the project's declaration convention so the script's dependencies are stated up front.",
      },
    },
    create(context) {
      const convention = resolveDeclarationConvention(context);
      if (convention === null) {
        return {};
      }
      const { sourceCode } = context;
      const transparentWrappers = wrapperTable(context.options[0]?.transparentWrappers ?? []);

      return {
        File() {
          const declared = new Set(convention.declaredCommands(sourceCode).map(({ name }) => name));
          for (const { name, node } of harvestCommands(sourceCode, {
            transparentWrappers,
          }).values()) {
            if (declared.has(name)) continue;
            context.report({ node, messageId: 'undeclaredCommand', data: { command: name } });
          }
        },
      };
    },
  },
);
