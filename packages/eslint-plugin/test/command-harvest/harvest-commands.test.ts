/**
 * The internal command harvest (issue #97 criterion 1): the external commands
 * a file uses, each with its first use, built on `getCommandInventory` and
 * `resolveInvokedCommand`.
 *
 * Expected names are read off each fixture by hand: a command is any static
 * word in an invocation's wrapper chain, minus the dialect's builtins and the
 * file's own functions. Expected first-use offsets are counted by hand from
 * the fixture text (UTF-16 offsets).
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Command-Substitution
 * @see https://www.gnu.org/software/bash/manual/bash.html#Shell-Functions
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import { describe, expect, it } from 'vitest';
import { harvestCommands } from '../../src/command-harvest/harvest-commands.js';
import type { HarvestCommandsOptions } from '../../src/command-harvest/harvest-commands.js';
import type { ShellLanguageOptions } from '../../src/language/shell-language-options.js';
import { sourceCodeFor } from '../declaration-convention-harness.js';

/** The harvested names of `code`, in first-use order. */
function namesIn(
  code: string,
  languageOptions?: ShellLanguageOptions,
  options?: HarvestCommandsOptions,
): string[] {
  return [...harvestCommands(sourceCodeFor(code, languageOptions), options).commands.keys()];
}

describe('harvestCommands', () => {
  it('returns static external commands in first-use order', () => {
    expect(namesIn('jq . a.json\ncurl -s x | grep y\njq . b.json\n')).toEqual([
      'jq',
      'curl',
      'grep',
    ]);
  });

  it('harvests interpreter dependencies without harvesting command-string contents', () => {
    expect(namesIn('bash -c "curl x"\nsh -c "jq ."\nsudo bash -c "wget x"\n')).toEqual([
      'bash',
      'sh',
      'sudo',
    ]);
  });

  it('returns nothing for a file with only builtins and assignments', () => {
    expect(namesIn('X=1\necho "$X"\ncd /tmp\n')).toEqual([]);
  });

  describe('criterion 1: dynamic commands are excluded', () => {
    it.each([
      ['a quoted parameter', '"$cmd" args\n'],
      ['a braced parameter', '${tool} x\n'],
      ['an array splat', '"${cmd[@]}"\n'],
    ])('%s as the command word', (_label, code) => {
      expect(namesIn(code)).toEqual([]);
    });

    it('a command substitution as the command word excludes the outer word only', () => {
      // `$(pick-tool)` is dynamic; `pick-tool` inside it is a static command.
      expect(namesIn('$(pick-tool) x\n')).toEqual(['pick-tool']);
    });

    it('a static wrapper in front of a dynamic command is still used', () => {
      expect(namesIn('sudo -u x "$prog"\n')).toEqual(['sudo']);
    });
  });

  describe('criterion 1: builtins for the file’s dialect are excluded', () => {
    it('bash builtins are excluded for a bash file', () => {
      expect(namesIn('mapfile -t lines < f\nlocal x\nprintf "%s" a\njq .\n')).toEqual(['jq']);
    });

    it('bash-only builtins are commands in a posix file', () => {
      expect(namesIn('mapfile -t lines < f\nprintf "%s" a\njq .\n', { dialect: 'posix' })).toEqual([
        'mapfile',
        'jq',
      ]);
    });

    it('a builtin reached through a wrapper is excluded; the wrapper is not', () => {
      // `command` and `exec` are builtins; `nohup` is an external utility.
      expect(namesIn('command cd /\nexec echo hi\nnohup echo hi\n')).toEqual(['nohup']);
    });

    it('command -v looks a command up without running it', () => {
      expect(namesIn('command -v jq\n')).toEqual([]);
    });
  });

  describe('criterion 1: functions defined anywhere in the file are excluded', () => {
    it('a function called before its definition', () => {
      expect(namesIn('deploy\ndeploy() { rsync -a . x; }\n')).toEqual(['rsync']);
    });

    it('a function defined inside another function', () => {
      expect(namesIn('outer() { inner() { :; }; }\ninner\n')).toEqual([]);
    });

    it('a function defined with the function keyword inside a conditional', () => {
      expect(namesIn('if true; then function helper { :; }; fi\nhelper\n')).toEqual([]);
    });

    it('a function that shadows an external command', () => {
      expect(namesIn('curl() { :; }\ncurl x\n')).toEqual([]);
    });

    it('every name of a zsh multi-name function definition', () => {
      expect(namesIn('function a b { :; }\na\nb\nc\n', { dialect: 'zsh' })).toEqual(['c']);
    });
  });

  describe('criterion 1: commands inside $(…) in any position are included', () => {
    it.each([
      ['a command argument', 'echo "$(date)"\n', ['date']],
      ['an assignment value', 'NOW=$(date)\n', ['date']],
      ['a redirect target', 'echo hi > "$(mktemp)"\n', ['mktemp']],
      ['a for-loop word list', 'for i in $(seq 3); do :; done\n', ['seq']],
      ['a case subject', 'case $(uname) in x) ;; esac\n', ['uname']],
      ['a test operand', '[[ $(whoami) == root ]]\n', ['whoami']],
      ['a backquoted substitution', 'echo `hostname`\n', ['hostname']],
      ['a nested substitution', 'echo "$(basename "$(pwd -P)")"\n', ['basename']],
      ['a function body', 'f() { echo "$(git rev-parse HEAD)"; }\n', ['git']],
    ])('in %s', (_label, code, expected) => {
      expect(namesIn(code)).toEqual(expected);
    });
  });

  describe('transparent wrappers', () => {
    it('follows the default wrappers and counts each static wrapper', () => {
      expect(namesIn('sudo -u x env A=1 curl a\n')).toEqual(['sudo', 'env', 'curl']);
    });

    it('time is a keyword in bash but the time utility in posix', () => {
      expect(namesIn('time rsync a\n')).toEqual(['rsync']);
      expect(namesIn('time rsync a\n', { dialect: 'posix' })).toEqual(['time', 'rsync']);
    });

    it('a custom wrapper is followed only when configured', () => {
      const code = 'with-retry curl x\n';
      expect(namesIn(code)).toEqual(['with-retry']);
      expect(
        namesIn(code, undefined, {
          transparentWrappers: [...DEFAULT_TRANSPARENT_WRAPPERS, { names: ['with-retry'] }],
        }),
      ).toEqual(['with-retry', 'curl']);
    });

    it('the table replaces the defaults rather than extending them', () => {
      expect(namesIn('sudo curl x\n', undefined, { transparentWrappers: [] })).toEqual(['sudo']);
    });
  });

  describe('first-use node', () => {
    it('is the command word of the first invocation', () => {
      const code = 'echo a\njq .\njq -r .\n';
      const jq = harvestCommands(sourceCodeFor(code)).commands.get('jq');
      // `jq` of the first `jq .` spans offsets 7–9.
      expect(jq?.node.type).toBe('Word');
      expect(jq?.node.range).toEqual([7, 9]);
      expect(jq?.site.node.range).toEqual([7, 11]);
    });

    it('is the wrapped word for a command reached through a wrapper', () => {
      const code = 'sudo -u x curl a\n';
      const harvested = harvestCommands(sourceCodeFor(code)).commands;
      // `sudo` is offsets 0–4; `curl` is offsets 10–14.
      expect(harvested.get('sudo')?.node.range).toEqual([0, 4]);
      expect(harvested.get('curl')?.node.range).toEqual([10, 14]);
    });

    it('is the word at its own argv position through a multi-wrapper chain', () => {
      const code = 'sudo -u x env FOO=1 jq .\n';
      const harvested = harvestCommands(sourceCodeFor(code)).commands;
      // `sudo` is offsets 0–4, `env` 10–13, and `jq` 20–22; `x` and `FOO=1` are never commands.
      expect([...harvested.keys()]).toEqual(['sudo', 'env', 'jq']);
      expect(harvested.get('sudo')?.node.range).toEqual([0, 4]);
      expect(harvested.get('env')?.node.range).toEqual([10, 13]);
      expect(harvested.get('jq')?.node.range).toEqual([20, 22]);
    });

    it('is inside the substitution for a command first used in $(…)', () => {
      const code = 'x=$(date)\ndate\n';
      // `date` inside `$(…)` is offsets 4–8, before the bare `date` at 10.
      expect(harvestCommands(sourceCodeFor(code)).commands.get('date')?.node.range).toEqual([4, 8]);
    });
  });
});
