/**
 * Criterion 3 of https://github.com/mike-north/eslint-sh/issues/23: every
 * recipe in `docs/selectors.md` is exercised here with its selector copied
 * verbatim (not paraphrased or re-typed with different quoting/spacing), so
 * a future change to `matchesSelectorClass` or `ShellSourceCode.traverse()`
 * that breaks a documented recipe fails this suite rather than silently
 * rotting the cookbook.
 *
 * @see ../docs/selectors.md — the rendered cookbook these tests back
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects"
 */
import { describe, expect, it } from 'vitest';
import type { ShellNode as ShNode } from '../src/index.js';
import { verifyShell } from './helpers.js';

function typeReportingRule(selector: string) {
  return {
    create(context: { report: (descriptor: { node: ShNode; message: string }) => void }) {
      return {
        [selector](node: ShNode) {
          context.report({ node, message: node.type });
        },
      };
    },
  };
}

function verifyWithSelector(code: string, selector: string) {
  return verifyShell(code, {
    plugins: { probe: { rules: { probe: typeReportingRule(selector) } } },
    rules: { 'probe/probe': 'error' },
  });
}

describe('selector cookbook (docs/selectors.md) — criterion 3', () => {
  it('matches the first command-word part by syntax', () => {
    const selector = "CallExpr[args.0.parts.0.value='jq']";
    const fixture = 'jq . file.json\njq"$suffix"\n"jq" .\nenv jq .\necho not-jq\n';

    const messages = verifyWithSelector(fixture, selector);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages.map((message) => [message.line, message.message])).toEqual([
      [1, 'CallExpr'],
      [2, 'CallExpr'],
    ]);
  });

  it('"Match every command nested inside a function" matches both calls in the function body', () => {
    const selector = ':function :command';
    const fixture = 'deploy() { echo hi; jq . f; }\n';

    const messages = verifyWithSelector(fixture, selector);

    expect(messages.some((m) => m.fatal)).toBe(false);
    // deploy()'s body has two CallExpr statements: `echo hi` and `jq . f`.
    expect(messages).toHaveLength(2);
    expect(messages.every((m) => m.message === 'CallExpr')).toBe(true);
  });

  it('"Match every command nested inside a conditional" matches the condition and the branch body', () => {
    const selector = ':conditional :command';
    const fixture = 'if true; then echo hi; fi\n';

    const messages = verifyWithSelector(fixture, selector);

    expect(messages.some((m) => m.fatal)).toBe(false);
    // `true` (the condition) and `echo hi` (the then-branch) are both
    // CallExpr descendants of the IfClause.
    expect(messages).toHaveLength(2);
    expect(messages.every((m) => m.message === 'CallExpr')).toBe(true);
  });

  it('"Match unquoted expansions" matches $foo but not the "$bar" inside double quotes', () => {
    const selector = ':expansion:not(DblQuoted :expansion)';
    const fixture = 'echo $foo "$bar"\n';

    const messages = verifyWithSelector(fixture, selector);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toBe('ParamExp');
  });

  it('"Match a function declaration by name" matches only the named function', () => {
    const selector = "FuncDecl[name.value='deploy']";
    const fixture = 'deploy() { echo hi; }\ncleanup() { echo bye; }\n';

    const messages = verifyWithSelector(fixture, selector);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toBe('FuncDecl');
  });

  it('"Match any of the six launch classes at once" reports at least one node from each class', () => {
    const selector = ':command, :loop, :conditional, :expansion, :quoted, :function';
    const fixture = [
      'deploy() {',
      '  if true; then',
      '    jq \'.\' "$file"',
      '  fi',
      '  for i in 1 2 3; do',
      '    :',
      '  done',
      '}',
      '',
    ].join('\n');

    const messages = verifyWithSelector(fixture, selector);

    expect(messages.some((m) => m.fatal)).toBe(false);
    const matchedTypes = new Set(messages.map((m) => m.message));

    // One representative node type per launch class — proves the combined
    // selector reaches all six categories in a single pass, not just one.
    expect(matchedTypes).toContain('CallExpr'); // :command
    expect(matchedTypes).toContain('ForClause'); // :loop
    expect(matchedTypes).toContain('IfClause'); // :conditional
    expect(matchedTypes).toContain('ParamExp'); // :expansion
    expect(matchedTypes.has('SglQuoted') || matchedTypes.has('DblQuoted')).toBe(true); // :quoted
    expect(matchedTypes).toContain('FuncDecl'); // :function
  });
});
