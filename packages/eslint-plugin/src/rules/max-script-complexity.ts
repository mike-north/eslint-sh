/**
 * `sh/max-script-complexity`: caps on how large and how deeply nested a single
 * shell script may grow.
 *
 * A script past these caps stops being reviewable in one sitting, which
 * defeats the review-and-sign workflow the `agent-authored` preset exists for.
 * Three independent limits, each reported at most once per file and each
 * disabled by setting it to `null` (`0` is a real limit, as in ESLint's `max-*` rules):
 *
 * - `maxFunctions`: the number of function declarations in the file
 *   (`FuncDecl`, at any depth). Reported at the file level (line 1) because no
 *   single declaration is the culprit.
 * - `maxNesting`: control-structure depth. Every `if` (an `elif`/`else` arm
 *   continues its `if` and adds no depth), `for`/`select`, `while`/`until`,
 *   `case`, subshell `( … )` and brace group `{ …; }` adds one level. A
 *   function's own body braces are not a brace group, and functions, command
 *   substitutions and process substitutions add no depth. Reported at the
 *   first construct whose depth exceeds the limit.
 * - `maxStatements`: the number of statements anywhere in the file, i.e. the
 *   top-level statements plus those in function bodies and nested compound
 *   commands. The operands of `&&`, `||` and `|` do not count separately, so
 *   one pipeline or and-or list is one statement. Reported at the first
 *   statement past the limit.
 *
 * Counting is purely syntactic: it never decides whether a word is static, so
 * it needs no `ShellSourceCode` word or command helpers. The rule has no
 * fix and no suggestion, because splitting a script is a human decision.
 */
import type { ShellNode } from '../language/syntax-view.js';
import { createRule } from './create-rule.js';

/** The registry name of this rule (`sh/max-script-complexity` in a user's config). */
const RULE_NAME = 'max-script-complexity';

/**
 * The rule's single options object, as written in a config. Each field is a
 * non-negative integer limit (`0` allows none of that construct), `null` to
 * switch that one limit off, or omitted to take the default.
 *
 * @internal
 */
export interface MaxScriptComplexityOptions {
  /** Most function declarations a file may contain (default 20). */
  readonly maxFunctions?: number | null;
  /** Deepest control-structure nesting a file may contain (default 4). */
  readonly maxNesting?: number | null;
  /** Most statements a file may contain (default 300). */
  readonly maxStatements?: number | null;
}

/**
 * The rule's report kinds, one per limit: `tooManyFunctions`,
 * `tooMuchNesting`, `tooManyStatements`.
 *
 * @internal
 */
export type MaxScriptComplexityMessageId =
  'tooManyFunctions' | 'tooMuchNesting' | 'tooManyStatements';

/** The limits applied when an option is omitted. */
const DEFAULT_LIMITS = {
  maxFunctions: 20,
  maxNesting: 4,
  maxStatements: 300,
} as const satisfies Record<keyof MaxScriptComplexityOptions, number>;

/**
 * Resolve one configured limit: an omitted field takes the default, while an
 * explicit `null` stays `null` (the limit is off). `??` is deliberately not
 * used because it would turn `null` back into the default.
 */
function resolveLimit(configured: number | null | undefined, fallback: number): number | null {
  return configured === undefined ? fallback : configured;
}

/**
 * Selectors for every construct that adds one nesting level. `elif`/`else`
 * arms are `IfClause` children of an `IfClause` and so are excluded, and a
 * function's body braces (`FuncDecl > Stmt > Block`) are the function's
 * syntax, not a brace group.
 */
const NESTING_SELECTORS: readonly string[] = [
  'IfClause:not(IfClause > IfClause)',
  'ForClause',
  'WhileClause',
  'CaseClause',
  'Subshell',
  'Block:not(FuncDecl > Stmt > Block)',
];

/**
 * Selector for a counted statement: not an operand of `&&`, `||` or `|`, and
 * not a function's body wrapper (the declaration is already one statement).
 */
const STATEMENT_SELECTOR = 'Stmt:not(BinaryCmd > Stmt):not(FuncDecl > Stmt)';

/**
 * The `sh/max-script-complexity` rule module.
 *
 * @internal
 */
export const maxScriptComplexity = createRule<
  [MaxScriptComplexityOptions],
  MaxScriptComplexityMessageId
>({
  name: RULE_NAME,
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Cap the number of functions, the nesting depth and the statement count of a script',
    },
    schema: [
      {
        type: 'object',
        properties: {
          maxFunctions: { type: ['integer', 'null'], minimum: 0 },
          maxNesting: { type: ['integer', 'null'], minimum: 0 },
          maxStatements: { type: ['integer', 'null'], minimum: 0 },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ ...DEFAULT_LIMITS }],
    messages: {
      tooManyFunctions:
        'This script declares {{count}} functions, more than the {{max}} allowed. Split it into smaller scripts.',
      tooMuchNesting:
        'This construct is nested {{depth}} levels deep, more than the {{max}} allowed. Flatten it or move the inner part into a function.',
      tooManyStatements:
        'This script has more than {{max}} statements. Split it into smaller scripts.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const [options] = context.options;
    const maxFunctions = resolveLimit(options.maxFunctions, DEFAULT_LIMITS.maxFunctions);
    const maxNesting = resolveLimit(options.maxNesting, DEFAULT_LIMITS.maxNesting);
    const maxStatements = resolveLimit(options.maxStatements, DEFAULT_LIMITS.maxStatements);

    let functionCount = 0;
    let depth = 0;
    let nestingReported = false;
    let statementCount = 0;
    let statementsReported = false;

    const handlers: Record<string, (node: ShellNode) => void> = {
      FuncDecl() {
        functionCount++;
      },
      [STATEMENT_SELECTOR](node) {
        statementCount++;
        if (maxStatements !== null && statementCount > maxStatements && !statementsReported) {
          statementsReported = true;
          context.report({
            node,
            messageId: 'tooManyStatements',
            data: { max: String(maxStatements) },
          });
        }
      },
      'File:exit'() {
        if (maxFunctions === null || functionCount <= maxFunctions) {
          return;
        }
        // Line 1 in full. Built directly rather than through
        // `getLocFromIndex`: the root node starts at the first statement, not
        // necessarily at 1:1 (same approach as `require-shebang`).
        const firstLine = sourceCode.lines[0] ?? '';
        context.report({
          loc: {
            start: { line: 1, column: 1 },
            end: { line: 1, column: firstLine.length + 1 },
          },
          messageId: 'tooManyFunctions',
          data: { count: String(functionCount), max: String(maxFunctions) },
        });
      },
    };

    // Entry and exit must be registered per selector: ESLint reads `:exit`
    // only as a trailing marker on a whole selector string, so a comma-joined
    // list would pair one exit handler with just its last alternative.
    for (const selector of NESTING_SELECTORS) {
      handlers[selector] = (node) => {
        depth++;
        if (maxNesting !== null && depth > maxNesting && !nestingReported) {
          nestingReported = true;
          context.report({
            node,
            messageId: 'tooMuchNesting',
            data: { depth: String(depth), max: String(maxNesting) },
          });
        }
      };
      handlers[`${selector}:exit`] = () => {
        depth--;
      };
    }
    return handlers;
  },
});
