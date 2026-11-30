/**
 * Where the subscript opened at `open` closes, following Bash's
 * `skip_matched_pair` as `valid_array_reference` uses it: nested brackets
 * count, a backslash escapes the next character, and single- and
 * double-quoted strings are skipped. `null` means the subscript never
 * closes. `undefined` means it holds a backquote, `$(` or `${`, whose extent
 * Bash finds by parsing a command or expansion, which is not modeled here.
 */
function subscriptClose(text: string, open: number): number | null | undefined {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '`' || (char === '$' && (next === '(' || next === '{'))) return undefined;
    if (char === '\\') {
      index++;
    } else if (char === '[') {
      depth++;
    } else if (char === ']') {
      depth--;
      if (depth === 0) return index;
    } else if (char === "'") {
      index = text.indexOf("'", index + 1);
      if (index === -1) return null;
    } else if (char === '"') {
      for (index++; index < text.length && text[index] !== '"'; index++) {
        const quoted = text[index];
        if (quoted === '`' || (quoted === '$' && /[({]/u.test(text[index + 1] ?? ''))) {
          return undefined;
        }
        if (quoted === '\\') index++;
      }
      if (index >= text.length) return null;
    }
  }
  return null;
}

/**
 * Whether a resolved destination can name a Bash variable or array member:
 * a name, or a name followed by a non-empty subscript whose closing bracket
 * ends the text. Bash rejects anything else, such as `a[1][2]` or `a["1]`, as
 * "not a valid identifier" before the builtin does anything else. A
 * subscript holding a command substitution or `${` is assumed to be valid.
 *
 * @internal
 */
export function isBashBuiltinDestination(text: string): boolean {
  const name = /^[A-Za-z_][A-Za-z0-9_]*/u.exec(text)?.[0];
  if (name === undefined) return false;
  if (name.length === text.length) return true;
  if (text[name.length] !== '[' || text[name.length + 1] === ']') return false;
  const close = subscriptClose(text, name.length);
  return close === undefined || close === text.length - 1;
}
