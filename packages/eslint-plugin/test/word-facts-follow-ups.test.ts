/**
 * Follow-ups to the word-facts review (issues #378–#382 and #384): cases where
 * a rule reported, stayed silent, or offered an edit against what the shell
 * does. Each lint expectation is derived from the shell behavior pinned in the
 * real-shell suites below (Bash 5 and Zsh 5.9), not from the rule's output.
 * The Zsh suites run only where `zsh` (and `setsid`) are installed.
 */
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

function lint(code: string, name: string, dialect = 'bash') {
  const results = verifyShell(code, {
    languageOptions: dialect === 'bash' ? { dialect, minBashVersion: '3.2' } : { dialect },
    rules: { [`sh/${name}`]: 'error' },
  });
  return results.map(({ messageId, suggestions }) => ({
    messageId,
    suggestions: suggestions?.map(({ messageId: suggestion }) => suggestion) ?? [],
  }));
}

function finding(messageId: string, ...suggestions: string[]) {
  return { messageId, suggestions };
}

/** Whether `command` can be run on this machine at all. */
function isInstalled(command: string, args: readonly string[]): boolean {
  return spawnSync(command, args, { stdio: 'ignore' }).status === 0;
}

const HAS_BASH = isInstalled('bash', ['-c', 'exit 0']);
const HAS_ZSH = isInstalled('zsh', ['-f', '-c', 'exit 0']);
const HAS_SETSID = isInstalled('setsid', ['-w', 'true']);

/** What a shell did with a script. */
interface ShellRun {
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `script` with `command`, stdin closed, in the C locale and UTC. */
function run(command: readonly string[], script: string, timeout = 5000): ShellRun {
  const [program = '', ...args] = command;
  const result = spawnSync(program, [...args, '-c', script, 'probe.sh'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, LC_ALL: 'C', TZ: 'UTC' },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout,
  });
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

const BASH = ['bash', '--noprofile', '--norc'];
const ZSH = ['zsh', '-f'];
/** Zsh in a new session, so it has no controlling terminal to open. */
const DETACHED_ZSH = ['setsid', '-w', 'zsh', '-f'];

describe('#378 compat/no-mapfile withholds the read loop when REPLY may have attributes', () => {
  const ISSUE = 'declare -i REPLY=0; mapfile -t a <<<42';

  it.each([
    ['the issue fixture', ISSUE],
    ['typeset -i', 'typeset -i REPLY; mapfile -t a <<<42'],
    ['a function-local case conversion', 'f() { local -u REPLY; mapfile -t a <<<x; }; f'],
    ['readonly', 'readonly REPLY=; mapfile -t a <<<42'],
    ['a declaration through builtin', 'builtin declare -i REPLY; mapfile -t a <<<42'],
    ['a dynamic declaration operand', 'declare -i "$name"; mapfile -t a <<<42'],
  ])('%s', (_, input) => {
    expect(lint(input, 'compat/no-mapfile')).toEqual([finding('mapfile')]);
  });

  it('keeps the suggestion when declarations name other variables', () => {
    expect(lint('declare -i count=0; mapfile -t a <<<42', 'compat/no-mapfile')).toEqual([
      finding('mapfile', 'useReadLoop'),
    ]);
  });

  describe.skipIf(!HAS_BASH)('under Bash', () => {
    const PRINT = `; printf '<%s> REPLY=<%s>\\n' "\${a[@]}" "$REPLY"`;

    it('mapfile fills the array and leaves the integer REPLY alone', () => {
      expect(run(BASH, ISSUE + PRINT)).toMatchObject({ status: 0, stdout: '<42> REPLY=<0>\n' });
    });

    it('the read loop never ends with an integer REPLY', () => {
      const edited =
        'declare -i REPLY=0; { a=(); while IFS= read -r || [ -n "$REPLY" ]; do a+=("$REPLY"); done; } <<<42' +
        PRINT;
      expect(run(BASH, edited, 500)).toMatchObject({ signal: 'SIGTERM', stdout: '' });
    });
  });
});

describe('#379 no-unchecked-cd withholds `|| exit` when Zsh may run TRAPZERR', () => {
  const ISSUE = 'TRAPZERR() { print -u2 ERR; }\ncd /dev/null\n';

  it.each([
    ['the issue fixture', ISSUE],
    ['a function keyword definition', 'function TRAPZERR { print -u2 ERR; }\ncd /dev/null\n'],
    ['a definition among several names', 'function f TRAPZERR { print -u2 ERR; }\ncd /dev/null\n'],
    ['the functions parameter', "functions[TRAPZERR]='print -u2 ERR'\ncd /dev/null\n"],
  ])('%s', (_, input) => {
    expect(lint(input, 'no-unchecked-cd', 'zsh')).toEqual([finding('uncheckedCd')]);
  });

  it('keeps the suggestion in Zsh without a trap', () => {
    expect(lint('cd /dev/null\n', 'no-unchecked-cd', 'zsh')).toEqual([
      finding('uncheckedCd', 'appendExit'),
    ]);
  });

  it('keeps the suggestion in Bash, where TRAPZERR is an ordinary function', () => {
    expect(lint(ISSUE.replace('print -u2', 'echo >&2'), 'no-unchecked-cd')).toEqual([
      finding('uncheckedCd', 'appendExit'),
    ]);
  });

  describe.skipIf(!HAS_ZSH)('under Zsh', () => {
    it('the original runs TRAPZERR', () => {
      const result = run(ZSH, ISSUE);
      expect(result).toMatchObject({ status: 1, stdout: '' });
      expect(result.stderr).toMatch(/not a directory: \/dev\/null\nERR\n$/u);
    });

    it('the edit suppresses TRAPZERR', () => {
      const result = run(ZSH, ISSUE.replace('cd /dev/null', 'cd /dev/null || exit'));
      expect(result).toMatchObject({ status: 1, stdout: '' });
      expect(result.stderr).toMatch(/not a directory: \/dev\/null\n$/u);
    });
  });
});

describe('#380 require-tty-guard reports Zsh read -q despite redirected stdin', () => {
  it.each([
    ['the issue fixture', 'read -k1 -q answer <<<ready'],
    ['-q alone', 'read -q answer <<<y'],
    ['a combined cluster', 'read -qk1 answer <<<ready'],
  ])('%s', (_, input) => {
    expect(lint(input, 'require-tty-guard', 'zsh')).toEqual([finding('unguardedInteractive')]);
  });

  it.each([
    // A guard would turn the operand error into success.
    ['-q reading stdin selected with -u', 'read -Aq -u0 a b'],
    ['a coprocess descriptor replaced by a later -u0', 'read -q -up -u0 answer'],
  ])('reports %s without a suggestion', (_, input) => {
    expect(lint(input, 'require-tty-guard', 'zsh')).toEqual([finding('unguardedInteractive')]);
  });

  it.each([
    ['an explicit descriptor', 'read -k1 -q -u 3 answer 3<<<ready'],
    ['descriptor 0 selected with -u', 'read -k1 -q -u0 answer <<<ready'],
    ['a coprocess descriptor selected last', 'read -q -u0 -up answer'],
    ['the coprocess flag before -u0', 'read -q -p -u0 answer'],
  ])('stays quiet for %s', (_, input) => {
    expect(lint(input, 'require-tty-guard', 'zsh')).toEqual([]);
  });

  describe.skipIf(!HAS_ZSH || !HAS_SETSID)('under Zsh without a controlling terminal', () => {
    const PRINT = `; printf 'rc=%s <%s>\\n' "$?" "$answer"`;

    it.each(['read -k1 -q answer <<<ready', 'read -q answer <<<y'])(
      '%s tries to open the terminal',
      (input) => {
        const result = run(DETACHED_ZSH, input + PRINT);
        expect(result).toMatchObject({ status: 0, stdout: 'rc=1 <>\n' });
        expect(result.stderr).toContain("not interactive and can't open terminal");
      },
    );

    it('read -Aq -u0 fails on its operands', () => {
      const result = run(DETACHED_ZSH, 'read -Aq -u0 a b <<<y' + PRINT);
      expect(result.stdout).toBe('rc=1 <>\n');
      expect(result.stderr).toContain('only one array argument allowed');
    });

    it.each([
      ['read -q -up -u0 answer <<<y', 'rc=0 <y>\n'],
      ['read -k1 -q -u 3 answer 3<<<y', 'rc=0 <y>\n'],
      ['read -k1 -q -u0 answer <<<ready', 'rc=1 <n>\n'],
    ])('%s reads the descriptor', (input, stdout) => {
      expect(run(DETACHED_ZSH, input + PRINT)).toMatchObject({ status: 0, stdout, stderr: '' });
    });
  });
});

describe('#381 compat/no-test-v leaves a test Bash rejects unreported', () => {
  it.each(['test -v name trailing', '[ -v name trailing ]', 'test ! -v name trailing'])(
    '%s',
    (input) => {
      expect(lint(input, 'compat/no-test-v')).toEqual([]);
    },
  );

  it.each([
    'test -v name',
    '[ -v name ]',
    'test ! -v name',
    'test -v x -a -n y',
    // Bash evaluates the expression before rejecting the leftover arguments.
    'test -v name trailing extra',
    'test -v x -a -n y z',
  ])('still reports %s', (input) => {
    expect(lint(input, 'compat/no-test-v')).toEqual([finding('testV')]);
  });

  describe.skipIf(!HAS_BASH)('under Bash', () => {
    it.each([
      ['test -v name trailing', 'test: name: binary operator expected'],
      ['test ! -v name trailing', 'test: name: binary operator expected'],
      ['test -v name trailing extra', 'test: too many arguments'],
      ['test -v x -a -n y z', 'test: too many arguments'],
    ])('%s is a syntax error', (input, message) => {
      const result = run(BASH, `${input}; printf 'rc=%s\\n' "$?"`);
      expect(result.stdout).toBe('rc=2\n');
      expect(result.stderr).toContain(message);
    });

    it('evaluates -v before rejecting leftover arguments', () => {
      const script =
        'RANDOM=123; test -v RANDOM trailing extra; a=$RANDOM; RANDOM=123; b=$RANDOM; c=$RANDOM; [ "$a" = "$c" ] && [ "$a" != "$b" ] && echo consumed';
      expect(run(BASH, script).stdout).toBe('consumed\n');
    });

    it('a valid four-argument test runs', () => {
      expect(run(BASH, 'y=1; test -v x -a -n y; printf "rc=%s\\n" "$?"')).toMatchObject({
        stdout: 'rc=1\n',
        stderr: '',
      });
    });
  });
});

describe('#382 compat/no-printf-time-format reads past an expanded attached destination', () => {
  const ISSUE = `x=stamp; printf "-v$x" '%(%F)T' 0`;

  it.each([
    ['the issue fixture', ISSUE],
    ['a literal attached destination', `printf -vstamp '%(%F)T' 0`],
    ['an expanded name after a literal prefix', `x=amp; printf "-vst$x" '%(%F)T' 0`],
    ['an expanded array destination', `i=1; printf "-va[$i]" '%(%F)T' 0`],
  ])('reports %s', (_, input) => {
    expect(lint(input, 'compat/no-printf-time-format')).toEqual([finding('printfTime')]);
  });

  it.each([
    ['a literal invalid destination', `printf -v1bad '%(%F)T' 0`],
    ['an expanded destination with an invalid prefix', `x=bad; printf "-v1$x" '%(%F)T' 0`],
  ])('stays quiet for %s', (_, input) => {
    expect(lint(input, 'compat/no-printf-time-format')).toEqual([]);
  });

  describe.skipIf(!HAS_BASH)('under Bash', () => {
    it('assigns the formatted time through the expanded destination', () => {
      expect(run(BASH, `${ISSUE}; printf '<%s>\\n' "$stamp"`)).toMatchObject({
        status: 0,
        stdout: '<1970-01-01>\n',
      });
    });

    it('rejects an invalid attached destination', () => {
      const result = run(BASH, `x=bad; printf "-v1$x" '%(%F)T' 0; printf 'rc=%s\\n' "$?"`);
      expect(result.stdout).toBe('rc=2\n');
      expect(result.stderr).toContain('not a valid identifier');
    });
  });
});

describe('#384 rejected array destinations stop printf -v and wait -p', () => {
  it.each([
    ['the issue fixture', `a=(); printf -v 'a[1][2]' '%n%(%F)T' seen 0`],
    ['an unterminated quote in the subscript', `printf -v 'a["1]' '%(%F)T' 0`],
    ['an attached nested subscript', `printf '-va[1][2]' '%(%F)T' 0`],
    ['an expanded second subscript', `i=2; printf "-va[1][$i]" '%n%(%F)T' seen 0`],
    ['an unclosed subscript with an expansion', `i=1; printf -v 'a[\${i}' '%n%(%F)T' seen 0`],
  ])('printf stays quiet for %s', (_, input) => {
    expect(lint(input, 'compat/no-printf-time-format')).toEqual([]);
  });

  it.each([
    `a=(); printf -v 'a[1]' '%(%F)T' 0`,
    `declare -A a; printf -v 'a["k"]' '%(%F)T' 0`,
    `printf -v 'a[$i]' '%(%F)T' 0`,
    `b=(1); printf -v 'a[b[0]]' '%(%F)T' 0`,
    `printf -v 'a[$(echo 1)]' '%(%F)T' 0`,
  ])('printf still reports %s', (input) => {
    expect(lint(input, 'compat/no-printf-time-format')).toEqual([finding('printfTime')]);
  });

  it('wait follows the same destination rule', () => {
    expect(lint(`sleep 0 & wait -n -p 'a[1][2]'`, 'compat/no-wait-n')).toEqual([]);
    expect(lint(`sleep 0 & wait -n -p 'a[\${i}'`, 'compat/no-wait-n')).toEqual([]);
    expect(lint(`sleep 0 & wait -n -p 'a[1]'`, 'compat/no-wait-n')).toEqual([finding('waitNext')]);
    expect(lint(`sleep 0 & wait -n -p 'a[b[0]]'`, 'compat/no-wait-n')).toEqual([
      finding('waitNext'),
    ]);
  });

  describe.skipIf(!HAS_BASH)('under Bash', () => {
    it.each([`-v 'a[1][2]'`, `-v 'a["1]'`, `-v 'a[\${i}'`, `"-va[1][$i]"`])(
      'printf -v %s fails before the format',
      (destination) => {
        const result = run(
          BASH,
          `a=(); i=2; printf ${destination} '%n%(%F)T' seen 0; printf 'rc=%s seen=<%s>\\n' "$?" "\${seen-unset}"`,
        );
        expect(result.stdout).toBe('rc=2 seen=<unset>\n');
        expect(result.stderr).toContain('not a valid identifier');
      },
    );

    it('printf accepts a nested subscript and an expanded array destination', () => {
      expect(
        run(
          BASH,
          `b=(1); printf -v 'a[b[0]]' '%(%F)T' 0; i=2; printf "-va[$i]" '%(%F)T' 0; printf '<%s>\\n' "\${a[@]}"`,
        ),
      ).toMatchObject({ stdout: '<1970-01-01>\n<1970-01-01>\n', stderr: '' });
    });

    it('printf -v a[1] evaluates the format', () => {
      expect(
        run(
          BASH,
          `a=(); printf -v 'a[1]' '%n%(%F)T' seen 0; printf 'rc=%s seen=<%s> <%s>\\n' "$?" "$seen" "\${a[1]}"`,
        ),
      ).toMatchObject({ stdout: 'rc=0 seen=<0> <1970-01-01>\n', stderr: '' });
    });
  });
});
