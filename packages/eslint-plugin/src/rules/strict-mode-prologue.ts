/**
 * The shared definition of where a script establishes shell options. Policy
 * rules consume the same normalized project fact, without owning one another's
 * requirements or retaining state across configs or files.
 * ESLINT_SH_STRICT_MODE_SETTING identifies a malformed project prologue fact;
 * rule-option schema failures remain ESLint responsibilities.
 */
import { DplIn, DplOut } from 'sh-ast';
import {
  analysisDialect,
  describeWordAtPosition,
  isSingleField,
  resolveWordTextAtPosition,
} from '../language/word-resolution.js';
import { configurationMessage } from '../configuration-message.js';
import type { SettingsConfig } from '@eslint/core';
import type { ShellFile, ShellNodeOf } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import {
  applySetOptionChanges,
  parseSetArguments,
  SET_POSITIONAL_OPERAND,
  shebangOptionChanges,
} from './set-options.js';
import type { ParsedSetArguments, SetOptionChange } from './set-options.js';

/** The normalized project definition, independent of any required option list. @internal */
export interface StrictModePrologue {
  /** Whether interpreter flags count, despite being bypassed by `bash script.sh`. */
  readonly allowShebangOnly: boolean;
  /** Positive number of top-level statements whose final option state counts. */
  readonly withinStatements: number;
}

/** The user-written path of the shared project fact, extended with its offending field. */
const SETTING = 'settings.sh.strictModePrologue';

/**
 * Normalizes the shared project fact at rule creation, following the other
 * shared-settings resolvers: absence uses defaults, malformed explicit values
 * throw a named configuration error. No cache can leak a file's configuration.
 * @throws Error with `ESLINT_SH_STRICT_MODE_SETTING` for malformed shared project facts.
 * @internal
 */
export function resolveStrictModePrologue(settings: SettingsConfig): StrictModePrologue {
  const sh: unknown = settings.sh;
  const value: unknown =
    typeof sh === 'object' && sh !== null && 'strictModePrologue' in sh
      ? sh.strictModePrologue
      : undefined;
  if (value === undefined) {
    return { allowShebangOnly: false, withinStatements: 5 };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw Object.assign(
      new Error(configurationMessage(SETTING, 'expected a prologue definition object', value)),
      { code: 'ESLINT_SH_STRICT_MODE_SETTING' },
    );
  }
  for (const key of Object.keys(value)) {
    if (key !== 'allowShebangOnly' && key !== 'withinStatements') {
      throw Object.assign(
        new Error(
          configurationMessage(
            `${SETTING}.${key}`,
            'unknown prologue definition field',
            (value as Record<string, unknown>)[key],
          ),
        ),
        { code: 'ESLINT_SH_STRICT_MODE_SETTING' },
      );
    }
  }
  const allowShebangOnly = 'allowShebangOnly' in value ? value.allowShebangOnly : undefined;
  const withinStatements = 'withinStatements' in value ? value.withinStatements : undefined;
  if (allowShebangOnly !== undefined && typeof allowShebangOnly !== 'boolean') {
    throw Object.assign(
      new Error(
        configurationMessage(`${SETTING}.allowShebangOnly`, 'must be a boolean', allowShebangOnly),
      ),
      { code: 'ESLINT_SH_STRICT_MODE_SETTING' },
    );
  }
  if (
    withinStatements !== undefined &&
    (typeof withinStatements !== 'number' ||
      !Number.isInteger(withinStatements) ||
      withinStatements < 1)
  ) {
    throw Object.assign(
      new Error(
        configurationMessage(
          `${SETTING}.withinStatements`,
          'must be a positive integer',
          withinStatements,
        ),
      ),
      { code: 'ESLINT_SH_STRICT_MODE_SETTING' },
    );
  }
  return { allowShebangOnly: allowShebangOnly ?? false, withinStatements: withinStatements ?? 5 };
}

/**
 * Whether `stmt` is a plain, foreground, top-level `set` command, and if so
 * the option changes its arguments make (read through `sourceCode`, so a
 * non-static argument ends the reading).
 *
 * @internal
 */
export function setStatementArguments(
  stmt: ShellNodeOf<'Stmt'>,
  sourceCode: ShellSourceCode,
): ParsedSetArguments | undefined {
  if (stmt.background) {
    return undefined;
  }
  const { cmd } = stmt;
  if (cmd?.type !== 'CallExpr' || sourceCode.getCommandName(cmd) !== 'set') {
    return undefined;
  }
  const parsed = parseSetWords(sourceCode, cmd.args.slice(1));
  const bash = analysisDialect(sourceCode.dialect) === 'bash';
  const onlyClosesDescriptors = stmt.redirs.every((redirect) => {
    if (redirect.op !== DplIn && redirect.op !== DplOut) return false;
    const descriptor = redirect.n?.value;
    if (
      descriptor !== undefined &&
      !(bash
        ? /^[0-9]+$/u.test(descriptor) && Number(descriptor) <= 0x7fff_ffff
        : /^[0-9]$/u.test(descriptor))
    )
      return false;
    return (
      redirect.word !== undefined && resolveWordTextAtPosition(sourceCode, redirect.word) === '-'
    );
  });
  if (onlyClosesDescriptors) return parsed;
  // The redirection may fail before set runs. A successful disable can
  // invalidate an earlier proof, but an enable here establishes none.
  const final = new Map(parsed.changes.map((change) => [change.option, change]));
  return {
    changes: [...final.values()].filter((change) => !change.enable),
    stoppedBy: 'unknown',
  };
}

/** Reads shell set options from the proven argument shape. @internal */
export function parseSetWords(
  source: ShellSourceCode,
  words: readonly ShellNodeOf<'Word'>[],
): ParsedSetArguments {
  const args: (string | null | typeof SET_POSITIONAL_OPERAND)[] = [];
  for (const word of words) {
    const facts = describeWordAtPosition(source, word);
    if (facts.fields.max === 0) continue;
    if (facts.resolution.static && isSingleField(facts)) {
      args.push(facts.resolution.text);
    } else {
      const first = facts.knownPrefix.charAt(0);
      args.push(
        isSingleField(facts) && first !== '' && first !== '-' && first !== '+'
          ? SET_POSITIONAL_OPERAND
          : null,
      );
    }
  }
  return parseSetArguments(args);
}

/** The known option changes for a plain `set` statement. @internal */
export function setStatementChanges(
  stmt: ShellNodeOf<'Stmt'>,
  sourceCode: ShellSourceCode,
): readonly SetOptionChange[] {
  return setStatementArguments(stmt, sourceCode)?.changes ?? [];
}

/**
 * The options enabled after applying `seed`, then each statement's `set`
 * changes in order.
 * @internal
 */
export function enabledAfter(
  seed: readonly SetOptionChange[],
  statementChanges: readonly (readonly SetOptionChange[])[],
): Set<string> {
  const enabled = applySetOptionChanges(new Set(), seed);
  for (const changes of statementChanges) {
    applySetOptionChanges(enabled, changes);
  }
  return enabled;
}

/**
 * The options a file's prologue leaves enabled: the state after the first
 * `withinStatements` top-level statements of `file`, plus the shebang's
 * options when `allowShebangOnly` is set. This is the single definition of
 * "what the prologue enables", shared with other rules (such as
 * `no-unchecked-cd`) that need to know whether strict mode is in force.
 *
 * @internal
 */
export function prologueOptionState(
  file: ShellFile,
  sourceCode: ShellSourceCode,
  config: StrictModePrologue,
): { enabled: ReadonlySet<string>; hasUnknownOptions: boolean } {
  const shebangChanges = config.allowShebangOnly ? shebangOptionChanges(sourceCode.text) : [];
  const statements = file.stmts.slice(0, config.withinStatements);
  const argumentsByStatement = statements.map((stmt) => setStatementArguments(stmt, sourceCode));
  return {
    enabled: enabledAfter(
      shebangChanges,
      argumentsByStatement.map((args) => args?.changes ?? []),
    ),
    hasUnknownOptions: argumentsByStatement.some((args) => args?.stoppedBy === 'unknown'),
  };
}
