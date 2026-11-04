/**
 * `sh/no-masked-exit-status`: a declaration builtin whose value is a command
 * substitution reports the builtin's exit status, not the command's.
 *
 * `local x=$(cmd)`, `export X=$(cmd)`, `readonly X=$(cmd)`, `declare x=$(cmd)`
 * and `typeset x=$(cmd)` all succeed whatever `cmd` did, so `set -e` does not
 * stop the script and `… && next` runs `next` anyway. A script that turns
 * strict mode on still swallows the failure there (shellcheck SC2155).
 *
 * **What is reported.** A `local`, `declare`, `typeset`, `export` or
 * `readonly` operand of the form `name=value` whose value contains a command
 * substitution (`$(…)` or backticks) at any depth of the word: inside double
 * quotes, next to other text, or inside a parameter expansion's operand. Two
 * places are not looked into, because nothing there supplies a status: an
 * arithmetic expansion (`$(( … ))`) and a process substitution (`<(…)`, which
 * expands to a path). The builtin is also read behind the transparent
 * wrappers `builtin` and `command`. One report is made per operand, on the
 * operand. An array value (`local -a a=($(cmd))`) is not reported: shellcheck
 * 0.11.0 does not report it either, and a status-bearing scalar is the
 * construct the rule exists for.
 *
 * Not reported: a value with no substitution, a declaration with no value,
 * a plain assignment (`x=$(cmd)` keeps the command's status), and the split
 * form `local x; x=$(cmd)`.
 *
 * **Options.** `builtins` limits which of the five builtins are checked.
 * `onlyWithErrexit` reports only in files whose prologue enables `errexit`
 * (read through `prologueEnabledOptions`, as `require-strict-mode` reads
 * it), except where the script reads the status explicitly: the left side of
 * `&&` / `||` and the last command of an `if`/`elif`/`while`/`until`
 * condition. There the status is the builtin's whatever the file's options.
 *
 * **No autofix, only a suggestion.** Splitting the declaration changes
 * behavior on purpose: under `set -e` a failure now stops the script. The
 * suggestion declares the names first and assigns each substituted one on its
 * own statement, keeping the builtin's flags. It is withheld where splitting
 * would not be equivalent or would change the surrounding list:
 *
 * - the value reads a name the split moves before it. For `local`, `declare`
 *   and `typeset` inside a function that includes the variable itself (the
 *   declaration creates an empty local, so the old value the substitution
 *   read is gone); for every builtin it includes the other operands of the
 *   same declaration, which the split assigns earlier or later than before;
 * - the declaration is not a standalone statement: an operand of `&&` / `||`
 *   or a pipeline, a condition, negated, backgrounded, redirected, or the
 *   body of a function written without braces;
 * - the declaration is reached through `builtin` or `command`;
 * - an operand is an append (`+=`) or has a subscript (`a[1]=…`), or a flag
 *   is not static.
 *
 * `-r` (and `readonly` itself) forbids a later assignment, so those forms are
 * split into the declaration, the assignment, then `readonly <names>`.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';
import { childNodes } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { lineBreakOf } from '../language/line-breaks.js';
import { createRule } from './create-rule.js';
import { prologueEnabledOptions } from './require-strict-mode.js';
import { BUILTIN_WRAPPER } from './transparent-wrappers.js';

/**
 * The rule's single options object.
 *
 * @internal
 */
export interface NoMaskedExitStatusOptions {
  /** Report only in files whose prologue enables `errexit`. Defaults to `false`. */
  readonly onlyWithErrexit?: boolean;
  /** The declaration builtins to check. Defaults to all five. */
  readonly builtins?: readonly string[];
}

/** Message ids this rule reports with. @internal */
export type NoMaskedExitStatusMessageId =
  'maskedExitStatus' | 'declareThenAssign' | 'assignThenReadonly';

/** Every declaration builtin the rule can check; the default for `builtins`. */
const ALL_BUILTINS: readonly string[] = ['local', 'declare', 'typeset', 'export', 'readonly'];

/** The builtins that create a variable in the enclosing function's scope. */
const SCOPED_BUILTINS: ReadonlySet<string> = new Set(['local', 'declare', 'typeset']);

/** `BinaryCmd.op` values for `&&` and `||`, the list operators that test a status. */
const AND_OP = 11;
const OR_OP = 12;

/** A valid shell variable name. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/**
 * Wrappers followed to find the declaration builtin: `command` (with its
 * `-p`) and `builtin`. Other wrappers (`sudo`, `env`) run external programs,
 * which cannot be declaration builtins.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS.filter((spec) => spec.names.includes('command')),
  BUILTIN_WRAPPER,
];

/**
 * One `name=value` operand of a declaration, as the rule reads it.
 */
interface Operand {
  /** The node a report points at: the `Assign` or, behind a wrapper, the `Word`. */
  readonly node: ShellNode;
  readonly name: string;
  /** Whether the value contains a command substitution that supplies a status. */
  readonly substituted: boolean;
  /** The nodes that make up the value, for reads-a-name checks; empty for a bare name. */
  readonly values: readonly ShellNode[];
  /** The operand's source text (`name=value`, or the bare name). */
  readonly text: string;
  /** Whether `+=` or a subscript makes the split inequivalent. */
  readonly unsplittable: boolean;
}

/**
 * Whether `node` contains a command substitution whose status the declaration
 * would replace. Arithmetic expansions and process substitutions are not
 * entered: a process substitution is a path, and the arithmetic rule is
 * outside this rule's scope.
 */
function containsCommandSubstitution(node: ShellNode): boolean {
  if (node.type === 'CmdSubst') return true;
  if (node.type === 'ArithmExp' || node.type === 'ProcSubst') return false;
  return childNodes(node).some(containsCommandSubstitution);
}

/** Whether `text` mentions `name` as a whole identifier. */
function mentionsIdentifier(text: string, name: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, 'u').test(text);
}

/**
 * Whether evaluating `node` reads any of `names`: a parameter expansion of
 * the name (`$x`, `${x:-…}`, `${a[x]}`), or an arithmetic expansion that
 * mentions it as a bare name (`$((x + 1))`). Command substitutions are
 * entered, so `$(echo "$x")` counts. Reads the function bodies a substituted
 * command might call are out of scope.
 */
function readsAnyName(
  node: ShellNode,
  names: readonly string[],
  sourceCode: ShellSourceCode,
): boolean {
  if (names.length === 0) return false;
  if (node.type === 'ParamExp') {
    const param = node.param?.value;
    if (param !== undefined && names.includes(param)) return true;
    if (node.index !== undefined) {
      const indexText = sourceCode.text.slice(node.index.range[0], node.index.range[1]);
      if (names.some((name) => mentionsIdentifier(indexText, name))) return true;
    }
  }
  if (node.type === 'ArithmExp' || node.type === 'ArithmCmd') {
    const arithmetic = sourceCode.text.slice(node.range[0], node.range[1]);
    if (names.some((name) => mentionsIdentifier(arithmetic, name))) return true;
  }
  return childNodes(node).some((child) => readsAnyName(child, names, sourceCode));
}

/** Whether `node` sits inside a function definition. */
function insideFunction(node: ShellNode, sourceCode: ShellSourceCode): boolean {
  for (let up = sourceCode.getParent(node); up !== undefined; up = sourceCode.getParent(up)) {
    if (up.type === 'FuncDecl') return true;
  }
  return false;
}

/**
 * Whether the script reads the status of `stmt` itself: it is the left side of
 * `&&` / `||`, or the last command of an `if`, `elif`, `while` or `until`
 * condition. Such a position is checked whatever the file's options.
 */
function statusIsRead(stmt: ShellNodeOf<'Stmt'>, sourceCode: ShellSourceCode): boolean {
  const parent = sourceCode.getParent(stmt);
  if (parent?.type === 'BinaryCmd') {
    return parent.x === stmt && (parent.op === AND_OP || parent.op === OR_OP);
  }
  if (parent?.type === 'IfClause' || parent?.type === 'WhileClause') {
    return parent.cond.at(-1) === stmt;
  }
  return false;
}

/**
 * Whether `stmt` is a whole statement of a statement list, so replacing its
 * command with several statements changes nothing about the list around it.
 */
function isStandalone(stmt: ShellNodeOf<'Stmt'>, sourceCode: ShellSourceCode): boolean {
  if (stmt.background || stmt.negated || stmt.redirs.length > 0) return false;
  const parent = sourceCode.getParent(stmt);
  switch (parent?.type) {
    case 'File':
    case 'Block':
    case 'Subshell':
    case 'CaseItem':
      return true;
    case 'IfClause':
    case 'WhileClause':
      return !parent.cond.includes(stmt);
    case 'ForClause':
      return parent.do.includes(stmt);
    default:
      return false;
  }
}

/** The operand text a declaration keeps for `operand`: its bare name when substituted. */
function keptText(operand: Operand): string {
  return operand.substituted ? operand.name : operand.text;
}

/** A declaration read into the pieces the suggestion rebuilds it from. */
interface Declaration {
  readonly variant: string;
  /** Static flag words (`-i`, `-r`), in order. */
  readonly flags: readonly string[];
  readonly operands: readonly Operand[];
  /** False when a flag word is not static, so the flags cannot be reasoned about. */
  readonly flagsKnown: boolean;
}

/** Reads `name=value` operands of an `Assign` list (a parsed `DeclClause`). */
function operandsOfDeclClause(
  node: ShellNodeOf<'DeclClause'>,
  sourceCode: ShellSourceCode,
): Declaration {
  const flags: string[] = [];
  const operands: Operand[] = [];
  let flagsKnown = true;
  for (const arg of node.args) {
    if (arg.name === undefined) {
      const flag = arg.value === undefined ? null : sourceCode.resolveWordText(arg.value);
      if (flag === null) flagsKnown = false;
      else flags.push(flag);
      continue;
    }
    const substituted =
      !arg.naked &&
      arg.array === undefined &&
      arg.value !== undefined &&
      containsCommandSubstitution(arg.value);
    operands.push({
      node: arg,
      name: arg.name.value,
      substituted,
      values: arg.value === undefined ? [] : [arg.value],
      text: sourceCode.text.slice(arg.range[0], arg.range[1]),
      unsplittable: arg.append || arg.index !== undefined,
    });
  }
  return { variant: node.variant?.value ?? '', flags, operands, flagsKnown };
}

/**
 * Reads a declaration builtin whose operands the parser left as ordinary
 * words: under the `posix` dialect (which has no declaration clause) and
 * behind `builtin` / `command`. A word whose first part is a literal `name=`
 * (or `name+=`) is an assignment operand; a static word starting with `-` is
 * a flag; a static bare name is a valueless operand. Any other word (a
 * dynamic one, say) makes the flags unknown, which only withholds the
 * suggestion.
 */
function declarationOfWords(
  variant: string,
  words: readonly ShellNodeOf<'Word'>[],
  sourceCode: ShellSourceCode,
): Declaration {
  const flags: string[] = [];
  const operands: Operand[] = [];
  let flagsKnown = true;
  for (const word of words) {
    const text = sourceCode.text.slice(word.range[0], word.range[1]);
    const first = word.parts.at(0);
    const assignment =
      first?.type === 'Lit' ? /^([A-Za-z_][A-Za-z0-9_]*)(\+?)=/u.exec(first.value) : null;
    const name = assignment?.[1];
    if (name !== undefined) {
      const values = word.parts.slice(1);
      operands.push({
        node: word,
        name,
        substituted: values.some(containsCommandSubstitution),
        values,
        text,
        unsplittable: assignment?.[2] === '+',
      });
      continue;
    }
    const resolved = sourceCode.resolveWordText(word);
    if (resolved !== null && VARIABLE_NAME.test(resolved)) {
      operands.push({
        node: word,
        name: resolved,
        substituted: false,
        values: [],
        text,
        unsplittable: false,
      });
    } else if (resolved?.startsWith('-') === true) {
      flags.push(resolved);
    } else {
      flagsKnown = false;
    }
  }
  return { variant, flags, operands, flagsKnown };
}

/** Whether a flag word is a short-option cluster that includes `-r`. */
function isReadonlyFlag(flag: string): boolean {
  return /^-[A-Za-z]*r[A-Za-z]*$/u.test(flag);
}

/** `flag` without its `r` letter, or `null` when only the dash would be left. */
function withoutReadonly(flag: string): string | null {
  const remaining = flag.replace('r', '');
  return remaining === '-' ? null : remaining;
}

/**
 * The replacement text for a standalone declaration, or `null` where no
 * equivalent split exists. `separator` joins the statements.
 */
function splitText(
  declaration: Declaration,
  scoped: boolean,
  separator: string,
  sourceCode: ShellSourceCode,
): {
  readonly text: string;
  readonly messageId: 'declareThenAssign' | 'assignThenReadonly';
} | null {
  const { variant, flags, operands, flagsKnown } = declaration;
  if (!flagsKnown || operands.some((operand) => operand.unsplittable)) return null;
  const isReadonlyBuiltin = variant === 'readonly';
  if (isReadonlyBuiltin && flags.length > 0) return null;

  const names = operands.map((operand) => operand.name);
  for (const operand of operands) {
    if (!operand.substituted) continue;
    const others = scoped ? names : names.filter((name) => name !== operand.name);
    if (operand.values.some((value) => readsAnyName(value, others, sourceCode))) return null;
  }

  const makesReadonly = isReadonlyBuiltin || flags.some(isReadonlyFlag);
  const keptFlags = flags.flatMap((flag) => {
    if (!isReadonlyFlag(flag)) return [flag];
    const stripped = withoutReadonly(flag);
    return stripped === null ? [] : [stripped];
  });

  const statements: string[] = [];
  const declared = isReadonlyBuiltin
    ? operands.filter((operand) => !operand.substituted)
    : operands;
  if (declared.length > 0) {
    statements.push([variant, ...keptFlags, ...declared.map(keptText)].join(' '));
  }
  const substituted = operands.filter((operand) => operand.substituted);
  for (const operand of substituted) statements.push(operand.text);
  if (makesReadonly) {
    const readonlyNames = isReadonlyBuiltin ? substituted : operands;
    statements.push(`readonly ${readonlyNames.map((operand) => operand.name).join(' ')}`);
  }
  return {
    text: statements.join(separator),
    messageId: makesReadonly ? 'assignThenReadonly' : 'declareThenAssign',
  };
}

/** Built-in rule `sh/no-masked-exit-status`. @internal */
export const noMaskedExitStatus = createRule<
  [NoMaskedExitStatusOptions],
  NoMaskedExitStatusMessageId
>({
  name: 'no-masked-exit-status',
  meta: {
    type: 'problem',
    docs: {
      description:
        'disallow a declaration builtin (`local`, `export`, …) assigned from a command substitution, which hides the command’s exit status',
    },
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          onlyWithErrexit: { type: 'boolean' },
          builtins: {
            type: 'array',
            items: { enum: [...ALL_BUILTINS] },
            minItems: 1,
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ onlyWithErrexit: false, builtins: [...ALL_BUILTINS] }],
    messages: {
      maskedExitStatus:
        '`{{builtin}}` returns its own exit status instead of the command substitution’s in the value of `{{name}}`, so neither `set -e` nor `&&` sees the command fail. Declare `{{name}}` first, then assign it in a separate statement.',
      declareThenAssign: 'Declare `{{names}}` first and assign it in a separate statement.',
      assignThenReadonly:
        'Declare and assign `{{names}}` in separate statements, then make it read-only.',
    },
  },
  create(context) {
    const [options] = context.options;
    const { sourceCode } = context;
    const checked = new Set(options.builtins ?? ALL_BUILTINS);
    let errexit = false;

    /** Reports each substituted operand of `declaration`, with a suggestion where one is safe. */
    const check = (
      node: ShellNode,
      builtin: string,
      declaration: Declaration,
      offerSuggestion: boolean,
    ): void => {
      if (!checked.has(builtin)) return;
      const substituted = declaration.operands.filter((operand) => operand.substituted);
      if (substituted.length === 0) return;
      const stmt = sourceCode.getParent(node);
      if (stmt?.type !== 'Stmt') return;
      if (options.onlyWithErrexit === true && !errexit && !statusIsRead(stmt, sourceCode)) {
        return;
      }

      let suggestion: ReturnType<typeof splitText> = null;
      if (offerSuggestion && isStandalone(stmt, sourceCode)) {
        const text = sourceCode.text;
        const start = node.range[0];
        const lineStart = Math.max(
          text.lastIndexOf('\n', start - 1),
          text.lastIndexOf('\r', start - 1),
        );
        const indent = text.slice(lineStart + 1, start);
        const separator = /^[ \t]*$/u.test(indent) ? lineBreakOf(text) + indent : '; ';
        const scoped = SCOPED_BUILTINS.has(builtin) && insideFunction(node, sourceCode);
        suggestion = splitText(declaration, scoped, separator, sourceCode);
      }

      for (const operand of substituted) {
        context.report({
          node: operand.node,
          messageId: 'maskedExitStatus',
          data: { builtin, name: operand.name },
          suggest:
            suggestion === null
              ? []
              : [
                  {
                    messageId: suggestion.messageId,
                    data: { names: substituted.map((s) => s.name).join(' ') },
                    fix: (fixer) => fixer.replaceTextRange(node.range, suggestion.text),
                  },
                ],
        });
      }
    };

    return {
      File(node) {
        errexit =
          options.onlyWithErrexit === true &&
          prologueEnabledOptions(node, sourceCode).has('errexit');
      },
      DeclClause(node) {
        const declaration = operandsOfDeclClause(node, sourceCode);
        check(node, declaration.variant, declaration, true);
      },
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers: TRANSPARENT_WRAPPERS,
        });
        if (invoked?.effective.static !== true) return;
        const builtin = invoked.effective.text;
        if (!ALL_BUILTINS.includes(builtin)) return;
        const effectiveIndex = invoked.chainIndices.at(-1);
        if (effectiveIndex === undefined) return;
        const declaration = declarationOfWords(
          builtin,
          node.args.slice(effectiveIndex + 1),
          sourceCode,
        );
        // A suggestion rewrites the whole command, which is only safe to
        // rebuild when no wrapper precedes the builtin.
        check(node, builtin, declaration, invoked.chain.length === 1);
      },
    };
  },
});
