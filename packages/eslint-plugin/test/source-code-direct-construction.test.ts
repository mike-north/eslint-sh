/**
 * `ShellSourceCode` constructed directly, outside `ShellLanguage`'s pipeline
 * (as unit tests and tools do):
 *
 * - With no `dialect`, `dialect` is `"bash"`, the same default the language
 *   applies when `languageOptions.dialect` is unset.
 * - Before `traverse()` has run, `getParent` returns `undefined` for every
 *   node (its TSDoc), so `resolveWordText` has no grammar position to infer a
 *   context from and uses `resolveWord`'s conservative default. That default
 *   treats a `~` after an unquoted `:` as a tilde expansion (Bash §3.5.2, as
 *   in assignment values), so `a:~` is not static; once `traverse()` has
 *   recorded that the word is a `CallExpr` argument, the command-argument
 *   context applies and `a:~` is the literal text `a:~`.
 *
 * @see ../src/language/shell-source-code.ts — `dialect`, `getParent`,
 *   `resolveWordText`
 * @see ./source-code-helpers.test.ts — the helpers inside a real lint
 * @see https://www.gnu.org/software/bash/manual/html_node/Tilde-Expansion.html
 */
import { parseWithPositionsSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';
import type { ShellNode } from '../src/language/syntax-view.js';

/** Builds a `ShellSourceCode` for `source` with no language options at all. */
function sourceCodeFor(source: string): ShellSourceCode {
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  return new ShellSourceCode({
    text: source,
    ast: adaptSyntaxFile(parsed.File, source, parsed.Positions),
  });
}

describe('direct construction', () => {
  it('defaults dialect to "bash"', () => {
    expect(sourceCodeFor('echo hi\n').dialect).toBe('bash');
  });

  it('resolves a command argument with the conservative default until traverse() records its parent', () => {
    const sourceCode = sourceCodeFor('echo a:~\n');
    const stmt = sourceCode.ast.stmts[0] as unknown as { cmd: { args: ShellNode[] } };
    const [, word] = stmt.cmd.args as [ShellNode, ShellNode];

    expect(sourceCode.getParent(word)).toBeUndefined();
    expect(sourceCode.resolveWordText(word)).toBeNull();

    // Consume the traversal so every parent is recorded.
    expect([...sourceCode.traverse()].length).toBeGreaterThan(0);

    expect(sourceCode.getParent(word)).toBe(stmt.cmd);
    expect(sourceCode.resolveWordText(word)).toBe('a:~');
  });
});
