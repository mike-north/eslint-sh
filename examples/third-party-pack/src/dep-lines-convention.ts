/**
 * The pack's declaration convention: each external command a script depends on is declared on its
 * own `# @dep <name>` line. It is a plain object (not a class instance) so it survives ESLint's
 * settings merge, and it is bound through `settings.sh.declarationConvention`.
 *
 * Only the header is read (the leading run of blank and comment-only lines), so `# @dep` text in a
 * heredoc body or after the first command is never taken for a declaration.
 */
import type { DeclarationConvention } from '@eslint-sh/eslint-plugin';

const DEP_LINE = /^([ \t]*# @dep )(\S+)[ \t]*$/u;

/** One `# @dep` line of the header: the name, its offsets, and the whole line with its terminator. */
interface DepLine {
  readonly name: string;
  readonly nameStart: number;
  readonly nameEnd: number;
  readonly lineStart: number;
  readonly lineEnd: number;
}

/** Every dependency line in the header of `text`, with the offset just past its terminator. */
function readDepLines(text: string): DepLine[] {
  const lines: DepLine[] = [];
  let lineStart = 0;
  while (lineStart < text.length) {
    const newline = text.indexOf('\n', lineStart);
    const lineEnd = newline === -1 ? text.length : newline + 1;
    const content = text
      .slice(lineStart, newline === -1 ? text.length : newline)
      .replace(/\r$/u, '');
    if (!/^[ \t]*(?:#.*)?$/u.test(content)) break;
    const match = DEP_LINE.exec(content);
    if (match) {
      const nameStart = lineStart + match[1].length;
      lines.push({
        name: match[2],
        nameStart,
        nameEnd: nameStart + match[2].length,
        lineStart,
        lineEnd,
      });
    }
    lineStart = lineEnd;
  }
  return lines;
}

/** Declares `# @dep <name>` header lines, and removes a stale one by deleting its whole line. @public */
export const depLinesConvention: DeclarationConvention = {
  declaredCommands(sourceCode) {
    return readDepLines(sourceCode.text).map((line) => ({
      kind: 'script',
      name: line.name,
      range: [line.nameStart, line.nameEnd],
    }));
  },
  removeDeclaration(sourceCode, declared, fixer) {
    const line = readDepLines(sourceCode.text).find(
      (candidate) =>
        candidate.name === declared.name &&
        candidate.nameStart === declared.range[0] &&
        candidate.nameEnd === declared.range[1],
    );
    return line ? fixer.removeRange([line.lineStart, line.lineEnd]) : null;
  },
};
