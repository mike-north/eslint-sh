/**
 * Diagnostic text is a public contract: every version-gate variant must
 * explain required support and retain its advice. Literal expectations
 * keep wording changes visible even where RuleTester uses messageId/data.
 */
import { describe, expect, it } from 'vitest';
import sh from '../../src/index.js';

/** Complete version-gate report variants, excluding unchanged suggestion labels. */
const REPORTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'no-append-all-redirect': {
    appendAll:
      '`&>>` needs {{required}}, but this file must support {{target}}. Append both streams with `>> file 2>&1` instead.',
  },
  'no-associative-arrays': {
    associativeArray:
      'Associative arrays (`{{command}} -A`) need {{required}}, but this file must support {{target}}. Consider moving the keyed lookup into `jq`, for example `jq -r --arg k "$key" \'.[$k]\' map.json`.',
  },
  'no-brace-sequence-padding-step': {
    padded:
      '`{{sequence}}` needs {{required}}, but this file must support {{target}}, which expands it without the zero padding. Count in a loop and format with `printf` instead, for example `i=1; while [ "$i" -le 3 ]; do printf \'%02d\\n\' "$i"; i=$((i + 1)); done`.',
    stepped:
      '`{{sequence}}` needs {{required}}, but this file must support {{target}}, which leaves it as that literal word. Count in a loop instead, for example `i=1; while [ "$i" -le 9 ]; do echo "$i"; i=$((i + 4)); done`.',
    posixPadded:
      '`{{sequence}}` needs {{required}}, but this file must support {{target}}, which does not specify brace expansion, so what a shell does with this word depends on the shell. Count in a loop and format with `printf` instead, for example `i=1; while [ "$i" -le 3 ]; do printf \'%02d\\n\' "$i"; i=$((i + 1)); done`.',
    posixStepped:
      '`{{sequence}}` needs {{required}}, but this file must support {{target}}, which does not specify brace expansion, so what a shell does with this word depends on the shell. Count in a loop instead, for example `i=1; while [ "$i" -le 9 ]; do echo "$i"; i=$((i + 4)); done`.',
  },
  'no-case-attributes': {
    caseAttribute:
      '`{{command}} -{{flag}}` needs {{required}}, but this file must support {{target}}. Convert the value when you assign it instead, for example `v=$(printf \'%s\' "$v" | {{tr}})`.',
    caseAttributesBoth:
      '`{{command}} {{option}}` needs {{required}}, but this file must support {{target}}. Where it is supported, `-l` and `-u` together cancel out and leave the value as written, so drop both letters.',
  },
  'no-case-fallthrough': {
    fallthrough:
      "`;&` needs {{required}}, but this file must support {{target}}. Repeat the next branch's commands at the end of this branch and end it with `;;` instead.",
    resume:
      '`;;&` needs {{required}}, but this file must support {{target}}. End this branch with `;;` and test the patterns that follow it in a second `case` statement instead.',
  },
  'no-case-modification': {
    caseModification:
      '`${…{{operator}}}` needs {{required}}, but this file must support {{target}}. Convert the case with `tr` instead, for example {{example}}.',
    caseModificationPattern:
      '`${…{{operator}}pattern}` needs {{required}}, but this file must support {{target}}. It changes only the characters the pattern matches, so a plain case-converting `tr` is not equivalent; spell out the matching characters instead (for example `tr a A`).',
  },
  'no-coproc': {
    coproc:
      '`coproc` needs {{required}}, but this file must support {{target}}. Use a named pipe instead: create it with `mkfifo`, start the coprocess in the background reading or writing the pipe, and open the pipe from the script.',
  },
  'no-declare-g': {
    declareGlobal:
      '`{{command}} -g` needs {{required}}, but this file must support {{target}}. Assign the global with a plain `name=value` (a variable not declared `local` is global), or `export name=value` to also export it.',
    declareGlobalWithAttributes:
      '`{{command}} {{flags}}` needs {{required}}, but this file must support {{target}}. A plain `name=value` cannot express its other options, so dropping `g` is not enough: declare the variable outside any function, or raise the minimum Bash version.',
  },
  'no-epoch-variables': {
    epochSeconds:
      '`$EPOCHSECONDS` needs {{required}}, but this file must support {{target}}, where it is unset. Use `$(date +%s)` instead (GNU, BSD and BusyBox `date`; POSIX `date` has no `%s`).',
    epochRealtime:
      '`$EPOCHREALTIME` needs {{required}}, but this file must support {{target}}, where it is unset. `$(date +%s)` gives whole seconds (GNU, BSD and BusyBox `date`); there is no portable source of the fraction.',
  },
  'no-fd-variable': {
    fdVariable:
      '`{{{name}}}` descriptor allocation needs {{required}}, but this file must support {{target}}. Use a fixed descriptor number instead, for example `exec 3>file`, then `>&3`, then `exec 3>&-`.',
  },
  'no-globstar': {
    globstar:
      "`shopt -s globstar` needs {{required}}, but this file must support {{target}}, where `**` matches like `*`. Search the tree with `find` instead, for example `find dir -name '*.txt'`.",
  },
  'no-lastpipe-semantics': {
    lastpipe:
      '`shopt -s lastpipe` needs {{required}}, but this file must support {{target}}. Keep the loop in the current shell by feeding it with process substitution instead, for example `while read -r line; do …; done < <(cmd)`.',
    lastpipePosix:
      '`shopt -s lastpipe` needs {{required}}, but this file must support {{target}}. Process substitution is not POSIX either; keep the loop in the current shell by writing the output to a temporary file and reading that, for example `cmd > "$tmp"` then `while read -r line; do …; done < "$tmp"`, or by feeding the loop a here-document.',
  },
  'no-mapfile': {
    mapfile:
      '`{{command}}` needs {{required}}, but this file must support {{target}}. Read the lines with a `while IFS= read -r` loop instead.',
  },
  'no-nameref': {
    nameref:
      '`{{command}} -n` needs {{required}}, but this file must support {{target}}. Pass the variable name instead: assign through it with `printf -v "$name" \'%s\' "$value"` and read it with `${!name}`.',
    namerefPosix:
      '`{{command}} -n` needs {{required}}, but this file must support {{target}}. Pass the variable name instead and use `eval`: assign with `eval "$name=\\$value"` and read with `eval "value=\\$$name"`, after checking that the name is a valid identifier.',
  },
  'no-negative-array-index': {
    negativeIndex:
      'Negative array subscripts need {{required}}, but this file must support {{target}}. Use a nonnegative index. A length-based index is equivalent only for a dense zero-based array.',
  },
  'no-nounset-empty-array': {
    emptyArray:
      'This expansion is not proven safe. If this array is empty, `${{{name}}[{{subscript}}]}` under `set -u` needs {{required}}, but this file must support {{target}}, where it aborts with "unbound variable". Guard it, for example `{{example}}`.',
  },
  'no-parameter-transformation': {
    transformation:
      '`${…@{{operator}}}` needs {{required}}, but this file must support {{target}}. Use {{alternative}} instead.',
    transformationNoAlternative:
      '`${…@{{operator}}}` needs {{required}}, but this file must support {{target}}, which has no equivalent expansion; restructure the code that needs it.',
  },
  'no-pipe-all': {
    pipeAll:
      '`|&` needs {{required}}, but this file must support {{target}}. Write `cmd 2>&1 | other` instead.',
  },
  'no-printf-time-format': {
    printfTime:
      "`printf '%({{format}})T'` needs {{required}}, but this file must support {{target}}. For the current time, run `date '+{{format}}'` instead.",
  },
  'no-test-v': {
    testV:
      '`-v {{name}}` needs {{required}}, but this file must support {{target}}. Test whether the variable is set with `[ -n "${{{name}}+set}" ]` instead.',
  },
  'no-unicode-escape': {
    unicodeEscape:
      "`{{escape}}` in `$'…'` needs {{required}}, but this file must support {{target}}, which leaves it as literal text. Write the UTF-8 bytes as octal escapes instead, for example `$'{{octal}}'`.",
    unicodeEscapeLatin1:
      "`{{escape}}` in `$'…'` needs {{required}}, but this file must support {{target}}, which writes U+0080 to U+00FF as a single Latin-1 byte, not UTF-8. Write the UTF-8 bytes as octal escapes instead, for example `$'{{octal}}'`.",
  },
  'no-wait-n': {
    waitNext:
      '`wait -n` needs {{required}}, but this file must support {{target}}. Wait for one job at a time instead: keep each job\'s `$!` and run `wait "$pid"`, which returns that job\'s exit status.',
  },
};

describe('compatibility diagnostic wording', () => {
  it.each(Object.entries(REPORTS))(
    '%s preserves every support report and its advice',
    (name, expected) => {
      const messages = sh.rules[`compat/${name}`].meta.messages;
      expect(messages).toBeDefined();
      const reports = Object.fromEntries(
        Object.entries(messages ?? {}).filter(([, message]) => message.includes('{{required}}')),
      );
      expect(reports).toEqual(expected);
    },
  );

  it('covers every version-gated rule and leaves no exact-target wording in any compat message', () => {
    const versionRules = Object.entries(sh.rules)
      .filter(([name]) => name.startsWith('compat/'))
      .filter(([, rule]) =>
        Object.values(rule.meta.messages).some((message) => message.includes('{{required}}')),
      )
      .map(([name]) => name.slice('compat/'.length));
    expect(versionRules.sort()).toEqual(Object.keys(REPORTS).sort());
    for (const [name, rule] of Object.entries(sh.rules)) {
      if (name.startsWith('compat/')) {
        for (const message of Object.values(rule.meta.messages)) {
          expect(message).not.toContain('this file targets');
        }
      }
    }
  });
});
