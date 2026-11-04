/**
 * Issue #189, criterion 6: the README's "Writing your own rules" example is
 * working code. The test takes the README's own `js` fence from that section,
 * points its `@eslint-sh/eslint-plugin` import at this package's built entry
 * point (the module a consumer's import resolves to), loads it, and lints
 * with the rule it exports through a real `eslint` `Linter`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import { afterAll, describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const readme = readFileSync(join(packageDir, 'README.md'), 'utf8');

/** The first `js` fence after the "Writing your own rules" heading. */
function readmeRuleFence(): string {
  const section = readme.slice(readme.indexOf('## Writing your own rules'));
  return /```js\n([\s\S]*?)```/u.exec(section)?.[1] ?? '';
}

const tempDir = mkdtempSync(join(tmpdir(), 'readme-rule-'));
afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

/** Writes the fence to a module whose import names the built entry point, and loads it. */
async function loadReadmeRule(): Promise<Rule.RuleModule> {
  const entry = pathToFileURL(join(packageDir, 'dist', 'index.js')).href;
  const source = readmeRuleFence().replace("'@eslint-sh/eslint-plugin'", JSON.stringify(entry));
  const file = join(tempDir, 'readme-rule.mjs');
  writeFileSync(file, source);
  return ((await import(pathToFileURL(file).href)) as { default: Rule.RuleModule }).default;
}

describe("the README's rule example (issue #189, criterion 6)", () => {
  it('imports defineShellRule from the package entry point', () => {
    expect(readmeRuleFence()).toContain(
      "import { defineShellRule } from '@eslint-sh/eslint-plugin';",
    );
  });

  it('declares meta.languages: ["sh/sh"] and reports eval, and only eval', async () => {
    const rule = await loadReadmeRule();
    expect(rule.meta?.languages).toEqual(['sh/sh']);

    const messages = new Linter().verify(
      'echo ok\neval "$cmd"\n',
      {
        files: ['**/*.sh'],
        plugins: { sh: shPlugin, 'my-rules': { rules: { 'no-eval': rule } } },
        language: 'sh/sh',
        rules: { 'my-rules/no-eval': 'error' },
      },
      { filename: 'test.sh' },
    );
    expect(messages.map((m) => [m.line, m.column, m.message])).toEqual([
      [2, 1, 'Avoid `eval`; it runs a string as code.'],
    ]);
  });
});
