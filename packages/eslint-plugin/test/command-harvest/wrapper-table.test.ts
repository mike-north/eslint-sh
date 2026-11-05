/**
 * The shared wrapper table for the command harvest: sh-ast's defaults, then
 * the dialect's own wrappers (bats' `run`), then the configured names.
 *
 * Expected `run` behavior follows the bats-core manual's description of
 * `run`'s options (`-N`, `!`, `--keep-empty-lines`, `--separate-stderr`,
 * `--`), all before the command.
 *
 * @see https://bats-core.readthedocs.io/en/stable/writing-tests.html#run-test-other-commands
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import { describe, expect, it } from 'vitest';
import { BATS_RUN_WRAPPER } from '../../src/command-harvest/builtins/bats.js';
import { harvestCommands } from '../../src/command-harvest/harvest-commands.js';
import { harvestWrapperTable } from '../../src/command-harvest/wrapper-table.js';
import { sourceCodeFor } from '../declaration-convention-harness.js';

/** The harvested names of a `bats` file, using the bats wrapper table. */
function batsNamesIn(code: string): string[] {
  const sourceCode = sourceCodeFor(code, { dialect: 'bats' });
  const transparentWrappers = harvestWrapperTable('bats', []);
  return [...harvestCommands(sourceCode, { transparentWrappers }).keys()];
}

describe('harvestWrapperTable', () => {
  it('is exactly the defaults when nothing is configured outside bats', () => {
    expect(harvestWrapperTable('bash', [])).toEqual([...DEFAULT_TRANSPARENT_WRAPPERS]);
    expect(harvestWrapperTable('posix', [])).toEqual([...DEFAULT_TRANSPARENT_WRAPPERS]);
  });

  it('appends one name-only entry per configured name, after the defaults', () => {
    expect(harvestWrapperTable('bash', ['with-retry', 'in-docker'])).toEqual([
      ...DEFAULT_TRANSPARENT_WRAPPERS,
      { names: ['with-retry'] },
      { names: ['in-docker'] },
    ]);
  });

  it('adds bats run between the defaults and the configured names for bats files', () => {
    expect(harvestWrapperTable('bats', ['with-retry'])).toEqual([
      ...DEFAULT_TRANSPARENT_WRAPPERS,
      BATS_RUN_WRAPPER,
      { names: ['with-retry'] },
    ]);
  });

  it('puts the network wrapper spec before the name-only entries, so its options win', () => {
    const spec = { names: ['with-retry'], argFlags: ['-n'] };
    expect(harvestWrapperTable('bats', ['with-retry'], spec)).toEqual([
      ...DEFAULT_TRANSPARENT_WRAPPERS,
      BATS_RUN_WRAPPER,
      { names: ['with-retry'], argFlags: ['-n'] },
      { names: ['with-retry'] },
    ]);
  });

  it('adds nothing for a null network wrapper', () => {
    expect(harvestWrapperTable('bash', [], null)).toEqual([...DEFAULT_TRANSPARENT_WRAPPERS]);
  });

  describe('bats run', () => {
    it.each(['/tmp/run', './run', 'tools/run'])(
      'keeps %s as an external dependency whose arguments are opaque',
      (path) => {
        expect(batsNamesIn(`${path} foo\n`)).toEqual([path]);
      },
    );

    it.each([
      ['no options', 'run curl x\n'],
      ['an expected status -N', 'run -1 curl x\n'],
      ['an expected failure !', 'run ! curl x\n'],
      ['--keep-empty-lines', 'run --keep-empty-lines curl x\n'],
      ['--separate-stderr and --', 'run --separate-stderr -- curl x\n'],
    ])('with %s uses the command it runs, not run', (_label, code) => {
      expect(batsNamesIn(code)).toEqual(['curl']);
    });

    it('stops at an option run does not have rather than guessing past it', () => {
      expect(batsNamesIn('run --bogus curl x\n')).toEqual([]);
    });

    it('is not a wrapper outside bats', () => {
      const sourceCode = sourceCodeFor('run curl x\n');
      const transparentWrappers = harvestWrapperTable('bash', []);
      expect([...harvestCommands(sourceCode, { transparentWrappers }).keys()]).toEqual(['run']);
    });
  });
});
