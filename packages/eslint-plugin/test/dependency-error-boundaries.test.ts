/** Public rule helpers keep upstream resource/printing errors, including object identity and cause. */
import { parseWithPositionsSync, PrintError, printSync, ShAstError } from 'sh-ast';
import {
  enumerateCommands,
  resolveWord as analyzeWord,
  ShAnalysisError,
  ShAnalyzeMaxDepthError,
  ShAnalyzeResourceError,
} from 'sh-analysis';
import { expect, it, vi } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';

vi.mock('sh-analysis', async (original) => {
  const module = await original<typeof import('sh-analysis')>();
  return {
    ...module,
    enumerateCommands: vi.fn(module.enumerateCommands),
    resolveWord: vi.fn(module.resolveWord),
  };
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
    source.getCommandInventory();
    throw new Error('Expected resource refusal');
  } catch (error) {
    expect(error).toBe(original);
    expect(error).toHaveProperty('code', 'SH_ANALYSIS_MAX_DEPTH');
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

it.each(['inventory', 'word'] as const)(
  'preserves the analysis-owned copy refusal and its exact cause through the %s helper',
  (entry) => {
    const source = sourceCode();
    const cause = new RangeError('Maximum call stack size exceeded');
    const original = new ShAnalyzeResourceError('brace-observation-copy', cause);
    expect(original).toBeInstanceOf(ShAnalysisError);
    expect(original).not.toBeInstanceOf(ShAstError);
    const call = source.ast.stmts[0]?.cmd;
    const word = call?.type === 'CallExpr' ? call.args.at(1) : undefined;
    if (word === undefined) {
      throw new Error('expected the parsed argument word');
    }
    const query =
      entry === 'inventory' ? () => source.getCommandInventory() : () => source.resolveWord(word);
    const refuse = (): never => {
      throw original;
    };
    if (entry === 'inventory') {
      vi.mocked(enumerateCommands).mockImplementationOnce(refuse);
    } else {
      vi.mocked(analyzeWord).mockImplementationOnce(refuse);
    }
    try {
      query();
      throw new Error('Expected the analysis copy refusal');
    } catch (error) {
      expect(error).toBe(original);
      expect(error).toHaveProperty('code', 'SH_ANALYSIS_RESOURCE');
      expect(error).toHaveProperty('operation', 'brace-observation-copy');
      expect(error).toHaveProperty('cause', cause);
    }
    expect(source.getCommandInventory().commands[0]?.argv0).toEqual({ static: true, text: 'echo' });
  },
);
