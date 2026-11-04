/**
 * How the built-in convention consumers (`sh/no-undeclared-commands`,
 * `sh/no-unused-declarations`) ask the bound convention for a file's
 * declarations: with that file's {@link LintedFile}, once per file, and with
 * every returned declaration checked against its kind before a rule trusts
 * it.
 *
 * The check exists because a declaration's kind decides where a report goes
 * and whether a fix is offered. A declaration of an unknown kind, or one
 * missing its kind's fields, would otherwise be reported at a made-up
 * location or crash deep inside a rule; failing with the declaration in the
 * message makes the convention's bug the thing the user sees.
 */
import type {
  ConfigurationDeclaredCommand,
  DeclarationConvention,
  DeclaredCommand,
  FileDeclaredCommand,
  LintedFile,
  ScriptDeclaredCommand,
} from '../declaration-conventions/declaration-convention.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';

/** Where the built-in consumers read the convention from, named in a validation error. */
const SETTING = 'settings.sh.declarationConvention';

/**
 * A frozen copy of the three fields of `context` that name the linted file.
 * The built-in rules hand a convention this copy rather than their whole
 * context, so a convention sees which file it is reading and nothing it could
 * report through or keep that belongs to another file.
 *
 * @internal
 */
export function lintedFileOf(context: LintedFile): LintedFile {
  return Object.freeze({
    filename: context.filename,
    physicalFilename: context.physicalFilename,
    cwd: context.cwd,
  });
}

/** `value` is a non-empty string. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/**
 * Why `value` is not a valid {@link DeclaredCommand}, or `null` when it is.
 * Each kind is held to exactly the fields its reports need.
 */
function invalidReason(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return 'it is not an object';
  const declared = value as Record<string, unknown>;
  if (!isNonEmptyString(declared.name)) return '`name` must be a non-empty string';
  switch (declared.kind) {
    case undefined:
    case 'script': {
      const { range } = declared;
      return Array.isArray(range) &&
        range.length === 2 &&
        range.every((offset) => Number.isInteger(offset) && (offset as number) >= 0) &&
        (range[0] as number) <= (range[1] as number)
        ? null
        : 'a script declaration needs `range`: two offsets [start, end) with 0 <= start <= end';
    }
    case 'file':
      if (!isNonEmptyString(declared.path)) {
        return 'a file declaration needs `path`: a non-empty string';
      }
      return declared.line === undefined ||
        (Number.isInteger(declared.line) && (declared.line as number) >= 1)
        ? null
        : 'the optional `line` of a file declaration must be a positive integer';
    case 'configuration':
      return isNonEmptyString(declared.description)
        ? null
        : 'a configuration declaration needs `description`: a non-empty string';
    default:
      return `\`kind\` must be 'script' (or absent), 'file' or 'configuration', not ${JSON.stringify(declared.kind)}`;
  }
}

/** A short rendering of a declaration for an error message. */
function describeDeclaration(value: unknown): string {
  try {
    // `JSON.stringify` returns `undefined` for a function or `undefined`.
    const text = JSON.stringify(value) as string | undefined;
    return text ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * The declarations `convention` reports for the file `sourceCode` holds,
 * which `file` names. Throws an `Error` naming {@link SETTING} and the
 * offending declaration when one is not a valid {@link DeclaredCommand}.
 *
 * @internal
 */
export function readDeclarations(
  convention: DeclarationConvention,
  sourceCode: ShellSourceCode,
  file: LintedFile,
): DeclaredCommand[] {
  const declarations: unknown = convention.declaredCommands(sourceCode, file);
  if (!Array.isArray(declarations)) {
    throw new Error(
      `Invalid ${SETTING}: \`declaredCommands\` must return an array, but returned ${describeDeclaration(declarations)}.`,
    );
  }
  for (const declared of declarations) {
    const reason = invalidReason(declared);
    if (reason !== null) {
      throw new Error(
        `Invalid ${SETTING}: \`declaredCommands\` returned the declaration ${describeDeclaration(declared)}, but ${reason}.`,
      );
    }
  }
  return declarations as DeclaredCommand[];
}

/**
 * How a report names where an out-of-script declaration lives:
 * `path:line` (or `path` when the line is unknown) for a file, the
 * description for configuration.
 *
 * @internal
 */
export function declarationSourceText(
  declared: FileDeclaredCommand | ConfigurationDeclaredCommand,
): string {
  if (declared.kind === 'file') {
    return declared.line === undefined
      ? declared.path
      : `${declared.path}:${String(declared.line)}`;
  }
  return declared.description;
}

/**
 * Whether `declared` is written in the linted script. An absent `kind` is the
 * original `{ name, range }` shape and means exactly that.
 *
 * @internal
 */
export function isScriptDeclaration(declared: DeclaredCommand): declared is ScriptDeclaredCommand {
  return declared.kind === undefined || declared.kind === 'script';
}
