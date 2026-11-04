/**
 * `sh/compat/no-case-modification`: reports the case-modifying parameter
 * expansions `${v^}`, `${v^^}`, `${v,}` and `${v,,}` (with or without a
 * pattern) in files whose target shell lacks them, that is, Bash older than
 * 4.0 (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 rejects the expansion with "bad substitution" at the moment the
 * word is expanded. The message suggests the portable alternative: pipe the
 * value through `tr`. The example it shows is for the operator written: all
 * characters for `^^` and `,,`, the first character for `^` and `,`
 * (`${v%"${v#?}"}` is the first character and `${v#?}` the rest).
 *
 * A pattern form (`${v^^a}`) changes only the characters the pattern matches,
 * which a plain case-converting `tr` does not reproduce, so it gets a message
 * that offers no `tr` equivalent.
 *
 * What is read: a `ParamExp` whose operator is one of the four case
 * operators. The report is on the whole expansion.
 */
import { UpperAll, UpperFirst, LowerAll, LowerFirst } from 'sh-ast';
import { isShellNode } from '../../language/syntax-view.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoCaseModificationMessageId = 'caseModification' | 'caseModificationPattern';

/** What `tr` is given to convert, and to which case, for one operator. */
interface CaseOperator {
  /** The operator as written after the name. */
  readonly operator: string;
  /** Whether the operator converts every character (`^^`, `,,`) or the first. */
  readonly all: boolean;
  /** `tr` arguments that perform the conversion. */
  readonly tr: string;
}

const TO_UPPER = "tr '[:lower:]' '[:upper:]'";
const TO_LOWER = "tr '[:upper:]' '[:lower:]'";

/** The four case operators, keyed by the parser's operator constant. */
const CASE_OPERATORS: ReadonlyMap<number, CaseOperator> = new Map([
  [UpperAll, { operator: '^^', all: true, tr: TO_UPPER }],
  [UpperFirst, { operator: '^', all: false, tr: TO_UPPER }],
  [LowerAll, { operator: ',,', all: true, tr: TO_LOWER }],
  [LowerFirst, { operator: ',', all: false, tr: TO_LOWER }],
]);

/**
 * The `tr` replacement shown in the message for `name` under `spec`.
 */
function trExample(name: string, spec: CaseOperator): string {
  const whole = `"$${name}"`;
  return spec.all
    ? `$(printf '%s' ${whole} | ${spec.tr})`
    : `$(printf '%s' "\${${name}%"\${${name}#?}"}" | ${spec.tr})"\${${name}#?}"`;
}

/**
 * The `sh/compat/no-case-modification` rule module.
 *
 * @internal
 */
export const noCaseModification = createCompatRule<NoCaseModificationMessageId>({
  name: 'compat/no-case-modification',
  feature: 'caseModification',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow case-modifying expansions (`${v^^}`, `${v,,}` and variants) when the target shell lacks them',
    },
    messages: {
      caseModification:
        '`${…{{operator}}}` needs {{required}}, but this file targets {{target}}. Convert the case with `tr` instead, for example {{example}}.',
      caseModificationPattern:
        '`${…{{operator}}pattern}` needs {{required}}, but this file targets {{target}}. It changes only the characters the pattern matches, so a plain case-converting `tr` is not equivalent; spell out the matching characters instead (for example `tr a A`).',
    },
  },
  create(context, gate) {
    return {
      ParamExp(node) {
        const exp = node.exp;
        const op = isShellNode(exp) ? exp.op : undefined;
        const spec = typeof op === 'number' ? CASE_OPERATORS.get(op) : undefined;
        if (spec === undefined) return;
        const param = node.param;
        const name = isShellNode(param) && typeof param.value === 'string' ? param.value : 'v';
        if (isShellNode(exp) && exp.word !== null && exp.word !== undefined) {
          context.report({
            node,
            messageId: 'caseModificationPattern',
            data: { ...gate, operator: spec.operator },
          });
          return;
        }
        context.report({
          node,
          messageId: 'caseModification',
          data: { ...gate, operator: spec.operator, example: trExample(name, spec) },
        });
      },
    };
  },
});
