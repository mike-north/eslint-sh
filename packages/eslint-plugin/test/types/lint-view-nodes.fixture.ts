/**
 * Compile-time contract of the lint view's node types (issue #203), checked by
 * `../lint-view-node-types.test.ts`, which type-checks this file with the
 * TypeScript compiler and requires zero diagnostics.
 *
 * Every `@ts-expect-error` below marks a line that MUST fail to compile: if a
 * type change lets that line compile, TypeScript reports the directive as
 * unused (TS2578) and the test fails. Every unmarked line MUST compile.
 *
 * Everything is imported from the package entry point, as a rule author's code
 * would be, and no line casts: reading a node's fields needs only narrowing on
 * `type`. This file is never executed.
 */
import { defineShellRule } from '../../src/index.js';
import type {
  ShellRuleVisitor,
  ShellComment,
  ShellFile,
  ShellNode,
  ShellNodeOf,
  ShellNodeType,
} from '../../src/index.js';

/**
 * `true` only when `A` and `B` are the identical type; unlike mutual
 * assignability it tells `any` apart from every other type, so a field that
 * degraded to `any` fails the assertion instead of passing it.
 */
type Equal<A, B> =
  // The check needs generic function types whose parameter appears only in the return type.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- Generic function identity distinguishes any from other types.
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** `true` when `T` is exactly `any`. */
type IsAny<T> = 0 extends 1 & T ? true : false;

// --- Narrowing a ShellNode by `type` gives that node's fields ----------------

/** Reads the fields of a `Stmt` and its `CallExpr` command with no cast. @internal */
export function describeStatement(node: ShellNode): string | undefined {
  if (node.type !== 'Stmt') return undefined;
  const background: boolean = node.background;
  const negated: boolean = node.negated;
  const redirectCount: number = node.redirs.length;
  const { cmd } = node;
  if (cmd?.type !== 'CallExpr') return undefined;
  const first = cmd.args.at(0);
  const firstPart = first?.parts.at(0);
  if (firstPart?.type !== 'Lit') return undefined;
  const name: string = firstPart.value;
  return `${name}${String(background)}${String(negated)}${String(redirectCount)}`;
}

/** A `switch` over `type` narrows the node within each case. @internal */
export function describeKind(node: ShellNode): string {
  switch (node.type) {
    case 'Lit':
      return node.value;
    case 'Comment':
      return node.text;
    case 'File':
      return String(node.stmts.length);
    default:
      return node.type;
  }
}

/** Every node type is a member of the union, and a node's `type` is its literal. */
const _stmtTypeIsLiteral: Equal<ShellNodeOf<'Stmt'>['type'], 'Stmt'> = true;
const _unionCoversEveryType: Equal<ShellNode['type'], ShellNodeType> = true;

// --- Child fields are themselves typed nodes ---------------------------------

/** Child slices are arrays of typed nodes, with no nil elements. */
const _argsAreWords: Equal<ShellNodeOf<'CallExpr'>['args'], readonly ShellNodeOf<'Word'>[]> = true;

/** A child field's value can be passed where its own node type is wanted. @internal */
export function lengthOfFirstWord(call: ShellNodeOf<'CallExpr'>): number {
  const word: ShellNodeOf<'Word'> | undefined = call.args.at(0);
  return word === undefined ? 0 : word.range[1] - word.range[0];
}

/** A file's statements are statement nodes; a comment's text is a string. */
const _fileStmts: Equal<ShellFile['stmts'], readonly ShellNodeOf<'Stmt'>[]> = true;
const _commentText: Equal<ShellComment['text'], string> = true;

/** Go strings are decoded, and booleans and children are exactly typed (none is `any`). */
const _litValue: Equal<ShellNodeOf<'Lit'>['value'], string> = true;
const _litValueNotAny: IsAny<ShellNodeOf<'Lit'>['value']> = false;
const _stmtCmdNotAny: IsAny<ShellNodeOf<'Stmt'>['cmd']> = false;
const _argsNotAny: IsAny<ShellNodeOf<'CallExpr'>['args']> = false;
const _nodeNotAny: IsAny<ShellNode> = false;

// --- Wrong field access is a compile error -----------------------------------

/** Fields that belong to another node type, or to no node, do not compile. @internal */
export function wrongAccess(node: ShellNode, stmt: ShellNodeOf<'Stmt'>): unknown[] {
  return [
    // @ts-expect-error -- `args` belongs to CallExpr; an un-narrowed ShellNode has no such field.
    node.args,
    // @ts-expect-error -- a field that exists in no node.
    stmt.nonexistent,
    // @ts-expect-error -- fields use the lowercase spelling; the upstream `Cmd` is not on the view.
    stmt.Cmd,
    // @ts-expect-error -- upstream position fields have no counterpart; `range` and `loc` replace them.
    stmt.position,
  ];
}

/** An unknown node type name is not a node type. */
// @ts-expect-error -- 'NotANode' is not a ShellNodeType.
type _NotANode = ShellNodeOf<'NotANode'>;

/** An arbitrary value is not a node until it is checked. @internal */
export function unknownIsNotANode(value: unknown): ShellNode {
  // @ts-expect-error -- `unknown` is not assignable to ShellNode.
  return value;
}

// --- Optional fields ----------------------------------------------------------

/** A single child that may be absent is optional: its type admits `undefined`. */
const _cmdMayBeAbsent: undefined extends ShellNodeOf<'Stmt'>['cmd'] ? true : false = true;

/** An optional child must be checked before use. @internal */
export function optionalChild(stmt: ShellNodeOf<'Stmt'>): number {
  // @ts-expect-error -- `cmd` is optional (a statement may have no command), so it may be undefined.
  const type: string = stmt.cmd.type;
  return type.length;
}

/** Always-present collections are not optional: no check before `.length`. @internal */
export function presentCollections(call: ShellNodeOf<'CallExpr'>, file: ShellFile): number {
  return call.args.length + call.assigns.length + file.stmts.length;
}

// --- Position fields -----------------------------------------------------------

/** Every node carries `range` and `loc`. @internal */
export function positions(node: ShellNode): number {
  const [start, end]: [number, number] = node.range;
  const line: number = node.loc.start.line;
  const column: number = node.loc.end.column;
  return start + end + line + column;
}

/** `range` is the exact tuple type ESLint's fixer methods take. */
const _rangeIsTuple: Equal<ShellNode['range'], [number, number]> = true;

// --- `node.range` is accepted by every fixer method that takes a range ---------

/** Passing `node.range` to each range-taking fixer method needs no cast. @internal */
export const fixesWithNodeRange = defineShellRule({
  meta: { type: 'suggestion', fixable: 'code', schema: [], messages: { found: 'found' } },
  create(context) {
    return {
      CallExpr(node) {
        context.report({
          node,
          messageId: 'found',
          fix: (fixer) => [
            fixer.insertTextBeforeRange(node.range, '('),
            fixer.insertTextAfterRange(node.range, ')'),
            fixer.removeRange(node.range),
            fixer.replaceTextRange(node.range, 'x'),
          ],
        });
      },
    };
  },
});

// --- Any-safe: a value typed `any` flows through without widening the types -----

/** An `any` argument is accepted, and what is read after narrowing is still exactly typed. @internal */
export function fromAny(
  anything: any, // eslint-disable-line @typescript-eslint/no-explicit-any -- any is the required adversarial input for this type-preservation contract.
): string | undefined {
  // The point of this case is that `any` is accepted where a ShellNode is wanted.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- same: assigning `any` to a ShellNode
  const node: ShellNode = anything;
  if (node.type !== 'Lit') return undefined;
  return node.value;
}

/** Narrowing a node that came from `any` does not make the result `any`. */
const _fromAnyIsNotAny: IsAny<ReturnType<typeof fromAny>> = false;
const _fromAnyIsExact: Equal<ReturnType<typeof fromAny>, string | undefined> = true;

// --- A listener keyed by a node type receives that node type --------------------

/** Marks values as used; the fixture is never executed. */
declare function use(...values: unknown[]): void;

/** Keys that are exactly a node type, or that type with `:exit`, type the listener's node. @internal */
const keyedListeners = defineShellRule({
  meta: { type: 'problem', schema: [], messages: { found: 'found' } },
  create() {
    return {
      CallExpr(node) {
        const args: readonly ShellNodeOf<'Word'>[] = node.args;
        const same: Equal<typeof node, ShellNodeOf<'CallExpr'>> = true;
        use(args, same);
      },
      'CallExpr:exit'(node) {
        const same: Equal<typeof node, ShellNodeOf<'CallExpr'>> = true;
        use(node.assigns, same);
      },
      Word(node, parent) {
        const parts: number = node.parts.length;
        const parentIsOptional: Equal<typeof parent, ShellNode | undefined> = true;
        use(parts, parent, parentIsOptional);
      },
      'Stmt:exit'(node) {
        use(node.redirs);
      },
      File(node) {
        use(node.stmts);
      },
      // @ts-expect-error -- the CallExpr key types its node as a CallExpr; a Stmt parameter does not fit.
      CallExpr(node: ShellNodeOf<'Stmt'>) {
        use(node);
      },
    };
  },
});

/** An arbitrary selector string still receives the whole union, to be narrowed on `type`. @internal */
const selectorListeners = defineShellRule({
  meta: { type: 'problem', schema: [], messages: { found: 'found' } },
  create() {
    return {
      '*'(node) {
        const isUnion: Equal<typeof node, ShellNode> = true;
        // @ts-expect-error -- a wildcard listener sees every node type, so `args` needs a `type` check first.
        use(node.args, isUnion);
      },
      '*:exit'(node) {
        if (node.type === 'Lit') use(node.value);
      },
      'CallExpr[args.0.parts.0.value="jq"]'(node) {
        // The attribute selector states more than a type, so the node is the union.
        const isUnion: Equal<typeof node, ShellNode> = true;
        if (node.type === 'CallExpr') use(node.args);
        use(isUnion);
      },
      ':command'(node) {
        const isUnion: Equal<typeof node, ShellNode> = true;
        use(node, isUnion);
      },
      'Stmt > CallExpr'(node) {
        const isUnion: Equal<typeof node, ShellNode> = true;
        use(node, isUnion);
      },
    };
  },
});

/** The visitor type itself: typed keys carry their node type, the index signature the union. */
const _callExprKey: Equal<
  Parameters<NonNullable<ShellRuleVisitor['CallExpr']>>,
  [node: ShellNodeOf<'CallExpr'>, parent: ShellNode | undefined]
> = true;
const _exitKey: Equal<
  Parameters<NonNullable<ShellRuleVisitor['Word:exit']>>,
  [node: ShellNodeOf<'Word'>, parent: ShellNode | undefined]
> = true;
const _otherKey: Equal<
  Parameters<NonNullable<ShellRuleVisitor['Stmt > Word']>>,
  [node: ShellNode, parent: ShellNode | undefined]
> = true;

// --- Source-code helpers accept only the node type they resolve ----------------

/**
 * `getCommandName` and `resolveInvokedCommand` take a `CallExpr`; `resolveWordText`
 * and `resolveWord` take a `Word`. Passing the other node type, the natural slip
 * of handing a `CallExpr` where its first `Word` was meant, is a compile error.
 * @internal
 */
export const helperArgumentTypes = defineShellRule({
  meta: { schema: [], messages: { m: 'm' } },
  create(context) {
    const { sourceCode } = context;
    return {
      CallExpr(call) {
        sourceCode.getCommandName(call);
        sourceCode.resolveInvokedCommand(call);
        for (const arg of call.args) {
          sourceCode.resolveWordText(arg);
          sourceCode.resolveWord(arg);
        }
        // @ts-expect-error a CallExpr is not a Word
        sourceCode.resolveWordText(call);
        // @ts-expect-error a CallExpr is not a Word
        sourceCode.resolveWord(call);
      },
      Word(word) {
        sourceCode.resolveWordText(word);
        sourceCode.resolveWord(word);
        // @ts-expect-error a Word is not a CallExpr
        sourceCode.getCommandName(word);
        // @ts-expect-error a Word is not a CallExpr
        sourceCode.resolveInvokedCommand(word);
      },
      '*'(node) {
        // @ts-expect-error an unnarrowed ShellNode may be any node type
        sourceCode.getCommandName(node);
        // @ts-expect-error an unnarrowed ShellNode may be any node type
        sourceCode.resolveWordText(node);
        if (node.type === 'CallExpr') sourceCode.getCommandName(node);
        if (node.type === 'Word') sourceCode.resolveWordText(node);
      },
    };
  },
});

export { keyedListeners };

export { selectorListeners };
