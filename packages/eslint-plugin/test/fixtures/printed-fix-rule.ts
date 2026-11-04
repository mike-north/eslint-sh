/**
 * A test-only example rule that writes a printed fix the way a custom rule should: it selects the
 * command through the lint view, edits an independent copy of the original syntax from
 * `sourceCode.getEditableSyntax`, and turns the printed copy into a fix with
 * `sourceCode.getPrintedReplacement`. It never re-parses the source, walks a second tree to
 * re-find a node, or computes byte offsets. Its sh-ast types come from
 * `@eslint-sh/eslint-plugin/syntax`, the way a custom rule would import them, never from `sh-ast`
 * directly. A packaged probe loads a copy of this module from inside an installation, so its
 * helpers are the installed plugin's. Source views remain immutable observations throughout.
 */
import type { TraversalStep } from '@eslint/core';
import type { Node } from '@eslint-sh/eslint-plugin/syntax';
import type { ShellSourceCode } from '../../src/language/shell-source-code.js';
import type { ShellFile, ShellNode, ShellNodeOf } from '../../src/language/syntax-view.js';

/** Evidence captured around the edit, while the original lint run is still active. @internal */
export interface IPrintedFixObservation {
  readonly sourceCode: ShellSourceCode;
  readonly originalRoot: ShellFile;
  readonly originalJson: string;
  readonly originalSteps: readonly TraversalStep[];
  /** The edited copy that was printed: the whole `File` in file mode, the `Word` in word mode. */
  readonly editable: Node;
  /** The view `Word` the fix rewrites, observed after its copy was edited. */
  readonly word: ShellNode;
}

/** The source-language rule contract needed to report a printed replacement. @internal */
export interface IPrintedFixContext {
  readonly sourceCode: ShellSourceCode;
  report(descriptor: {
    readonly node: ShellNode;
    readonly message: string;
    fix(fixer: {
      replaceTextRange(range: readonly [number, number], text: string): unknown;
    }): unknown;
  }): void;
}

/** The value the fix writes into printf's final argument. */
const replacement = 'new 🎉';

/**
 * Sets the single-quoted text of an editable `Word` copy. Returns false (and edits nothing) when
 * the copy is not one single-quoted part, so the fixture never rewrites a word it did not select.
 */
function setQuotedValue(word: Node | null | undefined): boolean {
  const part = word?.Type === 'Word' ? word.Parts?.[0] : undefined;
  if (word?.Type !== 'Word' || word.Parts?.length !== 1 || part?.Type !== 'SglQuoted') {
    return false;
  }
  part.Value = replacement;
  return true;
}

/**
 * Whole-file mode edits a copy of the File and replaces all source text. Word mode edits a copy of
 * the selected Word and replaces only that Word's range, preserving every other source byte.
 * Selection uses view-aware word resolution on the lint view, so an identical quoted word in an
 * unrelated command is never touched.
 * @internal
 */
export function createPrintedFixRule(
  scope: 'file' | 'word',
  observe?: (observation: IPrintedFixObservation) => void,
) {
  return {
    meta: { fixable: 'code' as const, schema: [] },
    create(context: IPrintedFixContext) {
      const { sourceCode } = context;
      return {
        CallExpr(node: ShellNodeOf<'CallExpr'>): void {
          const { args } = node;
          const words = args.map((arg) => sourceCode.resolveWordText(arg));
          const word = args.at(2);
          if (
            !word ||
            args.length !== 3 ||
            words[0] !== 'printf' ||
            words[1] !== '%s\\n' ||
            words[2] !== 'old 🎉'
          ) {
            return;
          }
          const originalRoot = sourceCode.ast;
          const originalJson = JSON.stringify(originalRoot);
          const originalSteps = [...sourceCode.traverse()];

          let editable: Node;
          if (scope === 'file') {
            // The File copy mirrors the original tree, so the selected command's position among
            // the top-level statements locates its copy without searching.
            const index = originalRoot.stmts.findIndex((stmt) => stmt.cmd === node);
            const file = sourceCode.getEditableSyntax(originalRoot);
            const call = file.Type === 'File' ? file.Stmts?.[index]?.Cmd : undefined;
            if (call?.Type !== 'CallExpr' || !setQuotedValue(call.Args?.[2])) {
              return;
            }
            editable = file;
          } else {
            const copy = sourceCode.getEditableSyntax(word);
            if (!setQuotedValue(copy)) {
              return;
            }
            editable = copy;
          }

          const { range, text } = sourceCode.getPrintedReplacement(word, editable);
          observe?.({ sourceCode, originalRoot, originalJson, originalSteps, editable, word });
          context.report({
            node: word,
            message: 'replace the final printf argument using printed syntax',
            fix: (fixer) => fixer.replaceTextRange(range, text),
          });
        },
      };
    },
  };
}
