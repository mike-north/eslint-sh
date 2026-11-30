import { describe, expect, it } from 'vitest';
import type { ShellLanguageOptions } from '../src/index.js';
import {
  describeWordAtPosition,
  resolveWordTextAtPosition,
} from '../src/language/word-resolution.js';
import { walkShell } from '../src/language/syntax-view.js';
import { sourceCodeFor } from './declaration-convention-harness.js';
import { verifyShell } from './helpers.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } satisfies ShellLanguageOptions;

it.each([
  ['label=a\\ b', 'a\\ b', 'bash', 'a b'],
  ['label=*', '*', 'bash', '*'],
  ['[[ * == x ]]', '*', 'bash', '*'],
  ['a=(*)', '*', 'bash', null],
  ['cat < input*', 'input*', 'bash', null],
  ['cat < input*', 'input*', 'posix', 'input*'],
] as const)('applies the word position in %s (%s, %s)', (code, spelling, dialect, expected) => {
  const source = sourceCodeFor(code, { dialect });
  const resolved: (string | null)[] = [];
  walkShell(source.ast, (word) => {
    if (word.type === 'Word' && source.getText(word) === spelling) {
      resolved.push(resolveWordTextAtPosition(source, word));
    }
  });
  expect(resolved).toEqual([expected]);
});

function diagnostics(
  rule: string,
  code: string,
  languageOptions: Record<string, unknown> = BASH_3_2,
) {
  return verifyShell(code, { languageOptions, rules: { [`sh/${rule}`]: 'error' } }).map(
    ({ messageId, message }) => ({ messageId, message }),
  );
}

describe('equivalent spellings retain the same rule verdict', () => {
  it.each([
    ['compat/no-associative-arrays', 'declare \\-A map', 'declare -A map', 'associativeArray'],
    [
      'compat/no-declare-g',
      'f() { declare \\-g x=1; }',
      'f() { declare -g x=1; }',
      'declareGlobal',
    ],
    ['compat/no-nameref', 'declare \\-n ref=var', 'declare -n ref=var', 'nameref'],
    [
      'compat/no-case-attributes',
      'declare \\-lu lo=HeLLo',
      'declare -lu lo=HeLLo',
      'caseAttributesBoth',
    ],
    ['compat/no-case-attributes', 'declare \\-l lo=HeLLo', 'declare -l lo=HeLLo', 'caseAttribute'],
    ['compat/no-case-attributes', 'declare \\-u lo=HeLLo', 'declare -u lo=HeLLo', 'caseAttribute'],
    [
      'compat/no-associative-arrays',
      'declare \\-g -A map',
      'declare -g -A map',
      'associativeArray',
    ],
    [
      'compat/no-associative-arrays',
      'builtin declare \\-A map',
      'builtin declare -A map',
      'associativeArray',
    ],
    ['compat/no-test-v', '[[ -v \\x ]]', '[[ -v x ]]', 'testV'],
    ['compat/no-test-v', 'test -v \\x', 'test -v x', 'testV'],
  ])('%s handles %s', (rule, escaped, literal, messageId) => {
    const expected = diagnostics(rule, literal);
    expect(expected).toEqual([expect.objectContaining({ messageId })]);
    expect(diagnostics(rule, escaped)).toEqual(expected);
  });

  it.each([
    [
      'set -u; if [[ ${#a[@]} -gt \\0 ]]; then echo "${a[@]}"; fi',
      'set -u; if [[ ${#a[@]} -gt 0 ]]; then echo "${a[@]}"; fi',
    ],
    [
      'set -u; a=(); [[ ${#a[@]} -eq \\0 ]] && exit 1; echo "${a[@]}"',
      'set -u; a=(); [[ ${#a[@]} -eq 0 ]] && exit 1; echo "${a[@]}"',
    ],
    [
      'set -u; f() { local \\-a a; a=(x); echo "${a[@]}"; }; f',
      'set -u; f() { local -a a; a=(x); echo "${a[@]}"; }; f',
    ],
  ])('keeps the array proof for %s', (escaped, literal) => {
    expect(diagnostics('compat/no-nounset-empty-array', literal)).toEqual([]);
    expect(diagnostics('compat/no-nounset-empty-array', escaped)).toEqual([]);
  });

  it.each(['p', '"p"', '\\p'])('recognizes the Zsh coprocess redirect spelling %s', (target) => {
    const code = `coproc print ready; read answer <&${target}`;
    expect(diagnostics('require-tty-guard', code, { dialect: 'zsh' })).toEqual([]);
    expect(diagnostics('require-tty-guard', code)).toEqual([
      expect.objectContaining({ messageId: 'unguardedInteractive' }),
    ]);
  });

  it('keeps an unresolved Zsh descriptor target unguarded', () => {
    expect(
      diagnostics('require-tty-guard', 'coproc print ready; read answer <&"$fd"', {
        dialect: 'zsh',
      }),
    ).toEqual([expect.objectContaining({ messageId: 'unguardedInteractive' })]);
  });

  it.each(['p', '"p"', '\\p'])('recognizes the mksh coprocess redirect spelling %s', (target) => {
    const code = `print -r -- ready |& read answer <&${target}`;
    expect(diagnostics('require-tty-guard', code, { dialect: 'mksh' })).toEqual([]);
  });

  it('keeps an unresolved mksh descriptor target unguarded', () => {
    expect(
      diagnostics('require-tty-guard', 'print -r -- ready |& read answer <&"$fd"', {
        dialect: 'mksh',
      }),
    ).toEqual([expect.objectContaining({ messageId: 'unguardedInteractive' })]);
  });

  it.each(['00', '0-'])('keeps a Bash duplication from %s unguarded', (target) => {
    const rule = 'require-tty-guard';
    const expected = diagnostics(rule, 'read answer 0<&0');
    expect(expected).toEqual([expect.objectContaining({ messageId: 'unguardedInteractive' })]);
    expect(diagnostics(rule, `read answer 0<&${target}`)).toEqual(expected);
  });

  it('only treats a valid literal array word as proof of a member', () => {
    const rule = 'compat/no-nounset-empty-array';
    expect(diagnostics(rule, 'set -u; a=(a:~/no-match); echo "${a[@]}"')).toEqual([]);
    expect(diagnostics(rule, 'set -u; a=(*); echo "${a[@]}"')).toEqual([
      expect.objectContaining({ messageId: 'emptyArray' }),
    ]);
  });

  it.each([
    ['compat/no-negative-array-index', 'echo "${a[-\\1]}"', 'echo "${a[-1]}"', 'negativeIndex'],
    [
      'compat/no-nounset-empty-array',
      'set -u; echo "${a[\\@]}"',
      'set -u; echo "${a[@]}"',
      'emptyArray',
    ],
  ])(
    'keeps arithmetic escapes out of unquoted word resolution for %s',
    (rule, escaped, ordinary, messageId) => {
      expect(diagnostics(rule, ordinary)).toEqual([expect.objectContaining({ messageId })]);
      expect(diagnostics(rule, escaped)).toEqual([]);
    },
  );
});

function arrayDiagnostics(code: string) {
  return verifyShell(code, {
    languageOptions: BASH_3_2,
    rules: { 'sh/compat/no-nounset-empty-array': 'error' },
  }).map(({ messageId, suggestions }) => [messageId, suggestions?.map((s) => s.messageId) ?? []]);
}

describe('word facts available from the analyzer', () => {
  it('proves a locale-sensitive quoted array member survives with filename generation disabled', () => {
    const code = `set -uf; a=($'\\u00e9'); printf '<%s>\\n' "\${a[@]}"`;
    expect(arrayDiagnostics(code)).toEqual([]);
  });

  it('keeps filename generation possible when Zsh option state is unavailable', () => {
    const language = { dialect: 'zsh' };
    expect(diagnostics('no-eval', 'unsetopt GLOB; . ./file(.)', language)).toEqual([
      expect.objectContaining({ messageId: 'dynamicSource' }),
    ]);
    expect(diagnostics('no-eval', 'unsetopt GLOB; . "./file(.)"', language)).toEqual([]);
    expect(
      diagnostics('no-secret-flags', "unsetopt GLOB; printf '%s\\n' --token secret(.)", language),
    ).toEqual([]);
    expect(
      diagnostics('no-secret-flags', `unsetopt GLOB; printf '%s\\n' --token "secret(.)"`, language),
    ).toEqual([expect.objectContaining({ messageId: 'secretFlag' })]);
  });

  it('recognizes an assignment-shaped literal secret argument under POSIX tilde policy', () => {
    const language = { dialect: 'posix' };
    expect(
      diagnostics('no-secret-flags', "printf '%s\\n' --token TOKEN=a:~/bin", language),
    ).toEqual([expect.objectContaining({ messageId: 'secretFlag' })]);
    expect(
      diagnostics('no-secret-flags', `printf '%s\\n' --token 'TOKEN=a:~/bin'`, language),
    ).toEqual([expect.objectContaining({ messageId: 'secretFlag' })]);
  });

  it('proves an assignment-shaped array member survives with filename generation disabled', () => {
    const rule = 'compat/no-nounset-empty-array';
    const code = 'set -uf; a=(PATH=~/bin); echo "${a[@]}"';
    const source = sourceCodeFor(code, BASH_3_2);
    const call = source.ast.stmts[1]?.cmd;
    if (call?.type !== 'CallExpr') throw new Error('expected an array assignment');
    const member = call.assigns[0]?.array?.elems[0]?.value;
    if (member === undefined) throw new Error('expected an array member');

    expect(
      source.resolveWord(member, { context: 'command-argument', filenameGeneration: false }),
    ).toEqual({ static: false, reason: 'tilde' });
    expect(arrayDiagnostics(code)).toEqual([]);
    expect(diagnostics(rule, 'set -uf; a=("PATH=~/bin"); echo "${a[@]}"')).toEqual([]);
    expect(diagnostics(rule, 'set -u; shopt -s nullglob; a=(PATH=~/bin); echo "${a[@]}"')).toEqual(
      [],
    );
    expect(
      diagnostics(rule, 'set -u; shopt -s nullglob; a=(/no-such-dir/*); echo "${a[@]}"'),
    ).toEqual([expect.objectContaining({ messageId: 'emptyArray' })]);
  });

  it.each([
    [
      'set -u; a=(x); set PATH=a:~/bin; echo "${a[@]}"',
      'set -u; a=(x); set PATH=a:/home/bin; echo "${a[@]}"',
    ],
    [
      'set -u; set +u PATH=a:~/bin; a=(); echo "${a[@]}"',
      'set -u; set +u PATH=a:/home/bin; a=(); echo "${a[@]}"',
    ],
  ])('recognizes a non-option set operand in %s', (dynamic, literal) => {
    const rule = 'compat/no-nounset-empty-array';
    expect(diagnostics(rule, literal)).toEqual([]);
    expect(arrayDiagnostics(dynamic)).toEqual([]);
  });

  it.each([
    'set -u; a=(); echo "${a[@]}"',
    'set -u; a=(PATH=~/bin); a=(); echo "${a[@]}"',
    'set -u; a=(PATH=~/bin); echo "${b[@]}"',
    'set -u; a=(PATH=~/bin); opaque; echo "${a[@]}"',
  ])('still suggests an edit without a relevant unresolved proof in %s', (code) => {
    expect(arrayDiagnostics(code)).toEqual([['emptyArray', ['guardExpansion']]]);
  });

  it('requires a known argument shape before recognizing a later test operator', () => {
    const rule = 'compat/no-test-v';
    expect(diagnostics(rule, 'test PATH=a:/home/bin -a -v x')).toEqual([
      expect.objectContaining({ messageId: 'testV' }),
    ]);
    expect(diagnostics(rule, 'test PATH=a:~/bin -a -v x')).toEqual([
      expect.objectContaining({ messageId: 'testV' }),
    ]);
    expect(diagnostics(rule, 'test "$@" -a -v x')).toEqual([]);
  });

  it.each(['bash', 'bats', 'posix', 'zsh', 'mksh'] as const)(
    'uses the %s dialect for assignment-shaped tilde words',
    (dialect) => {
      const source = sourceCodeFor('. PATH=a:~/bin', { dialect });
      const [site] = source.getCommandInventory().commands;
      const word = site.node.args[1];
      const expected =
        dialect === 'posix' || dialect === 'zsh'
          ? { static: true, text: 'PATH=a:~/bin' }
          : { static: false, reason: 'tilde' };
      expect(site.argv[1]).toEqual(expected);
      expect(source.resolveWord(word)).toEqual(expected);
      expect(describeWordAtPosition(source, word)).toBe(site.argvFacts[1]);
      expect(diagnostics('no-eval', '. PATH=a:~/bin', { dialect })).toEqual(
        expected.static ? [] : [expect.objectContaining({ messageId: 'dynamicSource' })],
      );
    },
  );

  it.each(['bash', 'posix'] as const)(
    'recognizes a known printf format suffix in %s',
    (dialect) => {
      expect(
        diagnostics(
          'compat/no-printf-time-format',
          "printf TIME=a:~/'%(%F)T' -1",
          dialect === 'bash' ? BASH_3_2 : { dialect },
        ),
      ).toEqual([expect.objectContaining({ messageId: 'printfTime' })]);
    },
  );

  it('does not expand heredoc braces or pathname patterns', () => {
    const source = sourceCodeFor('cat <<{a,b}*\n{c,d}*\n{a,b}*\n', { dialect: 'bash' });
    const [redirect] = source.ast.stmts[0].redirs;
    for (const [word, text] of [
      [redirect.word, '{a,b}*'],
      [redirect.hdoc, '{c,d}*\n'],
    ] as const) {
      if (word === undefined) throw new Error('expected parsed heredoc');
      expect(describeWordAtPosition(source, word).resolution).toEqual({ static: true, text });
    }
  });
});

describe('round 7 shell behavior', () => {
  it('matches the name that Zsh registers after removing escapes', () => {
    const code = String.raw`function one tw\o { "$@"; }`;
    const check = (name: string) =>
      verifyShell(code, {
        languageOptions: { dialect: 'zsh' },
        rules: { 'sh/no-dynamic-invocation': ['error', { allowInFunctions: [name] }] },
      }).map(({ messageId }) => messageId);
    expect(check('two')).toEqual([]);
    expect(check(String.raw`tw\o`)).toEqual(['dynamicInvocation']);
  });

  it.each([
    ['posix', 'read answer 0<&00'],
    ['mksh', 'read answer 0<&00'],
    ['posix', 'read -u00 answer'],
    ['mksh', 'read -u00 answer'],
    ['bash', 'read -t nope -u 00 answer'],
    ['bash', 'read PATH=~'],
  ])('keeps the %s failure observable for %s', (dialect, code) => {
    const messages = verifyShell(code, {
      languageOptions: { dialect },
      rules: { 'sh/require-tty-guard': 'error' },
    });
    expect(messages.map(({ messageId, suggestions }) => [messageId, suggestions])).toEqual([
      ['unguardedInteractive', undefined],
    ]);
  });

  it.each([
    ['bash', "read -u ' 3' answer"],
    ['mksh', 'read -up answer'],
    ['bash', 'read -u 3 -p "$prompt" answer'],
    ['bash', 'read -p PATH=~ -u 3 answer'],
  ])('recognizes explicit %s input in %s', (dialect, code) => {
    expect(diagnostics('require-tty-guard', code, { dialect })).toEqual([]);
  });

  it('preserves the array proof across a single ANSI-C-quoted test operand', () => {
    expect(arrayDiagnostics('set -u; a=(x); test $\'\\u00e9\'; echo "${a[@]}"')).toEqual([]);
  });

  it('recognizes -v after a locale-sensitive ANSI-C-quoted test operand', () => {
    expect(diagnostics('compat/no-test-v', String.raw`test $'\u00e9' -a -v x`)).toEqual([
      expect.objectContaining({ messageId: 'testV' }),
    ]);
  });

  it('recognizes a time conversion in the known format suffix', () => {
    expect(
      diagnostics('compat/no-printf-time-format', String.raw`printf $'\u00e9''%(%F)T' -1`),
    ).toEqual([expect.objectContaining({ messageId: 'printfTime' })]);
  });
});

describe('command basename matching', () => {
  function wrapperDiagnostics(command: string) {
    return verifyShell(command, {
      rules: { 'sh/require-network-wrapper': ['error', { wrapper: 'retry' }] },
    }).map(({ messageId }) => messageId);
  }

  it('matches a network command even when its directory varies', () => {
    expect(wrapperDiagnostics('"$dir"/curl https://example.test')).toEqual(['unwrappedCommand']);
    expect(wrapperDiagnostics('retry "$dir"/curl https://example.test')).toEqual([]);
  });

  it('requires a known basename in an invocation', () => {
    expect(wrapperDiagnostics('$dir/curl https://example.test')).toEqual([]);
  });
});

it('permits a strict-mode suggestion after proving a set word starts the positional arguments', () => {
  const messages = verifyShell('set -e PATH=a:~/bin\n# 日本語 🚀 e\u0301\n', {
    rules: { 'sh/require-strict-mode': 'error' },
  });
  expect(
    messages.map(({ messageId, suggestions }) => [messageId, suggestions?.[0]?.fix.text]),
  ).toEqual([['missingStrictMode', 'set -euo pipefail\n']]);
});

it('permits a cd suggestion when a known positional argument ends set option parsing', () => {
  const messages = verifyShell('set PATH=a:~/bin\ncd /tmp\n', {
    rules: { 'sh/no-unchecked-cd': 'error' },
  });
  expect(
    messages.map(({ messageId, suggestions }) => [messageId, suggestions?.[0]?.fix.text]),
  ).toEqual([['uncheckedCd', ' || exit']]);
});
