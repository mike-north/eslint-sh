/**
 * `sh/compat/no-nounset-empty-array` fixtures in the compat discipline of
 * design/RULES.md: (a) a whole-array expansion in a file that turns on
 * `set -u`, under a target that aborts on an empty array, reports; (b) the
 * same under a target that does not abort, or in a file without `set -u`, is
 * clean; (c) the suggested guards and the forms that work on an empty array
 * in every Bash are clean. Expected values are written by hand: the report
 * is the expansion, and the gate is Bash 4.4 (proven by the
 * `nounset-empty-array` probes).
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh from '../../src/index.js';
import { noNounsetEmptyArray } from '../../src/rules/compat/no-nounset-empty-array.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** The guarded spelling the message and suggestion show. */
function guard(name: string, subscript: '@' | '*'): string {
  return subscript === '@' ? `\${${name}[@]+"\${${name}[@]}"}` : `"\${${name}[*]-}"`;
}

/** One report on `line`, columns `column`..`endColumn`, with an optional suggestion. */
function reported(
  name: string,
  subscript: '@' | '*',
  line: number,
  column: number,
  endColumn: number,
  output?: string,
  target = 'bash 3.2',
) {
  const example = guard(name, subscript);
  return {
    messageId: 'emptyArray',
    data: { name, subscript, example, required: 'bash 4.4 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
    suggestions:
      output === undefined
        ? []
        : [{ messageId: 'guardExpansion', data: { replacement: example }, output }],
  };
}

describe('sh/compat/no-nounset-empty-array', () => {
  runShellRuleTests('compat/no-nounset-empty-array', noNounsetEmptyArray, {
    valid: [
      {
        name: '(b) bash 4.4',
        code: 'set -u\nf "${a[@]}"\n',
        languageOptions: { minBashVersion: '4.4' },
      },
      { name: '(b) minBashVersion unset', code: 'set -u\nf "${a[@]}"\n' },
      {
        name: '(b) no set -u in the file',
        code: 'set -e\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
      },
      { name: '(b) set +u turns it off', code: 'set +u\nf "${a[@]}"\n', languageOptions: BASH_3_2 },
      {
        name: '(b) set -u only as text',
        code: 'echo "set -u"\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: '(b) env without -S passes no flag',
        code: '#!/usr/bin/env bash -u\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: '(c) the suggested guards',
        code: 'set -u\nf ${a[@]+"${a[@]}"} "${a[*]-}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: '(c) the :+ form of the guard',
        code: 'set -u\nf ${a[@]:+"${a[@]}"}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'forms that work on an empty array in every Bash',
        code: 'set -u\nf "${#a[@]}" "${!a[@]}" "${a[@]-}" "${a[@]:-x}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'the slice and replacement forms (they fail only on 4.2 and 4.3)',
        code: 'set -u\nf "${a[@]:1}" "${a[@]/x/y}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'one element, a scalar, and the positional parameters',
        code: 'set -u\nf "${a[0]}" "$a" "$@" "${@}"\n',
        languageOptions: BASH_3_2,
      },
      { name: 'in single quotes', code: "set -u\necho '${a[@]}'\n", languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) "${a[@]}" after set -u, with the guard suggestion',
        code: 'set -u\nf "${a[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 4, 11, 'set -u\nf ${a[@]+"${a[@]}"}\n')],
      },
      {
        name: '(a) "${a[*]}" keeps its one word with the - guard',
        code: 'set -euo pipefail\nfor x in "${a[*]}"; do :; done\n',
        languageOptions: { minBashVersion: '4.3' },
        errors: [
          reported(
            'a',
            '*',
            2,
            11,
            18,
            'set -euo pipefail\nfor x in "${a[*]-}"; do :; done\n',
            'bash 4.3',
          ),
        ],
      },
      {
        name: '(a) set -o nounset; an unquoted or partly quoted expansion has no suggestion',
        code: 'set -o nounset\nf ${a[@]} "x${b[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 3, 10), reported('b', '@', 2, 13, 20)],
      },
      {
        // The rule cannot know the array is empty, so the message must not say it is.
        name: '(a) the message is conditional on the array being empty',
        code: 'set -u\ng "${a[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            message:
              'This expansion is not proven safe. If this array is empty, `${a[@]}` under `set -u` needs bash 4.4 or newer, but this file must support bash 3.2, where it aborts with "unbound variable". Guard it, for example `${a[@]+"${a[@]}"}`.',
            line: 2,
            column: 4,
            endLine: 2,
            endColumn: 11,
            suggestions: [
              {
                messageId: 'guardExpansion',
                data: { replacement: guard('a', '@') },
                output: 'set -u\ng ${a[@]+"${a[@]}"}\n',
              },
            ],
          },
        ],
      },
      {
        name: '(a) a shebang that passes -u',
        code: '#!/bin/bash -eu\nf "${args[@]}"\n',
        languageOptions: BASH_3_2,
        errors: [reported('args', '@', 2, 4, 14, '#!/bin/bash -eu\nf ${args[@]+"${args[@]}"}\n')],
      },
      {
        name: '(a) an expansion before the set -u still reports',
        code: 'f() { g "${a[@]}"; }\nset -u\nf\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 1, 10, 17, 'f() { g ${a[@]+"${a[@]}"}; }\nset -u\nf\n')],
      },
      {
        name: '(a) a guard on another array does not guard this one',
        code: 'set -u\nf ${b[@]+"${a[@]}"}\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 11, 18, 'set -u\nf ${b[@]+${a[@]+"${a[@]}"}}\n')],
      },
      {
        name: '(a) multibyte text before the expansion keeps the column in UTF-16 units',
        code: 'set -u\necho "🎉 日本"; f "${a[@]}" é\n',
        languageOptions: BASH_3_2,
        errors: [reported('a', '@', 2, 18, 25, 'set -u\necho "🎉 日本"; f ${a[@]+"${a[@]}"} é\n')],
      },
    ],
  });
});

/**
 * Proofs are local to one straight-line statement list. These outcomes prevent
 * an assignment or option change on another execution path hiding a real abort.
 */
describe('local safety proofs', () => {
  runShellRuleTests('compat/no-nounset-empty-array proofs', noNounsetEmptyArray, {
    valid: [
      'set -u; set +u; a=(); echo "${a[@]}"',
      'set -u; set +o nounset; a=(); echo "${a[*]}"',
      'set -u; a=(x); echo "${a[@]}"',
      'set -u; a=(\\*); echo "${a[@]}"',
      'set -u; a=(""); echo "${a[*]}"',
      'f() { set -u; a=(); [ "${#a[@]}" -eq 0 ] && return; echo "${a[@]}"; }; f',
      'f() { set -u; [ "${#a[@]}" -eq 0 ] && return 1; echo "${a[@]}"; }; f',
      'set -u; a=(); [ "${#a[@]}" -eq 0 ] && exit; echo "${a[@]}"',
      'set -u; a=(); [[ ${#a[@]} -eq 0 ]] && exit 1; echo "${a[@]}"',
      'set -u; f() { a=(x); echo "${a[@]}"; }; f',
      'set -u; f() { local a; a=(x); echo "${a[@]}"; }; f',
      'set -u; f() { local -a a; a=(x); echo "${a[@]}"; }; f',
      'set -u; a=(x); for x in "${a[@]}"; do :; done',
      'set -u; set +u; for x in "${a[@]}"; do :; done',
      'set -u; if [[ ${#a[@]} -gt 0 ]]; then echo "${a[@]}"; fi',
      'set -u; if ((${#a[@]})); then for x in "${a[@]}"; do :; done; fi',
      'set -u; a=(x); other=ok; echo "${a[@]}"',
      'set -u; a=(x); set -f; echo "${a[@]}"',
      'set -u; a=(x); printf "%s\\n" "${a[@]}"',
      'set -u; printf -v label %s ok; a=(x); echo "${a[@]}"',
      'set -u; a=(x); printf -v label %s "${a[@]}"',
      'set -u; a=(); IFS=0; [ "${#a[@]}" -eq 0 ] && exit; echo "${a[@]}"',
      'set -u; a=(); IFS=0; [[ ${#a[@]} -eq 0 ]] && exit; echo "${a[@]}"',
      'set -u; payload=\'-v a[BASH_ALIASES[set]=0]\'; [ "$payload" ]; set +u; a=(); echo "${a[@]}"',
      'set -u; value=ok; [ -n "$value" ]; set +u; a=(); echo "${a[@]}"',
      'set -u; value=ok; test "$value" = ok; set +u; a=(); echo "${a[@]}"',
    ].map((code) => ({ code, languageOptions: BASH_3_2 })),
    invalid: [
      'set -u; f() { set +u; }; a=(); echo "${a[@]}"',
      'set -u; if maybe; then set +u; fi; echo "${a[@]}"',
      'set -u; (set +u); echo "${a[@]}"',
      'set -u; set +u; set -u; echo "${a[@]}"',
      'set -u; set +u; f; echo "${a[@]}"',
      'set -u; set +u; eval "set -u"; echo "${a[@]}"',
      'set -u; f() { a=(x); }; echo "${a[@]}"',
      'set -u; for x in 1; do a=(x); done; echo "${a[@]}"',
      'set -u; if maybe; then a=(x); fi; echo "${a[@]}"',
      'set -u; (a=(x)); echo "${a[@]}"',
      'set -u; a=(x); a=(); echo "${a[@]}"',
      'set -u; a=(x); unset a; echo "${a[@]}"',
      'set -u; a=(x); eval "a=()"; echo "${a[@]}"',
      'set -u; a=(x); f; echo "${a[@]}"',
      'set -u; a=($unknown); echo "${a[@]}"',
      'set -u; a=(*); echo "${a[@]}"',
      'set -u; a=(x) & echo "${a[@]}"',
      'set -u; a=(x) >/missing/path; echo "${a[@]}"',
      'set -u; a=(); [ "${#a[@]}" -eq 0 ] && return; echo "${a[@]}"',
      'f() { set -u; [ "${#b[@]}" -eq 0 ] && return; echo "${a[@]}"; }; f',
      'f() { set -u; [ "${#a[@]}" -eq 0 ] && return; a=(); echo "${a[@]}"; }; f',
      'f() { set -u; [ "${#a[@]}" -eq 0 ] && return; unset a; echo "${a[@]}"; }; f',
      'f() { set -u; [ "${#a[@]}" -eq 0 ] && return; f; echo "${a[@]}"; }; f',
      'set -u; a=(x); echo "${a[@]:=}" "${a[@]}"',
      'set -u; a=(x); echo "$((a=0))" "${a[@]}"',
      'set -u; a=(x); echo "${a[@]}" "${a[b=1]}"',
      'set -u; readonly a=(); a=(x); echo "${a[@]}"',
      'set -u; declare -n a=b; a=(x); b=(); echo "${a[@]}"',
      'set -u; trap \'a=()\' DEBUG; a=(x); echo "${a[@]}"',
      'set -u; eval \'readonly a\'; a=(x); echo "${a[@]}"',
      'set -u; source config; a=(x); echo "${a[@]}"',
      'set -u; set +u *; a=(); echo "${a[@]}"',
      'set -u; builtin readonly a; a=(x); echo "${a[@]}"',
      'set -u; builtin -- readonly a; a=(x); echo "${a[@]}"',
      'set -u; builtin -- eval \'readonly a\'; a=(x); echo "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nBASH_ALIASES[set]=:\nset +u\na=()\necho "${a[@]}"',
      'set -u; command -p eval \'readonly a\'; a=(x); echo "${a[@]}"',
      'set -u; a=(x); builtin -- eval \'a=()\'; echo "${a[@]}"',
      'set -u; set() { :; }; set +u; echo "${a[@]}"',
      'set -u\ns\\et() { :; }\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\n: "${BASH_ALIASES[set]:=:}"\nset +u\na=()\necho "${a[@]}"',
      'set -u; a=(x); set +u >/missing/path; a=(); echo "${a[@]}"',
      'set -u; a=(x); for x in 1; do a=(); done; echo "${a[@]}"',
      'set -u; a=(x); if true; then a=(); fi; echo "${a[@]}"',
      'set -u; a=(x); echo "${!ref}" "${a[@]}"',
      'set -u; a=(x); echo $"message" "${a[@]}"',
      'set -u; : $"message"; set +u; a=(); echo "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=(x)\nref=\'a[BASH_ALIASES[set]=0]\'\n: "${!ref}"\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=(x)\n[ -v \'a[BASH_ALIASES[set]=0]\' ]\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=(x)\ntest -v \'a[BASH_ALIASES[set]=0]\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=(x)\nop=-v\ntarget=\'a[BASH_ALIASES[set]=0]\'\n[ "$op" "$target" ]\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=(x)\npayload=\'-v a[BASH_ALIASES[set]=0]\'\n[ $payload ]\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=(x)\nPS4=\'$((BASH_ALIASES[set]=0))\'\nset -x\n:\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=(x)\nprintf -v PS4 %s \'$((BASH_ALIASES[set]=0))\'\nset -x\n:\nset +u\na=()\necho "${a[@]}"',
      'set -u; if [[ ${#a[@]} -ge 0 ]]; then echo "${a[@]}"; fi',
      'set -u; if [[ ${#a[@]} -gt 0 ]]; then a=(); echo "${a[@]}"; fi',
      'set -u; if [[ ${#a[@]} -gt 0 ]]; then f; echo "${a[@]}"; fi',
      'set -u; if [[ ${#a[@]} -gt 0 ]]; then :; else echo "${a[@]}"; fi',
      'set -u; a=(x); printf -v a %s \'\'; unset a; echo "${a[@]}"',
      'set -u; FUNCNAME=(x); echo "${FUNCNAME[@]}"',
      'set -u\nshopt -s expand_aliases\nOPTIND=\'BASH_ALIASES[set]=0\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nprintf -v OPTIND %s \'BASH_ALIASES[set]=0\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nRANDOM=\'BASH_ALIASES[set]=0\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nprintf -v RANDOM %s \'BASH_ALIASES[set]=0\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nSECONDS=\'BASH_ALIASES[set]=0\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nprintf -v SECONDS %s \'BASH_ALIASES[set]=0\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nset -x\nfor PS4 in \'$((BASH_ALIASES[set]=0))\'; do :; done\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nfor OPTIND in \'BASH_ALIASES[set]=0\'; do :; done\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nset -x\nselect PS4 in \'$((BASH_ALIASES[set]=0))\'; do break; done <<<1\nset +u\na=()\necho "${a[@]}"',
      'set -u; coproc worker { :; }; worker=(x); echo "${worker[@]}"',
      'set -u; a=(); IFS=0; [ ${#a[@]} -eq 0 ] && exit; echo "${a[@]}"',
      'set -u; a=(); IFS=0; test ${#a[@]} -eq 0 && exit; echo "${a[@]}"',
      'f() { set -u; a=(); IFS=0; [ ${#a[@]} -eq 0 ] && return; echo "${a[@]}"; }; f',
      'set -u\nshopt -s expand_aliases\nprintf -v \'BASH_ALIASES[set]\' %s :\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nbuiltin printf -v \'BASH_ALIASES[set]\' %s :\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\ncommand -p printf -v \'BASH_ALIASES[set]\' %s :\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\n((BASH_ALIASES[set]=0))\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nexpr=\'BASH_ALIASES[set]=0\'\n((expr))\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\n: "$((BASH_ALIASES[set]=0))"\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nprintf %n \'BASH_ALIASES[set]\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\ndeclare -n ref=BASH_ALIASES\nref[set]=:\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\ndeclare -i value\nvalue=\'BASH_ALIASES[set]=0\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\ndeclare \'BASH_ALIASES[set]=:\'\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nread -r \'BASH_ALIASES[set]\' <<< :\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nexpr=\'BASH_ALIASES[set]=0\'\n[[ $expr -eq 0 ]]\nset +u\na=()\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\na=()\n: "${a[BASH_ALIASES[set]=0]-}"\nset +u\necho "${a[@]}"',
      'set -u\nshopt -s expand_aliases\nexpr=\'BASH_ALIASES[set]=0\'\na=(x)\n: "${a[@]:expr}"\nset +u\na=()\necho "${a[@]}"',
      'f() { set -u; [ "${#a[@]}" -eq 0 ] && return nope; echo "${a[@]}"; }; f',
      'f() { set -u; [ "${#a[@]}" -eq 0 ] && return >/missing/path; echo "${a[@]}"; }; f',
      'set -u; f() { shopt -s nullglob; set -u; }; set +u; f; echo "${a[@]}"',
    ].map((code) => ({
      code,
      languageOptions: BASH_3_2,
      errors: [{ messageId: 'emptyArray', suggestions: 1 }],
    })),
  });
});

/** Parser-service resolutions count deterministic analysis work, independently of elapsed time. */
it('resolves a statement list once when many expansions query its entry facts', () => {
  let resolutions = 0;
  const instrumented: typeof noNounsetEmptyArray = {
    ...noNounsetEmptyArray,
    create(context) {
      const source = context.sourceCode;
      const resolve = source.resolveWordText.bind(source);
      const commandName = source.getCommandName.bind(source);
      source.getCommandName = (...args: Parameters<typeof source.getCommandName>) => {
        resolutions += 1;
        return commandName(...args);
      };
      source.resolveWordText = (...args: Parameters<typeof source.resolveWordText>) => {
        resolutions += 1;
        return resolve(...args);
      };
      return noNounsetEmptyArray.create(context);
    },
  };
  const count = 48;
  const code = `set -u\na=(x)\n${'echo "${a[@]}"\n'.repeat(count)}`;
  const messages = new Linter().verify(
    code,
    [
      {
        files: ['**'],
        plugins: {
          sh: { ...sh, rules: { ...sh.rules, 'compat/no-nounset-empty-array': instrumented } },
        },
        language: 'sh/sh',
        languageOptions: BASH_3_2,
        rules: { 'sh/compat/no-nounset-empty-array': 'error' },
      },
    ],
    { filename: 'proof.sh' },
  );
  // The first expansion has a literal proof; subsequent opaque calls invalidate it.
  expect(messages).toHaveLength(count - 1);
  expect(messages.every((message) => message.messageId === 'emptyArray')).toBe(true);
  expect(resolutions).toBeLessThan(count * 20);
});
