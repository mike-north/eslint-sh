/**
 * Criterion 1 of https://github.com/mike-north/eslint-sh/issues/23: each of
 * the six launch esquery selector classes matches its documented constructs
 * and nothing else. Command membership also requires a command word;
 * assignment-only calls are syntax nodes, not invocations. Driven from the
 * generated schema's own type list
 * (the consumer view's child relationships, derived from upstream syntax fields)
 * rather than a hand-picked sample, so
 * that a new node type added to the schema that *should* join a class — or
 * one that shouldn't but does — is caught by this test rather than slipping
 * through unnoticed.
 *
 * `EXPECTED_CLASS_MEMBERS` below is written directly from
 * design/ARCHITECTURE.md's §"SourceCode and Language objects" class
 * definitions and the issue's own class list — never copied from
 * `selector-classes.ts`'s implementation — so a bug in the implementation
 * (a missing or extra node type) shows up as a real test failure instead of
 * the test tautologically re-deriving its own answer.
 *
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects"
 * @see https://github.com/estools/esquery#selectors — esquery class selectors
 */
import { describe, expect, it } from 'vitest';
import { shellVisitorKeys } from '../src/language/syntax-view.js';
import type { ShellNode as ShNode } from '../src/index.js';
import { matchesSelectorClass } from '../src/language/selector-classes.js';
import type { SelectorClassName } from '../src/language/selector-classes.js';

/**
 * Every node `type` string `sh-ast`'s generated schema can produce — the
 * full type universe this test asserts each class's membership/rejection
 * against. Derived at runtime from the same generated table `ShellLanguage`
 * itself uses (`shellVisitorKeys`), so a future node type
 * automatically becomes part of every class's "must reject" check until
 * someone deliberately adds it to `EXPECTED_CLASS_MEMBERS`.
 */
const ALL_NODE_TYPES: readonly string[] = Object.keys(shellVisitorKeys);

/**
 * Candidate node types, hand-written from design/ARCHITECTURE.md's class
 * definitions and the issue's class list — the spec this test asserts against, independent of
 * `selector-classes.ts`'s `SELECTOR_CLASS_NODE_TYPES` table.
 */
const EXPECTED_CLASS_MEMBERS: Record<SelectorClassName, readonly string[]> = {
  command: ['CallExpr'],
  loop: ['ForClause', 'WhileClause'],
  conditional: ['IfClause', 'CaseClause'],
  expansion: ['ParamExp', 'CmdSubst', 'ArithmExp', 'ProcSubst'],
  quoted: ['SglQuoted', 'DblQuoted'],
  function: ['FuncDecl'],
};

/** Builds a minimal, structurally valid `ShNode` of the given `type`. */
function fakeNode(type: string): ShNode {
  // A CallExpr candidate has a command word. Other fields are omitted because
  // membership depends only on the discriminator and the presence of that word.
  return {
    type,
    ...(type === 'CallExpr' ? { args: [fakeNode('Word')] } : {}),
    range: [0, 0],
    loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
  } as ShNode;
}

describe('matchesSelectorClass (criterion 1)', () => {
  // Sanity check on the fixtures themselves: every node type named in
  // EXPECTED_CLASS_MEMBERS must be a real, current node type — otherwise a
  // rename in the generated schema (e.g. mvdan/sh renaming a struct) would
  // silently make this test vacuously pass rather than fail loudly.
  it('sanity: every expected class member is a real generated node type', () => {
    for (const nodeTypes of Object.values(EXPECTED_CLASS_MEMBERS)) {
      for (const nodeType of nodeTypes) {
        expect(ALL_NODE_TYPES).toContain(nodeType);
      }
    }
  });

  it.each(Object.keys(EXPECTED_CLASS_MEMBERS) as SelectorClassName[])(
    ':%s matches its documented candidates and rejects every other generated node type',
    (className) => {
      const expectedMembers = new Set(EXPECTED_CLASS_MEMBERS[className]);

      for (const nodeType of ALL_NODE_TYPES) {
        const node = fakeNode(nodeType);
        const expected = expectedMembers.has(nodeType);
        expect(matchesSelectorClass(className, node)).toBe(expected);
      }
    },
  );

  it('rejects a CallExpr with no command word', () => {
    const assignmentOnly = { ...fakeNode('CallExpr'), args: [] };
    expect(matchesSelectorClass('command', assignmentOnly)).toBe(false);
  });

  it('negative: CStyleLoop (a nested arithmetic-loop header, not a loop statement) does not match :loop', () => {
    // Called out explicitly (beyond the loop over ALL_NODE_TYPES above)
    // because it is the one case the issue itself warns is easy to get
    // wrong: ForClause.loop can hold a CStyleLoop, but CStyleLoop itself is
    // never the loop *statement* node — that's still ForClause.
    expect(matchesSelectorClass('loop', fakeNode('CStyleLoop'))).toBe(false);
  });

  it('negative: an unrecognized class name matches no node type', () => {
    for (const nodeType of ALL_NODE_TYPES) {
      expect(matchesSelectorClass('not-a-real-class', fakeNode(nodeType))).toBe(false);
    }
  });
});
