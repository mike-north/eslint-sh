/** The lint tree is a consumer projection; raw upstream identity and values stay available for analysis and editing. */
import { nodeEnd, nodePos, parseSync, parseWithPositionsSync } from 'sh-ast';
import type { Node } from 'sh-ast';
import { describe, expect, it, vi } from 'vitest';
import { adaptSyntaxFile, syntaxForNode, walkShell } from '../src/language/syntax-view.js';

describe('consumer syntax projection', () => {
  it('requires the source position snapshot instead of silently invoking live bounds', () => {
    const source = 'echo target\n';
    const raw = parseSync(source);
    expect(() => {
      Reflect.apply(adaptSyntaxFile, undefined, [raw, source]);
    }).toThrow('source position snapshot');
  });

  it('rejects a node absent from the supplied snapshot rather than querying current syntax', () => {
    const source = 'echo target\n';
    const raw = parseSync(source);
    expect(() => adaptSyntaxFile(raw, source, { get: () => undefined })).toThrow(
      'position snapshot has no observation',
    );
  });

  it('looks up each real node once while retaining the original source spans', () => {
    const source = 'echo target\n';
    const raw = parseSync(source);
    const get = vi.fn((node: Node) => ({ Pos: nodePos(node), End: nodeEnd(node) }));
    const view = adaptSyntaxFile(raw, source, { get });
    // This fixture has one File, Stmt, CallExpr, two Words and two Lits.
    expect(get).toHaveBeenCalledTimes(7);
    expect(new Set(get.mock.calls.map(([node]) => node)).size).toBe(7);
    expect(view.range).toEqual([0, 11]);
  });

  it('keeps raw identity separate from UTF-16 view fields and does not mutate syntax', () => {
    const source = 'echo "🎉" 你好\n';
    const { File: raw, Positions: positions } = parseWithPositionsSync(source, {
      KeepComments: true,
    });
    const before = JSON.stringify(raw);
    const view = adaptSyntaxFile(raw, source, positions);
    expect(view.type).toBe('File');
    expect(syntaxForNode(view)).toBe(raw);
    const seen: string[] = [];
    walkShell(view, (node) => {
      if (node.type === 'Lit' && node.value === '你好') {
        seen.push(source.slice(...node.range));
        expect(node.range).toEqual([10, 12]);
        expect(node.loc.start).toEqual({ line: 1, column: 11 });
        expect(syntaxForNode(node)).toMatchObject({ Type: 'Lit', Value: '你好' });
      }
    });
    expect(seen).toEqual(['你好']);
    expect(JSON.stringify(raw)).toBe(before);
    expect(raw).not.toHaveProperty('range');
  });

  it('gives an empty file a consumer-owned full-source span without changing upstream invalid positions', () => {
    const source = ' \t\n';
    const { File: raw, Positions: positions } = parseWithPositionsSync(source, {
      KeepComments: true,
    });
    const view = adaptSyntaxFile(raw, source, positions);
    expect(view.range).toEqual([0, source.length]);
    expect(view.stmts).toEqual([]);
    expect(syntaxForNode(view)).toBe(raw);
  });

  it('adapts auxiliary records explicitly while keeping their actual child nodes reachable', () => {
    const source = 'echo ${name:-fallback} ${name:1:2}\n';
    const parsed = parseWithPositionsSync(source);
    const view = adaptSyntaxFile(parsed.File, source, parsed.Positions);
    const views: string[] = [];
    walkShell(view, (node) => {
      views.push(node.type);
      if (node.type === 'Expansion' || node.type === 'Slice') {
        expect(syntaxForNode(node)).toBeUndefined();
      }
    });
    expect(views).toContain('Expansion');
    expect(views).toContain('Slice');
    expect(views.filter((type) => type === 'Lit').length).toBeGreaterThan(3);
  });
});
