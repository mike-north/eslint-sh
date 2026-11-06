/**
 * The README's "Known parser gaps" table is executable documentation: every
 * valid Bash form it lists must still be rejected by the parser (so the
 * section does not outlive a parser fix unnoticed), and every workaround it
 * gives must parse (issue #195).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LangBash, parseWithPositionsSync, printSync, walk } from 'sh-ast';
import { describe, expect, it } from 'vitest';

const README = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'),
  'utf8',
);

/** Whether the parser accepts `code` as Bash. */
function parses(code: string): boolean {
  try {
    parseWithPositionsSync(code, { Variant: LangBash, Filename: 'gap.sh' });
    return true;
  } catch {
    return false;
  }
}

/** The (form, workaround) code-span pairs of the table, with Markdown's `\|` unescaped. */
function gapRows(): [string, string][] {
  const section = README.slice(README.indexOf('### Known parser gaps'));
  const rows = section
    .split('\n')
    .map((line) => /^\| `(.+?)`\s+\| `(.+?)`\s*\|$/u.exec(line))
    .filter((match) => match !== null)
    .map((match): [string, string] => [
      match[1].replaceAll('\\|', '|'),
      match[2].replaceAll('\\|', '|'),
    ]);
  return rows;
}

describe('README known parser gaps (issue #195)', () => {
  it('lists the remaining gaps', () => {
    expect(gapRows().map(([form]) => form)).toEqual([
      'x=$((a || b) | c)',
      'declare -A m=([a.b]=1)',
    ]);
  });

  it.each(gapRows())('rejects %s but parses its workaround %s', (form, workaround) => {
    expect(parses(form)).toBe(false);
    expect(parses(workaround)).toBe(true);
  });

  it.each(['x=(${y}[0])', 'x=(a[0])', 'x=(a${y}[0])', 'x=("${y}"[0])'])(
    'preserves %s as an array word rather than a keyed element',
    (source) => {
      const { File: file } = parseWithPositionsSync(source, { Variant: LangBash });
      const indexedElements: boolean[] = [];
      // A bracket suffix in an element word is glob syntax, not an implicit
      // [index]=value assignment. Parsing and printing must retain that word.
      walk(file, (node) => {
        if (node?.Type === 'ArrayElem') {
          indexedElements.push(node.Index !== null);
        }
        return true;
      });
      expect(indexedElements).toEqual([false]);
      expect(printSync(file)).toBe(`${source}\n`);
      expect(printSync(file, { KeepPadding: true })).toBe(`${source}\n`);
    },
  );

  it('describes the dotted-subscript gap as wider than the declare form', () => {
    for (const rejected of ['declare -A m; m[a.b]=1', 'echo ${m[a.b]}']) {
      expect(parses(rejected)).toBe(false);
    }
    for (const accepted of ['declare -A m; m["a.b"]=1', 'echo ${m["a.b"]}']) {
      expect(parses(accepted)).toBe(true);
    }
  });
});
