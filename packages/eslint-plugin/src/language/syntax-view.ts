/**
 * Projects faithful upstream syntax into the source view ESLint's selectors and
 * fixers consume. Lowercase fields, UTF-16 spans, and synthetic auxiliary views
 * are consumer conventions; the original syntax remains untouched and associated
 * by identity. Bounds are observations of the original parse, tied to this exact
 * source. This is neither upstream Walk nor a replacement syntax model.
 */
import { SYNTAX_INTERFACES, SYNTAX_SCHEMA } from 'sh-ast';
import type { File, Node as SyntaxNode, PositionSnapshot, SyntaxPos } from 'sh-ast';
import { SourceCoordinates } from './source-coordinates.js';
import type { ISourceCoordinate } from './source-coordinates.js';

/** An ESLint location counts UTF-16 units, with both line and column starting at one. @public */
export interface ShellPosition {
  /** One-based source line, with CRLF treated as one line break. */
  readonly line: number;
  /** One-based UTF-16 column; tabs and grapheme widths are not expanded. */
  readonly column: number;
}

/**
 * A node in the consumer's lint view. Scalar/child fields use lowercase upstream
 * spellings; syntax fidelity belongs to the associated upstream tree. Auxiliary
 * view nodes may have spans derived from children and are not upstream Nodes.
 * @public
 */
export interface ShellNode {
  /** Original syntax kind retained as the discriminator for lint selectors. */
  readonly type: string;
  /** Half-open UTF-16 span used to slice source and place fixes. */
  readonly range: readonly [number, number];
  /** Source-derived endpoints for ESLint diagnostics. */
  readonly loc: { readonly start: ShellPosition; readonly end: ShellPosition };
  /** Lowercase syntax fields containing consumer children or decoded scalar values. */
  readonly [field: string]: unknown;
}

/** The lint root has a statement collection even when upstream represents it as nil. @public */
export interface ShellFile extends ShellNode {
  /** Root discriminator retained for selectors. */
  readonly type: 'File';
  /** Top-level statements in source order; nil upstream slices become an empty view. */
  readonly stmts: readonly ShellNode[];
}

/** Directive processing uses the comment text without its leading shell hash. @public */
export interface ShellComment extends ShellNode {
  /** Comment discriminator used by directive collection. */
  readonly type: 'Comment';
  /** Decoded comment content after the leading hash, preserving its whitespace. */
  readonly text: string;
}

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

/** Checks record identity without pretending unknown transport values already have syntax types. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parser-produced records with an upstream Node discriminator may use the faithful bounds operations. */
function isSyntaxNode(value: unknown): value is SyntaxNode {
  return isRecord(value) && typeof value.Type === 'string' && nodeTypes.has(value.Type);
}

/** Identifies projected children without confusing raw position records or byte strings with nodes. @internal */
export function isShellNode(value: unknown): value is ShellNode {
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
  throw new TypeError('shell text view expected a Go string');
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
    throw new TypeError('shell view requires a source position snapshot');
  }
  const coordinates = new SourceCoordinates(source);
  const views = new WeakMap<SyntaxNode, ShellNode>();
  const wholeSource = { start: coordinates.atIndex(0), end: coordinates.atIndex(source.length) };

  /** Invalid/recovered positions have no exact text boundary; the enclosing view supplies an explicit consumer fallback. */
  const position = (raw: Readonly<SyntaxPos>, fallback: ISourceCoordinate): ISourceCoordinate =>
    raw.IsValid && !raw.IsRecovered ? coordinates.fromByteOffset(raw.Offset) : fallback;

  /** Comment views in projection order; registered against the root once projection succeeds. */
  const comments: ShellComment[] = [];

  /** Each projected record owns its derived fields, while real syntax nodes retain their original identity. */
  const project = (raw: unknown, fallback: IViewSpan): ShellNode => {
    if (!isRecord(raw) || typeof raw.Type !== 'string') {
      throw new TypeError('shell view expected a known upstream syntax record');
    }
    const plan = projectionPlans.get(raw.Type);
    if (plan === undefined) {
      throw new TypeError('shell view expected a known upstream syntax record');
    }
    const realNode = isSyntaxNode(raw);
    // eslint-disable-next-line @api-extractor-tools/forgotten-export -- This span belongs only to the private projection closure, not the exported signature.
    let span: IViewSpan = fallback;
    if (realNode) {
      const observed = positions.get(raw);
      if (observed === undefined) {
        throw new TypeError(`shell position snapshot has no observation for ${raw.Type}`);
      }
      span = {
        start: position(observed.Pos, fallback.start),
        end: position(observed.End, fallback.end),
      };
    }
    // Schema fields first, in schema order, then `type`, `range` and `loc`.
    const view: Record<string, unknown> = {};
    // Auxiliary records take their span from the extent of their projected children.
    let childStart = Number.POSITIVE_INFINITY;
    let childEnd = Number.NEGATIVE_INFINITY;
    const include = (child: ShellNode): ShellNode => {
      if (child.range[0] < childStart) {
        childStart = child.range[0];
      }
      if (child.range[1] > childEnd) {
        childEnd = child.range[1];
      }
      return child;
    };
    for (const field of plan) {
      const value: unknown = raw[field.name];
      if (field.kind === 'child') {
        if (field.slice) {
          const items: unknown = value === null ? [] : value;
          if (!Array.isArray(items)) {
            throw new TypeError(`shell view expected ${raw.Type}.${field.name} to be a slice`);
          }
          const projected: ShellNode[] = [];
          for (const item of items as readonly unknown[]) {
            if (item !== null) {
              projected.push(include(project(item, span)));
            }
          }
          view[field.key] = projected;
        } else if (value !== null) {
          view[field.key] = include(project(value, span));
        }
      } else {
        view[field.key] = field.kind === 'text' ? sourceText(value) : value;
      }
    }
    if (!realNode && childStart !== Number.POSITIVE_INFINITY) {
      span = { start: coordinates.atIndex(childStart), end: coordinates.atIndex(childEnd) };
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
    if (realNode) {
      originalSyntax.set(node, raw);
      views.set(raw, node);
    }
    return node;
  };

  const root = project(file, wholeSource);
  if (!isShellFile(root)) {
    throw new TypeError('shell view expected a File with statements');
  }
  projectedViews.set(root, views);
  projectedCommentsByRoot.set(root, comments);
  projectedCoordinatesByRoot.set(root, coordinates);
  return root;
}

/** Consumer traversal visits each projected child, including auxiliary views, without claiming upstream Walk control semantics. @internal */
export function walkShell(root: ShellNode, visit: (node: ShellNode) => void): void {
  visit(root);
  for (const key of shellVisitorKeys[root.type] ?? []) {
    const value = root[key];
    if (Array.isArray(value)) {
      for (const child of value) {
        if (isShellNode(child)) {
          walkShell(child, visit);
        }
      }
    } else if (isShellNode(value)) {
      walkShell(value, visit);
    }
  }
}
