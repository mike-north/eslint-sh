import { describe, expect, it } from 'vitest';
import type { ShellLanguageOptions } from '../src/index.js';
import { resolveWordTextAtPosition } from '../src/language/word-resolution.js';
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
  it('cannot prove a locale-sensitive quoted array member survives with filename generation disabled', () => {
    const code = `set -uf; a=($'\\u00e9'); printf '<%s>\\n' "\${a[@]}"`;
    expect(arrayDiagnostics(code)).toEqual([['emptyArray', []]]);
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

  it('cannot recognize an assignment-shaped literal secret argument under POSIX tilde policy', () => {
    const language = { dialect: 'posix' };
    expect(
      diagnostics('no-secret-flags', "printf '%s\\n' --token TOKEN=a:~/bin", language),
    ).toEqual([]);
    expect(
      diagnostics('no-secret-flags', `printf '%s\\n' --token 'TOKEN=a:~/bin'`, language),
    ).toEqual([expect.objectContaining({ messageId: 'secretFlag' })]);
  });

  it('cannot prove an assignment-shaped array member survives with filename generation disabled', () => {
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
    expect(arrayDiagnostics(code)).toEqual([['emptyArray', []]]);
    expect(diagnostics(rule, 'set -uf; a=("PATH=~/bin"); echo "${a[@]}"')).toEqual([]);
    expect(diagnostics(rule, 'set -u; shopt -s nullglob; a=(PATH=~/bin); echo "${a[@]}"')).toEqual([
      expect.objectContaining({ messageId: 'emptyArray' }),
    ]);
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
  ])('treats an unresolved set operand conservatively in %s', (dynamic, literal) => {
    const rule = 'compat/no-nounset-empty-array';
    expect(diagnostics(rule, literal)).toEqual([]);
    expect(arrayDiagnostics(dynamic)).toEqual([['emptyArray', []]]);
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
    expect(diagnostics(rule, 'test PATH=a:~/bin -a -v x')).toEqual([]);
  });

  it.each(['bash', 'posix'])('retains assignment-shaped tilde uncertainty in %s', (dialect) => {
    const language = dialect === 'bash' ? BASH_3_2 : { dialect };
    expect(diagnostics('no-eval', '. PATH=a:/home/bin', language)).toEqual([]);
    expect(diagnostics('no-eval', '. PATH=a:~/bin', language)).toEqual([
      expect.objectContaining({ messageId: 'dynamicSource' }),
    ]);
    const rule = 'compat/no-printf-time-format';
    expect(diagnostics(rule, "printf TIME=a:/home/'%(%F)T' -1", language)).toEqual([
      expect.objectContaining({ messageId: 'printfTime' }),
    ]);
    expect(diagnostics(rule, "printf TIME=a:~/'%(%F)T' -1", language)).toEqual([]);
  });

  it.each(['bash', 'posix'] as const)(
    'keeps the same tilde uncertainty in %s inventory',
    (dialect) => {
      const source = sourceCodeFor('. PATH=a:~/bin', { dialect });
      const [site] = source.getCommandInventory().commands;
      const word = site.node.args[1];
      expect(site.argv[1]).toEqual({ static: false, reason: 'tilde' });
      expect(source.resolveWord(word)).toEqual(site.argv[1]);
      expect(resolveWordTextAtPosition(source, word)).toBeNull();
    },
  );
});
