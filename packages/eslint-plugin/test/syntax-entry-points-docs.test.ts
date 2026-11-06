/** Authoring guidance names the packages owning raw syntax and reusable analysis. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it.each(['../README.md', '../../eslint-sh/README.md', '../docs/custom-rule-tutorial.md'])(
  '%s documents direct syntax/analysis imports and opaque inventory limits',
  (relative) => {
    const text = readFileSync(new URL(relative, import.meta.url), 'utf8');
    expect(text).toContain("from 'sh-ast'");
    expect(text).toContain("from 'sh-analysis'");
    expect(text).toContain('getCommandInventory()');
    expect(text).toContain('uncertainties');
    expect(text).not.toMatch(/(?:@eslint-sh\/eslint-plugin|eslint-sh)\/syntax/);
  },
);
