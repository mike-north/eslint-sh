/**
 * A test-only example rule uses public syntax operations to edit shell meaning.
 * The supplied parser must be the one resolved from the plugin under test, so
 * packaged probes exercise the same bytes as their language adapter. Source
 * views remain immutable observations; edits always start from a separate parse.
 */
import type { File, GoString, Node, ParseOptions, Word } from 'sh-ast';
import type { TraversalStep } from '@eslint/core';
import type { ShellSourceCode } from '../../src/language/shell-source-code.js';
import type { ShellFile, ShellNode } from '../../src/language/syntax-view.js';

/** Required public capabilities, injected to retain importer-relative resolution. @internal */
export interface IPrintedFixSyntax {
  parseSync(source: string, options?: ParseOptions): File;
  walk(node: Node, visit: (node: Node | null) => boolean): void;
  printSync(node: Node): GoString;
}

/** Evidence captured around the edit, while the original lint run is still active. @internal */
export interface IPrintedFixObservation {
  readonly sourceCode: ShellSourceCode;
  readonly originalRoot: ShellFile;
  readonly originalJson: string;
  readonly originalSteps: readonly TraversalStep[];
  readonly editableFile: File;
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

/** Literal matching keeps the demonstration's mutation narrowly tied to printf's final argument. */
function literal(word: Word | null | undefined): GoString | undefined {
  const parts = word?.Parts;
  if (parts?.length !== 1) {
    return undefined;
  }
  const part = parts[0];
  return part?.Type === 'Lit' || part?.Type === 'SglQuoted' ? part.Value : undefined;
}

/**
 * Whole-file mode regenerates the complete File. Word mode prints the selected
 * subtree and uses the original lint view's UTF-16 range, preserving all other
 * source bytes. Neither mode edits the original lint tree or reuses its snapshot
 * as live bounds for the edited tree.
 * @internal
 */
export function createPrintedFixRule(
  syntax: IPrintedFixSyntax,
  scope: 'file' | 'word',
  observe?: (observation: IPrintedFixObservation) => void,
) {
  return {
    meta: { fixable: 'code' as const, schema: [] },
    create(context: IPrintedFixContext) {
      /** A fresh editable parse separates printer state from ESLint's retained source view. */
      const visit = (node: ShellNode): void => {
        if (scope === 'word' && context.sourceCode.getText(node) !== "'old 🎉'") {
          return;
        }
        const sourceCode = context.sourceCode;
        const originalRoot = sourceCode.ast;
        const originalJson = JSON.stringify(originalRoot);
        const originalSteps = [...sourceCode.traverse()];
        const editableFile = syntax.parseSync(sourceCode.getText(), { KeepComments: true });
        const targets: { readonly word: Word; readonly byteOffset: number }[] = [];
        syntax.walk(editableFile, (current) => {
          if (
            current?.Type === 'CallExpr' &&
            current.Args?.length === 3 &&
            literal(current.Args[0]) === 'printf' &&
            literal(current.Args[1]) === '%s\\n' &&
            literal(current.Args[2]) === 'old 🎉'
          ) {
            const word = current.Args[2];
            const quoted = word?.Parts?.[0];
            if (word && quoted?.Type === 'SglQuoted') {
              quoted.Value = 'new 🎉';
              targets.push({ word, byteOffset: quoted.Left.Offset });
            }
          }
          return true;
        });
        if (targets.length === 0) {
          return;
        }
        if (targets.length !== 1) {
          throw new Error('printed-fix fixture requires exactly one matching printf argument');
        }
        const target = targets.at(0);
        if (!target) {
          throw new Error('printed-fix target is missing');
        }
        // Identical source text can belong to an unrelated command. Match the
        // original occurrence before applying the printed subtree to its range.
        if (
          scope === 'word' &&
          new TextEncoder().encode(sourceCode.getText().slice(0, node.range[0])).length !==
            target.byteOffset
        ) {
          return;
        }
        const printed = syntax.printSync(scope === 'file' ? editableFile : target.word);
        if (typeof printed !== 'string') {
          throw new Error('text-source printed fix must produce valid UTF-8 text');
        }
        observe?.({ sourceCode, originalRoot, originalJson, originalSteps, editableFile });
        const range: readonly [number, number] =
          scope === 'file' ? [0, sourceCode.getText().length] : node.range;
        context.report({
          node,
          message: 'replace the final printf argument using printed syntax',
          fix: (fixer) => fixer.replaceTextRange(range, printed),
        });
      };
      return scope === 'file' ? { File: visit } : { Word: visit };
    },
  };
}
