/**
 * The static types of the lint view's nodes, derived from the faithful syntax
 * interfaces `sh-ast` generates from mvdan/sh.
 *
 * Nothing here restates a field list. Each lint-view node type is computed from
 * the matching `sh-ast` interface by the same rules the runtime projection in
 * `syntax-view.ts` applies to `SYNTAX_SCHEMA`, so an mvdan/sh upgrade that
 * adds, removes, renames or retypes a field changes these types in the same
 * `pnpm install`, and any rule (built-in or third-party) that reads a field
 * that no longer exists stops compiling. The remaining way for types and
 * runtime to part is a change to the rules themselves; `test/lint-view-types-drift.test.ts`
 * compares both against the runtime schema to catch that.
 *
 * The projection rules mirrored here:
 * - `Type` becomes the discriminator `type`; every other field is renamed to
 *   its lowercase spelling (`Cmd` → `cmd`, `RsrvWord` → `rsrvword`).
 * - Position fields (`SyntaxPos`) have no counterpart: the view carries
 *   `range` and `loc` instead.
 * - A nil child is an absent key (an optional property); a nil slice is an
 *   empty array and nil slice elements are dropped.
 * - Go strings are decoded to JavaScript strings; booleans and operator
 *   values are copied unchanged.
 */
import type { Expansion, Node, Replace, Slice, SyntaxPos } from 'sh-ast';

/** An ESLint location counts UTF-16 units, with both line and column starting at one. @public */
export interface ShellPosition {
  /** One-based source line, with CRLF treated as one line break. */
  readonly line: number;
  /** One-based UTF-16 column; tabs and grapheme widths are not expanded. */
  readonly column: number;
}

/**
 * The lint-view type of one upstream field value `Value`: a record becomes the
 * view of that record (a union of records, a union of views), a slice becomes a
 * read-only array of such views with its nil elements removed, a Go string
 * becomes a JavaScript `string`, and booleans and operator values stay as they
 * are. Upstream nil (`null`) and typed nils never reach a view, so neither
 * appears in the result.
 *
 * @public
 */
export type ShellViewValue<Value> =
  Exclude<Value, null | { readonly Type: 'TypedNil' }> extends infer Present
    ? Present extends readonly (infer Element)[]
      ? readonly ShellViewValue<Element>[]
      : Present extends { readonly Type: string }
        ? ShellViewOf<Present>
        : Present extends string | Uint8Array
          ? string
          : Present
    : never;

/**
 * The lint-view node for one upstream `sh-ast` record type (or union of
 * them): `type`, `range` and `loc`, plus a lowercase field for each non-position
 * upstream field, typed by {@link ShellViewValue}. A field that is a single
 * child that may be nil upstream is optional here, because the view omits the
 * key when the child is absent; a slice is always present.
 *
 * `range` is a half-open UTF-16 span of the source text and `loc` its ESLint
 * line/column form; both describe the view, not the upstream byte positions. A
 * node whose line ends in CRLF ends before the `\r` (and a text field such as
 * `value` loses that one trailing `\r`), so a CRLF file reads like its LF
 * twin. Auxiliary records (`Expansion`, `Replace`, `Slice`) take their span
 * from their children.
 *
 * @public
 */
export type ShellViewOf<Record extends { readonly Type: string }> = Record extends unknown
  ? {
      /** Syntax kind of this node; the discriminator to narrow a {@link ShellNode} by. */
      readonly type: Record['Type'];
      /**
       * Half-open UTF-16 span of the node in the source text. Its type is the
       * mutable tuple ESLint's `fixer` methods take, so `node.range` can be passed
       * to `fixer.insertTextBeforeRange` and the others without a cast; treat it
       * as read-only.
       */
      range: [number, number];
      /** ESLint line and column of the span's two ends. */
      readonly loc: { readonly start: ShellPosition; readonly end: ShellPosition };
    } & {
      // Required fields: everything except `Type`, positions, and a single child that may be
      // nil (an array is not a record, so a nilable slice is still required: nil becomes []).
      readonly [
        Name in keyof Record & string as Name extends 'Type'
          ? never
          : [Record[Name]] extends [SyntaxPos]
            ? never
            : null extends Record[Name]
              ? Exclude<Record[Name], null | { readonly Type: 'TypedNil' }> extends {
                  readonly Type: string;
                }
                ? never
                : Lowercase<Name>
              : Lowercase<Name>
      ]: ShellViewValue<Record[Name]>;
    } & {
      // Optional fields: a single child that may be nil upstream (the view omits the key).
      readonly [
        Name in keyof Record & string as null extends Record[Name]
          ? Exclude<Record[Name], null | { readonly Type: 'TypedNil' }> extends {
              readonly Type: string;
            }
            ? Lowercase<Name>
            : never
          : never
      ]?: ShellViewValue<Record[Name]>;
    }
  : never;

/**
 * Lint-view node types by their `type` discriminator, one entry per upstream
 * syntax record. It is computed from `sh-ast`'s generated interfaces, so it
 * follows the pinned mvdan/sh version.
 *
 * @public
 */
export type ShellNodeMap = {
  // The real nodes come from upstream's own `Node` union, so a new node kind
  // cannot be forgotten; the auxiliary records (`Expansion`, `Replace`,
  // `Slice`) are the only hand-listed members, and the drift test fails if this
  // set stops matching `SYNTAX_SCHEMA`'s record names.
  [
    Record in
      Exclude<Node, { readonly Type: 'TypedNil' }> | Expansion | Replace | Slice as Record['Type']
  ]: ShellViewOf<Record>;
};

/** Every value a lint-view node's `type` can hold. @public */
export type ShellNodeType = keyof ShellNodeMap;

/** The lint-view node whose `type` is `Type`, for example `ShellNodeOf<'Stmt'>`. @public */
export type ShellNodeOf<Type extends ShellNodeType> = ShellNodeMap[Type];
