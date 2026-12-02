import { ConfigCommentParser } from '@eslint/plugin-kit';
import type { ShellComment } from '../language/syntax-view.js';
import { createRule } from './create-rule.js';

const commentParser = new ConfigCommentParser();

/** The optional selection of disabled rule IDs that require a reason. @internal */
export interface RequireDisableJustificationOptions {
  readonly rules?: readonly string[];
}

/**
 * A directive is in scope if it disables any selected rule. An empty
 * directive rule list disables all rules, so it intersects any nonempty selection.
 */
function matchesDirective(value: string, patterns: readonly string[] | undefined): boolean {
  if (patterns === undefined) return true;
  if (patterns.length === 0) return false;

  // Use the same list grammar as ESLint, including quoted rule ids.
  const ruleIds = Object.keys(commentParser.parseListConfig(value));
  return (
    ruleIds.length === 0 ||
    patterns.some((pattern) =>
      pattern.endsWith('*')
        ? ruleIds.some((id) => id.startsWith(pattern.slice(0, -1)))
        : ruleIds.includes(pattern),
    )
  );
}

/** Built-in rule `sh/require-disable-justification`. @internal */
export const requireDisableJustification = createRule<
  [RequireDisableJustificationOptions?],
  'missingJustification'
>({
  name: 'require-disable-justification',
  meta: {
    type: 'suggestion',
    docs: { description: 'Require a justification for ESLint disable directives.' },
    schema: [
      {
        type: 'object',
        properties: {
          rules: {
            type: 'array',
            items: { type: 'string', pattern: '^[^\\s,*]*\\*?$', minLength: 1 },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      missingJustification: 'Explain this disable directive with a justification after "--".',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const patterns = context.options[0]?.rules;
    return {
      File() {
        // The language owns directive recognition and keeps each directive
        // located at its comment, even when the unused-directive fix range is wider.
        for (const directive of sourceCode.getDisableDirectives().directives) {
          if (directive.type === 'enable' || directive.justification?.trim()) continue;
          if (!matchesDirective(directive.value, patterns)) continue;
          context.report({
            loc: sourceCode.getLoc(directive.node as ShellComment),
            messageId: 'missingJustification',
          });
        }
      },
    };
  },
});
