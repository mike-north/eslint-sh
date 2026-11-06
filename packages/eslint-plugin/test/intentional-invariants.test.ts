/** Deliberate invariant guards remain identifiable even when bad records reach internal adapters. */
import { parseWithPositionsSync } from 'sh-ast';
import type { File, PositionSnapshot } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { sourceCodeFor } from './declaration-convention-harness.js';
import type { ShellNodeOf } from '../src/language/syntax-view.js';

/** Preserves the thrown object for prototype and stable-code assertions. */
function failure(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('Expected rejection');
}

describe('projection guards', () => {
  it.each([
    [
      'missing snapshot',
      () => {
        const p = parseWithPositionsSync('echo hi\n');
        return adaptSyntaxFile(p.File, 'echo hi\n', undefined as unknown as PositionSnapshot);
      },
    ],
    [
      'non-record syntax',
      () => {
        const p = parseWithPositionsSync('echo hi\n');
        return adaptSyntaxFile(null as unknown as File, 'echo hi\n', p.Positions);
      },
    ],
    [
      'unknown syntax type',
      () => {
        const p = parseWithPositionsSync('echo hi\n');
        return adaptSyntaxFile({ Type: 'Unknown' } as unknown as File, 'echo hi\n', p.Positions);
      },
    ],
    [
      'missing observation',
      () => {
        const p = parseWithPositionsSync('echo hi\n');
        return adaptSyntaxFile(p.File, 'echo hi\n', { get: () => undefined });
      },
    ],
    [
      'non-slice child',
      () => {
        const p = parseWithPositionsSync('echo hi\n');
        p.File.Stmts = 42 as unknown as File['Stmts'];
        return adaptSyntaxFile(p.File, 'echo hi\n', p.Positions);
      },
    ],
    [
      'non-Go string',
      () => {
        const p = parseWithPositionsSync('echo hi\n');
        p.File.Name = 42 as unknown as string;
        return adaptSyntaxFile(p.File, 'echo hi\n', p.Positions);
      },
    ],
    [
      'non-File root',
      () => {
        const p = parseWithPositionsSync('echo hi\n');
        return adaptSyntaxFile(p.File.Stmts?.[0] as unknown as File, 'echo hi\n', p.Positions);
      },
    ],
  ] as const)('identifies %s', (_, run) => {
    const error = failure(run);
    expect(error).toBeInstanceOf(TypeError);
    if (error instanceof Error) expect(error.constructor).toBe(TypeError);
    expect(error).toHaveProperty('code', 'ESLINT_SH_SYNTAX_VIEW');
  });
});

it('identifies a fabricated Word without treating it as an unresolved word', () => {
  const error = failure(() =>
    sourceCodeFor('echo hi\n').resolveWord({ type: 'Word' } as ShellNodeOf<'Word'>),
  );
  expect(error).toBeInstanceOf(TypeError);
  if (error instanceof Error) expect(error.constructor).toBe(TypeError);
  expect(error).toHaveProperty('code', 'ESLINT_SH_WORD_NODE');
});

it('identifies source API argument shapes and content-preservation refusals', () => {
  const text = 'echo hi\n';
  const p = parseWithPositionsSync(text);
  const source = new ShellSourceCode({ text, ast: adaptSyntaxFile(p.File, text, p.Positions) });
  for (const [run, code] of [
    [() => source.getLocFromIndex('1' as unknown as number), 'ESLINT_SH_SOURCE_INDEX'],
    [
      () => source.getIndexFromLoc(null as unknown as { line: number; column: number }),
      'ESLINT_SH_SOURCE_LOCATION',
    ],
    [
      () =>
        source.getPrintedReplacement(source.ast, {
          ...p.File,
          Name: '',
          Stmts: [
            {
              ...p.File.Stmts?.[0],
              Type: 'Stmt',
              Cmd: {
                Type: 'CallExpr',
                Args: [{ Type: 'Word', Parts: [{ Type: 'Lit', Value: 'x\v' }] }],
              },
            },
          ],
        } as File),
      'ESLINT_SH_PRINT_UNSAFE_TEXT',
    ],
  ] as const) {
    const error = failure(run);
    expect(error).toBeInstanceOf(TypeError);
    if (error instanceof Error) expect(error.constructor).toBe(TypeError);
    expect(error).toHaveProperty('code', code);
  }
});
