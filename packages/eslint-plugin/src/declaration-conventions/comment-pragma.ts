/**
 * `commentPragma`: the reference {@link DeclarationConvention}, which reads
 * `# uses: jq curl` pragma comments from a script's header.
 *
 * It is the one convention this package ships, both as a usable default for
 * projects without a convention of their own and as the worked example of
 * the interface: declarations with exact per-name ranges, and an edit hook
 * that removes one name without disturbing the rest of the file.
 *
 * Syntax, all of it:
 *
 * - The **header** is the run of lines at the top of the file that are blank
 *   or hold only a `#` comment (the shebang included). It ends at the first
 *   line with anything else on it. Only header lines are read, so a
 *   `# uses:` line inside a heredoc body or after the first command is never
 *   taken for a declaration.
 * - A **pragma line** is a header line whose comment text starts with
 *   `uses:` (lowercase; whitespace allowed before `#` and between `#` and
 *   `uses:`).
 * - The rest of a pragma line is a whitespace-separated list of command
 *   names. Several pragma lines accumulate, in source order.
 * - The list ends at the first word that starts with `#`: everything from
 *   there to the end of the line is a trailing remark, so
 *   `# uses: jq # for json` declares only `jq`. Without this, a remark's
 *   words would be declared, then reported unused and deleted by a fix.
 *
 * Header lines are found by scanning the text rather than the syntax tree.
 * That is exact here: before the first command nothing can open a quote,
 * heredoc, or line continuation, so a line whose first non-blank character is
 * `#` is always a comment that runs to the end of that line.
 */
import type { RuleTextEdit, RuleTextEditor } from '@eslint/core';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import type { DeclarationConvention, ScriptDeclaredCommand } from './declaration-convention.js';

/** One `# uses:` line of the header, with the text offsets the edit hook needs. */
interface PragmaLine {
  /** Offset of the line's first character (any leading whitespace included). */
  readonly lineStart: number;
  /** Offset just past the line's content, before its `\n` / `\r\n` terminator. */
  readonly contentEnd: number;
  /** Offset just past the line's terminator; equals `contentEnd` on a last line with none. */
  readonly lineEnd: number;
  /** The names this line declares, in order, each ranged over exactly its own text. */
  readonly names: readonly ScriptDeclaredCommand[];
}

/**
 * A header line (terminator excluded) that is blank or holds only a `#`
 * comment. `[\s\S]` rather than `.`, so a stray `\r` or U+2028 inside a comment
 * does not end the header early.
 */
const HEADER_LINE = /^[ \t]*(?:#[\s\S]*)?$/u;

/**
 * A pragma line; group 1 is everything after `uses:`: the whitespace-separated
 * name list, then optionally a `#`-word and a trailing remark.
 */
const PRAGMA_LINE = /^[ \t]*#[ \t]*uses:([\s\S]*)$/u;

/** One name in a pragma's name list. */
const PRAGMA_NAME = /\S+/gu;

/**
 * Scans the header of `text` and returns its pragma lines in source order.
 * Lines end at `\n`; a `\r` immediately before it belongs to the terminator
 * (so CRLF files declare `jq`, never `jq\r`).
 */
function readPragmaLines(text: string): PragmaLine[] {
  const pragmas: PragmaLine[] = [];
  let lineStart = 0;

  while (lineStart < text.length) {
    const newline = text.indexOf('\n', lineStart);
    const lineEnd = newline === -1 ? text.length : newline + 1;
    const contentEnd =
      newline === -1
        ? text.length
        : newline > lineStart && text[newline - 1] === '\r'
          ? newline - 1
          : newline;
    const content = text.slice(lineStart, contentEnd);

    if (!HEADER_LINE.test(content)) {
      break;
    }

    const pragma = PRAGMA_LINE.exec(content);
    if (pragma) {
      const list = pragma[1];
      const listStart = lineStart + content.length - list.length;
      const names: ScriptDeclaredCommand[] = [];
      for (const match of list.matchAll(PRAGMA_NAME)) {
        // A `#`-word starts a trailing remark (`# uses: jq # for json`), not a name.
        if (match[0].startsWith('#')) break;
        names.push({
          kind: 'script',
          name: match[0],
          range: [listStart + match.index, listStart + match.index + match[0].length],
        });
      }
      pragmas.push({ lineStart, contentEnd, lineEnd, names });
    }

    lineStart = lineEnd;
  }

  return pragmas;
}

/**
 * The `[start, end)` range that removes `names[index]` from its pragma line
 * while the line keeps other names: the name plus the whitespace separating it
 * from its successor, or, for the last name, from its predecessor. Either way
 * the remaining names keep single, original separators. Only called with
 * `names.length > 1`; a line's only name is removed with its whole line.
 */
function nameRemovalRange(
  names: readonly ScriptDeclaredCommand[],
  index: number,
): [number, number] {
  const target = names[index];
  return index < names.length - 1
    ? [target.range[0], names[index + 1].range[0]]
    : [names[index - 1].range[1], target.range[1]];
}

/**
 * The `[start, end)` range that deletes `line` entirely, terminator included.
 * The header's last line can lack a terminator (a file that is nothing but
 * header); there the newline *before* the line goes instead, so the file does
 * not end in a newly empty line.
 */
function lineRemovalRange(text: string, line: PragmaLine): [number, number] {
  if (line.lineEnd > line.contentEnd || line.lineStart === 0) {
    return [line.lineStart, line.lineEnd];
  }
  const precedingTerminatorLength = text[line.lineStart - 2] === '\r' ? 2 : 1;
  return [line.lineStart - precedingTerminatorLength, line.lineEnd];
}

function declaredCommands(sourceCode: ShellSourceCode): ScriptDeclaredCommand[] {
  return readPragmaLines(sourceCode.text).flatMap((line) => line.names);
}

function removeDeclaration(
  sourceCode: ShellSourceCode,
  declared: ScriptDeclaredCommand,
  fixer: RuleTextEditor,
): RuleTextEdit | null {
  const text = sourceCode.text;
  for (const line of readPragmaLines(text)) {
    const index = line.names.findIndex(
      (candidate) =>
        candidate.name === declared.name &&
        candidate.range[0] === declared.range[0] &&
        candidate.range[1] === declared.range[1],
    );
    if (index === -1) {
      continue;
    }
    return fixer.removeRange(
      line.names.length === 1 ? lineRemovalRange(text, line) : nameRemovalRange(line.names, index),
    );
  }
  // Not one of this file's pragma declarations (for example, produced by a
  // different convention): there is nothing this convention can safely edit.
  return null;
}

/**
 * A name a pragma line can declare: one whitespace-free word that does not
 * start a trailing remark (`#`).
 */
const DECLARABLE_NAME = /^[^\s#]\S*$/u;

/**
 * Where to write a new pragma line so that it is in the header: directly
 * below the shebang when the file has one (above it, the shebang would stop
 * being line 1), otherwise as the first line. Either place is always a header
 * line, whatever the rest of the header holds.
 */
function declarationHint(command: string, sourceCode: ShellSourceCode): string | null {
  if (!DECLARABLE_NAME.test(command)) return null;
  const where = sourceCode.text.startsWith('#!')
    ? 'on a line below the shebang'
    : 'as the first line of the file';
  return `Add \`# uses: ${command}\` ${where}.`;
}

/**
 * The reference {@link DeclarationConvention}: a script declares the external
 * commands it uses in `# uses:` comments in its header.
 *
 * ```sh
 * #!/usr/bin/env bash
 * # uses: jq curl
 * # uses: git
 * set -euo pipefail
 * ```
 *
 * declares `jq`, `curl`, and `git`. The header is the run of blank and
 * comment-only lines at the top of the file; a `# uses:` comment after the
 * first command is not a declaration. Several pragma lines accumulate, names
 * are whitespace-separated, and each declaration is `kind: 'script'` with a
 * `range` that covers exactly that name. A word starting with `#` ends the list and begins a trailing
 * remark: `# uses: jq # for json` declares only `jq`.
 *
 * Its `removeDeclaration` hook deletes one name and the whitespace that
 * separated it, or the whole pragma line (with its `\n` or `\r\n`) when that
 * name was the line's last.
 *
 * Its `declarationHint` hook tells a person exactly what to add: the line
 * `# uses: curl`, on a line below the shebang, or as the first line of the
 * file when there is no shebang. A name a pragma cannot express (one with
 * whitespace, or starting with `#`) gets no hint.
 *
 * Bind it with `settings: { sh: { declarationConvention: commentPragma } }`.
 *
 * @public
 */
export const commentPragma: Readonly<Required<DeclarationConvention>> = Object.freeze({
  declaredCommands,
  removeDeclaration,
  declarationHint,
});
