/**
 * `sh/quote-expansions` (issue #155): an unquoted `ParamExp` or `CmdSubst`
 * reports in the word positions the shell splits and globs, and never in the
 * exempt positions the rule catalog enumerates. Each report offers one
 * suggestion that wraps the expansion in double quotes; there is no autofix.
 *
 * Each case is named after the acceptance criterion it proves; criterion 2
 * has one named case per exemption. Expected positions are counted by hand
 * from the fixture text (1-based columns in UTF-16 code units, `endColumn`
 * exclusive), and every suggestion output is the fixture text with the
 * reported expansion wrapped in `"…"`, written out by hand.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Word-Splitting
 * @see https://www.gnu.org/software/bash/manual/bash.html#Filename-Expansion
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_06_05 — POSIX field splitting
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_06_03 — backquotes inside double quotes
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { describe, expect, it } from 'vitest';
import { quoteExpansions } from '../../src/rules/quote-expansions.js';
import { verifyShell } from '../helpers.js';
import { runShellRuleTests } from '../rule-tester.js';

/** A bash-dialect case, for constructs (`[[ ]]`, arrays, `local`, `select`) POSIX sh lacks. */
const BASH = { dialect: 'bash' } as const;

/** A zsh-dialect case: zsh splits unquoted command substitutions but not parameters. */
const ZSH = { dialect: 'zsh' } as const;

/**
 * The one error a fixture with a single unquoted expansion reports: the
 * expansion's text and 1-based columns on `line`, and the suggestion's full
 * output.
 */
function unquoted(
  expansion: string,
  line: number,
  column: number,
  endColumn: number,
  output: string,
): {
  messageId: 'unquotedExpansion';
  data: { expansion: string };
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  suggestions: { messageId: 'wrapInQuotes'; data: { expansion: string }; output: string }[];
} {
  return {
    messageId: 'unquotedExpansion',
    data: { expansion },
    line,
    column,
    endLine: line,
    endColumn,
    suggestions: [{ messageId: 'wrapInQuotes', data: { expansion }, output }],
  };
}

describe('sh/quote-expansions', () => {
  it('criterion 3: offers suggestions and is never an autofix', () => {
    expect(quoteExpansions.meta.fixable).toBeUndefined();
    expect(quoteExpansions.meta.hasSuggestions).toBe(true);
  });

  it('criterion 1: the message names field splitting on IFS and pathname expansion', () => {
    const messages = verifyShell('rm $file\n', { rules: { 'sh/quote-expansions': 'error' } });
    expect(messages.map((message) => message.message)).toEqual([
      'Unquoted `$file` undergoes field splitting on `IFS` and pathname expansion. Quote it unless the splitting is intended.',
    ]);
    expect(messages[0]?.suggestions?.map((suggestion) => suggestion.desc)).toEqual([
      'Wrap `$file` in double quotes.',
    ]);
  });

  runShellRuleTests('quote-expansions', quoteExpansions, {
    valid: [
      // Criterion 2: one named fixture per exemption.
      {
        name: 'criterion 2 (exemption: [[ ]]): operands of [[ ]] are not split',
        code: '[[ $a == $b && -n $(pwd) ]]\n',
        languageOptions: BASH,
      },
      {
        name: 'criterion 2 (exemption: assignment): x=$y',
        code: 'x=$y\ny=$(date)\n',
      },
      {
        name: 'criterion 2 (exemption: assignment): local x=$y',
        code: 'f() { local x=$y; }\n',
        languageOptions: BASH,
      },
      {
        // Corpus soak (issue #183): rustup-init.sh. Under posix the parser
        // leaves `local` a plain command, so the operand is an argument word.
        name: 'criterion 2 (exemption: assignment): local x=$y under the posix dialect',
        code: 'f() { local x=$3; }\n',
        languageOptions: { dialect: 'posix' },
      },
      {
        name: 'criterion 2 (exemption: assignment): export, readonly and local values under the posix dialect',
        code: 'export a=$x\nreadonly b=$(c) d=x$e\nf() { local g=${h:-$i}; }\n',
        languageOptions: { dialect: 'posix' },
      },
      {
        name: 'criterion 2 (exemption: assignment): declare x=$y',
        code: 'declare x=$y\n',
        languageOptions: BASH,
      },
      {
        name: 'criterion 2 (exemption: assignment): export and readonly values',
        code: 'export e=$y\nreadonly r=$(date)\n',
      },
      {
        name: 'criterion 2 (exemption: assignment): a prefix assignment before a command',
        code: 'LC_ALL=$loc sort file\n',
      },
      {
        name: 'criterion 2 (exemption: assignment): a keyed array element is assigned, not split',
        code: 'arr=([0]=$x)\n',
        languageOptions: BASH,
      },
      {
        name: 'criterion 2 (exemption: case): the case subject word',
        code: 'case $(uname) in Linux) echo linux ;; esac\n',
      },
      {
        name: 'criterion 2 (exemption: case): case patterns',
        code: 'case "$x" in $pat) echo hit ;; esac\n',
      },
      {
        name: 'criterion 2 (exemption: arithmetic): $(( )) and the parameters inside it',
        code: 'echo $(( $a + 1 ))\n',
      },
      {
        name: 'criterion 2 (exemption: arithmetic): (( )), let and an array index',
        code: '(( n = $a + 1 ))\nlet m=$a+1\narr[$i]=x\n',
        languageOptions: BASH,
      },
      {
        name: 'criterion 2 (exemption: specials): $#, $?, $$, $!, $- are single words',
        code: 'echo $# $? $$ $! $-\nexit $?\n',
      },
      {
        name: 'criterion 2 (exemption: specials): ${#} and length expansions are single words',
        code: 'echo ${#} ${#name} ${#arr[@]}\n',
        languageOptions: BASH,
      },
      {
        name: 'exemption (Bash integer variables): each always expands to one integer word under bash',
        code: 'echo $RANDOM $SECONDS $LINENO $PPID $OPTIND $BASH_SUBSHELL\nsleep ${RANDOM}\n',
        languageOptions: BASH,
      },
      {
        name: 'exemption (Bash integer variables): bats files run under bash too',
        code: 'echo $RANDOM\n[ $SECONDS -lt 10 ]\n',
        languageOptions: { dialect: 'bats' },
      },
      {
        name: 'criterion 2 (exemption: here-doc): an unquoted-delimiter here-doc body',
        code: 'cat <<EOF\n$x $(date)\nEOF\n',
      },
      {
        name: 'criterion 2 (exemption: here-doc): a <<- here-doc body',
        code: 'cat <<-EOF\n\t$x\n\tEOF\n',
      },
      {
        name: 'criterion 2 (exemption: double quotes): expansions already inside "…"',
        code: 'echo "$a" "${b}" "$(date)" "x${c}y" "`date`"\n',
      },
      {
        name: 'criterion 2 (exemption: double quotes): a default nested in a quoted expansion',
        code: 'echo "${a:-$b}"\n',
      },
      {
        name: 'criterion 4: "$@" inside quotes is clean',
        code: 'printf "%s" "$@"\nexec "$@"\n',
      },
      {
        name: 'zsh: an unquoted parameter is not split or globbed, so it does not report',
        code: 'rm $file ${name} $@\nfor f in $files; do :; done\n',
        languageOptions: ZSH,
      },
      {
        name: 'criterion 1: text that only looks like an expansion is not one',
        code: "echo '$a' \\$b\n# rm $c\n",
      },
    ],
    invalid: [
      // Criterion 1: each reported position.
      {
        name: 'criterion 1 (command argument): an unquoted parameter',
        code: 'rm $file\n',
        errors: [unquoted('$file', 1, 4, 9, 'rm "$file"\n')],
      },
      {
        name: 'criterion 1 (command argument): an unquoted braced parameter',
        code: 'echo ${name}\n',
        errors: [unquoted('${name}', 1, 6, 13, 'echo "${name}"\n')],
      },
      {
        name: 'criterion 1 (command argument): an unquoted command substitution',
        code: 'echo $(date)\n',
        errors: [unquoted('$(date)', 1, 6, 13, 'echo "$(date)"\n')],
      },
      {
        name: 'criterion 1 (command argument): an unquoted backquoted substitution',
        code: 'echo `date`\n',
        errors: [unquoted('`date`', 1, 6, 12, 'echo "`date`"\n')],
      },
      {
        name: 'criterion 1 (command argument): an unquoted parameter with a default reports once, as the outer expansion',
        code: 'echo ${a:-$b}\n',
        errors: [unquoted('${a:-$b}', 1, 6, 14, 'echo "${a:-$b}"\n')],
      },
      {
        name: 'criterion 1 (command argument): a positional parameter is not a single-word special',
        code: 'cp $1 dest\n',
        errors: [unquoted('$1', 1, 4, 6, 'cp "$1" dest\n')],
      },
      {
        name: 'Bash integer variables: under the posix dialect $RANDOM is an ordinary variable and reports',
        code: 'echo $RANDOM\n',
        languageOptions: { dialect: 'posix' },
        errors: [unquoted('$RANDOM', 1, 6, 13, 'echo "$RANDOM"\n')],
      },
      {
        name: 'Bash integer variables: variables an older Bash leaves unset still report',
        code: 'echo $BASHPID $SRANDOM $EPOCHSECONDS\n',
        languageOptions: BASH,
        errors: [
          unquoted('$BASHPID', 1, 6, 14, 'echo "$BASHPID" $SRANDOM $EPOCHSECONDS\n'),
          unquoted('$SRANDOM', 1, 15, 23, 'echo $BASHPID "$SRANDOM" $EPOCHSECONDS\n'),
          unquoted('$EPOCHSECONDS', 1, 24, 37, 'echo $BASHPID $SRANDOM "$EPOCHSECONDS"\n'),
        ],
      },
      {
        name: 'Bash integer variables: $UID and $EUID are imported verbatim from the environment, so they report',
        code: 'rm $UID $EUID\n',
        languageOptions: BASH,
        errors: [
          unquoted('$UID', 1, 4, 8, 'rm "$UID" $EUID\n'),
          unquoted('$EUID', 1, 9, 14, 'rm $UID "$EUID"\n'),
        ],
      },
      {
        name: 'Bash integer variables: an operator that substitutes other text still reports',
        code: 'echo ${RANDOM/1/ }\n',
        languageOptions: BASH,
        errors: [unquoted('${RANDOM/1/ }', 1, 6, 19, 'echo "${RANDOM/1/ }"\n')],
      },
      {
        name: 'indirection: ${!#} expands the last positional parameter, not the argument count',
        code: 'echo ${!#}\n',
        languageOptions: BASH,
        errors: [unquoted('${!#}', 1, 6, 11, 'echo "${!#}"\n')],
      },
      {
        name: 'criterion 1 (command argument): the command word itself splits too',
        code: '$cmd arg\n',
        errors: [unquoted('$cmd', 1, 1, 5, '"$cmd" arg\n')],
      },
      {
        name: 'criterion 1 (command argument): the operand of the [ test command',
        code: '[ $a = b ]\n',
        errors: [unquoted('$a', 1, 3, 5, '[ "$a" = b ]\n')],
      },
      {
        name: 'criterion 1 (command argument): a bare declaration operand is an argument',
        code: 'f() { local $names; }\n',
        languageOptions: BASH,
        errors: [unquoted('$names', 1, 13, 19, 'f() { local "$names"; }\n')],
      },
      {
        name: 'criterion 1 (command argument): a bare local operand still reports under the posix dialect',
        code: 'f() { local $names; }\n',
        languageOptions: { dialect: 'posix' },
        errors: [unquoted('$names', 1, 13, 19, 'f() { local "$names"; }\n')],
      },
      {
        name: 'criterion 1 (command argument): a NAME=value argument of an ordinary command reports under the posix dialect',
        code: 'make CC=$cc\n',
        languageOptions: { dialect: 'posix' },
        errors: [unquoted('$cc', 1, 9, 12, 'make CC="$cc"\n')],
      },
      {
        name: 'criterion 1 (command argument): a bare export operand is an argument',
        code: 'export $vars\n',
        errors: [unquoted('$vars', 1, 8, 13, 'export "$vars"\n')],
      },
      {
        name: 'criterion 1 (command argument): a command inside a quoted substitution is its own context',
        code: 'echo "$(ls $dir)"\n',
        errors: [unquoted('$dir', 1, 12, 16, 'echo "$(ls "$dir")"\n')],
      },
      {
        name: 'criterion 1 (command argument): applies under the posix dialect too',
        code: 'echo $a\n',
        languageOptions: { dialect: 'posix' },
        errors: [unquoted('$a', 1, 6, 8, 'echo "$a"\n')],
      },
      {
        name: 'criterion 1 (command argument): a report on a later line',
        code: 'echo ok\nrm $f\n',
        errors: [unquoted('$f', 2, 4, 6, 'echo ok\nrm "$f"\n')],
      },
      {
        name: 'zsh: an unquoted command substitution is still split, so it reports',
        code: 'rm $(pick) $file\n',
        languageOptions: ZSH,
        errors: [unquoted('$(pick)', 1, 4, 11, 'rm "$(pick)" $file\n')],
      },
      {
        name: 'criterion 1 (for list): the words after in',
        code: 'for f in $files; do echo "$f"; done\n',
        errors: [unquoted('$files', 1, 10, 16, 'for f in "$files"; do echo "$f"; done\n')],
      },
      {
        name: 'criterion 1 (for list): a select list',
        code: 'select o in $opts; do break; done\n',
        languageOptions: BASH,
        errors: [unquoted('$opts', 1, 13, 18, 'select o in "$opts"; do break; done\n')],
      },
      {
        name: 'criterion 1 (array literal): an unkeyed element',
        code: 'arr=($a "$b" x)\n',
        languageOptions: BASH,
        errors: [unquoted('$a', 1, 6, 8, 'arr=("$a" "$b" x)\n')],
      },
      {
        name: 'criterion 1 (array literal): an element of a declared array',
        code: 'declare -a arr=($(ls))\n',
        languageOptions: BASH,
        errors: [unquoted('$(ls)', 1, 17, 22, 'declare -a arr=("$(ls)")\n')],
      },
      {
        name: 'criterion 1 (redirect target): an output redirection',
        code: 'echo hi > $out\n',
        errors: [unquoted('$out', 1, 11, 15, 'echo hi > "$out"\n')],
      },
      {
        name: 'criterion 1 (redirect target): an input redirection from a substitution',
        code: 'wc -l < $(pick)\n',
        errors: [unquoted('$(pick)', 1, 9, 16, 'wc -l < "$(pick)"\n')],
      },
      {
        name: 'criterion 1 (redirect target): a here-string is not a here-doc',
        code: 'cat <<< $x\n',
        languageOptions: BASH,
        errors: [unquoted('$x', 1, 9, 11, 'cat <<< "$x"\n')],
      },
      {
        name: 'criterion 3: each expansion of a multi-part word reports with its own suggestion',
        code: 'echo $a$b\n',
        errors: [
          unquoted('$a', 1, 6, 8, 'echo "$a"$b\n'),
          unquoted('$b', 1, 8, 10, 'echo $a"$b"\n'),
        ],
      },
      {
        name: 'criterion 3: the suggestion wraps only the expansion part of a mixed word',
        code: 'cp x$a"y" dest\n',
        errors: [unquoted('$a', 1, 5, 7, 'cp x"$a""y" dest\n')],
      },
      {
        name: 'criterion 3: a backquoted substitution containing " or \\ reports without a suggestion',
        code: 'echo `printf "%s" x`\n',
        errors: [
          {
            messageId: 'unquotedExpansion',
            data: { expansion: '`printf "%s" x`' },
            line: 1,
            column: 6,
            endLine: 1,
            endColumn: 21,
            suggestions: [],
          },
        ],
      },
      {
        name: 'criterion 3 (multibyte): an emoji earlier on the line counts as two code units',
        code: 'echo 🎉 $a 日本\n',
        errors: [unquoted('$a', 1, 9, 11, 'echo 🎉 "$a" 日本\n')],
      },
      {
        name: 'criterion 3 (multibyte): CJK inside the wrapped substitution',
        code: 'echo $(echo 日本語)\n',
        errors: [unquoted('$(echo 日本語)', 1, 6, 17, 'echo "$(echo 日本語)"\n')],
      },
      {
        name: 'criterion 3 (multibyte): a combining mark earlier on the line',
        code: 'cp cafe\u0301 $dst\n',
        errors: [unquoted('$dst', 1, 10, 14, 'cp cafe\u0301 "$dst"\n')],
      },
      {
        name: 'criterion 4: unquoted $@ reports',
        code: 'echo $@\n',
        errors: [unquoted('$@', 1, 6, 8, 'echo "$@"\n')],
      },
      {
        name: 'criterion 4: unquoted $* reports',
        code: 'echo $*\n',
        errors: [unquoted('$*', 1, 6, 8, 'echo "$*"\n')],
      },
      {
        name: 'criterion 4: an unquoted array splat reports',
        code: 'echo ${arr[@]}\n',
        languageOptions: BASH,
        errors: [unquoted('${arr[@]}', 1, 6, 15, 'echo "${arr[@]}"\n')],
      },
    ],
  });
});
