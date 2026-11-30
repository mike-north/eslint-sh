/** Whether a resolved destination can name a Bash variable or array member. @internal */
export function isBashBuiltinDestination(text: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*(?:\[[\s\S]+\])?$/u.test(text);
}
