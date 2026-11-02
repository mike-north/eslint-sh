/**
 * The ESLint adapter must preserve observable lint behavior when its parser switches
 * to upstream-shaped byte positions and defaults. These assertions belong to the
 * real consumer, rather than a simulated ESLint harness in sh-ast.
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import { verifyShell } from './helpers.js';

/** A real fixer tests UTF-16 placement without assuming an upstream scalar field spelling. */
const replacementRule = {
  meta: { fixable: 'code' as const, schema: [] },
  create(context: {
    sourceCode: { getText(node: unknown): string };
    report(descriptor: {
      node: unknown;
      message: string;
      fix(fixer: { replaceText(node: unknown, text: string): unknown }): unknown;
    }): void;
  }) {
    return {
      Lit(node: unknown) {
        if (context.sourceCode.getText(node) === 'target') {
          context.report({
            node,
            message: 'replace target',
            fix: (fixer) => fixer.replaceText(node, 'fixed'),
          });
        }
      },
    };
  },
};

describe('faithful parser through the real language adapter', () => {
  it.each(['', ' \t\r\n', '# ordinary comment\n'])(
    'lints valid empty/comment-only source %j without a fatal error',
    (source) => {
      expect(verifyShell(source)).toEqual([]);
    },
  );

  it('converts raw byte diagnostics after emoji into the source UTF-16 column', () => {
    const messages = verifyShell('echo "🎉" "unterminated', { filename: 'unicode.sh' });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ fatal: true, line: 1, column: 11 });
    expect(messages[0]?.message).not.toMatch(/^unicode\.sh:\d+:\d+:/);
  });

  it('omits an overflowed upstream column prefix while retaining the exact source diagnostic', () => {
    const messages = verifyShell(`echo ${'a'.repeat(17000)} "unterminated`, {
      filename: 'long.sh',
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ fatal: true, line: 1, column: 17007 });
    expect(messages[0]?.message).toContain('reached EOF');
    expect(messages[0]?.message).not.toContain('long.sh:');
    expect(messages[0]?.message).not.toContain('1:?:');
  });

  it('fixes the exact UTF-16 range after emoji, CJK, and combining text while retaining CRLF', () => {
    const source = 'echo "🎉" 你好 e\u0301 "target"\r\n';
    const linter = new Linter();
    const configuration = {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin, probe: { rules: { replace: replacementRule } } },
      language: 'sh/sh',
      rules: { 'probe/replace': 'error' as const },
    };
    const diagnostics = linter.verify(source, configuration, { filename: 'fix.sh' });
    // UTF-16: echo+space=5, quoted emoji+space=5, CJK+space=3,
    // e+combining accent+space=3, opening quote=1; target occupies [17,23).
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.fix).toEqual({ range: [17, 23], text: 'fixed' });
    const result = linter.verifyAndFix(source, configuration, { filename: 'fix.sh' });
    expect(result.fixed).toBe(true);
    expect(result.output).toBe('echo "🎉" 你好 e\u0301 "fixed"\r\n');
    expect(result.messages).toEqual([]);
  });
});
