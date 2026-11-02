/** The lint tree is a consumer projection; raw upstream identity and values stay available for analysis and editing. */
import { parseSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { adaptSyntaxFile, syntaxForNode, walkShell } from '../src/language/syntax-view.js';

describe('consumer syntax projection', () => {
  it('keeps raw identity separate from UTF-16 view fields and does not mutate syntax', () => {
    const source = 'echo "🎉" 你好\n';
    const raw = parseSync(source, { KeepComments: true });
    const before = JSON.stringify(raw);
    const view = adaptSyntaxFile(raw, source);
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
    const raw = parseSync(source, { KeepComments: true });
    const view = adaptSyntaxFile(raw, source);
    expect(view.range).toEqual([0, source.length]);
    expect(view.stmts).toEqual([]);
    expect(syntaxForNode(view)).toBe(raw);
  });

  it('adapts auxiliary records explicitly while keeping their actual child nodes reachable', () => {
    const source = 'echo ${name:-fallback} ${name:1:2}\n';
    const view = adaptSyntaxFile(parseSync(source), source);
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
