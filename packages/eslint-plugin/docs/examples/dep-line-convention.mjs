/**
 * A custom declaration convention: each dependency is declared on its own
 * `# @dep <name>` line. From `../declaration-conventions.md`, and run in CI.
 */
const depLines = {
  declaredCommands(sourceCode) {
    const declared = [];
    for (const match of sourceCode.text.matchAll(/^# @dep (\S+)[ \t]*$/gmu)) {
      const start = match.index + '# @dep '.length;
      declared.push({ kind: 'script', name: match[1], range: [start, start + match[1].length] });
    }
    return declared;
  },
  removeDeclaration(sourceCode, declared, fixer) {
    const { text } = sourceCode;
    const lineStart = text.lastIndexOf('\n', declared.range[0]) + 1;
    const newline = text.indexOf('\n', declared.range[1]);
    return fixer.removeRange([lineStart, newline === -1 ? text.length : newline + 1]);
  },
};

export default depLines;
