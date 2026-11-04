/**
 * Test harness for declaration conventions: runs a convention the way a
 * consuming rule does, through a real ESLint `Linter` with the convention
 * bound in `settings.sh.declarationConvention`.
 *
 * The probe rule below stands in for the (separately specified) rules that
 * consume a convention. It resolves the binding with the real rule-side
 * helper, reports every declared command at its declaration range, and —
 * for the names listed in its `remove` option — attaches the convention's
 * `removeDeclaration` fix, so fixes are applied by ESLint's own fix pipeline
 * (`verifyAndFix`), not by hand-splicing ranges.
 */
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import shPlugin from '../src/index.js';
import type {
  DeclarationConvention,
  LintedFile,
  ScriptDeclaredCommand,
  ShellSourceCode,
} from '../src/index.js';
import type { ShellLanguageOptions } from '../src/language/shell-language-options.js';
import { createRule } from '../src/rules/create-rule.js';
import { resolveDeclarationConvention } from '../src/rules/resolve-declaration-convention.js';

/**
 * The probe's options: declared names whose declarations it asks the
 * convention to remove, and the rule-option convention binding that
 * `resolveDeclarationConvention` reads first.
 */
interface ProbeOptions {
  readonly remove?: readonly string[];
  readonly declarationConvention?: unknown;
}

/**
 * Reports `declared <name>` at each declaration's range. Inert (no reports)
 * when no convention is bound, exactly as a consuming rule must be.
 */
const declarationProbe = createRule<[ProbeOptions?], 'declared'>({
  name: 'declaration-probe',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          remove: { type: 'array', items: { type: 'string' } },
          declarationConvention: {},
        },
        additionalProperties: false,
      },
    ],
    messages: { declared: 'declared {{name}}' },
  },
  create(context) {
    const convention = resolveDeclarationConvention(context);
    if (convention === null) {
      return {};
    }
    const remove = new Set(context.options[0]?.remove ?? []);
    const { sourceCode } = context;
    return {
      File() {
        for (const declared of convention.declaredCommands(sourceCode, context)) {
          // The probe exercises in-script conventions; other kinds have no range to report at.
          if (declared.kind !== undefined && declared.kind !== 'script') continue;
          const removeDeclaration = convention.removeDeclaration?.bind(convention);
          context.report({
            loc: {
              start: sourceCode.getLocFromIndex(declared.range[0]),
              end: sourceCode.getLocFromIndex(declared.range[1]),
            },
            messageId: 'declared',
            data: { name: declared.name },
            fix:
              remove.has(declared.name) && removeDeclaration
                ? (fixer) => removeDeclaration(sourceCode, declared, fixer)
                : null,
          });
        }
      },
    };
  },
});

/** What a harness run binds and asks for. @internal */
export interface HarnessOptions {
  /** Bound as `settings.sh.declarationConvention`; omitted means nothing is bound. */
  readonly convention?: unknown;
  /** Names the probe asks the convention to remove. */
  readonly remove?: readonly string[];
  /** Passed as the probe rule's own `declarationConvention` option; omitted means none. */
  readonly optionConvention?: unknown;
}

function probeConfig(options: HarnessOptions): LinterNS.Config[] {
  return [
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin, probe: { rules: { 'declaration-probe': declarationProbe } } },
      language: 'sh/sh',
      ...(options.convention === undefined
        ? {}
        : { settings: { sh: { declarationConvention: options.convention } } }),
      rules: {
        'probe/declaration-probe': [
          'error',
          {
            remove: [...(options.remove ?? [])],
            ...(options.optionConvention === undefined
              ? {}
              : { declarationConvention: options.optionConvention }),
          },
        ],
      },
    },
  ];
}

/**
 * Lints `code` with the probe and returns its messages.
 *
 * @internal
 */
export function lintDeclarations(code: string, options: HarnessOptions): LinterNS.LintMessage[] {
  return new Linter().verify(code, probeConfig(options), { filename: 'script.sh' });
}

/**
 * Applies the convention's removal fixes for `remove` until stable and
 * returns the fixed text.
 *
 * @internal
 */
export function fixDeclarations(
  code: string,
  convention: DeclarationConvention,
  remove: readonly string[],
): string {
  return new Linter().verifyAndFix(code, probeConfig({ convention, remove }), {
    filename: 'script.sh',
  }).output;
}

/**
 * Parses `code` through the real language (with `languageOptions`, when
 * given) and returns the `ShellSourceCode` a rule would receive, for calling
 * a convention's methods, or another internal analysis helper, directly.
 *
 * @internal
 */
export function sourceCodeFor(
  code: string,
  languageOptions?: ShellLanguageOptions,
): ShellSourceCode {
  let captured: ShellSourceCode | undefined;
  const capture = createRule({
    name: 'capture-source-code',
    meta: { type: 'problem', schema: [] },
    create(context) {
      captured = context.sourceCode;
      return {};
    },
  });
  new Linter().verify(
    code,
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin, probe: { rules: { capture } } },
      language: 'sh/sh',
      ...(languageOptions === undefined ? {} : { languageOptions }),
      rules: { 'probe/capture': 'error' },
    },
    { filename: 'script.sh' },
  );
  if (captured === undefined) {
    throw new Error('the capture rule did not run');
  }
  return captured;
}

/**
 * The file name the harness lints under, as a convention's `file` argument
 * sees it.
 *
 * @internal
 */
export const HARNESS_FILE: LintedFile = Object.freeze({
  filename: 'script.sh',
  physicalFilename: 'script.sh',
  cwd: process.cwd(),
});

/**
 * The in-script declarations `convention` reports for `code`, as plain
 * `{ name, range }` pairs for `toEqual` assertions. A declaration of another
 * kind fails the call, since the conventions this is used with declare only
 * in the script.
 *
 * @internal
 */
export function declarationsIn(
  code: string,
  convention: DeclarationConvention,
): { name: string; range: [number, number] }[] {
  return convention.declaredCommands(sourceCodeFor(code), HARNESS_FILE).map((declared) => {
    if (declared.kind !== undefined && declared.kind !== 'script') {
      throw new Error(`expected an in-script declaration, got kind '${declared.kind}'`);
    }
    const script: ScriptDeclaredCommand = declared;
    return { name: script.name, range: [...script.range] };
  });
}
