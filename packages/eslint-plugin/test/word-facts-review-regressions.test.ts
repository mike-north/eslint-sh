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
