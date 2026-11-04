/**
 * `sh/compat/no-epoch-variables` fixtures in the compat discipline of
 * design/RULES.md: (a) `$EPOCHSECONDS` / `$EPOCHREALTIME` under a target that
 * lacks them report, (b) the same under a target that has them is clean, (c)
 * the suggested `$(date +%s)` and look-alikes (quoted text, other names) are
 * clean. Expected values are written by hand: the report is the expansion or
 * the bare arithmetic name, and the gate is Bash 5.0 (Bash NEWS for 5.0;
 * proven by the `epochseconds` and `epochrealtime` probes).
 */
import { describe } from 'vitest';
import { noEpochVariables } from '../../src/rules/compat/no-epoch-variables.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report on `line`, columns `column`..`endColumn`. */
function reported(
  messageId: 'epochSeconds' | 'epochRealtime',
  line: number,
  column: number,
  endColumn: number,
  target = 'bash 3.2',
) {
  return {
    messageId,
    data: { required: 'bash 5.0 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

describe('sh/compat/no-epoch-variables', () => {
  runShellRuleTests('compat/no-epoch-variables', noEpochVariables, {
    valid: [
      {
        name: '(b) bash 5.0',
        code: 'echo "$EPOCHSECONDS"\n',
        languageOptions: { shellVersion: '5.0' },
      },
      { name: '(b) shellVersion unset', code: 'echo "$EPOCHREALTIME"\n' },
      { name: '(c) the suggested date', code: 'now=$(date +%s)\n', languageOptions: BASH_3_2 },
      { name: 'in single quotes', code: "echo '$EPOCHSECONDS'\n", languageOptions: BASH_3_2 },
      {
        name: 'in a quoted here-document',
        code: "cat <<'EOF'\n$EPOCHSECONDS\nEOF\n",
        languageOptions: BASH_3_2,
      },
      { name: 'the bare name as a word', code: 'echo EPOCHSECONDS\n', languageOptions: BASH_3_2 },
      { name: 'a longer name', code: 'x=$EPOCHSECONDSX\n', languageOptions: BASH_3_2 },
      { name: 'an older variable', code: 'echo "$SECONDS"\n', languageOptions: BASH_3_2 },
      {
        name: 'another name in arithmetic',
        code: '(( EPOCH_SECONDS > 0 ))\n',
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: '(a) $EPOCHSECONDS at bash 3.2',
        code: 'echo "$EPOCHSECONDS"\n',
        languageOptions: BASH_3_2,
        errors: [reported('epochSeconds', 1, 7, 20)],
      },
      {
        name: '(a) $EPOCHREALTIME at bash 4.4',
        code: 'start=$EPOCHREALTIME\n',
        languageOptions: { shellVersion: '4.4' },
        errors: [reported('epochRealtime', 1, 7, 21, 'bash 4.4')],
      },
      {
        name: '(a) with a default',
        code: 'echo ${EPOCHSECONDS:-0}\n',
        languageOptions: BASH_3_2,
        errors: [reported('epochSeconds', 1, 6, 24)],
      },
      {
        name: '(a) a bare name in arithmetic expansion',
        code: 'echo $(( EPOCHSECONDS - start ))\n',
        languageOptions: BASH_3_2,
        errors: [reported('epochSeconds', 1, 10, 22)],
      },
      {
        name: '(a) a bare name in an arithmetic command',
        code: '(( EPOCHREALTIME > 0 ))\n',
        languageOptions: BASH_3_2,
        errors: [reported('epochRealtime', 1, 4, 17)],
      },
      {
        name: '(a) in an unquoted here-document',
        code: 'cat <<EOF\n$EPOCHSECONDS\nEOF\n',
        languageOptions: BASH_3_2,
        errors: [reported('epochSeconds', 2, 1, 14)],
      },
      {
        name: '(a) posix, any version',
        code: 'echo "$EPOCHSECONDS"\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('epochSeconds', 1, 7, 20, 'POSIX sh')],
      },
      {
        name: '(a) multibyte text before the expansion keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 $EPOCHSECONDS é"\n',
        languageOptions: BASH_3_2,
        errors: [reported('epochSeconds', 1, 13, 26)],
      },
    ],
  });
});
