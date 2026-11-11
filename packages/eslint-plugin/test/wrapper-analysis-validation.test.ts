/** Source helpers preserve analysis-owned configuration errors and distinguish defaults from explicit wrapper policy. */
import { ShAnalyzeInvalidWrapperSpecError } from 'sh-analysis';
import type { ResolveArgv0Options } from 'sh-analysis';
import { expect, it } from 'vitest';
import { sourceCodeFor } from './declaration-convention-harness.js';

/** Malformed plain-JavaScript configurations cannot be expressed by the public TypeScript shape. */
const invalidTables: readonly (readonly [string, unknown])[] = [
  ['null table', null],
  ['non-array table', {}],
  ['sparse table', Array<unknown>(1)],
  ['null entry', [null]],
  ['non-object entry', [3]],
  ['sparse flag list', [{ names: ['env'], noArgFlags: Array<string>(1) }]],
];

it.each(invalidTables)(
  'preserves the analysis configuration error for a %s through both helper entry points',
  (_name, table) => {
    const source = sourceCodeFor('env echo\n');
    const site = source.getCommandInventory().commands.at(0);
    if (site === undefined) throw new Error('expected the represented invocation');
    // This intentional assertion models untyped JavaScript callers at the public boundary.
    const options = { transparentWrappers: table } as ResolveArgv0Options;
    for (const query of [
      () => source.resolveInvokedCommand(site.node, options),
      () => site.resolveInvokedCommand(options),
    ]) {
      let failure: unknown;
      try {
        query();
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(ShAnalyzeInvalidWrapperSpecError);
      expect(failure).toHaveProperty('code', 'SH_ANALYSIS_INVALID_WRAPPER_SPEC');
    }
    expect(source.resolveInvokedCommand(site.node)?.effective).toEqual({
      static: true,
      text: 'echo',
    });
  },
);

/** Frozen entries may occur repeatedly; shared identity does not make an otherwise valid table invalid. */
const shared = Object.freeze({ names: Object.freeze(['env']) });
const validOptions: readonly (readonly [string, ResolveArgv0Options | undefined, string])[] = [
  ['omitted options', undefined, 'echo'],
  ['omitted table', {}, 'echo'],
  // JavaScript callers may explicitly supply undefined even with exact optional TypeScript fields.
  [
    'explicit undefined table',
    { transparentWrappers: undefined } as unknown as ResolveArgv0Options,
    'echo',
  ],
  ['explicit empty table', { transparentWrappers: [] }, 'env'],
  ['frozen table', { transparentWrappers: Object.freeze([shared]) }, 'echo'],
  ['repeated entry identity', { transparentWrappers: [shared, shared] }, 'echo'],
];

it.each(validOptions)(
  'preserves %s semantics for both helper entry points',
  (_name, options, command) => {
    const source = sourceCodeFor('env echo\n');
    const site = source.getCommandInventory().commands.at(0);
    if (site === undefined) throw new Error('expected the represented invocation');
    const expected = { static: true, text: command };
    expect(source.resolveInvokedCommand(site.node, options)?.effective).toEqual(expected);
    expect(site.resolveInvokedCommand(options).effective).toEqual(expected);
  },
);
