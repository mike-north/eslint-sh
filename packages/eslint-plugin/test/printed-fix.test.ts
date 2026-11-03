/**
 * Printed fixes edit an independent copy of the original syntax
 * (`ShellSourceCode#getEditableSyntax`) and print it into a fix
 * (`ShellSourceCode#getPrintedReplacement`). These real ESLint cases run the
 * example rule in `fixtures/printed-fix-rule.ts`, distinguish whole-file
 * regeneration from range replacement, and retain source-bound lint
 * observations across the edit/print operation.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/110
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import * as syntax from '../src/syntax/index.js';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile, syntaxForNode } from '../src/language/syntax-view.js';
import { createPrintedFixRule } from './fixtures/printed-fix-rule.js';

/** The format word is deliberately distinct from the only editable argument. */
const minimalSource = "printf '%s\\n' 'old 🎉'\n";

/** An actual language configuration runs the same example rule used by installed candidate probes. */
function configuration(
  scope: 'file' | 'word',
  observe?: Parameters<typeof createPrintedFixRule>[1],
) {
  return {
    files: ['**/*.sh'],
    plugins: {
      sh: shPlugin,
      printed: { rules: { replace: createPrintedFixRule(scope, observe) } },
    },
    language: 'sh/sh',
    rules: { 'printed/replace': 'error' as const },
  };
}

/** Literal resolution checks shell meaning independently from printer whitespace choices. */
function argumentsIn(source: string): string[][] {
  const calls: string[][] = [];
  syntax.walk(syntax.parseSync(source), (node) => {
    if (node?.Type === 'CallExpr') {
      calls.push(
        (node.Args ?? []).map((word) =>
          (word?.Parts ?? [])
            .map((part) => {
              if (part?.Type !== 'Lit' && part?.Type !== 'SglQuoted') {
                throw new Error('fixture requires literal words');
              }
              if (typeof part.Value !== 'string') {
                throw new Error('fixture requires textual values');
              }
              return part.Value;
            })
            .join(''),
        ),
      );
    }
    return true;
  });
  return calls;
}

describe('public parser capabilities required by a printed ESLint fix', () => {
  it('provides upstream traversal for selecting the editable syntax node', () => {
    expect(syntax).toHaveProperty('walk', expect.any(Function));
  });
  it('provides printing for the edited syntax tree', () => {
    expect(syntax).toHaveProperty('printSync', expect.any(Function));
  });
});

describe('criterion 3: the example rule is written on the printed-fix helpers', () => {
  const fixtureSource = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'printed-fix-rule.ts'),
    'utf8',
  );

  it('copies and prints with getEditableSyntax and getPrintedReplacement', () => {
    expect(fixtureSource).toContain('sourceCode.getEditableSyntax(');
    expect(fixtureSource).toContain('sourceCode.getPrintedReplacement(');
  });

  it('never re-parses, walks a second tree, or computes byte offsets', () => {
    expect(fixtureSource).not.toMatch(/\bparse(?:WithPositions)?Sync\b/);
    expect(fixtureSource).not.toMatch(/\bwalk\(/);
    expect(fixtureSource).not.toMatch(/TextEncoder|\.Offset\b|byteOffset/);
    expect(fixtureSource).not.toMatch(/\bprintSync\b/);
  });
});

describe('printed fixes through the real language adapter', () => {
  it('prints the entire edited File, replaces all source, reparses the intended command, and stabilizes', () => {
    const linter = new Linter();
    const config = configuration('file');
    const messages = linter.verify(minimalSource, config, { filename: 'whole.sh' });
    expect(messages).toHaveLength(1);
    expect(messages[0]?.fix).toEqual({
      range: [0, minimalSource.length],
      text: "printf '%s\\n' 'new 🎉'\n",
    });
    const fixed = linter.verifyAndFix(minimalSource, config, { filename: 'whole.sh' });
    expect(fixed).toMatchObject({ fixed: true, messages: [] });
    expect(argumentsIn(minimalSource)).toEqual([['printf', '%s\\n', 'old 🎉']]);
    expect(argumentsIn(fixed.output)).toEqual([['printf', '%s\\n', 'new 🎉']]);
    expect(linter.verifyAndFix(fixed.output, config, { filename: 'whole.sh' })).toEqual({
      fixed: false,
      messages: [],
      output: fixed.output,
    });
  });

  it('leaves original lint syntax, source ranges, parent lookup, and cached traversal unchanged', () => {
    let observedEdits = 0;
    const config = configuration(
      'file',
      ({ sourceCode, originalRoot, originalJson, originalSteps, editable }) => {
        observedEdits += 1;
        expect(sourceCode.ast).toBe(originalRoot);
        expect(JSON.stringify(sourceCode.ast)).toBe(originalJson);
        expect([...sourceCode.traverse()]).toEqual(originalSteps);
        expect([...sourceCode.traverse()][0]).toBe(originalSteps[0]);
        expect(sourceCode.getText()).toBe(minimalSource);
        const raw = syntaxForNode(sourceCode.ast);
        expect(editable.Type).toBe('File');
        expect(raw).not.toBe(editable);
        expect(JSON.stringify(editable)).toContain('new 🎉');
        expect(JSON.stringify(raw)).toContain('old 🎉');
        expect(JSON.stringify(raw)).not.toContain('new 🎉');
        const statement = sourceCode.ast.stmts.at(0);
        expect(statement).toBeDefined();
        if (statement) {
          expect(sourceCode.getParent(statement)).toBe(originalRoot);
        }
      },
    );
    expect(
      new Linter().verifyAndFix(minimalSource, config, { filename: 'isolation.sh' }).fixed,
    ).toBe(true);
    expect(observedEdits).toBe(1);
  });

  it('retains the original parse position snapshot when an editable copy is printed', () => {
    const original = syntax.parseWithPositionsSync(minimalSource, { KeepComments: true });
    const root = adaptSyntaxFile(original.File, minimalSource, original.Positions);
    const sourceCode = new ShellSourceCode({ ast: root, text: minimalSource });
    const beforeBounds = original.Positions.get(original.File);
    const beforeRaw = JSON.stringify(original.File);
    const beforeSteps = [...sourceCode.traverse()];
    const editable = sourceCode.getEditableSyntax(root);
    syntax.walk(editable, (node) => {
      if (node?.Type === 'SglQuoted' && node.Value === 'old 🎉') {
        node.Value = 'new 🎉';
      }
      return true;
    });
    expect(sourceCode.getPrintedReplacement(root, editable)).toEqual({
      range: [0, minimalSource.length],
      text: "printf '%s\\n' 'new 🎉'\n",
    });
    expect(original.Positions.get(original.File)).toEqual(beforeBounds);
    expect(original.Positions.get(editable)).toBeUndefined();
    expect(JSON.stringify(original.File)).toBe(beforeRaw);
    expect([...sourceCode.traverse()]).toEqual(beforeSteps);
    expect(sourceCode.getText()).toBe(minimalSource);
  });

  it.each([
    "# before 🎉\nprintf '%s\\n' 'old 🎉' # after 你好\n",
    "cat <<'EOF'\nold 🎉 is heredoc text\nEOF\nprintf '%s\\n' 'old 🎉'\n",
    "true && printf '%s\\n' 'old 🎉' | cat; echo done\n",
    "# 你好 e\u0301 🎉\r\nprintf '%s\\n' 'old 🎉'\r\n# after\r\n",
  ])(
    'prints only the selected Word and preserves every surrounding source byte in %j',
    (source) => {
      const linter = new Linter();
      const config = configuration('word');
      const start = source.indexOf("'old 🎉'");
      const end = start + "'old 🎉'".length;
      const messages = linter.verify(source, config, { filename: 'range.sh' });
      expect(messages).toHaveLength(1);
      expect(messages[0]?.fix).toEqual({ range: [start, end], text: "'new 🎉'" });
      const fixed = linter.verifyAndFix(source, config, { filename: 'range.sh' });
      expect(fixed).toEqual({
        fixed: true,
        messages: [],
        output: `${source.slice(0, start)}'new 🎉'${source.slice(end)}`,
      });
      expect(Buffer.from(fixed.output.slice(0, start))).toEqual(
        Buffer.from(source.slice(0, start)),
      );
      expect(Buffer.from(fixed.output.slice(start + "'new 🎉'".length))).toEqual(
        Buffer.from(source.slice(end)),
      );
      const calls = argumentsIn(fixed.output);
      expect(calls.filter((args) => args[0] === 'printf')).toEqual([['printf', '%s\\n', 'new 🎉']]);
      expect(linter.verifyAndFix(fixed.output, config, { filename: 'range.sh' })).toEqual({
        fixed: false,
        messages: [],
        output: fixed.output,
      });
    },
  );

  it('does not apply a printed Word to an unrelated identical quoted argument', () => {
    const source = "echo 'old 🎉'; printf '%s\\n' 'old 🎉'\n";
    const config = configuration('word');
    const linter = new Linter();
    const messages = linter.verify(source, config, { filename: 'identity.sh' });
    const start = source.lastIndexOf("'old 🎉'");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.fix).toEqual({
      range: [start, start + "'old 🎉'".length],
      text: "'new 🎉'",
    });
    expect(linter.verifyAndFix(source, config, { filename: 'identity.sh' })).toEqual({
      fixed: true,
      messages: [],
      output: "echo 'old 🎉'; printf '%s\\n' 'new 🎉'\n",
    });
  });

  it('does not rewrite an already-correct command or an unrelated quoted value', () => {
    const source = "printf '%s\\n' 'new 🎉'\necho 'old 🎉'\n";
    expect(
      new Linter().verifyAndFix(source, configuration('file'), { filename: 'clean.sh' }),
    ).toEqual({ fixed: false, messages: [], output: source });
  });
});
