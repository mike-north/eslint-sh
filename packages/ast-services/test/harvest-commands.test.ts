/**
 * `harvestCommands` through the package's public export (issue #181,
 * criteria 1, 4 and 5): the documented `CommandUsage` schema, and the
 * harvest contract for dynamic words, wrappers, builtins and functions
 * defined in the file.
 *
 * Every expected value is read off its fixture by hand: a usage is any word
 * of an invocation's wrapper chain, minus the dialect's builtins and the
 * file's own functions; a dynamic word is a nameless usage that ends its
 * chain. Expected node offsets are UTF-8 byte offsets counted from the
 * fixture text, since nodes are `sh-ast`'s own records.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Command-Substitution
 * @see https://www.gnu.org/software/bash/manual/bash.html#Shell-Functions
 * @see https://bats-core.readthedocs.io/en/stable/writing-tests.html#run-test-other-commands
 */
import {
  LangAuto,
  LangBash,
  LangBats,
  LangPOSIX,
  LangZsh,
  ParseError,
  nodeEnd,
  nodePos,
  parseSync,
} from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import { describe, expect, it } from 'vitest';
import {
  defaultHarvestWrappers,
  harvestCommands,
  harvestFileCommands,
  type CommandUsage,
  type HarvestCommandsOptions,
  type HarvestVariant,
} from '../src/index.js';

/**
 * `LangAuto` smuggled past the `HarvestVariant` type, as a JavaScript caller could pass it. The
 * type itself rejecting `LangAuto` is checked by the packed TypeScript consumers.
 */
const AUTO = LangAuto as unknown as HarvestVariant;

/** The schema fields of a usage, without the syntax records, for whole-object comparison. */
function fieldsOf(usage: CommandUsage): Record<string, unknown> {
  const { node: _node, site: _site, ...fields } = usage;
  return fields;
}

/** The static names harvested from `code`, in usage order, repeats included. */
function namesIn(code: string, options?: HarvestCommandsOptions): (string | null)[] {
  return harvestCommands(code, options).map(({ name }) => name);
}

/** The UTF-8 byte span `[start, end)` of a usage's node; undefined marks a missing usage. */
function byteSpan(usage: CommandUsage | undefined): [number, number] | undefined {
  if (usage === undefined) return undefined;
  return [nodePos(usage.node).Offset, nodeEnd(usage.node).Offset];
}

describe('harvestCommands: the CommandUsage schema', () => {
  it('reports name, dynamic, viaWrapper and argv0Chain for a wrapped command', () => {
    expect(harvestCommands('sudo -u x env A=1 curl a\n').map(fieldsOf)).toEqual([
      { dynamic: false, name: 'sudo', argv0Chain: ['sudo'] },
      { dynamic: false, name: 'env', viaWrapper: 'sudo', argv0Chain: ['sudo', 'env'] },
      { dynamic: false, name: 'curl', viaWrapper: 'env', argv0Chain: ['sudo', 'env', 'curl'] },
    ]);
  });

  it('omits viaWrapper (the key, not just the value) for an unwrapped command', () => {
    const [jq] = harvestCommands('jq .\n');
    expect('viaWrapper' in jq).toBe(false);
  });

  it('reports a dynamic command word as a nameless usage with its reason', () => {
    expect(harvestCommands('"$cmd" args\n').map(fieldsOf)).toEqual([
      { dynamic: true, name: null, reason: 'expansion', argv0Chain: [] },
    ]);
  });

  it('node is the sh-ast Word at the usage, and site is its invocation', () => {
    // `sudo` is bytes 0–4 and `curl` bytes 10–14; the whole command is bytes 0–16.
    const [sudo, curl] = harvestCommands('sudo -u x curl a\n');
    expect(sudo.node.Type).toBe('Word');
    expect(byteSpan(sudo)).toEqual([0, 4]);
    expect(byteSpan(curl)).toEqual([10, 14]);
    expect(curl.site).toBe(sudo.site);
    expect(curl.site.node.Type).toBe('CallExpr');
    expect(curl.site.argv.map((word) => (word.static ? word.text : null))).toEqual([
      'sudo',
      '-u',
      'x',
      'curl',
      'a',
    ]);
  });

  it('node offsets are UTF-8 bytes, so they count a multibyte argument in bytes', () => {
    // `echo 日本語;` is 5 + 9 + 1 bytes (each CJK character is 3), so ` jq` starts `jq` at byte 16.
    expect(byteSpan(harvestCommands('echo 日本語; jq .\n')[0])).toEqual([16, 18]);
  });

  it('site.context says how the invocation is reached', () => {
    const [git] = harvestCommands('f() { echo "$(git rev-parse HEAD)"; }\n');
    expect(git.site.context).toEqual([{ kind: 'function', name: 'f' }, { kind: 'cmdSubst' }]);
  });

  it('reports every use in source order, repeats included', () => {
    expect(namesIn('jq . a.json\ncurl -s x | grep y\njq . b.json\n')).toEqual([
      'jq',
      'curl',
      'grep',
      'jq',
    ]);
  });

  it('returns an empty list for a file with only builtins and assignments', () => {
    expect(harvestCommands('X=1\necho "$X"\ncd /tmp\n')).toEqual([]);
  });
});

describe('harvestCommands: dynamic words', () => {
  it.each([
    ['a quoted parameter', '"$cmd" args\n', 'expansion'],
    ['a braced parameter', '${tool} x\n', 'expansion'],
    ['an array splat', '"${cmd[@]}"\n', 'expansion'],
    ['a glob', './*.sh\n', 'glob'],
    ['a tilde', '~/bin/tool x\n', 'tilde'],
  ])('%s as the command word is dynamic', (_label, code, reason) => {
    expect(harvestCommands(code).map(fieldsOf)).toEqual([
      { dynamic: true, name: null, reason, argv0Chain: [] },
    ]);
  });

  it('a command substitution as the command word is dynamic; the command inside is not', () => {
    // Invocations come in tree order, so the outer one precedes the `pick-tool` nested in its
    // first word (bytes 2–11).
    const usages = harvestCommands('$(pick-tool) x\n');
    expect(usages.map(fieldsOf)).toEqual([
      { dynamic: true, name: null, reason: 'expansion', argv0Chain: [] },
      { dynamic: false, name: 'pick-tool', argv0Chain: ['pick-tool'] },
    ]);
    expect(byteSpan(usages[1])).toEqual([2, 11]);
  });

  it('a static wrapper in front of a dynamic command is still a static usage', () => {
    expect(harvestCommands('sudo -u x "$prog"\n').map(fieldsOf)).toEqual([
      { dynamic: false, name: 'sudo', argv0Chain: ['sudo'] },
      { dynamic: true, name: null, reason: 'expansion', viaWrapper: 'sudo', argv0Chain: ['sudo'] },
    ]);
  });

  it('a wrapper flag resolution does not know is dynamic, at the flag', () => {
    // `-D` is bytes 5–7; `rm` after it is never guessed to be the command.
    const usages = harvestCommands('sudo -D /tmp rm x\n');
    expect(usages.map(fieldsOf)).toEqual([
      { dynamic: false, name: 'sudo', argv0Chain: ['sudo'] },
      {
        dynamic: true,
        name: null,
        reason: 'unknown-flag',
        viaWrapper: 'sudo',
        argv0Chain: ['sudo'],
      },
    ]);
    expect(byteSpan(usages[1])).toEqual([5, 7]);
  });

  it('a command embedded in a wrapper flag value is dynamic', () => {
    expect(harvestCommands("env -S 'rm -rf x'\n").map(fieldsOf)).toEqual([
      { dynamic: false, name: 'env', argv0Chain: ['env'] },
      {
        dynamic: true,
        name: null,
        reason: 'embedded-command',
        viaWrapper: 'env',
        argv0Chain: ['env'],
      },
    ]);
  });

  it('a command in a string another program runs is not harvested (non-goal)', () => {
    expect(namesIn("bash -c 'curl x'\n")).toEqual(['bash']);
  });
});

describe('harvestCommands: builtins of the Variant dialect', () => {
  it('bash builtins are not usages in a bash file (the default)', () => {
    expect(namesIn('mapfile -t lines < f\nlocal x\nprintf "%s" a\njq .\n')).toEqual(['jq']);
  });

  it('bash-only builtins are usages in a posix file', () => {
    expect(namesIn('mapfile -t lines < f\nprintf "%s" a\njq .\n', { Variant: LangPOSIX })).toEqual([
      'mapfile',
      'jq',
    ]);
  });

  it('time is a keyword in bash but the time utility in posix', () => {
    expect(namesIn('time rsync a\n')).toEqual(['rsync']);
    expect(namesIn('time rsync a\n', { Variant: LangPOSIX })).toEqual(['time', 'rsync']);
  });

  it('a builtin reached through a wrapper is not a usage; the wrapper is', () => {
    // `command` and `exec` are builtins; `nohup` is an external utility.
    expect(namesIn('command cd /\nexec echo hi\nnohup echo hi\n')).toEqual(['nohup']);
  });

  it('a builtin wrapper is still the viaWrapper and in the argv0Chain of what it runs', () => {
    expect(harvestCommands('command jq .\n').map(fieldsOf)).toEqual([
      { dynamic: false, name: 'jq', viaWrapper: 'command', argv0Chain: ['command', 'jq'] },
    ]);
  });

  it('command -v looks a command up without running it', () => {
    expect(harvestCommands('command -v jq\n')).toEqual([]);
  });

  it('bats-core helpers are not usages under LangBats', () => {
    expect(namesIn('load helper\nskip "slow"\njq .\n', { Variant: LangBats })).toEqual(['jq']);
    expect(namesIn('load helper\nskip "slow"\njq .\n')).toEqual(['load', 'skip', 'jq']);
  });
});

describe('harvestCommands: functions defined in the file', () => {
  it('a function called before its definition is not a usage', () => {
    expect(namesIn('deploy\ndeploy() { rsync -a . x; }\n')).toEqual(['rsync']);
  });

  it('a function defined inside another function', () => {
    expect(namesIn('outer() { inner() { :; }; }\ninner\n')).toEqual([]);
  });

  it('a function defined with the function keyword inside a conditional', () => {
    expect(namesIn('if true; then function helper { :; }; fi\nhelper\n')).toEqual([]);
  });

  it('a function defined inside a command substitution', () => {
    expect(namesIn('x=$(tool() { :; }; echo)\ntool\n')).toEqual([]);
  });

  it('a function that shadows an external command', () => {
    expect(namesIn('curl() { :; }\ncurl x\n')).toEqual([]);
  });

  it('a function reached through a wrapper is not a usage; the wrapper is', () => {
    expect(namesIn('f() { :; }\nnohup f\n')).toEqual(['nohup']);
  });

  it('every name of a zsh multi-name function definition', () => {
    expect(namesIn('function a b { :; }\na\nb\nc\n', { Variant: LangZsh })).toEqual(['c']);
  });
});

describe('harvestCommands: commands inside $(…) in any position', () => {
  it.each([
    ['a command argument', 'echo "$(date)"\n', ['date']],
    ['an assignment value', 'NOW=$(date)\n', ['date']],
    ['a redirect target', 'echo hi > "$(mktemp)"\n', ['mktemp']],
    ['a for-loop word list', 'for i in $(seq 3); do :; done\n', ['seq']],
    ['a case subject', 'case $(uname) in x) ;; esac\n', ['uname']],
    ['a test operand', '[[ $(whoami) == root ]]\n', ['whoami']],
    ['a backquoted substitution', 'echo `hostname`\n', ['hostname']],
    ['a nested substitution', 'echo "$(basename "$(pwd -P)")"\n', ['basename']],
  ])('in %s', (_label, code, expected) => {
    expect(namesIn(code)).toEqual(expected);
  });
});

describe('harvestCommands: transparent wrappers', () => {
  it('a custom wrapper is followed only when configured', () => {
    const code = 'with-retry curl x\n';
    expect(namesIn(code)).toEqual(['with-retry']);
    expect(
      namesIn(code, {
        transparentWrappers: [...defaultHarvestWrappers(), { names: ['with-retry'] }],
      }),
    ).toEqual(['with-retry', 'curl']);
  });

  it('the table replaces the default rather than extending it', () => {
    expect(namesIn('sudo curl x\n', { transparentWrappers: [] })).toEqual(['sudo']);
  });

  it.each([
    ['no options', 'run curl x\n'],
    ['an expected status -N', 'run -1 curl x\n'],
    ['an expected failure !', 'run ! curl x\n'],
    ['--keep-empty-lines', 'run --keep-empty-lines curl x\n'],
    ['--separate-stderr and --', 'run --separate-stderr -- curl x\n'],
  ])('bats run with %s is followed by default under LangBats', (_label, code) => {
    expect(harvestCommands(code, { Variant: LangBats }).map(fieldsOf)).toEqual([
      { dynamic: false, name: 'curl', viaWrapper: 'run', argv0Chain: ['run', 'curl'] },
    ]);
  });

  it('bats run stops at an option it does not have rather than guessing past it', () => {
    expect(harvestCommands('run --bogus curl x\n', { Variant: LangBats }).map(fieldsOf)).toEqual([
      {
        dynamic: true,
        name: null,
        reason: 'unknown-flag',
        viaWrapper: 'run',
        argv0Chain: ['run'],
      },
    ]);
  });

  it('run is an ordinary command outside bats', () => {
    expect(namesIn('run curl x\n')).toEqual(['run']);
  });
});

describe('defaultHarvestWrappers', () => {
  it('is sh-ast’s default table outside bats, as a new array', () => {
    expect(defaultHarvestWrappers()).toEqual([...DEFAULT_TRANSPARENT_WRAPPERS]);
    expect(defaultHarvestWrappers(LangPOSIX)).toEqual([...DEFAULT_TRANSPARENT_WRAPPERS]);
    expect(defaultHarvestWrappers()).not.toBe(defaultHarvestWrappers());
  });

  it('adds bats run, with its options, after the defaults under LangBats', () => {
    const table = defaultHarvestWrappers(LangBats);
    expect(table.slice(0, -1)).toEqual([...DEFAULT_TRANSPARENT_WRAPPERS]);
    expect(table.at(-1)).toEqual({
      names: ['run'],
      noArgFlags: ['!', '--keep-empty-lines', '--separate-stderr'],
      noArgFlagPattern: /^-\d+$/u,
    });
  });

  it('rejects LangAuto (32), which names no single dialect', () => {
    expect(() => defaultHarvestWrappers(AUTO)).toThrow(RangeError);
  });
});

describe('harvestFileCommands', () => {
  it('harvests an already-parsed file exactly as harvestCommands harvests its text', () => {
    const code = 'sudo -u x curl a | jq .\n"$x"\n';
    const fromFile = harvestFileCommands(parseSync(code)).map(fieldsOf);
    expect(fromFile).toEqual(harvestCommands(code).map(fieldsOf));
    expect(fromFile.map(({ name }) => name)).toEqual(['sudo', 'curl', 'jq', null]);
  });

  it('returns the parser’s own Word records', () => {
    const file = parseSync('jq .\n');
    const [jq] = harvestFileCommands(file);
    const command = file.Stmts[0].Cmd;
    expect(command?.Type).toBe('CallExpr');
    expect(jq.node).toBe(command?.Type === 'CallExpr' ? command.Args?.[0] : undefined);
  });

  it('defaults to bash builtins and rejects an unsupported Variant', () => {
    expect(harvestFileCommands(parseSync('mapfile x\n'))).toEqual([]);
    expect(() => harvestFileCommands(parseSync('jq\n'), { Variant: AUTO })).toThrow(RangeError);
  });
});

describe('harvestCommands: invalid input', () => {
  it('throws sh-ast’s ParseError, with the Filename, for text that does not parse', () => {
    expect(() => harvestCommands('echo "open\n', { Filename: 'a.sh' })).toThrow(ParseError);
    expect(() => harvestCommands('echo "open\n', { Filename: 'a.sh' })).toThrow(/^a\.sh:1:6: /u);
  });

  it('throws RangeError for LangAuto before parsing, exactly as harvestFileCommands does', () => {
    // The text would not even parse; the Variant is rejected first.
    expect(() => harvestCommands('echo "open\n', { Variant: AUTO })).toThrow(RangeError);
    expect(() => harvestCommands('echo "open\n', { Variant: AUTO })).toThrow(
      'unsupported sh-ast Variant for a command harvest: 32',
    );
  });

  // A JavaScript caller's value, unchecked by the HarvestVariant type: each names a real dialect
  // (bats is 8) in a form other than a number. `8n` used to pass validation and then lose bats'
  // `run` wrapper, because the wrapper table compared numbers.
  const NON_NUMBERS: [string, unknown, string][] = [
    ['a bigint', BigInt(LangBats), '8n'],
    ['a numeric string', '8', '"8"'],
    ['null', null, 'null'],
  ];

  it.each(NON_NUMBERS)('harvestCommands rejects %s Variant with RangeError', (_l, value, shown) => {
    const options = { Variant: value as HarvestVariant };
    expect(() => harvestCommands('run curl\n', options)).toThrow(
      new RangeError(`unsupported sh-ast Variant for a command harvest: ${shown}`),
    );
  });

  it.each(NON_NUMBERS)('harvestFileCommands rejects %s Variant with RangeError', (_l, value) => {
    const options = { Variant: value as HarvestVariant };
    expect(() => harvestFileCommands(parseSync('run curl\n'), options)).toThrow(RangeError);
  });

  it.each(NON_NUMBERS)('defaultHarvestWrappers rejects %s with RangeError', (_l, value) => {
    expect(() => defaultHarvestWrappers(value as HarvestVariant)).toThrow(RangeError);
  });

  it('only an absent Variant means LangBash', () => {
    expect(namesIn('local x\njq .\n', {})).toEqual(['jq']);
    expect(namesIn('local x\njq .\n', { Variant: undefined })).toEqual(['jq']);
  });

  it('parses with the selected Variant', () => {
    // `[[ … ]]` is bash syntax; POSIX sh reads `[[` as an ordinary command word.
    expect(namesIn('[[ -n x ]]\n', { Variant: LangBash })).toEqual([]);
    expect(namesIn('[[ -n x ]]\n', { Variant: LangPOSIX })).toEqual(['[[']);
  });
});
