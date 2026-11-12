/**
 * Projects faithful upstream syntax into the source view ESLint's selectors and
 * fixers consume. Lowercase fields, UTF-16 spans, and synthetic auxiliary views
 * are consumer conventions; the original syntax remains untouched and associated
 * by identity. Bounds are observations of the original parse, tied to this exact
 * source. This is neither upstream Walk nor a replacement syntax model.
 *
 * ESLINT_SH_SYNTAX_VIEW identifies a record/snapshot invariant that prevents a faithful lint view; it never denotes invalid shell grammar.
 */
import { SYNTAX_INTERFACES, SYNTAX_SCHEMA } from 'sh-ast';
import type { File, Node as SyntaxNode, PositionSnapshot, SyntaxPos } from 'sh-ast';
import type { WordResolution } from 'sh-analysis';
import type { ShellNodeMap, ShellNodeOf, ShellNodeType } from './lint-view-types.js';
import { SourceCoordinates } from './source-coordinates.js';
import type { ISourceCoordinate } from './source-coordinates.js';

/**
 * The lint view's node types are computed from `sh-ast`'s generated interfaces
 * (see `lint-view-types.ts`); this module builds the values and owns the
 * runtime projection those types describe.
 */
export type {
  ShellNodeField,
  ShellNodeMap,
  ShellNodeOf,
  ShellNodeType,
  ShellPosition,
} from './lint-view-types.js';

/**
 * A node in the consumer's lint view: the union of every node type, so
 * narrowing on `type` gives that node's fields with no cast. Scalar/child fields
 * use lowercase upstream spellings; syntax fidelity belongs to the associated
 * upstream tree. Auxiliary view nodes may have spans derived from children and
 * are not upstream Nodes.
 * @public
 */
export type ShellNode = ShellNodeMap[ShellNodeType];

/** The lint root has a statement collection even when upstream represents it as nil. @public */
export type ShellFile = ShellNodeOf<'File'>;

/** Directive processing uses the comment text without its leading shell hash. @public */
export type ShellComment = ShellNodeOf<'Comment'>;

/** Raw syntax is associated without adding parent cycles or consumer fields to its records. */
const originalSyntax = new WeakMap<ShellNode, SyntaxNode>();
/**
 * The inverse association, recorded per projected root: within one lint view,
 * each real parser node maps to the one view node projected from it. Keyed by
 * root so two views projected from the same syntax never answer for each other.
 */
const projectedViews = new WeakMap<ShellFile, WeakMap<SyntaxNode, ShellNode>>();
/** The upstream Node union distinguishes real nodes from auxiliary syntax records. */
const nodeTypes = new Set(SYNTAX_INTERFACES.Node);
/** Parser input is a JavaScript string; unexpected invalid-byte fields must never be silently replaced. */
const textDecoder = new TextDecoder('utf-8', { fatal: true });

/**
 * How one upstream schema field becomes one view field. `child` fields hold
 * syntax records projected into view nodes (a slice becomes an array), `text`
 * fields hold Go strings decoded to JavaScript strings, and `value` fields are
 * copied unchanged. Position fields have no view counterpart and get no plan entry.
 */
interface IFieldProjection {
  /** Upstream field name, used to read the raw record and in diagnostics. */
  readonly name: string;
  /** Lowercase view key; view nodes list these in schema field order. */
  readonly key: string;
  readonly kind: 'child' | 'text' | 'value';
  /** Whether a `child` field is a slice (nil projects to an empty array). */
  readonly slice: boolean;
}

/**
 * Projection plan per upstream syntax type, derived once from the schema so
 * projecting a record never re-enumerates or re-lowercases schema fields. Only
 * types present here are projectable; anything else is an unknown record.
 */
const projectionPlans: ReadonlyMap<string, readonly IFieldProjection[]> = new Map(
  Object.entries(SYNTAX_SCHEMA).map(([type, schema]) => [
    type,
    Object.entries(schema.fields)
      .filter(([, field]) => field.kind !== 'position')
      .map(([name, field]): IFieldProjection => ({
        name,
        key: name.toLowerCase(),
        kind:
          field.kind === 'struct' || field.kind === 'interface'
            ? 'child'
            : field.kind === 'string'
              ? 'text'
              : 'value',
        slice: field.slice,
      })),
  ]),
);

/**
 * Comment views observed while projecting each root, in projection order (not
 * source order). Keyed by root identity so a view carries no extra fields;
 * roots this module did not build have no entry.
 */
const projectedCommentsByRoot = new WeakMap<ShellNode, readonly ShellComment[]>();

/**
 * The coordinate index each root was projected with, keyed by root identity.
 * Upstream byte positions are only meaningful against the exact source they
 * were parsed from, so the one index projection built for that source is the
 * one every later byte → UTF-16 conversion for the file reuses. Roots this
 * module did not build have no entry.
 */
const projectedCoordinatesByRoot = new WeakMap<ShellNode, SourceCoordinates>();

/** ESLint child relationships follow the consumer projection, including auxiliary views; not upstream Walk ordering. @internal */
export const shellVisitorKeys: Readonly<Record<string, readonly string[]>> = Object.freeze(
  Object.fromEntries(
    Object.entries(SYNTAX_SCHEMA).map(([name, schema]) => [
      name,
      Object.freeze(
        Object.entries(schema.fields)
          .filter(([, field]) => field.kind === 'struct' || field.kind === 'interface')
          .map(([fieldName]) => fieldName.toLowerCase()),
      ),
    ]),
  ),
);

/** Marks that a projection frame has no further child records to project. */
const FIELDS_DONE: unique symbol = Symbol('fieldsDone');

/** Checks record identity without pretending unknown transport values already have syntax types. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parser-produced records with an upstream Node discriminator may use the faithful bounds operations. */
function isSyntaxNode(value: unknown): value is SyntaxNode {
  return isRecord(value) && typeof value.Type === 'string' && nodeTypes.has(value.Type);
}

/** Identifies projected children without confusing raw position records or byte strings with nodes. */
function isShellNode(value: unknown): value is ShellNode {
  return isRecord(value) && typeof value.type === 'string' && Array.isArray(value.range);
}

/** Directive processing requires both the comment kind and its decoded text. @internal */
export function isShellComment(node: ShellNode): node is ShellComment {
  return node.type === 'Comment' && typeof node.text === 'string';
}

/** Recognizes the guaranteed root shape after projection without changing its associated identity. */
function isShellFile(node: ShellNode): node is ShellFile {
  return node.type === 'File' && Array.isArray(node.stmts) && node.stmts.every(isShellNode);
}

/**
 * Returns every comment view projected under `root`, in projection order, or
 * undefined when `root` was not built by {@link adaptSyntaxFile}. Callers that
 * need source order sort the result themselves. Saves a full-tree walk whose
 * only purpose would be to rediscover comments the projection already visited.
 * @internal
 */
export function projectedComments(root: ShellNode): readonly ShellComment[] | undefined {
  return projectedCommentsByRoot.get(root);
}

/**
 * Returns the coordinate index `root` was projected with: the conversion for
 * the exact source `root`'s original parse came from. Undefined when `root`
 * was not built by {@link adaptSyntaxFile}, which means there is no original
 * parse whose positions could be converted.
 * @internal
 */
export function projectedCoordinates(root: ShellNode): SourceCoordinates | undefined {
  return projectedCoordinatesByRoot.get(root);
}

/** Returns the actual parser node, or undefined for consumer-created/synthetic views. @internal */
export function syntaxForNode(node: ShellNode): SyntaxNode | undefined {
  return originalSyntax.get(node);
}

/**
 * Returns the view node projected from `syntax` within the lint view rooted at
 * `root`, or undefined when `syntax` is not a real parser node of that view.
 * This is the syntax → view direction of {@link syntaxForNode}'s association,
 * recorded during projection rather than recovered by walking the view.
 * @internal
 */
export function viewForSyntax(root: ShellFile, syntax: SyntaxNode): ShellNode | undefined {
  return projectedViews.get(root)?.get(syntax);
}

/** Converts valid source-associated Go strings; invalid byte sequences have no faithful text view here. */
function sourceText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value instanceof Uint8Array) {
    return textDecoder.decode(value);
  }
  throw Object.assign(new TypeError('shell text view expected a Go string'), {
    code: 'ESLINT_SH_SYNTAX_VIEW',
  });
}

/**
 * Parser nodes whose view span was shortened by {@link endsBeforeCrlfNewline}.
 * Keyed by the raw syntax record, which is what word-resolution results are
 * computed from, so a resolver can tell that a trailing `\r` in its text is
 * the line terminator's and not the word's (see {@link withoutCrlfCarriageReturn}).
 */
const crlfTrimmedViews = new WeakSet<SyntaxNode>();

/**
 * Whether `span` ends just after the `\r` of a `\r\n` line terminator.
 *
 * The parser treats only `\n` as a line break, so on CRLF input it keeps the
 * `\r` before it as an ordinary character of whatever is last on the line: an
 * unbraced parameter expansion or a word-final literal includes it in both its
 * bounds and its value (`ls $z\r\n` puts `$z` at `[3,6]`). sh-ast reports that
 * faithfully and leaves adaptation to the consumer. The lint view is that
 * consumer's surface, and a CRLF file must lint like its LF equivalent, so the
 * view ends such a node before the `\r`: messages never print it, and a fix or
 * suggestion that rewrites the node's range never moves it (`ls "$z"\r\n`,
 * not `ls "$z\r"\n`). A node whose text continues past the line break (a
 * quoted string or here-doc body spanning lines) never ends there, so this
 * touches only nodes the line terminator cuts off. A span made only of the
 * `\r` itself is left alone, so no real node becomes empty.
 */
function endsBeforeCrlfNewline(source: string, span: IViewSpan): boolean {
  const end = span.end.index;
  return end - span.start.index > 1 && source[end - 1] === '\r' && source[end] === '\n';
}

/**
 * `resolution` as its LF equivalent: when `word` is a parser `Word` whose view
 * was ended before a CRLF `\r` (see {@link endsBeforeCrlfNewline}), a static
 * text loses that one trailing `\r`, so `ls\r\n` names the command `ls`, the
 * same as on LF input. Any other resolution is returned unchanged; a word
 * whose own text ends in `\r` (`$'\r'`) is not followed directly by a
 * terminator `\r` and keeps it.
 * @internal
 */
export function withoutCrlfCarriageReturn(
  word: SyntaxNode | null,
  resolution: WordResolution,
): WordResolution {
  if (word === null || !crlfTrimmedViews.has(word) || !resolution.static) {
    return resolution;
  }
  return resolution.text.endsWith('\r')
    ? { static: true, text: resolution.text.slice(0, -1) }
    : resolution;
}

/** Source spans are derived observations, kept independent of raw position state. */
interface IViewSpan {
  readonly start: ISourceCoordinate;
  readonly end: ISourceCoordinate;
}

/**
 * Builds a source-bound view immediately from one parse's File and Positions.
 * Snapshot bounds describe that original parse, never subsequent syntax edits.
 * A missing observation indicates a mismatched/incomplete snapshot and cannot be
 * repaired by querying live syntax without reintroducing repeated subtree work.
 * @internal
 */
export function adaptSyntaxFile(
  file: File,
  source: string,
  positions: PositionSnapshot,
): ShellFile {
  if (!isRecord(positions) || typeof positions.get !== 'function') {
    throw Object.assign(new TypeError('shell view requires a source position snapshot'), {
      code: 'ESLINT_SH_SYNTAX_VIEW',
    });
  }
  const coordinates = new SourceCoordinates(source);
  const views = new WeakMap<SyntaxNode, ShellNode>();
  const wholeSource = { start: coordinates.atIndex(0), end: coordinates.atIndex(source.length) };

  /** Invalid/recovered positions have no exact text boundary; the enclosing view supplies an explicit consumer fallback. */
  const position = (raw: Readonly<SyntaxPos>, fallback: ISourceCoordinate): ISourceCoordinate =>
    raw.IsValid && !raw.IsRecovered ? coordinates.fromByteOffset(raw.Offset) : fallback;

  /** Comment views in projection order; registered against the root once projection succeeds. */
  const comments: ShellComment[] = [];

  /**
   * One record being projected: its view under construction and where the
   * field-by-field walk over its plan has reached. Frames live on an explicit
   * stack, so the depth of a left-nested chain costs heap, not call stack.
   */
  interface IProjectionFrame {
    readonly raw: Record<string, unknown>;
    // eslint-disable-next-line @api-extractor-tools/forgotten-export -- Private to the projection closure.
    readonly plan: readonly IFieldProjection[];
    readonly realNode: boolean;
    /** The record's own span, or its fallback until children give an auxiliary record one. */
    // eslint-disable-next-line @api-extractor-tools/forgotten-export -- Private to the projection closure.
    span: IViewSpan;
    readonly trimmedCarriageReturn: boolean;
    readonly view: Record<string, unknown>;
    /** Extent of the projected children, which an auxiliary record's span is derived from. */
    childStart: number;
    childEnd: number;
    /** Index in `plan` of the field being projected. */
    fieldIndex: number;
    /** The slice field in progress: its raw items, next item index and projected output. */
    sliceItems: readonly unknown[] | undefined;
    sliceIndex: number;
    sliceOut: ShellNode[];
    /** View key that receives a single child once it is projected. */
    awaitingKey: string | undefined;
  }

  /** Validates `raw`, observes its span and opens a frame for projecting its fields. */
  // eslint-disable-next-line @api-extractor-tools/forgotten-export -- The frame type belongs only to the private projection closure, not the exported signature.
  const openFrame = (raw: unknown, fallback: IViewSpan): IProjectionFrame => {
    if (!isRecord(raw) || typeof raw.Type !== 'string') {
      throw Object.assign(new TypeError('shell view expected a known upstream syntax record'), {
        code: 'ESLINT_SH_SYNTAX_VIEW',
      });
    }
    const plan = projectionPlans.get(raw.Type);
    if (plan === undefined) {
      throw Object.assign(new TypeError('shell view expected a known upstream syntax record'), {
        code: 'ESLINT_SH_SYNTAX_VIEW',
      });
    }
    const realNode = isSyntaxNode(raw);
    let span: IViewSpan = fallback;
    // Whether this node's span lost a CRLF carriage return (see `endsBeforeCrlfNewline`).
    let trimmedCarriageReturn = false;
    if (realNode) {
      const observed = positions.get(raw);
      if (observed === undefined) {
        throw Object.assign(
          new TypeError(`shell position snapshot has no observation for ${raw.Type}`),
          { code: 'ESLINT_SH_SYNTAX_VIEW' },
        );
      }
      span = {
        start: position(observed.Pos, fallback.start),
        end: position(observed.End, fallback.end),
      };
      if (endsBeforeCrlfNewline(source, span)) {
        span = { start: span.start, end: coordinates.atIndex(span.end.index - 1) };
        trimmedCarriageReturn = true;
        crlfTrimmedViews.add(raw);
      }
    }
    return {
      raw,
      plan,
      realNode,
      span,
      trimmedCarriageReturn,
      // Schema fields first, in schema order, then `type`, `range` and `loc`.
      view: {},
      childStart: Number.POSITIVE_INFINITY,
      childEnd: Number.NEGATIVE_INFINITY,
      fieldIndex: 0,
      sliceItems: undefined,
      sliceIndex: 0,
      sliceOut: [],
      awaitingKey: undefined,
    };
  };

  /** Records a projected child's extent; auxiliary records take their span from it. */
  const include = (frame: IProjectionFrame, child: ShellNode): ShellNode => {
    if (child.range[0] < frame.childStart) {
      frame.childStart = child.range[0];
    }
    if (child.range[1] > frame.childEnd) {
      frame.childEnd = child.range[1];
    }
    return child;
  };

  /**
   * Advances `frame` through its plan until it needs a child record projected,
   * and returns that record; `FIELDS_DONE` means every field is done (a missing
   * child record is `undefined` and must still reach `openFrame` to be refused). Scalar fields
   * are filled in as they are passed.
   */
  const nextChild = (frame: IProjectionFrame): unknown => {
    const { raw, plan, view } = frame;
    while (frame.fieldIndex < plan.length) {
      const field = plan[frame.fieldIndex];
      const value: unknown = raw[field.name];
      if (field.kind === 'child') {
        if (field.slice) {
          if (frame.sliceItems === undefined) {
            const items: unknown = value === null ? [] : value;
            if (!Array.isArray(items)) {
              throw Object.assign(
                new TypeError(
                  `shell view expected ${raw.Type as string}.${field.name} to be a slice`,
                ),
                { code: 'ESLINT_SH_SYNTAX_VIEW' },
              );
            }
            frame.sliceItems = items as readonly unknown[];
            frame.sliceIndex = 0;
            frame.sliceOut = [];
          }
          while (frame.sliceIndex < frame.sliceItems.length) {
            const item = frame.sliceItems[frame.sliceIndex++];
            if (item !== null) {
              return item;
            }
          }
          view[field.key] = frame.sliceOut;
          frame.sliceItems = undefined;
        } else if (value !== null) {
          frame.awaitingKey = field.key;
          frame.fieldIndex++;
          return value;
        }
      } else {
        const text = field.kind === 'text' ? sourceText(value) : value;
        view[field.key] =
          frame.trimmedCarriageReturn && typeof text === 'string' && text.endsWith('\r')
            ? text.slice(0, -1)
            : text;
      }
      frame.fieldIndex++;
    }
    return FIELDS_DONE;
  };

  /** Completes `frame`'s view once every field is projected. */
  const closeFrame = (frame: IProjectionFrame): ShellNode => {
    const { raw, view } = frame;
    let { span } = frame;
    if (!frame.realNode && frame.childStart !== Number.POSITIVE_INFINITY) {
      span = {
        start: coordinates.atIndex(frame.childStart),
        end: coordinates.atIndex(frame.childEnd),
      };
    }
    view.type = raw.Type;
    view.range = [span.start.index, span.end.index];
    view.loc = {
      start: { line: span.start.line, column: span.start.column },
      end: { line: span.end.line, column: span.end.column },
    };
    const node = view as ShellNode;
    if (isShellComment(node)) {
      comments.push(node);
    }
    if (frame.realNode) {
      originalSyntax.set(node, raw as unknown as SyntaxNode);
      views.set(raw as unknown as SyntaxNode, node);
    }
    return node;
  };

  /**
   * Projects `rootRecord` and everything under it with an explicit frame stack,
   * visiting records in the same depth-first, schema-field order a recursive
   * projection would, so errors, comment order and view key order are unchanged.
   * A record that contains itself, directly or through descendants, would never
   * finish projecting, so it is refused; a record reachable twice by different
   * paths is projected once per path, as before.
   */
  const project = (rootRecord: unknown, rootFallback: IViewSpan): ShellNode => {
    const stack: IProjectionFrame[] = [openFrame(rootRecord, rootFallback)];
    // Records on the path from the root to the frame being projected.
    const active = new Set<object>([stack[0].raw]);
    for (;;) {
      const frame = stack[stack.length - 1];
      const child = nextChild(frame);
      if (child !== FIELDS_DONE) {
        if (typeof child === 'object' && child !== null && active.has(child)) {
          throw Object.assign(
            new TypeError(
              `shell view found a ${(child as { Type?: unknown }).Type as string} record that contains itself`,
            ),
            { code: 'ESLINT_SH_SYNTAX_VIEW' },
          );
        }
        const opened = openFrame(child, frame.span);
        active.add(opened.raw);
        stack.push(opened);
        continue;
      }
      const done = closeFrame(frame);
      stack.pop();
      active.delete(frame.raw);
      const parent = stack.length === 0 ? undefined : stack[stack.length - 1];
      if (parent === undefined) {
        return done;
      }
      include(parent, done);
      if (parent.sliceItems !== undefined) {
        parent.sliceOut.push(done);
      } else if (parent.awaitingKey !== undefined) {
        // A single child: the parent is waiting on exactly one record for this key.
        parent.view[parent.awaitingKey] = done;
        parent.awaitingKey = undefined;
      }
    }
  };

  const root = project(file, wholeSource);
  if (!isShellFile(root)) {
    throw Object.assign(new TypeError('shell view expected a File with statements'), {
      code: 'ESLINT_SH_SYNTAX_VIEW',
    });
  }
  projectedViews.set(root, views);
  projectedCommentsByRoot.set(root, comments);
  projectedCoordinatesByRoot.set(root, coordinates);
  return root;
}

/**
 * The projected children of `node` in visitor-key order, whichever of its
 * fields hold them (a single child or a slice). Traversal is keyed by the
 * schema's field names rather than by the typed fields, so this is the one
 * place that reads a view through its dynamic keys; rules read typed fields.
 * @internal
 */
export function childNodes(node: ShellNode): ShellNode[] {
  const fields: Readonly<Record<string, unknown>> = node;
  const children: ShellNode[] = [];
  for (const key of shellVisitorKeys[node.type] ?? []) {
    const value = fields[key];
    if (Array.isArray(value)) {
      for (const child of value as readonly unknown[]) {
        if (isShellNode(child)) {
          children.push(child);
        }
      }
    } else if (isShellNode(value)) {
      children.push(value);
    }
  }
  return children;
}

/**
 * Visits `root` and every projected descendant depth-first in visitor-key order
 * with an explicit stack, so a left-nested chain of any length costs heap, not
 * call stack. `enter` runs before a node's children and `exit` after the last of
 * them, each with the node and its parent (`undefined` for `root`). Every
 * consumer traversal of the lint view goes through here; it makes no claim to
 * upstream Walk control semantics.
 * @internal
 */
export function traverseShell(
  root: ShellNode,
  handlers: {
    readonly enter?: (node: ShellNode, parent: ShellNode | undefined) => void;
    readonly exit?: (node: ShellNode, parent: ShellNode | undefined) => void;
  },
): void {
  interface IOpenNode {
    readonly node: ShellNode;
    readonly parent: ShellNode | undefined;
    readonly children: readonly ShellNode[];
    next: number;
  }
  // eslint-disable-next-line @api-extractor-tools/forgotten-export -- The open-node type is private to this function.
  const open: IOpenNode[] = [];
  const enter = (node: ShellNode, parent: ShellNode | undefined): void => {
    handlers.enter?.(node, parent);
    open.push({ node, parent, children: childNodes(node), next: 0 });
  };
  enter(root, undefined);
  while (open.length > 0) {
    const current = open[open.length - 1];
    if (current.next < current.children.length) {
      enter(current.children[current.next++], current.node);
    } else {
      open.pop();
      handlers.exit?.(current.node, current.parent);
    }
  }
}

/** Visits `root` and every projected descendant in pre-order, including auxiliary views. @internal */
export function walkShell(root: ShellNode, visit: (node: ShellNode) => void): void {
  traverseShell(root, { enter: visit });
}

/**
 * Whether `test` holds for `root` or any projected descendant, searching
 * depth-first in pre-order with an explicit stack and stopping at the first
 * `true`. Returning `'skip'` leaves that node's descendants unsearched without
 * ending the search. `test` must not depend on visiting order beyond that.
 * @internal
 */
export function someShellNode(
  root: ShellNode,
  test: (node: ShellNode) => boolean | 'skip',
): boolean {
  const pending: ShellNode[] = [root];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const verdict = test(node);
    if (verdict === true) {
      return true;
    }
    if (verdict === 'skip') {
      continue;
    }
    const children = childNodes(node);
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push(children[index]);
    }
  }
  return false;
}
