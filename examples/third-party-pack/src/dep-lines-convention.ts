/**
 * The pack's declaration convention: each external command a script depends on is declared on its
 * own `# @dep <name>` line. It is a plain object (not a class instance) so it survives ESLint's
 * settings merge, and it is bound through `settings.sh.declarationConvention`.
 *
 * Only the header is read (the leading run of blank and comment-only lines), so `# @dep` text in a
 * heredoc body or after the first command is never taken for a declaration.
 */
import type { DeclarationConvention, ScriptDeclaredCommand } from '@eslint-sh/eslint-plugin';

const DEP_LINE = /^([ \t]*# @dep )(\S+)[ \t]*$/u;

/** Every dependency line in the header of `text`, with the offset just past its terminator. */
function readDepLines(
  text: string,
): { declared: ScriptDeclaredCommand; lineStart: number; lineEnd: number }[] {
  const lines: { declared: ScriptDeclaredCommand; lineStart: number; lineEnd: number }[] = [];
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
        declared: { name: match[2], range: [nameStart, nameStart + match[2].length] },
        lineStart,
        lineEnd,
      });
    }
    lineStart = lineEnd;
  }
  return lines;
}

/** Declares `# @dep <name>` header lines, and removes a stale one by deleting its whole line. */
export const depLinesConvention: DeclarationConvention = {
  declaredCommands(sourceCode) {
    return readDepLines(sourceCode.text).map((line) => line.declared);
  },
  removeDeclaration(sourceCode, declared, fixer) {
    const line = readDepLines(sourceCode.text).find(
      (candidate) =>
        candidate.declared.name === declared.name &&
        candidate.declared.range[0] === declared.range[0] &&
        candidate.declared.range[1] === declared.range[1],
    );
    return line ? fixer.removeRange([line.lineStart, line.lineEnd]) : null;
  },
};
