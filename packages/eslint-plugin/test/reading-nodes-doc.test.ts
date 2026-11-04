/**
 * Issue #203, criterion 5: the "Reading nodes" page shows reading lint-view
 * nodes with one real example rule, and that rule is run here.
 *
 * - the page's code fence is byte-for-byte the shipped example file, so the
 *   page cannot drift from the code it shows;
 * - the example type-checks against the package's published declarations, so
 *   the typed reads the page describes (narrowing, `args`, `parts`, the
 *   optional `param`, and `node.range` in a fixer) compile as written;
 * - the example reports and fixes exactly what the page says, through a real
 *   `eslint` `Linter`.
 *
 * Expected values are written out by hand from the source text.
 *
 * @see ../docs/reading-nodes.md — the page this suite backs
 * @see ../docs/examples/no-unquoted-rm-variable-rule.ts — the shipped example
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import type { Linter as LinterNS, Rule } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import { typeFixtureDiagnostics } from './type-fixture.js';

const docsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const page = readFileSync(join(docsDir, 'reading-nodes.md'), 'utf8');
const exampleSource = readFileSync(
  join(docsDir, 'examples', 'no-unquoted-rm-variable-rule.ts'),
  'utf8',
).trimEnd();
const exampleModule = (await import('../docs/examples/no-unquoted-rm-variable-rule.js')) as {
  default: Rule.RuleModule;
};

/** A flat config that enables the example as `my-rules/no-unquoted-rm-variable`. */
const config = [
  {
    files: ['**/*.sh'],
    plugins: {
      sh: shPlugin,
      'my-rules': { rules: { 'no-unquoted-rm-variable': exampleModule.default } },
    },
    language: 'sh/sh',
    rules: { 'my-rules/no-unquoted-rm-variable': 'error' },
  },
] as LinterNS.Config[];

describe('the "Reading nodes" example (issue #203, criterion 5)', () => {
  it("the page's ts fence is byte-for-byte identical to docs/examples/no-unquoted-rm-variable-rule.ts", () => {
    const fence = /```ts\n(\/\*\*[\s\S]*?)\n```/u.exec(page)?.[1];
    expect(fence).toBe(exampleSource);
  });

  it(
    'type-checks against the published declarations with no diagnostics',
    { timeout: 60_000 },
    () => {
      expect(typeFixtureDiagnostics('../../docs/examples/no-unquoted-rm-variable-rule.ts')).toEqual(
        [],
      );
    },
  );

  it('reports only the lone unquoted variable, as the page says', () => {
    expect(page).toContain('For `rm -rf $dir "$kept" ${base}/x` it reports only `$dir`');
    const messages = new Linter().verify('rm -rf $dir "$kept" ${base}/x\n', config, {
      filename: 'test.sh',
    });
    expect(messages.map((m) => [m.line, m.column, m.endLine, m.endColumn, m.message])).toEqual([
      [1, 8, 1, 12, 'Quote `$dir`: unquoted, it is split and globbed before `rm` runs.'],
    ]);
  });

  it('fixes it with node.range, producing the output the page shows', () => {
    expect(page).toContain('Its fix produces `rm -rf "$dir" "$kept" ${base}/x`');
    const result = new Linter().verifyAndFix('rm -rf $dir "$kept" ${base}/x\n', config, {
      filename: 'test.sh',
    });
    expect(result.output).toBe('rm -rf "$dir" "$kept" ${base}/x\n');
    expect(result.messages).toEqual([]);
  });

  it('leaves other commands and already-quoted variables alone', () => {
    expect(
      new Linter().verify('ls $dir\nrm -rf "$dir" file\n', config, { filename: 'test.sh' }),
    ).toEqual([]);
  });

  it('reports each unquoted variable operand, with its own range', () => {
    const messages = new Linter().verify('rm $a $b\n', config, { filename: 'test.sh' });
    expect(messages.map((m) => [m.column, m.endColumn])).toEqual([
      [4, 6],
      [7, 9],
    ]);
  });
});
