/**
 * Compile-time contract of the public declaration-convention types, checked
 * by `../declaration-convention-types.test.ts`, which type-checks this file
 * and requires zero diagnostics. Lines marked `@ts-expect-error` MUST fail to
 * compile; every other line MUST compile.
 *
 * Everything is imported from the package entry point, so this also proves
 * the types are part of the public surface.
 *
 * This file is never executed.
 */
import type { RuleTextEdit, RuleTextEditor } from '@eslint/core';
import { commentPragma } from '../../src/index.js';
import type { DeclarationConvention, DeclaredCommand, ShellSourceCode } from '../../src/index.js';

// --- `declaredCommands(sourceCode): DeclaredCommand[]`; `{ name, range }` --

/** A convention with only `declaredCommands` is complete: the edit hook is optional. @internal */
export const withoutHook: DeclarationConvention = {
  declaredCommands(sourceCode: ShellSourceCode): DeclaredCommand[] {
    return sourceCode.text.startsWith('# uses: jq') ? [{ name: 'jq', range: [8, 10] }] : [];
  },
};

/** A convention with the hook may return one fix, several fixes, or `null`. @internal */
export const withHook: DeclarationConvention = {
  declaredCommands: () => [],
  removeDeclaration(
    _sourceCode: ShellSourceCode,
    declared: DeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null {
    if (declared.name === 'none') return null;
    if (declared.name === 'many') return [fixer.removeRange([0, 1]), fixer.removeRange([2, 3])];
    return fixer.removeRange([declared.range[0], declared.range[1]]);
  },
};

/** `declaredCommands` is required. @internal */
export const missingDeclaredCommands = [
  // @ts-expect-error -- a convention must implement declaredCommands
  { removeDeclaration: () => null } satisfies DeclarationConvention,
];

/** A declaration carries a name and a range; neither is optional. @internal */
export const missingRange = [
  // @ts-expect-error -- a declared command must carry its source range
  { name: 'jq' } satisfies DeclaredCommand,
];

/** The edit hook returns fixes, not arbitrary values. @internal */
export const wrongHookReturn: DeclarationConvention = {
  declaredCommands: () => [],
  // @ts-expect-error -- removeDeclaration returns a fix, fixes, or null
  removeDeclaration: () => 'remove it',
};

// --- `commentPragma` is a convention whose edit hook is always present -----

/** `commentPragma` is assignable to the interface. @internal */
export const reference: DeclarationConvention = commentPragma;

/** Its hook needs no optional-chaining. @internal */
export function removeWithPragma(
  sourceCode: ShellSourceCode,
  declared: DeclaredCommand,
  fixer: RuleTextEditor,
): RuleTextEdit | RuleTextEdit[] | null {
  return commentPragma.removeDeclaration(sourceCode, declared, fixer);
}
