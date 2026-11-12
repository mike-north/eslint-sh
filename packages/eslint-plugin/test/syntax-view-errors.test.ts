/**
 * `adaptSyntaxFile` refuses malformed or cyclic raw syntax records with a typed
 * error. The projection walks records with an explicit stack, so what matters
 * is that each defect is reported with the same text, and that the first
 * defect in schema order is the one reported.
 *
 * Messages are written by hand from the projection's documented refusals, and
 * the record shapes are mutations of a real parse of a short script.
 *
 * @see https://pkg.go.dev/mvdan.cc/sh/v3/syntax#File
 */
import { parseWithPositionsSync } from 'sh-ast';
import type { File } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';

const SOURCE = 'a\nb\n';

/** A snapshot answering every node with the whole source. */
const positions = {
  get: () => ({
    Pos: { Offset: 0, Line: 1, Col: 1, IsValid: true, IsRecovered: false, OffsetOverflow: false },
    End: {
      Offset: SOURCE.length,
      Line: 3,
      Col: 1,
      IsValid: true,
      IsRecovered: false,
      OffsetOverflow: false,
    },
  }),
};

/** A step into a raw record: a field name or a slice index. */
type Step = string | number;

/** A raw record graph the tests edit by path, so no test needs an untyped view of it. */
interface IRawFile {
  readonly file: Record<string, unknown>;
  /** The value at `path`. */
  get(path: readonly Step[]): unknown;
  /** Replaces the value at `path`. */
  set(path: readonly Step[], value: unknown): void;
}

/** A fresh, mutable copy of the real parse of `a` then `b`: File with two Stmts. */
function freshFile(): IRawFile {
  const file = structuredClone(parseWithPositionsSync(SOURCE).File) as unknown as Record<
    string,
    unknown
  >;
  const get = (path: readonly Step[]): unknown =>
    path.reduce<unknown>((value, step) => (value as Record<Step, unknown>)[step], file);
  return {
    file,
    get,
    set(path, value) {
      const holder = get(path.slice(0, -1)) as Record<Step, unknown>;
      holder[path[path.length - 1]] = value;
    },
  };
}

/** The error `adaptSyntaxFile` throws for `file`, with its code. */
function refusal(raw: IRawFile): { message: string; code: unknown } {
  try {
    adaptSyntaxFile(raw.file as unknown as File, SOURCE, positions);
  } catch (error) {
    const typed = error as Error & { code?: unknown };
    return { message: typed.message, code: typed.code };
  }
  throw new Error('expected adaptSyntaxFile to throw');
}

describe('adaptSyntaxFile on malformed records', () => {
  it('projects the unmodified parse (control)', () => {
    expect(adaptSyntaxFile(freshFile().file as unknown as File, SOURCE, positions).type).toBe(
      'File',
    );
  });

  it('refuses a missing child record', () => {
    const file = freshFile();
    file.set(['Stmts', 0, 'Cmd'], undefined);
    expect(refusal(file)).toEqual({
      message: 'shell view expected a known upstream syntax record',
      code: 'ESLINT_SH_SYNTAX_VIEW',
    });
  });

  it('refuses a record of an unknown type', () => {
    const file = freshFile();
    file.set(['Stmts', 1], { Type: 'NotARecord' });
    expect(refusal(file).message).toBe('shell view expected a known upstream syntax record');
  });

  it('refuses a record without a Type string', () => {
    const file = freshFile();
    file.set(['Stmts', 0], { Cmd: null });
    expect(refusal(file).message).toBe('shell view expected a known upstream syntax record');
  });

  it('refuses a slice field that is not an array', () => {
    const file = freshFile();
    file.set(['Stmts'], 'not a slice');
    expect(refusal(file)).toEqual({
      message: 'shell view expected File.Stmts to be a slice',
      code: 'ESLINT_SH_SYNTAX_VIEW',
    });
  });

  it('refuses a nested slice field that is not an array', () => {
    const file = freshFile();
    file.set(['Stmts', 0, 'Cmd', 'Args'], { length: 1 });
    expect(refusal(file).message).toBe('shell view expected CallExpr.Args to be a slice');
  });

  it('refuses a node the position snapshot has no observation for', () => {
    const file = freshFile();
    const second = file.get(['Stmts', 1]);
    const sparse = { get: (node: unknown) => (node === second ? undefined : positions.get()) };
    expect(() => adaptSyntaxFile(file.file as unknown as File, SOURCE, sparse as never)).toThrow(
      'shell position snapshot has no observation for Stmt',
    );
  });

  it('reports the first defect in schema order, not the last', () => {
    const file = freshFile();
    file.set(['Stmts', 0, 'Cmd'], undefined);
    file.set(['Stmts', 1, 'Cmd', 'Args'], 'x');
    expect(refusal(file).message).toBe('shell view expected a known upstream syntax record');
    const reversed = freshFile();
    reversed.set(['Stmts', 0, 'Cmd', 'Args'], 'x');
    reversed.set(['Stmts', 1, 'Cmd'], undefined);
    expect(refusal(reversed).message).toBe('shell view expected CallExpr.Args to be a slice');
  });
});

describe('adaptSyntaxFile on cyclic records (cycle must not hang)', () => {
  it('refuses a record that contains itself instead of looping forever', () => {
    const file = freshFile();
    file.set(['Stmts', 0, 'Cmd', 'Args', 0, 'Parts', 0], file.get(['Stmts', 0]));
    expect(refusal(file)).toEqual({
      message: 'shell view found a Word record that contains itself',
      code: 'ESLINT_SH_SYNTAX_VIEW',
    });
  });

  it('refuses a root that appears among its own statements', () => {
    const file = freshFile();
    (file.get(['Stmts']) as unknown[]).push(file.file);
    expect(refusal(file).message).toBe('shell view found a File record that contains itself');
  });

  it('still projects a record shared by two statements, which is a DAG and not a cycle', () => {
    const file = freshFile();
    file.set(['Stmts', 1], file.get(['Stmts', 0]));
    const view = adaptSyntaxFile(file.file as unknown as File, SOURCE, positions);
    expect(view.stmts).toHaveLength(2);
  });
});
