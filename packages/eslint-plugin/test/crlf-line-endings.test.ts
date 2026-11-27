/**
 * CRLF input lints like its LF equivalent (issue #183).
 *
 * The parser treats only `\n` as a line break, so on CRLF input it keeps the
 * `\r` before it as part of whatever ends the line: an unbraced parameter
 * expansion or a word-final literal includes it in both its bounds and its
 * value (`ls $z\r\n` puts `$z` at `[3,6]`). sh-ast reports this faithfully and
 * leaves the adaptation to the consumer, so the language layer makes it once:
 * view ranges end before the `\r`, a view `Lit`/`Comment` value drops it, and
 * every static word resolution (`resolveWord`, `resolveWordText`,
 * `getCommandName`, `resolveInvokedCommand`, `getCommandInventory`) drops it.
 *
 * Each case pairs a CRLF fixture with the result its LF equivalent has.
 * Offsets and columns are counted by hand from the fixture text (1-based
 * columns, `endColumn` exclusive).
 *
 * @see https://github.com/mike-north/eslint-sh/issues/183
 */
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import { parseWithPositionsSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../src/index.js';
import type { ShellNodeOf } from '../src/index.js';
import type { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile, walkShell } from '../src/language/syntax-view.js';
import { verifyShell } from './helpers.js';

/** Every view node of `type` in `code`'s projection, in walk order, as `[type, range, value?]`. */
function viewNodes(code: string, type: string): unknown[][] {
  const parsed = parseWithPositionsSync(code, { KeepComments: true });
  const root = adaptSyntaxFile(parsed.File, code, parsed.Positions);
  const found: unknown[][] = [];
  walkShell(root, (node) => {
    if (node.type === type) {
      found.push(
        'value' in node
          ? [node.range, node.value]
          : 'text' in node
            ? [node.range, node.text]
            : [node.range],
      );
    }
  });
  return found;
}

/**
 * Runs `probe` on every `CallExpr` of `code` with the file's `ShellSourceCode`
 * and returns what it answered, in visit order.
 */
function probeCalls(
  code: string,
  probe: (sourceCode: ShellSourceCode, node: ShellNodeOf<'CallExpr'>) => unknown,
): unknown[] {
  const answers: unknown[] = [];
  const rule: Rule.RuleModule = {
    create: (context) => ({
      CallExpr: (node: unknown) => {
        answers.push(
          probe(context.sourceCode as unknown as ShellSourceCode, node as ShellNodeOf<'CallExpr'>),
        );
      },
    }),
  };
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { calls: rule } } },
    rules: { 'probe/calls': 'error' },
  });
  expect(messages).toEqual([]);
  return answers;
}

/** Lints `code` with one plugin rule and the reference declaration convention bound. */
function lintRule(code: string, rule: string, options?: unknown): Linter.LintMessage[] {
  return new Linter().verify(
    code,
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin },
      language: 'sh/sh',
      settings: { sh: { declarationConvention: commentPragma } },
      rules: { [`sh/${rule}`]: options === undefined ? 'error' : ['error', options] },
    },
    { filename: 'test.sh' },
  );
}

describe('the lint view ends a line-final node before a CRLF carriage return', () => {
  it('ends an unbraced ParamExp and its Word before the `\\r` (LF: [3,5])', () => {
    expect(viewNodes('ls $z\r\n', 'ParamExp')).toEqual([[[3, 5]]]);
    expect(viewNodes('ls $z\r\n', 'Word')).toEqual([[[0, 2]], [[3, 5]]]);
  });

  it('ends a word-final Lit before the `\\r` and drops it from the value (LF: `ls` at [0,2])', () => {
    expect(viewNodes('ls\r\n', 'Lit')).toEqual([[[0, 2], 'ls']]);
  });

  it('ends a comment before the `\\r` and drops it from the text', () => {
    expect(viewNodes('# hi\r\nls\r\n', 'Comment')).toEqual([[[0, 4], ' hi']]);
  });

  it('leaves the range of a quoted string that spans the line break alone', () => {
    expect(viewNodes('echo "a\r\nb"\r\n', 'DblQuoted')).toEqual([[[5, 11]]]);
  });
});

describe('static word resolution drops a CRLF carriage return', () => {
  it('names the command `ls`, not `ls\\r` (getCommandName, resolveWordText)', () => {
    expect(
      probeCalls('ls\r\n', (sourceCode, node) => [
        sourceCode.getCommandName(node),
        sourceCode.resolveWordText(node.args[0]),
      ]),
    ).toEqual([['ls', 'ls']]);
  });

  it('follows a wrapper to `ls` on CRLF input (resolveInvokedCommand, getCommandSites)', () => {
    expect(
      probeCalls('sudo ls\r\n', (sourceCode, node) => {
        const resolution = sourceCode.resolveInvokedCommand(node);
        const site = sourceCode.getCommandInventory().commands[0];
        return [resolution?.effective, site.argv];
      }),
    ).toEqual([
      [
        { static: true, text: 'ls' },
        [
          { static: true, text: 'sudo' },
          { static: true, text: 'ls' },
        ],
      ],
    ]);
  });

  it("keeps a `\\r` that is the word's own text (`$'a\\r'`)", () => {
    expect(
      probeCalls("echo $'a\\r'\r\n", (sourceCode, node) =>
        sourceCode.resolveWordText(node.args[1]),
      ),
    ).toEqual(['a\r']);
  });
});

describe('rules lint CRLF input like its LF equivalent', () => {
  it('quote-expansions: `ls $z\\r\\n` reports `$z` at 1:4–1:6 and suggests `ls "$z"\\r\\n`', () => {
    const [message] = lintRule('ls $z\r\n', 'quote-expansions');
    expect(message).toMatchObject({
      message:
        'Unquoted `$z` undergoes field splitting on `IFS` and pathname expansion. Quote it unless the splitting is intended.',
      line: 1,
      column: 4,
      endLine: 1,
      endColumn: 6,
    });
    expect(message.suggestions?.map((s) => s.fix)).toEqual([{ range: [3, 5], text: '"$z"' }]);
  });

  it('quote-expansions: a multi-line `$(…)` prints its line break as `\\n`, not `\\r\\n`', () => {
    const [message] = lintRule('ls $(a\r\nb)\r\n', 'quote-expansions');
    expect(message.message).toBe(
      'Unquoted `$(a\nb)` undergoes field splitting on `IFS` and pathname expansion. Quote it unless the splitting is intended.',
    );
    expect(message.suggestions?.map((s) => [s.desc, s.fix])).toEqual([
      ['Wrap `$(a\nb)` in double quotes.', { range: [3, 10], text: '"$(a\r\nb)"' }],
    ]);
  });

  it('require-tty-guard: a multi-line `select` gets CRLF with comments shielding the new tokens', () => {
    const code = 'select d in a b; do\r\n  break\r\ndone\r\n';
    const [message] = lintRule(code, 'require-tty-guard');
    expect(message.suggestions?.map((s) => s.fix)).toEqual([
      {
        range: [0, 34],
        text: 'if [ -t 0 ]; then #\r\nselect d in a b; do\r\n  break\r\ndone #\r\nfi #',
      },
    ]);
  });

  it('no-secret-flags: `--password=x\\r\\n` reports 1:7–1:19, the LF span', () => {
    expect(lintRule('mysql --password=x\r\n', 'no-secret-flags')).toMatchObject([
      { line: 1, column: 7, endLine: 1, endColumn: 19 },
    ]);
  });

  it('no-secret-flags: `--password=\\r\\n` passes an empty value, as on LF, and is clean', () => {
    expect(lintRule('mysql --password=\r\n', 'no-secret-flags')).toEqual([]);
  });

  it('no-undeclared-commands: `# uses: ls` declares the `ls` that ends a CRLF line', () => {
    expect(lintRule('# uses: ls\r\nls\r\n', 'no-undeclared-commands')).toEqual([]);
  });

  it('no-unused-declarations: a declared `ls` used at a CRLF line end is used', () => {
    expect(lintRule('# uses: ls\r\nls\r\n', 'no-unused-declarations')).toEqual([]);
  });
});

it('require-shebang reports the CR appended to a bare interpreter path', () => {
  expect(lintRule('#!/bin/bash\r\necho ok\r\n', 'require-shebang')).toMatchObject([
    { messageId: 'unrecognizedInterpreter' },
  ]);
});
