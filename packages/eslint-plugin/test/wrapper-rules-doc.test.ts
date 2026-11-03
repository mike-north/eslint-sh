/**
 * Coverage for https://github.com/mike-north/eslint-sh/issues/99's proof:
 * `docs/wrapper-rules.md` documents `createWrapperRule`, and its rule-pack
 * example is the shipped file `docs/examples/audit-wrapper-pack.mjs`, run in
 * CI the way the custom-rule tutorial's example is.
 *
 * This suite asserts the page's `mjs` fence is byte-for-byte that file, then
 * imports the real file (through the package's own entry point, as a pack
 * would) and lints the page's `sh` sample with it, so the page's claims about
 * which lines report cannot drift from the code.
 *
 * @see ../docs/wrapper-rules.md
 * @see ../docs/examples/audit-wrapper-pack.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from '@eslint/core';
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

const docsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const page = readFileSync(join(docsDir, 'wrapper-rules.md'), 'utf8');
const exampleSource = readFileSync(
  join(docsDir, 'examples', 'audit-wrapper-pack.mjs'),
  'utf8',
).trimEnd();

// The shipped example is plain `.mjs` with no type declarations; asserting
// its shape here is a deliberate, one-time trust boundary.
const acme = ((await import('../docs/examples/audit-wrapper-pack.mjs')) as { default: Plugin })
  .default;

/** The bodies of every fence in the page with the given info string. */
function fences(info: string): string[] {
  const pattern = new RegExp(`\`\`\`${info}\\n([\\s\\S]*?)\\n\`\`\``, 'g');
  return [...page.matchAll(pattern)].map((match) => match[1]);
}

describe('docs/wrapper-rules.md', () => {
  it('quotes the shipped example file verbatim in its one `mjs` fence', () => {
    expect(fences('mjs')).toEqual([exampleSource]);
  });

  it('documents the factory signature and the message id', () => {
    expect(page).toContain(
      'function createWrapperRule(config: WrapperRuleConfig): RuleDefinition;',
    );
    expect(page).toContain('readonly wrapper: string | WrapperSpec;');
    expect(page).toContain('`unwrappedCommand`');
  });

  it('reports exactly the lines its sample says are reported', () => {
    const [sample] = fences('sh');
    const messages = verifyShell(`${sample}\n`, {
      plugins: { acme },
      rules: { 'acme/require-audit': 'error' },
    });
    expect(messages.map(({ line, message }) => ({ line, message }))).toEqual([
      { line: 1, message: '`kubectl` must be run through `audit-run`.' },
      { line: 2, message: '`terraform apply` must be run through `audit-run`.' },
    ]);
  });
});
