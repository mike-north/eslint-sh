/**
 * The printed-fix helpers (issue #110): `ShellSourceCode#getEditableSyntax`
 * returns an independent copy of a view node's original syntax, and
 * `ShellSourceCode#getPrintedReplacement` prints an edited copy into the range
 * and text of an ESLint fix. Every behavioral case runs through a real ESLint
 * `Linter` with an in-test rule, so the view nodes and source code are the
 * objects ESLint hands to rules, and fixes go through `verifyAndFix`.
 *
 * Expected fixes and outputs are written by hand from the source text and the
 * printer's documented formatting: `printSync` prints the edited node at column
 * 0, indents nested lines with tabs unless `Indent` is set, prints a `Stmt`
 * without its `;` terminator, and prints a `File` with a trailing newline
 * (sh-ast README, "Editing and printing"; `printSync` and `PrintOptions` docs).
 * 🎉 (U+1F389) is a surrogate pair in UTF-16 and 4 bytes in UTF-8, 你/好/前 are
 * 3 bytes, and the combining acute accent U+0301 is 2 bytes, so a byte offset
 * used as a string index would land in the wrong place after any of them.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/110
 * @see https://github.com/mike-north/sh-ast/tree/main/packages/sh-ast#editing-and-printing
 * @see https://pkg.go.dev/mvdan.cc/sh/v3/syntax#Printer.Print
 */
import { execFileSync } from 'node:child_process';
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import type { ShellNode, ShellSourceCode } from '../src/index.js';
import * as syntax from 'sh-ast';
import type { Node, PrintOptions } from 'sh-ast';

/** The context members an in-test rule uses. */
interface ITestContext {
  readonly sourceCode: ShellSourceCode;
  report(descriptor: {
    readonly node: ShellNode;
    readonly message: string;
    fix?(fixer: {
      replaceTextRange(range: readonly [number, number], text: string): unknown;
    }): unknown;
  }): void;
}

/** Visitors an in-test rule returns, keyed by selector. */
type Visitors = Record<string, (node: ShellNode) => void>;

/** A flat config that runs one in-test rule, `test/rule`, over shell files. */
function configWith(create: (context: ITestContext) => Visitors): LinterNS.Config {
  return {
    files: ['**/*.sh'],
    plugins: {
      sh: shPlugin,
      test: { rules: { rule: { meta: { fixable: 'code' as const, schema: [] }, create } } },
    },
    language: 'sh/sh',
    rules: { 'test/rule': 'error' },
  } as LinterNS.Config;
}

/** Lints `source` with the in-test rule and returns its messages. */
function verify(source: string, create: (context: ITestContext) => Visitors) {
  return new Linter().verify(source, configWith(create), { filename: 'test.sh' });
}

/** Lints and fixes `source` with the in-test rule. */
function fix(source: string, create: (context: ITestContext) => Visitors) {
  return new Linter().verifyAndFix(source, configWith(create), { filename: 'test.sh' });
}

/**
 * A rule that rewrites the text of single-quoted words: for every `Word` that
 * is exactly one `SglQuoted` part and that `select` accepts, it edits a copy
 * from `getEditableSyntax`, sets the quoted value to `edit(value)`, and reports
 * the fix from `getPrintedReplacement`.
 */
function quotedWordRule(
  edit: (value: string) => string,
  select: (word: ShellNode, sourceCode: ShellSourceCode) => boolean = () => true,
) {
  return (context: ITestContext): Visitors => ({
    Word(word) {
      const { sourceCode } = context;
      const value = sourceCode.resolveWordText(word);
      if (value === null || !select(word, sourceCode)) {
        return;
      }
      const copy = sourceCode.getEditableSyntax(word);
      const part = copy.Type === 'Word' ? copy.Parts?.[0] : undefined;
      if (copy.Type !== 'Word' || copy.Parts?.length !== 1 || part?.Type !== 'SglQuoted') {
        return;
      }
      if (edit(value) === value) {
        return;
      }
      part.Value = edit(value);
      const { range, text } = sourceCode.getPrintedReplacement(word, copy);
      context.report({
        node: word,
        message: 'rewrite',
        fix: (fixer) => fixer.replaceTextRange(range, text),
      });
    },
  });
}

/** Statically known literal text of every word of every command in `source`, in source order. */
function commandWords(source: string): string[][] {
  const calls: string[][] = [];
  syntax.walk(syntax.parseSync(source), (node) => {
    if (node?.Type === 'CallExpr') {
      calls.push(
        (node.Args ?? []).map((word) =>
          (word?.Parts ?? [])
            .map((part) =>
              (part?.Type === 'Lit' || part?.Type === 'SglQuoted') && typeof part.Value === 'string'
                ? part.Value
                : '<dynamic>',
            )
            .join(''),
        ),
      );
    }
    return true;
  });
  return calls;
}

describe('criterion 1: getEditableSyntax returns an independent editable copy', () => {
  it('copies the original record, and editing the copy changes neither the syntax, the view, the traversal nor resolveWord', () => {
    const source = "echo 'old 你好'\n";
    let checked = 0;
    verify(source, (context) => ({
      Word(word) {
        const { sourceCode } = context;
        if (sourceCode.resolveWordText(word) !== 'old 你好') {
          return;
        }
        const original = sourceCode.getSyntax(word);
        const originalJson = JSON.stringify(original);
        const viewJson = JSON.stringify(sourceCode.ast);
        const steps = [...sourceCode.traverse()];
        const resolvedBefore = sourceCode.resolveWord(word);

        const copy = sourceCode.getEditableSyntax(word);
        expect(copy).toEqual(original);
        expect(copy).not.toBe(original);
        const part = copy.Type === 'Word' ? copy.Parts?.[0] : undefined;
        expect(part?.Type).toBe('SglQuoted');
        if (part?.Type === 'SglQuoted') {
          part.Value = 'new';
        }

        expect(JSON.stringify(sourceCode.getSyntax(word))).toBe(originalJson);
        expect(sourceCode.getSyntax(word)).toBe(original);
        expect(JSON.stringify(sourceCode.ast)).toBe(viewJson);
        expect([...sourceCode.traverse()]).toEqual(steps);
        expect([...sourceCode.traverse()][0]).toBe(steps[0]);
        expect(sourceCode.resolveWordText(word)).toBe('old 你好');
        expect(sourceCode.resolveWord(word)).toEqual(resolvedBefore);
        expect(resolvedBefore).toMatchObject({ static: true, text: 'old 你好' });
        // The copy has no view node and no place in the original position snapshot.
        expect(sourceCode.getViewNode(copy)).toBeUndefined();
        checked += 1;
      },
    }));
    expect(checked).toBe(1);
  });

  it('returns a new copy on every call', () => {
    let checked = 0;
    verify('echo hi\n', (context) => ({
      CallExpr(node) {
        const first = context.sourceCode.getEditableSyntax(node);
        const second = context.sourceCode.getEditableSyntax(node);
        expect(second).not.toBe(first);
        expect(second).toEqual(first);
        checked += 1;
      },
    }));
    expect(checked).toBe(1);
  });

  it('throws TypeError for a fabricated view node', () => {
    let error: unknown;
    verify('echo hi\n', (context) => ({
      File() {
        const fabricated: ShellNode = {
          type: 'Word',
          range: [0, 4],
          loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 5 } },
          parts: [],
        };
        try {
          context.sourceCode.getEditableSyntax(fabricated);
        } catch (thrown) {
          error = thrown;
        }
      },
    }));
    expect(error).toBeInstanceOf(TypeError);
  });

  it('throws TypeError for a synthetic auxiliary view (the Slice of ${x:1:2})', () => {
    const errors: unknown[] = [];
    verify('echo ${x:1:2}\n', (context) => ({
      Slice(node) {
        try {
          context.sourceCode.getEditableSyntax(node);
        } catch (thrown) {
          errors.push(thrown);
        }
      },
    }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(TypeError);
  });

  it("throws TypeError for another file's view node", () => {
    let foreign: ShellNode | undefined;
    verify('echo first\n', () => ({
      CallExpr(node) {
        foreign = node;
      },
    }));
    expect(foreign).toBeDefined();
    let error: unknown;
    verify('echo second\n', (context) => ({
      File() {
        try {
          if (foreign) {
            context.sourceCode.getEditableSyntax(foreign);
          }
        } catch (thrown) {
          error = thrown;
        }
      },
    }));
    expect(error).toBeInstanceOf(TypeError);
  });
});

describe('criterion 2: getPrintedReplacement prints an edited copy into a fix', () => {
  it("pairs a printed Word with the node's range, as a fresh array", () => {
    const source = "echo 'old'\n";
    let replacement: { range: [number, number]; text: string } | undefined;
    let wordRange: readonly [number, number] | undefined;
    const messages = verify(source, (context) => ({
      Word(word) {
        if (context.sourceCode.resolveWordText(word) !== 'old') {
          return;
        }
        const copy = context.sourceCode.getEditableSyntax(word);
        const part = copy.Type === 'Word' ? copy.Parts?.[0] : undefined;
        if (part?.Type === 'SglQuoted') {
          part.Value = 'new';
        }
        wordRange = word.range;
        replacement = context.sourceCode.getPrintedReplacement(word, copy);
        const { range, text } = replacement;
        context.report({
          node: word,
          message: 'rewrite',
          fix: (fixer) => fixer.replaceTextRange(range, text),
        });
      },
    }));
    // `'old'` spans indices 5 (after `echo `) to 10.
    expect(replacement).toEqual({ range: [5, 10], text: "'new'" });
    expect(replacement?.range).not.toBe(wordRange);
    expect(messages[0]?.fix).toEqual({ range: [5, 10], text: "'new'" });
    expect(
      fix(
        source,
        quotedWordRule(() => 'new'),
      ).output,
    ).toBe("echo 'new'\n");
  });

  it.each(['script\v.sh', 'script\f.sh', new TextEncoder().encode('script\v\f.sh')])(
    'allows unprinted filename metadata %j in a whole-file fix',
    (filename) => {
      const result = fix("echo 'old'\n", (context) => ({
        Word(word) {
          if (context.sourceCode.resolveWordText(word) !== 'old') return;
          const file = context.sourceCode.getEditableSyntax(context.sourceCode.ast);
          if (file.Type !== 'File') throw new Error('expected an editable File');
          file.Name = filename;
          syntax.walk(file, (node) => {
            if (node?.Type === 'SglQuoted') node.Value = 'new';
            return true;
          });
          const { range, text } = context.sourceCode.getPrintedReplacement(word, file);
          context.report({
            node: word,
            message: 'regenerate',
            fix: (fixer) => fixer.replaceTextRange(range, text),
          });
        },
      }));
      expect(result).toEqual({ fixed: true, messages: [], output: "echo 'new'\n" });
    },
  );

  it('replaces the whole text for a File root, whatever node is reported', () => {
    const source = "# keep\necho 'old'\n";
    const messages = verify(source, (context) => ({
      Word(word) {
        if (context.sourceCode.resolveWordText(word) !== 'old') {
          return;
        }
        const file = context.sourceCode.getEditableSyntax(context.sourceCode.ast);
        syntax.walk(file, (node) => {
          if (node?.Type === 'SglQuoted') {
            node.Value = 'new';
          }
          return true;
        });
        const { range, text } = context.sourceCode.getPrintedReplacement(word, file);
        context.report({
          node: word,
          message: 'regenerate',
          fix: (fixer) => fixer.replaceTextRange(range, text),
        });
      },
    }));
    expect(messages[0]?.fix).toEqual({
      range: [0, source.length],
      text: "# keep\necho 'new'\n",
    });
  });

  it.each([
    ['a Redirect', 'echo hi >out\n', 'Redirect', 'Redirect'],
    ['a Comment', '# note\necho hi\n', 'Comment', 'Comment'],
    ['a CaseItem', 'case x in y) z ;; esac\n', 'CaseItem', 'CaseItem'],
  ])('throws TypeError naming the type when edited is %s', (_label, source, selector, type) => {
    const errors: unknown[] = [];
    verify(source, (context) => ({
      [selector](node) {
        try {
          context.sourceCode.getPrintedReplacement(
            node,
            context.sourceCode.getEditableSyntax(node),
          );
        } catch (thrown) {
          errors.push(thrown);
        }
      },
    }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(TypeError);
    expect((errors[0] as Error).message).toContain(type);
  });

  it('throws TypeError when edited is not a syntax record at all', () => {
    let error: unknown;
    verify('echo hi\n', (context) => ({
      CallExpr(node) {
        try {
          context.sourceCode.getPrintedReplacement(node, {} as Node);
        } catch (thrown) {
          error = thrown;
        }
      },
    }));
    expect(error).toBeInstanceOf(TypeError);
  });

  it('throws TypeError, and reports no fix, when the printed output is not valid UTF-8', () => {
    let error: unknown;
    let reported = false;
    verify('echo old\n', (context) => ({
      Word(word) {
        if (context.sourceCode.resolveWordText(word) !== 'old') {
          return;
        }
        const copy = context.sourceCode.getEditableSyntax(word);
        const part = copy.Type === 'Word' ? copy.Parts?.[0] : undefined;
        if (part?.Type === 'Lit') {
          // `n`, then 0xC3 (a two-byte UTF-8 lead) followed by `(`, which is not a continuation byte.
          part.Value = new Uint8Array([0x6e, 0xc3, 0x28]);
        }
        try {
          const { range, text } = context.sourceCode.getPrintedReplacement(word, copy);
          reported = true;
          context.report({
            node: word,
            message: 'rewrite',
            fix: (fixer) => fixer.replaceTextRange(range, text),
          });
        } catch (thrown) {
          error = thrown;
        }
      },
    }));
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toContain('UTF-8');
    expect(reported).toBe(false);
  });

  it('throws TypeError when node is fabricated', () => {
    let error: unknown;
    verify('echo hi\n', (context) => ({
      CallExpr(node) {
        try {
          context.sourceCode.getPrintedReplacement(
            { ...node },
            context.sourceCode.getEditableSyntax(node),
          );
        } catch (thrown) {
          error = thrown;
        }
      },
    }));
    expect(error).toBeInstanceOf(TypeError);
  });

  it('forwards PrintOptions to printSync', () => {
    const options: PrintOptions = { Indent: 2 };
    const messages = verify('if true; then\n\techo old\nfi\n', (context) => ({
      IfClause(node) {
        const copy = context.sourceCode.getEditableSyntax(node);
        const { range, text } = context.sourceCode.getPrintedReplacement(node, copy, options);
        context.report({ node, message: 'reformat', fix: (f) => f.replaceTextRange(range, text) });
      },
    }));
    // `Indent: 2` indents the nested statement with two spaces instead of a tab.
    expect(messages[0]?.fix?.text).toBe('if true; then\n  echo old\nfi');
  });

  it.each([
    ['File', 'vertical tab', '\v'],
    ['File', 'form feed', '\f'],
    ['CallExpr', 'vertical tab', '\v'],
    ['CallExpr', 'form feed', '\f'],
  ])(
    'refuses %s printing that would drop a CR from quoted text with a %s',
    (root, _name, control) => {
      const stdout = Buffer.from(`🎉 a${control}b\r\n中e\u0301`);
      const source = `printf '%s' '${stdout.toString()}'\n`;
      expect(execFileSync('bash', ['-c', source])).toEqual(stdout);

      let refusal: unknown;
      const result = fix(source, (context) => ({
        [root](node) {
          const { sourceCode } = context;
          try {
            const { range, text } = sourceCode.getPrintedReplacement(
              node,
              sourceCode.getEditableSyntax(node),
            );
            if (text !== sourceCode.text.slice(...range)) {
              context.report({
                node,
                message: 'reformat',
                fix: (f) => f.replaceTextRange(range, text),
              });
            }
          } catch (error) {
            refusal = error;
          }
        },
      }));

      expect(execFileSync('bash', ['-c', result.output])).toEqual(stdout);
      expect(refusal).toMatchObject({ code: 'ESLINT_SH_PRINT_UNSAFE_TEXT' });
      expect(result.fixed).toBe(false);
      expect(result.output).toBe(source);
    },
  );
});

describe('criterion 2: Stmt roots replace exactly the statement range', () => {
  /** A rule that edits a copy of the first top-level statement with `edit` and replaces it. */
  function firstStatementRule(edit?: (stmt: Node) => void) {
    return (context: ITestContext): Visitors => ({
      File() {
        const { sourceCode } = context;
        const node = sourceCode.ast.stmts.at(0);
        if (!node) {
          return;
        }
        const copy = sourceCode.getEditableSyntax(node);
        edit?.(copy);
        const { range, text } = sourceCode.getPrintedReplacement(node, copy);
        if (sourceCode.text.slice(range[0], range[1]) !== text) {
          context.report({ node, message: 'rewrite', fix: (f) => f.replaceTextRange(range, text) });
        }
      },
    });
  }

  /** Renames the edited statement's command word from `a` to `c`. */
  const renameCommand = (stmt: Node): void => {
    syntax.walk(stmt, (node) => {
      if (node?.Type === 'Lit' && node.Value === 'a') {
        node.Value = 'c';
      }
      return true;
    });
  };

  it('refuses printing a call whose range includes an interleaved heredoc header', () => {
    const source = "cat <<EOF --\nprintf '🎉 executed\\n'\nEOF\nprintf 'after\\n'\n";
    expect(execFileSync('bash', ['-c', source], { encoding: 'utf8' })).toBe(
      "printf '🎉 executed\\n'\nafter\n",
    );
    expect(() =>
      verify(source, (context) => ({
        CallExpr(node) {
          if (node.range[0] !== 0) return;
          const { sourceCode } = context;
          sourceCode.getPrintedReplacement(node, sourceCode.getEditableSyntax(node));
        },
      })),
    ).toThrow(expect.objectContaining({ code: 'ESLINT_SH_PRINT_HEREDOC_RANGE' }));
  });

  it.each(['File', 'Stmt'])(
    'refuses %s printing that could turn heredoc data into commands',
    (root) => {
      const body = "cat <<':' --\n:\r\nprintf '🎉 marker\\n'\n:\n";
      const prefix = root === 'File' ? '' : 'body\n';
      const source = root === 'File' ? body : `{\n${body.replace(' --\n', ` --\n${prefix}`)}}\n`;
      const stdout = `${prefix}:\r\nprintf '🎉 marker\\n'\n`;
      expect(execFileSync('bash', ['-c', source], { encoding: 'utf8' })).toBe(stdout);
      let refusal: unknown;
      const result = fix(source, (context) => ({
        [root](node) {
          if (node.range[0] !== 0) return;
          const { sourceCode } = context;
          try {
            const copy = sourceCode.getEditableSyntax(node);
            const { range, text } = sourceCode.getPrintedReplacement(node, copy);
            if (sourceCode.text !== text) {
              context.report({
                node,
                message: 'reformat',
                fix: (f) => f.replaceTextRange(range, text),
              });
            }
          } catch (error) {
            refusal = error;
          }
        },
      }));
      expect(execFileSync('bash', ['-c', result.output], { encoding: 'utf8' })).toBe(stdout);
      expect(refusal).toMatchObject({ code: 'ESLINT_SH_PRINT_HEREDOC_TEXT' });
      expect(result.output).toBe(source);
    },
  );

  it('refuses printing a heredoc copied from another statement outside the replacement range', () => {
    const source = 'echo 🎉\ncat <<EOF\nbody\nEOF\n';
    expect(() =>
      verify(source, (context) => ({
        File() {
          const { sourceCode } = context;
          const [first, later] = sourceCode.ast.stmts;
          const target = sourceCode.getEditableSyntax(first);
          const donor = sourceCode.getEditableSyntax(later);
          if (target.Type !== 'Stmt' || donor.Type !== 'Stmt')
            throw new Error('expected statements');
          target.Redirs = donor.Redirs;
          sourceCode.getPrintedReplacement(first, target);
        },
      })),
    ).toThrow(expect.objectContaining({ code: 'ESLINT_SH_PRINT_HEREDOC_RANGE' }));
  });

  it('keeps the `;` terminator inside the statement range: `a; b` becomes `c; b`, not `c b`', () => {
    const fixed = fix('a; b\n', firstStatementRule(renameCommand));
    expect(fixed.output).toBe('c; b\n');
    expect(commandWords(fixed.output)).toEqual([['c'], ['b']]);
  });

  it.each([
    [
      'a same-line command',
      "cat <<EOF; printf 'separate\\n'\n🎉 日本語 e\u0301\nEOF\nprintf 'after\\n'\n",
      '🎉 日本語 e\u0301\nseparate\nafter\n',
      [['cat'], ['printf', 'separate\\n'], ['printf', 'after\\n']],
    ],
    [
      'a pipeline',
      "# 🎉 日本語 e\u0301\ncat <<EOF | cat\nbody\nEOF\nprintf 'after\\n'\n",
      'body\nafter\n',
      [['cat'], ['cat'], ['printf', 'after\\n']],
    ],
  ])('refuses printing a deferred heredoc that would corrupt %s', (_, source, stdout, words) => {
    expect(() => verify(source, firstStatementRule())).toThrow(
      expect.objectContaining({ code: 'ESLINT_SH_PRINT_HEREDOC_RANGE' }),
    );

    const result = fix(source, (context) => ({
      File(node) {
        const { sourceCode } = context;
        const copy = sourceCode.getEditableSyntax(node);
        const { range, text } = sourceCode.getPrintedReplacement(node, copy);
        if (sourceCode.text !== text) {
          context.report({
            node,
            message: 'reformat',
            fix: (f) => f.replaceTextRange(range, text),
          });
        }
      },
    }));
    expect(result.messages).toEqual([]);
    expect(commandWords(result.output)).toEqual(words);
    expect(execFileSync('bash', ['-c', result.output], { encoding: 'utf8' })).toBe(stdout);
  });

  it('prints a compound statement whose range contains the heredoc and its closing delimiter', () => {
    const source = '{\n  cat <<EOF\n🎉 日本語 e\u0301\nEOF\n}; echo after\n';
    const result = fix(source, firstStatementRule());
    expect(result.output).toBe('{\n\tcat <<EOF\n🎉 日本語 e\u0301\nEOF\n}; echo after\n');
    expect(execFileSync('bash', ['-c', result.output], { encoding: 'utf8' })).toBe(
      '🎉 日本語 e\u0301\nafter\n',
    );
  });

  it.each([
    ['an empty deferred heredoc', 'cat <<EOF\nEOF\nprintf done\n'],
    ['a deferred heredoc on CRLF input', '# 🎉\r\ncat <<EOF | cat\r\nbody\r\nEOF\r\n'],
  ])('refuses printing %s outside the statement range', (_, source) => {
    expect(() => verify(source, firstStatementRule())).toThrow(
      expect.objectContaining({ code: 'ESLINT_SH_PRINT_HEREDOC_RANGE' }),
    );
  });

  it('keeps a `;` terminator inside an if condition', () => {
    const fixed = fix('if a; then b; fi\n', (context) => ({
      Stmt(node) {
        const { sourceCode } = context;
        if (sourceCode.getText(node) !== 'a;') {
          return;
        }
        const copy = sourceCode.getEditableSyntax(node);
        renameCommand(copy);
        const { range, text } = sourceCode.getPrintedReplacement(node, copy);
        context.report({ node, message: 'rewrite', fix: (f) => f.replaceTextRange(range, text) });
      },
    }));
    expect(fixed.output).toBe('if c; then b; fi\n');
  });

  it('separates the statement with `;` when an edit removes its `&`', () => {
    const fixed = fix(
      'a & b\n',
      firstStatementRule((stmt) => {
        if (stmt.Type === 'Stmt') {
          stmt.Background = false;
        }
      }),
    );
    expect(fixed.output).toBe('a; b\n');
    expect(commandWords(fixed.output)).toEqual([['a'], ['b']]);
  });

  it('prints the `&` itself, with no extra `;`, when an edit backgrounds a terminated statement', () => {
    const fixed = fix(
      'a; b\n',
      firstStatementRule((stmt) => {
        if (stmt.Type === 'Stmt') {
          stmt.Background = true;
        }
      }),
    );
    expect(fixed.output).toBe('a & b\n');
  });

  it("does not duplicate the statement's own comments, which lie outside its range", () => {
    let commentsAfter: number | undefined;
    const fixed = fix(
      '# lead\na # trail\nb\n',
      firstStatementRule((stmt) => {
        renameCommand(stmt);
        commentsAfter = stmt.Type === 'Stmt' ? stmt.Comments?.length : undefined;
      }),
    );
    expect(fixed.output).toBe('# lead\nc # trail\nb\n');
    // The caller's copy keeps both comments; only the printed text leaves them out.
    expect(commentsAfter).toBe(2);
  });
});

it.each(['\v', '\f'])(
  'printed word fixes preserve literal control %j in quoted text',
  (control) => {
    const source = `printf '%s' 'old 🎉 日本語 e\u0301${control}end'\n`;
    const result = fix(
      source,
      quotedWordRule((value) => value.replace('old', 'new')),
    );
    expect(result).toEqual({ fixed: true, messages: [], output: source.replace('old', 'new') });
    expect(execFileSync('bash', ['-c', result.output], { encoding: 'utf8' })).toBe(
      `new 🎉 日本語 e\u0301${control}end`,
    );
  },
);

describe('criterion 4: multibyte text, identical occurrences and CRLF source', () => {
  it('rewrites a word containing emoji, CJK and a combining mark after the same characters', () => {
    const source = "# 你好 é 🎉\nprintf '%s\\n' '前 é 🎉 old'\n";
    const quoted = "'前 é 🎉 old'";
    const start = source.indexOf(quoted);
    const rule = quotedWordRule((value) => value.replace('old', 'new'));
    const messages = verify(source, rule);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.fix).toEqual({
      range: [start, start + quoted.length],
      text: "'前 é 🎉 new'",
    });
    expect(fix(source, rule).output).toBe("# 你好 é 🎉\nprintf '%s\\n' '前 é 🎉 new'\n");
  });

  it('rewrites only the reported one of two textually identical words', () => {
    const source = "echo 'same'; echo 'same'\n";
    const rule = (context: ITestContext): Visitors => {
      const matches: ShellNode[] = [];
      return {
        Word(word) {
          if (context.sourceCode.resolveWordText(word) === 'same') {
            matches.push(word);
          }
        },
        'File:exit'() {
          // Only while both identical words remain, so the fix settles after one pass.
          const word = matches.length === 2 ? matches[1] : undefined;
          if (!word) {
            return;
          }
          const copy = context.sourceCode.getEditableSyntax(word);
          const part = copy.Type === 'Word' ? copy.Parts?.[0] : undefined;
          if (part?.Type === 'SglQuoted') {
            part.Value = 'changed';
          }
          const { range, text } = context.sourceCode.getPrintedReplacement(word, copy);
          context.report({
            node: word,
            message: 'rewrite',
            fix: (f) => f.replaceTextRange(range, text),
          });
        },
      };
    };
    const messages = verify(source, rule);
    // The second `'same'` starts after `echo 'same'; echo ` (18 characters).
    expect(messages[0]?.fix).toEqual({ range: [18, 24], text: "'changed'" });
    expect(fix(source, rule).output).toBe("echo 'same'; echo 'changed'\n");
  });

  it('preserves CRLF line breaks around the rewritten word', () => {
    const source = "echo one\r\necho 'old 你好'\r\necho done\r\n";
    const fixed = fix(
      source,
      quotedWordRule((value) => value.replace('old', 'new')),
    );
    expect(fixed).toEqual({
      fixed: true,
      messages: [],
      output: "echo one\r\necho 'new 你好'\r\necho done\r\n",
    });
  });
});

describe('criterion 5: a nested multi-line root prints at column 0 with upstream indentation', () => {
  const source = 'f() {\n  if true; then\n    echo old\n  fi\n}\n';

  /** Edits a copy of the `if` statement inside `f` and replaces that statement with its print. */
  const nestedIfRule = (context: ITestContext): Visitors => ({
    Stmt(node) {
      const { sourceCode } = context;
      const record = sourceCode.getSyntax(node);
      if (record?.Type !== 'Stmt' || record.Cmd?.Type !== 'IfClause') {
        return;
      }
      const copy = sourceCode.getEditableSyntax(node);
      const edits: string[] = [];
      syntax.walk(copy, (current) => {
        if (current?.Type === 'Lit' && current.Value === 'old') {
          current.Value = 'new';
          edits.push(current.Value);
        }
        return true;
      });
      if (edits.length === 0) {
        return;
      }
      const { range, text } = sourceCode.getPrintedReplacement(node, copy);
      context.report({ node, message: 'rewrite', fix: (f) => f.replaceTextRange(range, text) });
    },
  });

  it('pins the printed text of the nested Stmt and its effect on the file', () => {
    const messages = verify(source, nestedIfRule);
    // The `if` statement starts after `f() {\n  ` (8 characters) and ends after `fi` on line 4.
    expect(messages[0]?.fix).toEqual({
      range: [8, source.indexOf('fi') + 2],
      text: 'if true; then\n\techo new\nfi',
    });
    expect(fix(source, nestedIfRule).output).toBe('f() {\n  if true; then\n\techo new\nfi\n}\n');
  });

  it('re-parses the fixed file to the intended tree', () => {
    const { output } = fix(source, nestedIfRule);
    const file = syntax.parseSync(output);
    expect(file.Stmts).toHaveLength(1);
    const func = file.Stmts?.[0]?.Cmd;
    expect(func?.Type).toBe('FuncDecl');
    if (func?.Type !== 'FuncDecl') {
      return;
    }
    expect(func.Name?.Value).toBe('f');
    const body = func.Body?.Cmd;
    expect(body?.Type).toBe('Block');
    if (body?.Type !== 'Block') {
      return;
    }
    expect(body.Stmts).toHaveLength(1);
    const ifClause = body.Stmts?.[0]?.Cmd;
    expect(ifClause?.Type).toBe('IfClause');
    if (ifClause?.Type !== 'IfClause') {
      return;
    }
    expect(ifClause.Else).toBeNull();
    expect(commandWords(output)).toEqual([['true'], ['echo', 'new']]);
    // The fix is stable: nothing is left to rewrite.
    expect(fix(output, nestedIfRule)).toEqual({ fixed: false, messages: [], output });
  });
});
