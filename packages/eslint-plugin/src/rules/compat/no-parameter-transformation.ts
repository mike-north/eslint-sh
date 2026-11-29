/**
 * `sh/compat/no-parameter-transformation`: reports the parameter
 * transformations `${v@op}` in files whose target shell lacks the operator.
 * The minimum Bash depends on the operator:
 *
 * - `@Q`, `@E`, `@P`, `@A`, `@a`: Bash 4.4;
 * - `@U`, `@u`, `@L` and `@K`: Bash 5.1;
 * - `@k`: Bash 5.2.
 *
 * POSIX sh has none of them. An older Bash fails with "bad substitution"
 * when the word is expanded. The message names a portable alternative where
 * one exists for the target: `printf '%q'` for `@Q` (it quotes differently,
 * but `eval` reads it back as the same value), `printf '%b'` for `@E`,
 * `declare -p` for `@A`, and for the case operators the Bash 4.0 case
 * expansions (`${v^^}`, `${v^}`, `${v,,}`) on a Bash that has them, or `tr`
 * otherwise. `printf '%q'` and `declare -p` are not POSIX, so a POSIX target
 * is not offered them.
 *
 * What is read: a `ParamExp` whose expansion operator is `@` followed by one
 * of the letters above. The report is on the whole expansion.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { OtherParamOps } from 'sh-ast';
import { createMultiFeatureCompatRule } from './create-compat-rule.js';
import { TO_LOWER, TO_UPPER, trExample } from './no-case-modification.js';
import { isFeatureAvailable } from './version-gates.js';
import type { CompatFeature } from './version-gates.js';

/**
 * Message ids this rule reports with: `transformation` names an alternative,
 * `transformationNoAlternative` has none to offer.
 *
 * @internal
 */
export type NoParameterTransformationMessageId = 'transformation' | 'transformationNoAlternative';

/** Each operator letter's gate-table row. */
const OPERATOR_FEATURES: ReadonlyMap<string, CompatFeature> = new Map([
  ['Q', 'parameterTransformation'],
  ['E', 'parameterTransformation'],
  ['P', 'parameterTransformation'],
  ['A', 'parameterTransformation'],
  ['a', 'parameterTransformation'],
  ['U', 'parameterTransformationCase'],
  ['u', 'parameterTransformationCase'],
  ['L', 'parameterTransformationCase'],
  ['K', 'parameterTransformationQuotedKeys'],
  ['k', 'parameterTransformationKeys'],
]);

/** A case operator's Bash 4.0 expansion and the `tr` conversion that matches it. */
interface CaseEquivalent {
  /** The Bash 4.0 case operator (`^^`, `^`, `,,`). */
  readonly expansion: string;
  /** Whether it converts to upper case. */
  readonly upper: boolean;
  /** Whether it converts every character, or only the first. */
  readonly all: boolean;
}

/** The case operators and their equivalents. */
const CASE_EQUIVALENTS: ReadonlyMap<string, CaseEquivalent> = new Map([
  ['U', { expansion: '^^', upper: true, all: true }],
  ['u', { expansion: '^', upper: true, all: false }],
  ['L', { expansion: ',,', upper: false, all: true }],
]);

/**
 * The `sh/compat/no-parameter-transformation` rule module.
 *
 * @internal
 */
export const noParameterTransformation =
  createMultiFeatureCompatRule<NoParameterTransformationMessageId>({
    name: 'compat/no-parameter-transformation',
    features: [...new Set(OPERATOR_FEATURES.values())],
    meta: {
      type: 'problem',
      docs: {
        description:
          'Disallow parameter transformations (`${v@Q}`, `${v@U}` and the others) when the target shell lacks the operator',
      },
      messages: {
        transformation:
          '`${…@{{operator}}}` needs {{required}}, but this file must support {{target}}. Use {{alternative}} instead.',
        transformationNoAlternative:
          '`${…@{{operator}}}` needs {{required}}, but this file must support {{target}}, which has no equivalent expansion; restructure the code that needs it.',
      },
    },
    create(context, gates) {
      const { sourceCode, languageOptions } = context;
      const posix = sourceCode.dialect === 'posix';
      const caseExpansions = isFeatureAvailable('caseModification', languageOptions);

      /** The alternative shown for `operator` on `name`, or `undefined`. */
      function alternative(operator: string, name: string): string | undefined {
        const value = `"$${name}"`;
        if (operator === 'Q') {
          return posix
            ? undefined
            : `\`printf '%q' ${value}\` (it quotes differently, but \`eval\` reads it back as the same value)`;
        }
        if (operator === 'E') return `\`printf '%b' ${value}\``;
        if (operator === 'A') {
          return posix
            ? undefined
            : `\`declare -p ${name}\` (it prints the declaration; capture it and \`eval\` it to re-create the variable)`;
        }
        const equivalent = CASE_EQUIVALENTS.get(operator);
        if (equivalent === undefined) return undefined;
        if (caseExpansions) return `\`"\${${name}${equivalent.expansion}}"\``;
        const example = trExample(name, {
          operator: equivalent.expansion,
          all: equivalent.all,
          tr: equivalent.upper ? TO_UPPER : TO_LOWER,
        });
        return `\`tr\`, for example ${example}`;
      }

      return {
        ParamExp(node) {
          const { exp } = node;
          if (exp?.op !== OtherParamOps || exp.word === undefined) return;
          const operator = resolveWordTextAtPosition(sourceCode, exp.word);
          if (operator === null) return;
          const feature = OPERATOR_FEATURES.get(operator);
          const gate = feature === undefined ? undefined : gates.get(feature);
          if (gate === undefined) return;
          const advice = alternative(operator, node.param?.value ?? 'v');
          if (advice === undefined) {
            context.report({
              node,
              messageId: 'transformationNoAlternative',
              data: { ...gate, operator },
            });
            return;
          }
          context.report({
            node,
            messageId: 'transformation',
            data: { ...gate, operator, alternative: advice },
          });
        },
      };
    },
  });
