/**
 * The one path by which a rule reads a bound convention's declarations for
 * the file it is linting. The built-in consumers (`sh/no-undeclared-commands`,
 * `sh/no-unused-declarations`) and a pack's own rules all call
 * {@link readDeclaredCommands}, so they hand the convention the same
 * {@link LintedFile} and trust only declarations that passed the same checks.
 *
 * The checks exist because a declaration's kind decides where a report goes
 * and whether a fix is offered. A declaration of an unknown kind, one missing
 * its kind's fields, or a script range outside the text would otherwise be
 * reported at a made-up location, crash deep inside a rule, or be silently
 * accepted by a rule that only reads names. Failing with the declaration and
 * the setting in the message makes the convention's bug the thing the user
 * sees.
 *
 * ESLINT_SH_DECLARATION_OUTPUT identifies invalid extension results. Exceptions thrown by convention hooks belong to the extension and propagate unchanged.
 */
import { configurationMessage, describeConfigurationValue } from '../configuration-message.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import type {
  DeclarationConvention,
  DeclaredCommand,
  LintedFile,
} from './declaration-convention.js';

/**
 * The binding a validation error names. A convention can only be bound in
 * settings in practice: ESLint copies rule options with `structuredClone`,
 * which rejects an object with methods.
 */
const BINDING = 'settings.sh.declarationConvention';

/**
 * What {@link readDeclaredCommands} reads from a rule's context: the linted
 * file and its source code. Any shell rule's `context` satisfies it.
 *
 * @public
 */
export interface DeclarationReadContext extends LintedFile {
  /** The source code of the file being linted. */
  readonly sourceCode: ShellSourceCode;
}

/**
 * The only view of the linted file a convention's hooks receive: `filename`,
 * `physicalFilename` and `cwd`, frozen. A rule's `context` must never reach a
 * hook, because it would let a convention report, read options or reach other
 * rule state.
 *
 * @internal
 */
export function toLintedFile(context: LintedFile): LintedFile {
  return Object.freeze({
    filename: context.filename,
    physicalFilename: context.physicalFilename,
    cwd: context.cwd,
  });
}

/** `value` is a non-empty string with no line break or NUL, fit to name a source in one message line. */
function isSingleLine(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !/[\r\n\0]/u.test(value);
}

/**
 * Why `value` is not a valid {@link DeclaredCommand} for a file whose text is
 * `textLength` UTF-16 units long, or `null` when it is. Each kind is held to
 * exactly the fields its reports need.
 */
function invalidReason(value: unknown, textLength: number): string | null {
  if (typeof value !== 'object' || value === null) return 'it is not an object';
  const declared = value as Record<string, unknown>;
  if (typeof declared.name !== 'string' || declared.name === '') {
    return '`name` must be a non-empty string';
  }
  switch (declared.kind) {
    case 'script': {
      const { range } = declared;
      const valid =
        Array.isArray(range) &&
        range.length === 2 &&
        Number.isInteger(range[0]) &&
        Number.isInteger(range[1]) &&
        0 <= (range[0] as number) &&
        (range[0] as number) <= (range[1] as number) &&
        (range[1] as number) <= textLength;
      return valid
        ? null
        : `a script declaration needs \`range\`: two offsets [start, end) with 0 <= start <= end <= ${String(textLength)}, the length of the linted text`;
    }
    case 'file':
      if (!isSingleLine(declared.path)) {
        return 'a file declaration needs `path`: a non-empty single-line path, relative to `cwd` or absolute';
      }
      return declared.line === undefined ||
        (Number.isInteger(declared.line) && (declared.line as number) >= 1)
        ? null
        : 'the optional `line` of a file declaration must be a positive integer';
    case 'described':
      return isSingleLine(declared.description)
        ? null
        : 'a described declaration needs `description`: a non-empty single line';
    case undefined:
      return "`kind` is missing: it must be 'script', 'file' or 'described'";
    default:
      return `\`kind\` must be 'script', 'file' or 'described', not ${describeConfigurationValue(declared.kind)}`;
  }
}

/**
 * Returns the declarations `convention` makes for the file `context` is
 * linting, after checking each one against its kind. Call it from a rule's
 * listener with the convention `resolveDeclarationConvention` returned and
 * the rule's own `context`.
 *
 * The convention receives a frozen {@link LintedFile} holding only
 * `filename`, `physicalFilename` and `cwd`, never the whole context, so it
 * sees which file it is reading and nothing it could report through.
 *
 * Throws an `Error` naming the declaration-convention setting and showing the
 * offending value when
 * `declaredCommands` does not return an array, or returns a declaration with
 * a missing or unknown `kind`, without its kind's fields, or with a `range`
 * outside the linted text.
 *
 * @example
 * ```ts
 * const convention = resolveDeclarationConvention(context);
 * if (convention === null) return {};
 * return {
 *   File() {
 *     for (const declared of readDeclaredCommands(convention, context)) {
 *       if (declared.kind === 'script') {
 *         // declared.range is an offset pair into context.sourceCode.text
 *       }
 *     }
 *   },
 * };
 * ```
 *
 * @throws Error with `ESLINT_SH_DECLARATION_OUTPUT` for invalid hook results.
 * Exceptions thrown by the convention itself pass through unchanged, including their causes.
 * @public
 */
export function readDeclaredCommands(
  convention: DeclarationConvention,
  context: DeclarationReadContext,
): DeclaredCommand[] {
  const { sourceCode } = context;
  const file = toLintedFile(context);
  const declarations: unknown = convention.declaredCommands(sourceCode, file);
  if (!Array.isArray(declarations)) {
    throw Object.assign(
      new Error(
        configurationMessage(`${BINDING}.declaredCommands`, 'must return an array', declarations),
      ),
      { code: 'ESLINT_SH_DECLARATION_OUTPUT' },
    );
  }
  for (const [index, declared] of declarations.entries()) {
    const reason = invalidReason(declared, sourceCode.text.length);
    if (reason !== null) {
      throw Object.assign(
        new Error(
          configurationMessage(
            `${BINDING}.declaredCommands[${String(index)}]`,
            `returned an invalid declaration: ${reason}`,
            declared,
          ),
        ),
        { code: 'ESLINT_SH_DECLARATION_OUTPUT' },
      );
    }
  }
  return declarations as DeclaredCommand[];
}
