/**
 * Rule-author access to the original syntax and its source positions
 * (issue #109): `ShellSourceCode#getSyntax`, `#getViewNode`,
 * `#getIndexFromSyntaxPos` and `#getLocFromSyntaxPos`. Every behavioral case
 * runs through a real ESLint `Linter` with an in-test rule that reads
 * `context.sourceCode`, so the view nodes queried are the very objects ESLint
 * hands to rule visitors.
 *
 * Expected indices and locations are derived by hand from the encodings, not
 * captured from output:
 *
 * - sh-ast `SyntaxPos.Offset` counts UTF-8 bytes (sh-ast README, "Public
 *   contract"). 🎉 (U+1F389) is 4 UTF-8 bytes and 2 UTF-16 code units (a
 *   surrogate pair); 中 and 文 are 3 bytes and 1 unit each; the combining
 *   acute accent U+0301 is 2 bytes and 1 unit.
 * - ESLint locations for this language are one-based lines and one-based
 *   UTF-16 columns, with CRLF counted as one line break.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/109
 * @see https://github.com/mike-north/sh-ast/tree/main/packages/sh-ast#readme
 * @see https://www.unicode.org/versions/Unicode15.0.0/ch03.pdf — §3.9, UTF-8 and UTF-16 encoding forms
 */
import type { Rule } from 'eslint';
import { parseWithPositionsSync, walk } from 'sh-ast';
import type { BinaryCmd, Node as SyntaxNode, SyntaxPos } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pluginModule from '../src/index.js';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import type { ShellFile, ShellNode } from '../src/index.js';
import { verifyShell } from './helpers.js';

/**
 * Lints `code` with an in-test rule and returns the file's `ShellSourceCode`
 * after the whole file has been traversed, together with every view node
 * ESLint passed to the rule's visitors, keyed by node type.
 */
function lintAndObserve(code: string): {
  readonly sourceCode: ShellSourceCode;
  readonly visited: ReadonlyMap<string, readonly ShellNode[]>;
} {
  const visited = new Map<string, ShellNode[]>();
  let observed: ShellSourceCode | undefined;
  const probe: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create(context) {
      observed = context.sourceCode as unknown as ShellSourceCode;
      return {
        '*'(node: Rule.Node) {
          const view = node as unknown as ShellNode;
          const list = visited.get(view.type) ?? [];
          list.push(view);
          visited.set(view.type, list);
        },
      };
    },
  };
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { probe } } },
    rules: { 'probe/probe': 'error' },
  });
  expect(messages).toEqual([]);
  if (observed === undefined) {
    throw new Error('the probe rule never ran');
  }
  return { sourceCode: observed, visited };
}

/** The only view node of `type` that the lint visited. */
function onlyVisited(visited: ReadonlyMap<string, readonly ShellNode[]>, type: string): ShellNode {
  const nodes = visited.get(type) ?? [];
  expect(nodes).toHaveLength(1);
  return nodes[0];
}

/** The original `BinaryCmd` record behind the only `BinaryCmd` view of a lint. */
function onlyBinaryCmd(code: string): {
  readonly sourceCode: ShellSourceCode;
  readonly binaryCmd: BinaryCmd;
} {
  const { sourceCode, visited } = lintAndObserve(code);
  const syntax = sourceCode.getSyntax(onlyVisited(visited, 'BinaryCmd'));
  if (syntax?.Type !== 'BinaryCmd') {
    throw new Error('expected the BinaryCmd view to have a BinaryCmd record');
  }
  return { sourceCode, binaryCmd: syntax };
}

describe('criterion 1: getSyntax maps a view node to its original record', () => {
  it('returns the CallExpr record for a CallExpr view node', () => {
    const { sourceCode, visited } = lintAndObserve('echo hi\n');
    const callExpr = onlyVisited(visited, 'CallExpr');

    const syntax = sourceCode.getSyntax(callExpr);

    expect(syntax?.Type).toBe('CallExpr');
    // The record keeps upstream spellings: `Args` holds the two words.
    expect(syntax?.Type === 'CallExpr' ? syntax.Args.length : undefined).toBe(2);
  });

  it('returns undefined for an auxiliary view (Slice is not an sh-ast Node)', () => {
    // `${x:1:2}` projects a `Slice` view inside `ParamExp`; `Slice` is a
    // syntax record but not a member of sh-ast's `Node` union.
    const { sourceCode, visited } = lintAndObserve('echo "${x:1:2}"\n');
    const slice = onlyVisited(visited, 'Slice');

    expect(sourceCode.getSyntax(slice)).toBeUndefined();
  });

  it('returns undefined for a fabricated object shaped like a view node', () => {
    const { sourceCode } = lintAndObserve('echo hi\n');
    const fabricated: ShellNode = {
      type: 'CallExpr',
      range: [0, 7],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 8 } },
      args: [],
      assigns: [],
    };

    expect(sourceCode.getSyntax(fabricated)).toBeUndefined();
  });

  it("returns undefined for a view node of another file's tree", () => {
    const first = lintAndObserve('echo hi\n');
    const second = lintAndObserve('echo hi\n');
    const foreign = onlyVisited(first.visited, 'CallExpr');

    expect(first.sourceCode.getSyntax(foreign)?.Type).toBe('CallExpr');
    expect(second.sourceCode.getSyntax(foreign)).toBeUndefined();
  });
});

describe('criterion 2: getViewNode is the inverse for every node of the original parse', () => {
  it('round-trips every node a walk of the original File visits', () => {
    const code = [
      '#!/bin/bash',
      '# a comment',
      'f() { local x=1; echo "$x" "${y:-d}" $((x + 1)); }',
      'if [[ -n "$1" ]]; then cat <<EOF >out; fi',
      'body $HOME',
      'EOF',
      'for i in a b; do echo "$(date)" | tr a b && true || false; done',
      'case "$1" in a) echo a ;; *) echo b ;; esac',
      'arr=(1 2) ; echo "${arr[@]}" <(ls) 2>&1',
      '',
    ].join('\n');
    const { sourceCode, visited } = lintAndObserve(code);
    const file = sourceCode.getSyntax(sourceCode.ast);
    if (file?.Type !== 'File') {
      throw new Error('expected the root view to have a File record');
    }

    const walked: SyntaxNode[] = [];
    walk(file, (node) => {
      if (node !== null) {
        walked.push(node);
      }
      return true;
    });

    // The fixture has well over a handful of node kinds; guard against a
    // vacuous walk.
    expect(new Set(walked.map((node) => node.Type)).size).toBeGreaterThan(20);

    // sh-ast's `walk` documents that comments stored on `Stmt`, `CaseItem`
    // and `ArrayElem` reach the callback as fresh copies (Go value
    // semantics), so they are not records of the original parse. Each copy
    // must correspond to a stored comment that does round-trip.
    const storedComments = (visited.get('Comment') ?? []).map((view) => {
      const syntax = sourceCode.getSyntax(view);
      expect(syntax?.Type).toBe('Comment');
      expect(syntax === undefined ? undefined : sourceCode.getViewNode(syntax)).toBe(view);
      return syntax;
    });
    expect(storedComments).toHaveLength(2);

    let commentCopies = 0;
    for (const syntax of walked) {
      const view = sourceCode.getViewNode(syntax);
      if (view === undefined && syntax.Type === 'Comment') {
        commentCopies += 1;
        expect(storedComments).not.toContain(syntax);
        expect(storedComments).toContainEqual(syntax);
        continue;
      }
      expect(view?.type).toBe(syntax.Type);
      expect(view === undefined ? undefined : sourceCode.getSyntax(view)).toBe(syntax);
    }
    // Both fixture comments are stored on the first statement's `Comments`.
    expect(commentCopies).toBe(2);
    expect(sourceCode.getViewNode(file)).toBe(sourceCode.ast);
  });

  it('returns the very object ESLint passed to the rule visitor', () => {
    const { sourceCode, visited } = lintAndObserve('echo a; echo b\n');
    for (const callExpr of visited.get('CallExpr') ?? []) {
      const syntax = sourceCode.getSyntax(callExpr);
      expect(syntax === undefined ? undefined : sourceCode.getViewNode(syntax)).toBe(callExpr);
    }
  });

  it('returns undefined for a structuredClone of an original record', () => {
    const { sourceCode, visited } = lintAndObserve('echo hi\n');
    const syntax = sourceCode.getSyntax(onlyVisited(visited, 'CallExpr'));
    if (syntax === undefined) {
      throw new Error('expected a CallExpr record');
    }

    expect(sourceCode.getViewNode(structuredClone(syntax))).toBeUndefined();
  });

  it('returns undefined for a record from a separate parse of the same text', () => {
    const code = 'echo hi\n';
    const { sourceCode } = lintAndObserve(code);
    const separate = parseWithPositionsSync(code, { KeepComments: true }).File;

    expect(sourceCode.getViewNode(separate)).toBeUndefined();
    expect(sourceCode.getViewNode(separate.Stmts[0] as SyntaxNode)).toBeUndefined();
  });
});

describe('criterion 3: the original record is shared and read-only by contract', () => {
  it('gives every rule linting the file the same record object', () => {
    const records: (SyntaxNode | undefined)[] = [];
    const recorder = (): Rule.RuleModule => ({
      meta: { type: 'problem', schema: [] },
      create(context) {
        const sourceCode = context.sourceCode as unknown as ShellSourceCode;
        return {
          CallExpr(node: Rule.Node) {
            records.push(sourceCode.getSyntax(node as unknown as ShellNode));
          },
        };
      },
    });
    const messages = verifyShell('echo hi\n', {
      plugins: { probe: { rules: { a: recorder(), b: recorder() } } },
      rules: { 'probe/a': 'error', 'probe/b': 'error' },
    });

    expect(messages).toEqual([]);
    expect(records).toHaveLength(2);
    expect(records[0]?.Type).toBe('CallExpr');
    expect(records[1]).toBe(records[0]);
  });

  it("states the read-only contract in getSyntax's shipped TSDoc", () => {
    // The published interop entry re-exports this shipped rollup's types and
    // TSDoc. Read the block immediately preceding the `getSyntax` declaration.
    const rollup = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'eslint-plugin-api.d.ts'),
      'utf8',
    );
    const match = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*getSyntax\(/u.exec(rollup);
    const doc = (match?.[1] ?? '').replace(/\s*\n\s*\*\s?/gu, ' ');

    expect(doc).toContain("the language's original parse, shared by every rule and helper");
    expect(doc).toContain('mutating it is unsupported');
    expect(doc).toContain('resolveWordText');
    expect(doc).toContain('editable copy');
  });
});

describe('criterion 4: syntax positions convert to ESLint coordinates of this file', () => {
  it('slices exactly `&&` after emoji text (`echo 🎉 && echo 中文`)', () => {
    const code = 'echo 🎉 && echo 中文\n';
    const { sourceCode, binaryCmd } = onlyBinaryCmd(code);

    // `echo ` is 5 bytes, 🎉 4 bytes, the space 1: `&&` starts at byte 10.
    expect(binaryCmd.OpPos.Offset).toBe(10);
    // In UTF-16: 5 + 2 (surrogate pair) + 1 = index 8.
    const index = sourceCode.getIndexFromSyntaxPos(binaryCmd.OpPos);
    expect(index).toBe(8);
    expect(code.slice(index, index + 2)).toBe('&&');
    expect(sourceCode.getLocFromSyntaxPos(binaryCmd.OpPos)).toEqual({ line: 1, column: 9 });
  });

  it('counts a combining mark as one UTF-16 unit on a later line', () => {
    // Line 2 is `echo é && echo x` with é spelled e + U+0301.
    const code = 'echo ok\necho é && echo x\n';
    const { sourceCode, binaryCmd } = onlyBinaryCmd(code);

    // Bytes: 8 (line 1) + 5 + 1 (e) + 2 (U+0301) + 1 = 17.
    expect(binaryCmd.OpPos.Offset).toBe(17);
    // UTF-16: 8 + 5 + 1 + 1 + 1 = 16; line 2 starts at index 8, so column 9.
    const index = sourceCode.getIndexFromSyntaxPos(binaryCmd.OpPos);
    expect(index).toBe(16);
    expect(code.slice(index, index + 2)).toBe('&&');
    expect(sourceCode.getLocFromSyntaxPos(binaryCmd.OpPos)).toEqual({ line: 2, column: 9 });
  });

  it('counts CRLF as one line break', () => {
    const code = 'echo 🎉\r\necho b && echo c\r\n';
    const { sourceCode, binaryCmd } = onlyBinaryCmd(code);

    // Bytes: 5 + 4 + 2 (CRLF) + 7 = 18. UTF-16: 5 + 2 + 2 + 7 = 16.
    expect(binaryCmd.OpPos.Offset).toBe(18);
    const index = sourceCode.getIndexFromSyntaxPos(binaryCmd.OpPos);
    expect(index).toBe(16);
    expect(code.slice(index, index + 2)).toBe('&&');
    // Line 2 starts after the LF at index 9 (index 9 is column 1): column 8.
    expect(sourceCode.getLocFromSyntaxPos(binaryCmd.OpPos)).toEqual({ line: 2, column: 8 });
  });

  it('agrees with the view: a CallExpr record position lands on its view range start', () => {
    const code = 'x=中文 echo 🎉 x\n';
    const { sourceCode, visited } = lintAndObserve(code);
    const callExpr = onlyVisited(visited, 'CallExpr');
    const syntax = sourceCode.getSyntax(callExpr);
    if (syntax?.Type !== 'CallExpr') {
      throw new Error('expected a CallExpr record');
    }
    const lastWordStart = syntax.Args[2]?.Parts[0];
    if (lastWordStart?.Type !== 'Lit') {
      throw new Error('expected the last argument to start with a literal');
    }

    // `x=中文 echo 🎉 ` is 2 + 2 + 1 + 5 + 2 + 1 = 13 UTF-16 units.
    expect(sourceCode.getIndexFromSyntaxPos(lastWordStart.ValuePos)).toBe(13);
  });

  describe('positions without an exact offset throw RangeError and are never rounded', () => {
    const code = 'echo 🎉 && echo 中文\n';

    it('rejects a real invalid position (`Stmt.Semicolon` with no `;`)', () => {
      const { sourceCode, visited } = lintAndObserve('echo hi\n');
      const stmt = sourceCode.getSyntax(onlyVisited(visited, 'Stmt'));
      if (stmt?.Type !== 'Stmt') {
        throw new Error('expected a Stmt record');
      }

      expect(stmt.Semicolon.IsValid).toBe(false);
      expect(() => sourceCode.getIndexFromSyntaxPos(stmt.Semicolon)).toThrow(RangeError);
      expect(() => sourceCode.getLocFromSyntaxPos(stmt.Semicolon)).toThrow(RangeError);
    });

    it.each<[string, Partial<SyntaxPos>]>([
      ['IsValid === false', { IsValid: false }],
      ['IsRecovered === true', { IsRecovered: true }],
      ['OffsetOverflow === true', { OffsetOverflow: true }],
    ])('rejects a position with %s even when its offset is a real boundary', (_, override) => {
      const { sourceCode, binaryCmd } = onlyBinaryCmd(code);
      const pos: SyntaxPos = { ...binaryCmd.OpPos, ...override };

      expect(() => sourceCode.getIndexFromSyntaxPos(pos)).toThrow(RangeError);
      expect(() => sourceCode.getLocFromSyntaxPos(pos)).toThrow(RangeError);
    });

    it.each([
      // Bytes 6, 7 and 8 fall inside 🎉 (bytes 5–8).
      ['inside the emoji', 6],
      ['inside 中', 20],
      ['past the end of the source', 1000],
    ])('rejects an offset %s that is not a UTF-8 boundary of this source', (_, offset) => {
      const { sourceCode, binaryCmd } = onlyBinaryCmd(code);
      const pos: SyntaxPos = { ...binaryCmd.OpPos, Offset: offset };

      expect(() => sourceCode.getIndexFromSyntaxPos(pos)).toThrow(RangeError);
      expect(() => sourceCode.getLocFromSyntaxPos(pos)).toThrow(RangeError);
    });

    it('rejects a value that is not a SyntaxPos with TypeError', () => {
      const { sourceCode } = onlyBinaryCmd(code);

      expect(() => sourceCode.getIndexFromSyntaxPos(null as unknown as SyntaxPos)).toThrow(
        TypeError,
      );
      expect(() =>
        sourceCode.getIndexFromSyntaxPos({ Offset: 10 } as unknown as SyntaxPos),
      ).toThrow(TypeError);
    });
  });

  it('throws TypeError when the tree was not built by this language', () => {
    const ast: ShellFile = {
      type: 'File',
      range: [0, 0],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
      last: [],
      name: '',
      stmts: [],
    };
    const sourceCode = new ShellSourceCode({ text: '', ast });
    const pos: SyntaxPos = {
      Offset: 0,
      Line: 1,
      Col: 1,
      IsValid: true,
      IsRecovered: false,
      OffsetOverflow: false,
    };

    expect(() => sourceCode.getIndexFromSyntaxPos(pos)).toThrow(TypeError);
    expect(sourceCode.getSyntax(ast)).toBeUndefined();
  });
});

describe('criterion 5: conversion lives on ShellSourceCode, not a free export', () => {
  it('exports no SourceCoordinates or free conversion function', () => {
    expect(Object.keys(pluginModule)).not.toContain('SourceCoordinates');
    expect(Object.keys(pluginModule).filter((name) => /SyntaxPos|ByteOffset/u.test(name))).toEqual(
      [],
    );
    expect(typeof ShellSourceCode.prototype.getIndexFromSyntaxPos).toBe('function');
    expect(typeof ShellSourceCode.prototype.getLocFromSyntaxPos).toBe('function');
  });
});
