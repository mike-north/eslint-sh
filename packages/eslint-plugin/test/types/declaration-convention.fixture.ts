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
import type {
  ConfigurationDeclaredCommand,
  DeclarationConvention,
  DeclaredCommand,
  FileDeclaredCommand,
  LintedFile,
  ScriptDeclaredCommand,
  ShellRuleContext,
  ShellSourceCode,
} from '../../src/index.js';

// --- `declaredCommands(sourceCode, file): DeclaredCommand[]`; `{ name, range }` --

/** A convention with only `declaredCommands` is complete: the edit hook is optional. @internal */
export const withoutHook: DeclarationConvention = {
  declaredCommands(sourceCode: ShellSourceCode): DeclaredCommand[] {
    return sourceCode.text.startsWith('# uses: jq') ? [{ name: 'jq', range: [8, 10] }] : [];
  },
};

// --- Where a declaration lives: three named kinds (issue #204) -------------

/** The original `{ name, range }` shape is an in-script declaration; so is an explicit kind. @internal */
export const inScript: ScriptDeclaredCommand[] = [
  { name: 'jq', range: [8, 10] },
  { kind: 'script', name: 'jq', range: [8, 10] },
];

/** A file declaration names its path, and its line when known. @internal */
export const inFile: FileDeclaredCommand[] = [
  { kind: 'file', name: 'git', path: 'deploy.commands' },
  { kind: 'file', name: 'git', path: 'deploy.commands', line: 3 },
];

/** A configuration declaration describes its configuration. @internal */
export const inConfiguration: ConfigurationDeclaredCommand = {
  kind: 'configuration',
  name: 'git',
  description: 'the `web` image list in eslint.config.js',
};

/** Every kind is a `DeclaredCommand`. @internal */
export const anyKind: DeclaredCommand[] = [...inScript, ...inFile, inConfiguration];

/** A convention reads the linted file from its second argument. @internal */
export const perScript: DeclarationConvention = {
  declaredCommands(_sourceCode: ShellSourceCode, file: LintedFile): DeclaredCommand[] {
    return [{ kind: 'file', name: 'git', path: `${file.physicalFilename}.commands`, line: 1 }];
  },
};

/** Each kind demands its own fields, and only known kinds exist. @internal */
export const kindFieldsRequired = [
  // @ts-expect-error -- a file declaration must name its path
  { kind: 'file', name: 'git', line: 3 } satisfies DeclaredCommand,
  // @ts-expect-error -- a configuration declaration must describe its source
  { kind: 'configuration', name: 'git' } satisfies DeclaredCommand,
  // @ts-expect-error -- a script declaration must carry its range, even with an explicit kind
  { kind: 'script', name: 'git' } satisfies DeclaredCommand,
  // @ts-expect-error -- an out-of-script declaration has no range to overload
  { kind: 'file', name: 'git', path: 'p', range: [0, 1] } satisfies FileDeclaredCommand,
  // @ts-expect-error -- there is no fourth kind
  { kind: 'manifest', name: 'git', path: 'p' } satisfies DeclaredCommand,
];

/** A reader must narrow on `kind` before reading `range`. @internal */
export function rangeOf(declared: DeclaredCommand): readonly [number, number] | null {
  // @ts-expect-error -- `range` exists only on the script kind
  const _unnarrowed: unknown = declared.range;
  return declared.kind === 'file' || declared.kind === 'configuration' ? null : declared.range;
}

/** A caller passes the linted file; a rule's own context is one. @internal */
export function callers(
  convention: DeclarationConvention,
  context: ShellRuleContext,
): DeclaredCommand[] {
  const file: LintedFile = context;
  // @ts-expect-error -- the linted file is a required argument for callers
  convention.declaredCommands(context.sourceCode);
  return convention.declaredCommands(context.sourceCode, file);
}

/** The edit hook is only ever handed an in-script declaration. @internal */
export function hookArgument(
  convention: Required<DeclarationConvention>,
  sourceCode: ShellSourceCode,
  fixer: RuleTextEditor,
): void {
  convention.removeDeclaration(sourceCode, inScript[0], fixer);
  // @ts-expect-error -- no edit of the script removes a declaration written elsewhere
  convention.removeDeclaration(sourceCode, inFile[0], fixer);
}

/** A convention with the hook may return one fix, several fixes, or `null`. @internal */
export const withHook: DeclarationConvention = {
  declaredCommands: () => [],
  removeDeclaration(
    _sourceCode: ShellSourceCode,
    declared: ScriptDeclaredCommand,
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

/** A declaration carries a name and its source; a bare name is no declaration. @internal */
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
  declared: ScriptDeclaredCommand,
  fixer: RuleTextEditor,
): RuleTextEdit | RuleTextEdit[] | null {
  return commentPragma.removeDeclaration(sourceCode, declared, fixer);
}
