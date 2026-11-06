/** Public rule helpers keep upstream resource/printing errors, including object identity and cause. */
import { parseWithPositionsSync, PrintError, printSync } from 'sh-ast';
import { enumerateCommands, ShAnalyzeMaxDepthError } from 'sh-ast/analyze';
import { expect, it, vi } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';

vi.mock('sh-ast/analyze', async (original) => {
  const module = await original<typeof import('sh-ast/analyze')>();
  return { ...module, enumerateCommands: vi.fn(module.enumerateCommands) };
});
vi.mock('sh-ast', async (original) => {
  const module = await original<typeof import('sh-ast')>();
  return { ...module, printSync: vi.fn(module.printSync) };
});

/** A normal parsed file establishes valid associations before a dependency refuses further work. */
function sourceCode(): ShellSourceCode {
  const text = 'echo 日本語\n';
  const parsed = parseWithPositionsSync(text);
  return new ShellSourceCode({ text, ast: adaptSyntaxFile(parsed.File, text, parsed.Positions) });
}

it('propagates the same analysis-depth error through the command-site entry point', () => {
  const source = sourceCode();
  const original = new ShAnalyzeMaxDepthError(500);
  vi.mocked(enumerateCommands).mockImplementationOnce(() => {
    throw original;
  });
  try {
    source.getCommandSites();
    throw new Error('Expected resource refusal');
  } catch (error) {
    expect(error).toBe(original);
    expect(error).toHaveProperty('code', 'SH_AST_ANALYZE_MAX_DEPTH');
  }
});

it('propagates the same printer error through printed replacement', () => {
  const source = sourceCode();
  const original = new PrintError('invalid printer options');
  vi.mocked(printSync).mockImplementationOnce(() => {
    throw original;
  });
  try {
    source.getPrintedReplacement(source.ast, source.getEditableSyntax(source.ast));
    throw new Error('Expected printer refusal');
  } catch (error) {
    expect(error).toBe(original);
    expect(error).toHaveProperty('code', 'SH_AST_SYNTAX_PRINT');
  }
});
