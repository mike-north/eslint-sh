/**
 * The subscript text of an array destination that Bash's
 * `valid_array_reference` accepts: no nested or stray brackets, no
 * backslashes or backquotes, and only complete single- or double-quoted
 * strings. Bash's `skipsubscript` reads brackets, quotes and escapes, so
 * `a[1][2]` or `a["1]` is rejected as "not a valid identifier" before the
 * builtin does anything else. Other subscripts Bash accepts are left out
 * on purpose: a caller then treats the destination as invalid.
 */
const SUBSCRIPT = /^(?:[^[\]"'\\`]|"[^"\\`]*"|'[^']*')+$/u;

/** Whether a resolved destination can name a Bash variable or array member. @internal */
export function isBashBuiltinDestination(text: string): boolean {
  const name = /^[A-Za-z_][A-Za-z0-9_]*/u.exec(text)?.[0];
  if (name === undefined) return false;
  const rest = text.slice(name.length);
  return (
    rest === '' ||
    (rest.length > 2 &&
      rest.startsWith('[') &&
      rest.endsWith(']') &&
      SUBSCRIPT.test(rest.slice(1, -1)))
  );
}
