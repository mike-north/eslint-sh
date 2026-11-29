/** Real rule helpers preserve a binding transport refusal without corrupting reusable syntax or parser state. */
import { expect, it } from 'vitest';
import { defineShellRule } from '../src/index.js';
import type { ShellSourceCode } from '../src/index.js';
import { verifyShell } from './helpers.js';

it('propagates a binding inventory refusal without partial results or a fabricated syntax diagnostic, then reuses the parser', () => {
  const observed: { source: ShellSourceCode; syntax: string }[] = [];
  const probe = defineShellRule({
    meta: { type: 'problem', schema: [], messages: {} },
    create(context) {
      return {
        File(file) {
          const source = context.sourceCode;
          observed.push({ source, syntax: JSON.stringify(source.getSyntax(file)) });
          source.getCommandInventory();
        },
      };
    },
  });
  const options = {
    plugins: { probe: { rules: { inventory: probe } } },
    rules: { 'probe/inventory': 'error' },
  };
  // A shallow parsed literal can produce deeply nested brace records. This is a
  // transport limit, not invalid shell grammar or evidence for a partial inventory.
  const code = `printf "😀" ${'{a,'.repeat(300)}b${'}'.repeat(300)}\n`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let failure: unknown;
    try {
      verifyShell(code, options);
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({ name: 'ShInternalError', code: 'SH_AST_INTERNAL' });
    const refused = observed.at(-1);
    if (refused === undefined) throw new Error('the real rule helper did not run');
    expect(JSON.stringify(refused.source.getSyntax(refused.source.ast))).toBe(refused.syntax);
    expect(() => refused.source.getCommandInventory()).toThrow(
      expect.objectContaining({ name: 'ShInternalError', code: 'SH_AST_INTERNAL' }),
    );
    expect(verifyShell('echo alive\n', options)).toEqual([]);
  }
}, 15_000);
