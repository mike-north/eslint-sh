import { deepFreeze } from './deep-freeze.js';

/**
 * Static schema mapping `(parentType, fieldName) -> childType` for node
 * fields whose static Go type is a concrete struct rather than an interface.
 * mvdan/sh's `typedjson` package only emits a `"Type"` discriminator for
 * interface-typed fields (`Stmt.Cmd`, `Word.Parts`, …); struct-typed fields
 * (`Stmt.Redirs`, `CallExpr.Args`, …) need their type injected from this
 * table during normalization. See design/ARCHITECTURE.md, "The schema table
 * is generated, not hand-written".
 *
 * A `null` value means the field may hold an interface-typed child (which
 * already carries its own `Type`) and needs no static fallback here.
 *
 * This table is hand-written and pinned to mvdan/sh v3.13.1 (see
 * `shim/go.mod`). It is intentionally kept in this single module so a future
 * generator (tracked as separate work; see design/MILESTONES.md M1) can
 * replace its contents without touching the normalizer that consumes it.
 *
 * Frozen (one level deep, covering both this table and each per-type record
 * it contains) so immutability of this shared, module-scoped table is a
 * contract, not just a convention any importer happens to honor.
 *
 * @internal
 */
export const STATIC_CHILD_TYPES: Readonly<Record<string, Readonly<Record<string, string | null>>>> =
  deepFreeze({
    File: { Stmts: 'Stmt', Last: 'Comment' },
    Stmt: { Comments: 'Comment', Redirs: 'Redirect' },
    CallExpr: { Assigns: 'Assign', Args: 'Word' },
    BinaryCmd: { X: 'Stmt', Y: 'Stmt' },
    Block: { Stmts: 'Stmt', Last: 'Comment' },
    Subshell: { Stmts: 'Stmt', Last: 'Comment' },
    IfClause: {
      Cond: 'Stmt',
      CondLast: 'Comment',
      Then: 'Stmt',
      ThenLast: 'Comment',
      Else: 'IfClause',
      // `Last []Comment` on mvdan/sh's IfClause struct: comments on the first
      // "elif"/"else"/"fi" (see mvdan/sh's syntax/nodes.go). Previously
      // missing here, which crashed `normalize` with "node without resolvable
      // type" on any if-statement with a comment immediately before its
      // closing `fi`/`elif`/`else` — a common, syntactically valid pattern,
      // not an edge case.
      Last: 'Comment',
    },
    WhileClause: { Cond: 'Stmt', CondLast: 'Comment', Do: 'Stmt', DoLast: 'Comment' },
    ForClause: { Do: 'Stmt', DoLast: 'Comment' },
    CaseClause: { Word: 'Word', Items: 'CaseItem', Last: 'Comment' },
    CaseItem: { Patterns: 'Word', Stmts: 'Stmt', Last: 'Comment', Comments: 'Comment' },
    FuncDecl: { Name: 'Lit', Body: 'Stmt' },
    Word: {}, // Parts is interface-typed (WordPart) -> carries its own Type.
    Assign: { Name: 'Lit', Value: 'Word', Index: null, Array: 'ArrayExpr' },
    Redirect: { N: 'Lit', Word: 'Word', Hdoc: 'Word' },
    DblQuoted: {}, // Parts is interface-typed.
    SglQuoted: {},
    ParamExp: { Param: 'Lit', Index: null, Repl: null, Exp: null, Slice: null },
    CmdSubst: { Stmts: 'Stmt', Last: 'Comment' },
    ArithmExp: {}, // X is interface-typed (ArithmExpr).
    ArithmCmd: {},
    ProcSubst: { Stmts: 'Stmt', Last: 'Comment' },
    ArrayExpr: { Elems: 'ArrayElem', Last: 'Comment' },
    ArrayElem: { Index: null, Value: 'Word', Comments: 'Comment' },
    DeclClause: { Variant: 'Lit', Args: 'Assign' },
    LetClause: {},
    TestClause: {},
    TimeClause: { Stmt: 'Stmt' },
    CoprocClause: { Name: 'Word', Stmt: 'Stmt' },
    ExtGlob: { Pattern: 'Lit' },
    BraceExp: { Elems: 'Word' },
    Comment: {},
    Lit: {},
  });
