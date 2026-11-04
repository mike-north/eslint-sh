/**
 * Regression tests for the lint-view projection's per-type plans, its
 * byte-to-UTF-16 coordinate table, and comment collection during projection
 * (issue #112). Each behavior runs through a real ESLint `Linter.verify()`.
 *
 * Expected values are counted by hand from the source text. Key orders come
 * from the `sh-ast` schema: upstream fields in schema order, position fields
 * dropped, names lowercased, followed by the view's own `type`, `range`, `loc`.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/112
 * @see https://eslint.org/docs/latest/extend/languages
 * @see https://encoding.spec.whatwg.org/#utf-8-encoder
 */
import type { Linter as LinterNS } from 'eslint';
import { parseWithPositionsSync } from 'sh-ast';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ShellComment, ShellFile, ShellNode, ShellNodeOf } from '../src/index.js';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile, projectedComments, walkShell } from '../src/language/syntax-view.js';
import { verifyShell } from './helpers.js';

// Observes every walkShell call made from outside syntax-view (the plugin's
// source code object included) while keeping its real behavior.
vi.mock('../src/language/syntax-view.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/language/syntax-view.js')>();
  return { ...actual, walkShell: vi.fn(actual.walkShell) };
});

afterEach(() => {
  vi.mocked(walkShell).mockClear();
});

const sh = String.raw;

/** What a probe rule saw of one visited view node. */
interface IObservedNode {
  readonly type: string;
  readonly keys: readonly string[];
  readonly range: readonly [number, number];
  readonly loc: ShellNode['loc'];
}

/**
 * Lints `code` with a rule that records every node of the given types the
 * Linter's traversal visits, in visit order.
 */
function observe(code: string, types: readonly string[]): IObservedNode[] {
  const seen: IObservedNode[] = [];
  const record = (node: ShellNode): void => {
    seen.push({ type: node.type, keys: Object.keys(node), range: node.range, loc: node.loc });
  };
  const messages = verifyShell(code, {
    plugins: {
      probe: {
        rules: {
          observe: {
            create: () => Object.fromEntries(types.map((type) => [type, record])),
          },
        },
      },
    },
    rules: { 'probe/observe': 'error' },
  });
  expect(messages).toEqual([]);
  return seen;
}

/** A rule reporting every `Lit` whose value is exactly `x`, so its location can be read back. */
function reportX(code: string): LinterNS.LintMessage[] {
  return verifyShell(code, {
    plugins: {
      probe: {
        rules: {
          x: {
            create: (context: {
              report: (descriptor: { node: ShellNode; message: string }) => void;
            }) => ({
              Lit(node: ShellNodeOf<'Lit'>) {
                if (node.value === 'x') {
                  context.report({ node, message: 'x' });
                }
              },
            }),
          },
        },
      },
    },
    rules: { 'probe/x': 'error' },
  });
}

/** Reports every `CallExpr` as `<id>:<line>`, standing in for any rule that would report. */
function alwaysReport(id: string) {
  return {
    create(context: { report: (descriptor: { node: ShellNode; message: string }) => void }) {
      return {
        CallExpr(node: ShellNode) {
          context.report({ node, message: `${id}:${String(node.loc.start.line)}` });
        },
      };
    },
  };
}

/** Lines `probe/a` and `probe/b` reported on after inline directives were applied. */
function reportedLines(code: string): { a: number[]; b: number[] } {
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { a: alwaysReport('a'), b: alwaysReport('b') } } },
    rules: { 'probe/a': 'error', 'probe/b': 'error' },
  });
  const lines = (id: string): number[] =>
    messages
      .filter((message) => message.message.startsWith(`${id}:`))
      .map((message) => Number(message.message.slice(id.length + 1)));
  return { a: lines('a'), b: lines('b') };
}

describe('projection plans keep the view unchanged (#112 criterion 1)', () => {
  it('projects fields in schema order, then type, range and loc, with source spans', () => {
    // e c h o _ $ { a : - x y } _ # _ n o t e \n
    // 0 1 2 3 4 5 6 7 8 9 ...    13 14       20
    const seen = observe('echo ${a:-xy} # note\n', ['CallExpr', 'Expansion', 'Comment']);
    expect(seen).toEqual([
      {
        type: 'CallExpr',
        keys: ['args', 'assigns', 'type', 'range', 'loc'],
        range: [0, 13],
        loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 14 } },
      },
      // `Expansion` is an auxiliary record: its span is the extent of its `word` child, `xy`.
      {
        type: 'Expansion',
        keys: ['op', 'word', 'type', 'range', 'loc'],
        range: [10, 12],
        loc: { start: { line: 1, column: 11 }, end: { line: 1, column: 13 } },
      },
      {
        type: 'Comment',
        keys: ['text', 'type', 'range', 'loc'],
        range: [14, 20],
        loc: { start: { line: 1, column: 15 }, end: { line: 1, column: 21 } },
      },
    ]);
  });

  it('omits a nil single child, keeps a nil slice as an empty array, and decodes text', () => {
    const parsed = parseWithPositionsSync('echo\n', { KeepComments: true });
    const root = adaptSyntaxFile(parsed.File, 'echo\n', parsed.Positions);
    expect(Object.keys(root)).toEqual(['last', 'name', 'stmts', 'type', 'range', 'loc']);
    const [stmt] = root.stmts;
    // `Stmt` with no redirections or comments: nil slices become [].
    expect(stmt.comments).toEqual([]);
    expect(stmt.redirs).toEqual([]);
    const call = stmt.cmd;
    if (call?.type !== 'CallExpr') throw new Error('expected a CallExpr');
    expect(call.assigns).toEqual([]);
    const word = call.args[0];
    const lit = word.parts[0];
    expect(lit).toEqual({
      value: 'echo',
      type: 'Lit',
      range: [0, 4],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 5 } },
    });
    // A `${a}` with no expansion operator has a nil `Exp`: the key is absent, not null.
    const paramSource = 'echo ${a}\n';
    const paramParse = parseWithPositionsSync(paramSource, { KeepComments: true });
    const paramRoot = adaptSyntaxFile(paramParse.File, paramSource, paramParse.Positions);
    const params: ShellNode[] = [];
    walkShell(paramRoot, (node) => {
      if (node.type === 'ParamExp') {
        params.push(node);
      }
    });
    expect(params).toHaveLength(1);
    expect(params[0]).not.toHaveProperty('exp');
  });
});

describe('the coordinate table places diagnostics on UTF-16 boundaries (#112 criterion 2)', () => {
  it('locates a node after a 4-byte emoji and a CRLF line ending', () => {
    // Line 1 is `echo 🎉 \r\n`: 5 + 2 (emoji units) + 1 + 2 = 10 code units,
    // so `x` starts line 2 at index 10, column 1.
    expect(reportX('echo 🎉 \r\nx y\r\n')).toMatchObject([
      { message: 'x', line: 2, column: 1, endLine: 2, endColumn: 2 },
    ]);
  });
  // A lone surrogate never reaches the table through the Linter: sh-ast rejects
  // such source as a parse error. `source-coordinates.test.ts` covers it directly.
});

describe('comments are captured during projection (#112 criterion 3)', () => {
  const source = sh`# first
echo one # second
f() {
  # third
  echo two
}
`;

  it('records every comment view while projecting, without walking the tree again', () => {
    const parsed = parseWithPositionsSync(source, { KeepComments: true });
    const root = adaptSyntaxFile(parsed.File, source, parsed.Positions);
    const texts = (projectedComments(root) ?? []).map((comment) => comment.text);
    expect(texts.sort()).toEqual([' first', ' second', ' third']);
    expect(vi.mocked(walkShell)).not.toHaveBeenCalled();
  });

  it('applies inline directives through a real Linter with no comment-collecting walk', () => {
    const lines = reportedLines(sh`echo one
# eslint-disable-next-line probe/a
echo two
`);
    expect(lines).toEqual({ a: [1], b: [1, 3] });
    expect(vi.mocked(walkShell)).not.toHaveBeenCalled();
  });

  it('still finds comments in a tree that was not built by the parser', () => {
    const comment: ShellComment = {
      text: ' eslint-disable-next-line probe/a',
      type: 'Comment',
      range: [0, 34],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 35 } },
    };
    const ast: ShellFile = {
      type: 'File',
      name: '',
      stmts: [],
      last: [comment],
      range: [0, 35],
      loc: { start: { line: 1, column: 1 }, end: { line: 2, column: 1 } },
    };
    expect(projectedComments(ast)).toBeUndefined();
    const sourceCode = new ShellSourceCode({
      text: '# eslint-disable-next-line probe/a\n',
      ast,
    });
    expect(sourceCode.getInlineConfigNodes()).toEqual([comment]);
    expect(vi.mocked(walkShell)).toHaveBeenCalledTimes(1);
  });
});

describe('directive order is unchanged (#112 criterion 4)', () => {
  it('applies disable/enable and disable-next-line interleaved with ordinary comments', () => {
    const code = sh`# setup notes
# eslint-disable probe/a
echo two
# an ordinary comment between directives
# eslint-enable probe/a
echo six # trailing note
# eslint-disable-next-line probe/b -- reason
echo eight
echo nine # eslint-disable-line probe/a
# closing note
`;
    // probe/a is off for lines 3–4 and on line 9; probe/b is off on line 8.
    expect(reportedLines(code)).toEqual({ a: [6, 8], b: [3, 6, 9] });
  });

  it('applies repeated inline rule config in source order, not projection order', () => {
    // `File` lists `Last` (comments after the final statement) before `Stmts` in the
    // sh-ast schema, so projection reaches the line-3 comment before the line-1
    // comment. ESLint applies the first inline config for a rule and reports any
    // later one as ignored, so source order means line 1 (`off`) applies and
    // line 3 is the one reported.
    const code = sh`# eslint probe/a: off
echo two
# eslint probe/a: error
`;
    const parsed = parseWithPositionsSync(code, { KeepComments: true });
    const ast = adaptSyntaxFile(parsed.File, code, parsed.Positions);
    expect(projectedComments(ast)?.map((comment) => comment.text)).toEqual([
      ' eslint probe/a: error',
      ' eslint probe/a: off',
    ]);
    const sourceCode = new ShellSourceCode({ text: code, ast });
    expect(sourceCode.getInlineConfigNodes().map((comment) => comment.text)).toEqual([
      ' eslint probe/a: off',
      ' eslint probe/a: error',
    ]);
    expect(reportedLines(code)).toEqual({ a: [], b: [2] });
    const ignored = verifyShell(code, {
      plugins: { probe: { rules: { a: alwaysReport('a') } } },
      rules: { 'probe/a': 'error' },
    });
    expect(ignored).toMatchObject([
      {
        ruleId: null,
        line: 3,
        message:
          'Rule "probe/a" is already configured by another configuration comment in the preceding code. This configuration is ignored.',
      },
    ]);
  });
});
