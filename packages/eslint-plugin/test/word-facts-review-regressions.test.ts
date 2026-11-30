import { describe, expect, it } from 'vitest';
import { commentPragma } from '../src/index.js';
import { verifyShell } from './helpers.js';

function lint(code: string, names: readonly string[], dialect = 'bash', errexitOnly = false) {
  const results = verifyShell(code, {
    languageOptions: dialect === 'bash' ? { dialect, minBashVersion: '3.2' } : { dialect },
    rules: Object.fromEntries(
      names.map((name) => [
        `sh/${name}`,
        name === 'require-network-wrapper'
          ? ['error', { wrapper: 'retry' }]
          : name === 'require-strict-mode' && errexitOnly
            ? ['error', { requiredOptions: ['errexit'] }]
            : name === 'no-masked-exit-status' && errexitOnly
              ? ['error', { onlyWithErrexit: true }]
              : 'error',
      ]),
    ),
    settings: { sh: { declarationConvention: commentPragma } },
  });
  return results.map(({ messageId, fix, suggestions }) => ({
    messageId,
    fix,
    suggestions: suggestions?.map(({ messageId: suggestion }) => suggestion) ?? [],
  }));
}

function finding(messageId: string, ...suggestions: string[]) {
  return { messageId, fix: undefined, suggestions };
}

describe('shell behavior at word-facts rule boundaries', () => {
  // Zsh resolves both declarations to the function called by `two`, which sees x=outer.
  it.each(['one two', String.raw`tw\o`])('preserves scope read by Zsh function %s', (name) => {
    const input = `x=outer\nfunction ${name} { print -r -- "$x"; }\nf() { local x=$(two); print -r -- "<$x>"; }\nf\n`;
    expect(lint(input, ['no-masked-exit-status'], 'zsh')).toEqual([finding('maskedExitStatus')]);
  });

  it('leaves a rejected Bash array declaration intact', () => {
    const unsetValue = '${x-}';
    const input = String.raw`f() { local \-aA x=$(printf 7); printf 'rc=%s <%s>\n' "$?" "${unsetValue}"; }; f`;
    expect(lint(input, ['no-masked-exit-status'])).toEqual([finding('maskedExitStatus')]);
  });

  it.each([
    ['a leading redirection', String.raw`<<<ready mapfile \-t a`],
    ['stdin that can contain NUL', String.raw`mapfile \-t a`],
  ])('withholds the mapfile rewrite for %s', (_, input) => {
    expect(lint(input, ['compat/no-mapfile'])).toEqual([finding('mapfile')]);
  });

  it('preserves the status seen by a TTY heredoc on a pseudoterminal', () => {
    const input = 'false\nread -N 0 answer 3<<EOF\n$(printf \'previous=%s\\n\' "$?" >&2)\nEOF\n';
    expect(lint(input, ['require-tty-guard'])).toEqual([finding('unguardedInteractive')]);
  });

  it('recognizes a zero-padded Bash redirection destination', () => {
    expect(lint('read answer 00<<<ready', ['require-tty-guard'])).toEqual([]);
  });

  it.each(['.1', '+.1', '1.'])(
    'recognizes a Bash fractional timeout %s with explicit input',
    (timeout) => {
      expect(lint(`exec 3<<<ready; read -u 3 -t ${timeout} answer`, ['require-tty-guard'])).toEqual(
        [],
      );
    },
  );

  it('recognizes explicit Zsh input after a key count', () => {
    expect(lint('read -k 1 -u 3 answer 3<<<ready', ['require-tty-guard'], 'zsh')).toEqual([]);
  });

  it('reports a Zsh key read that opens the terminal despite redirected stdin', () => {
    expect(lint('read -k 1 answer <<<ready', ['require-tty-guard'], 'zsh')).toEqual([
      finding('unguardedInteractive'),
    ]);
  });

  it('allows the middle field of test to be a binary operator', () => {
    expect(lint(`op='='; test -v "$op"'' -v`, ['compat/no-test-v'])).toEqual([]);
  });

  it('reports printf time formats after an attached destination', () => {
    expect(lint("printf -vstamp '%(%F)T' 0", ['compat/no-printf-time-format'])).toEqual([
      finding('printfTime'),
    ]);
  });

  it('distinguishes wait destination text from actual option letters', () => {
    expect(lint('wait -pname', ['compat/no-wait-n'])).toEqual([]);
    expect(lint('wait -pvar -n', ['compat/no-wait-n'])).toEqual([finding('waitNext')]);
  });

  it('reports each case-attribute option word', () => {
    expect(lint('declare -l -u value=HeLLo', ['compat/no-case-attributes'])).toEqual([
      finding('caseAttribute'),
      finding('caseAttribute'),
    ]);
  });

  it('reads the Bash source operand after the end-of-options word', () => {
    const input = `file=/dev/fd/3\nsource -- "$file" 3<<<'printf "sourced\\n"'\n`;
    expect(lint(input, ['no-eval'])).toEqual([finding('dynamicSource')]);
  });

  it('allows a known basename to name a path-named Bash function', () => {
    const input =
      'function /usr/bin/curl { printf \'local-function\\n\'; }\ndir=/usr/bin\n"$dir"/curl something\n';
    expect(lint(input, ['no-undeclared-commands', 'require-network-wrapper'])).toEqual([]);
  });

  it('reports a Zsh coprocess read into an undeclared function variable', () => {
    const input = 'f() { read -p answer; }; coproc print ready; f; print -r -- "global:$answer"';
    expect(lint(input, ['prefer-local'], 'zsh').map(({ messageId }) => messageId)).toEqual([
      'preferLocal',
    ]);
  });

  it('does not credit errexit from a redirected set that can fail', () => {
    const input = "set -e 3</dev/null/nope\ncd /dev/null\nprintf 'continued\\n'\n";
    expect(lint(input, ['require-strict-mode', 'no-unchecked-cd'], 'bash', true)).toEqual([
      finding('missingStrictMode'),
      finding('uncheckedCd'),
    ]);
  });

  it('preserves the Bash ERR trap on a failing cd', () => {
    const input = 'trap \'printf "ERR\\n" >&2\' ERR\nset MARKER=a:~/bin\ncd /dev/null\n';
    expect(lint(input, ['no-unchecked-cd'])).toEqual([finding('uncheckedCd')]);
  });

  it('offers behavior-changing strict mode only as a suggestion', () => {
    const input = 'set -e PATH=a:~/bin\nprintf \'<%s>\\n\' "$unset"\n';
    expect(lint(input, ['require-strict-mode'])).toEqual([
      finding('missingStrictMode', 'enableStrictMode'),
    ]);
  });

  it('does not rewrite a negative index into a sparse array', () => {
    const input = 'a=([0]=first [9]=last); printf \'<%s>\\n\' "${a[-1]}"';
    expect(lint(input, ['compat/no-negative-array-index'])).toEqual([finding('negativeIndex')]);
  });

  it('withholds the source portability edit when readability is unknown', () => {
    const input = 'dir=/dev\nsource "$dir"/null\nprintf \'rc=%s\\n\' "$?"\n';
    expect(lint(input, ['compat/no-source'], 'posix')).toEqual([finding('source')]);
  });
});

describe('shell behavior with partial command and argument facts', () => {
  it('keeps both literal slashes when matching a path-named function', () => {
    const input =
      'function /bin/curl { printf \'local-function\\n\'; }\ngap=\n/bin/"$gap"/curl -q -sS file:///dev/null';
    expect(lint(input, ['no-undeclared-commands', 'require-network-wrapper'])).toEqual([
      finding('undeclaredCommand'),
      finding('unwrappedCommand'),
    ]);
  });

  it.each(['bash', 'posix', 'zsh', 'mksh'])(
    'credits errexit after closing an unused descriptor in %s',
    (dialect) => {
      const input = "set -e 9<&-\ncd /dev/null\nprintf 'continued\\n'\n";
      expect(lint(input, ['require-strict-mode', 'no-unchecked-cd'], dialect, true)).toEqual([]);
    },
  );

  it('checks masked status after a set that closes a descriptor', () => {
    const input = "set -e 9<&-\nexport x=$(false)\nprintf 'survived\\n'\n";
    expect(lint(input, ['no-masked-exit-status'], 'bash', true)).toEqual([
      finding('maskedExitStatus', 'assignThenExport'),
    ]);
  });

  it('credits errexit after Bash closes a multi-digit descriptor', () => {
    const input = "set -e 10>&-\ncd /dev/null\nprintf 'continued\\n'\n";
    expect(lint(input, ['require-strict-mode', 'no-unchecked-cd'], 'bash', true)).toEqual([]);
  });

  it('recognizes test -v when set -- clears the quoted positional arguments', () => {
    const input =
      'set --\nunset x; test -v x "$@"; printf \'unset=%s\\n\' "$?"\nx=1; test -v x "$@"; printf \'set=%s\\n\' "$?"';
    expect(lint(input, ['compat/no-test-v'])).toEqual([finding('testV'), finding('testV')]);
    expect(lint('set --; set -- trailing; test -v x "$@"', ['compat/no-test-v'])).toEqual([]);
    expect(
      lint('trap \'set -- trailing\' DEBUG; set --; test -v x "$@"', ['compat/no-test-v']),
    ).toEqual([]);
  });

  it('recognizes a leading test -v before several unresolved single fields', () => {
    const input =
      'x=1 y=\ntest -v x -o "$y" -o "$y"; printf \'set=%s\\n\' "$?"\nunset x\ntest -v x -o "$y" -o "$y"; printf \'unset=%s\\n\' "$?"';
    expect(lint(input, ['compat/no-test-v'])).toEqual([finding('testV'), finding('testV')]);
  });

  it.each(['-p1 -n', '-p 1 -n', '-n!', '-n -p1'])('ignores rejected wait options %s', (args) => {
    expect(lint(`wait ${args}`, ['compat/no-wait-n'])).toEqual([]);
  });

  it.each(['-v1', '-v 1'])('ignores printf time formats after rejected destination %s', (args) => {
    expect(lint(`printf ${args} '%n%(%F)T' seen 0`, ['compat/no-printf-time-format'])).toEqual([]);
  });

  it('preserves PIPESTATUS observed in a TTY guard candidate’s redirection', () => {
    const input =
      'false\nread -t .01 answer 3<<<"$(printf \'previous=%s\\n\' "${PIPESTATUS[0]}" >&2)"\nprintf \'read=%s\\n\' "$?"';
    expect(lint(input, ['require-tty-guard'])).toEqual([finding('unguardedInteractive')]);
  });

  it('preserves PIPESTATUS observed through arithmetic in a TTY guard candidate', () => {
    const input =
      'false\nread -t .01 answer 3<<<"$(printf \'previous=%s\\n\' "$((PIPESTATUS))" >&2)"';
    expect(lint(input, ['require-tty-guard'])).toEqual([finding('unguardedInteractive')]);
  });

  it('only reports a mksh coprocess read when a coprocess can supply input', () => {
    const setup = 'f() { read -p answer; }; ';
    const run = 'f; print -r -- "global:${answer-unset}"';
    expect(lint(setup + run, ['prefer-local'], 'mksh')).toEqual([]);
    expect(lint(setup + 'print ready |&\n' + run, ['prefer-local'], 'mksh')).toEqual([
      finding('preferLocal'),
    ]);
  });

  it('preserves the ERR trap installed through a computed command name', () => {
    const input = 't=trap; "$t" \'printf "ERR\\n" >&2\' ERR\ncd /dev/null';
    expect(lint(input, ['no-unchecked-cd'])).toEqual([finding('uncheckedCd')]);
  });
});
