/**
 * `sh/no-secret-env-reads` fixtures, one named group per acceptance criterion
 * of the rule's issue (#160). Expected locations are derived by hand from each
 * fixture's text: ESLint lines and columns are one-based, columns count UTF-16
 * code units, and `endColumn` is one past the last reported unit.
 *
 * @see design/RULES.md — Hygiene rules, `no-secret-flags` / `no-secret-env-reads`
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { describe } from 'vitest';
import { noSecretEnvReads } from '../src/rules/no-secret-env-reads.js';
import { runShellRuleTests } from './rule-tester.js';

/** One `secretEnvRead` report for `name` on the given line, spanning the one-based columns. */
function read(name: string, column: number, endColumn: number, line = 1) {
  return { messageId: 'secretEnvRead', data: { name }, line, column, endLine: line, endColumn };
}

describe('criterion 1: default pattern outside allowed sinks', () => {
  runShellRuleTests('no-secret-env-reads', noSecretEnvReads, {
    valid: [
      { name: 'a name outside the pattern', code: 'echo "$HOME"' },
      { name: 'the suffix must end the name', code: 'echo "$API_KEY_PATH"' },
      { name: 'the pattern is case-sensitive', code: 'echo "$cache_key"' },
      { name: 'the suffix needs its underscore', code: 'echo "$TOKEN"' },
      {
        name: 'an allowed sink may read a secret',
        code: 'vault login "$VAULT_TOKEN"',
        options: [{ allowedSinks: ['vault'] }],
      },
      {
        name: 'an allowed sink run by path matches by basename',
        code: '/usr/bin/vault login "$VAULT_TOKEN"',
        options: [{ allowedSinks: ['vault'] }],
      },
      {
        name: 'an allowed sink behind a transparent wrapper',
        code: 'sudo vault login "$VAULT_TOKEN"',
        options: [{ allowedSinks: ['vault'] }],
      },
      {
        name: 'an allowed interpreter sink stays allowed for an embedded command',
        code: 'bash -c "$APP_SECRET"',
        options: [{ allowedSinks: ['bash'] }],
      },
      {
        name: 'an allowed interpreter sink stays allowed behind sudo',
        code: 'sudo bash -c "$APP_SECRET"',
        options: [{ allowedSinks: ['bash'] }],
      },
      {
        name: 'an allowed interpreter sink run by absolute path stays allowed',
        code: '/bin/bash -c "$APP_SECRET"',
        options: [{ allowedSinks: ['bash'] }],
      },
      {
        name: 'a custom pattern replaces the default',
        code: 'echo "$API_KEY"',
        options: [{ patterns: ['_PAT$'] }],
      },
    ],
    invalid: [
      {
        name: 'a read in a command argument',
        // `echo "` is 6 units, so `$VAR` starts at column 7.
        code: 'echo "$GITHUB_TOKEN"',
        errors: [read('GITHUB_TOKEN', 7, 20)],
      },
      { name: '_SECRET', code: 'echo $APP_SECRET', errors: [read('APP_SECRET', 6, 17)] },
      { name: '_PASSWORD', code: 'echo $DB_PASSWORD', errors: [read('DB_PASSWORD', 6, 18)] },
      {
        name: 'braced form spans the braces',
        code: 'echo "${API_KEY}"',
        errors: [read('API_KEY', 7, 17)],
      },
      {
        name: 'an operator form is still a read',
        code: 'echo "${API_KEY:-none}"',
        errors: [read('API_KEY', 7, 23)],
      },
      {
        name: 'a custom pattern',
        code: 'echo "$GH_PAT"',
        options: [{ patterns: ['_PAT$'] }],
        errors: [read('GH_PAT', 7, 14)],
      },
      {
        name: 'a non-listed sink still reports',
        code: 'curl "$X_TOKEN"',
        options: [{ allowedSinks: ['vault'] }],
        errors: [read('X_TOKEN', 7, 15)],
      },
      {
        name: 'an interpreter command string remains a secret read without a matching sink',
        code: 'bash -c "$APP_SECRET"',
        options: [{ allowedSinks: ['vault'] }],
        errors: [read('APP_SECRET', 10, 21)],
      },
      {
        name: 'a test expression is a read',
        code: '[[ -z $DB_PASSWORD ]]',
        errors: [read('DB_PASSWORD', 7, 19)],
      },
      {
        name: 'each read reports separately, on its own line',
        code: 'echo $A_KEY\necho $B_KEY',
        errors: [read('A_KEY', 6, 12), read('B_KEY', 6, 12, 2)],
      },
    ],
  });
});

describe('criterion 2: env assignment prefix is clean', () => {
  runShellRuleTests('no-secret-env-reads', noSecretEnvReads, {
    valid: [
      { name: 'the recommended pattern', code: 'TOKEN=$GITHUB_TOKEN tool' },
      { name: 'quoted value', code: 'TOKEN="$GITHUB_TOKEN" tool --flag' },
      { name: 'several prefixes', code: 'A=1 TOKEN=$GITHUB_TOKEN B=2 tool' },
      { name: 'a wrapper after the prefix', code: 'TOKEN=$GITHUB_TOKEN env tool' },
    ],
    invalid: [
      {
        name: 'a bare assignment runs no command, so it is a plain read',
        code: 'TOKEN=$GITHUB_TOKEN',
        errors: [read('GITHUB_TOKEN', 7, 20)],
      },
      {
        name: 'a command substitution in the prefix is judged by its inner command',
        // `T=$(echo ` is 9 units.
        code: 'T=$(echo "$GITHUB_TOKEN") tool',
        errors: [read('GITHUB_TOKEN', 11, 24)],
      },
      {
        name: 'a prefix read does not excuse an argument read',
        code: 'TOKEN=$GITHUB_TOKEN tool "$OTHER_KEY"',
        errors: [read('OTHER_KEY', 27, 37)],
      },
      {
        name: 'export copies the secret into the shell',
        code: 'export TOKEN=$GITHUB_TOKEN',
        errors: [read('GITHUB_TOKEN', 14, 27)],
      },
    ],
  });
});

describe('criterion 3: reads report, assignments do not', () => {
  runShellRuleTests('no-secret-env-reads', noSecretEnvReads, {
    valid: [
      { name: 'assignment to a secret-shaped name', code: 'API_KEY=abc' },
      { name: 'assignment from a command', code: 'API_KEY="$(pass show api)"' },
      { name: 'append assignment', code: 'DB_PASSWORD+=x' },
      { name: 'prefix assignment to a secret-shaped name', code: 'API_KEY=abc tool' },
      // Documented false negative: a bare name in arithmetic is not a parameter expansion.
      { name: 'arithmetic read without a dollar sign', code: 'echo $((A_KEY+1))' },
    ],
    invalid: [
      {
        name: 'echo "$API_KEY"',
        code: 'echo "$API_KEY"',
        errors: [read('API_KEY', 7, 15)],
      },
    ],
  });
});

describe('expansions that never yield the value are not reads', () => {
  runShellRuleTests('no-secret-env-reads', noSecretEnvReads, {
    valid: [
      { name: 'a length expands to a number', code: 'echo "${#API_KEY}"' },
      { name: 'an alternate value expands to its word', code: 'curl ${GH_TOKEN:+--netrc} x' },
      { name: 'the unset-only alternate form', code: '[ -n "${API_KEY+set}" ]' },
    ],
    invalid: [
      {
        name: 'a read nested in the alternate word is still a read',
        // `curl ${GH_TOKEN:+-H "Authorization: ` is 36 units, so `$GH_TOKEN` starts at column 37.
        code: 'curl ${GH_TOKEN:+-H "Authorization: $GH_TOKEN"}',
        errors: [read('GH_TOKEN', 37, 46)],
      },
      {
        name: 'a default value expands the variable when it is set',
        code: 'echo "${API_KEY:-none}" "${API_KEY-}"',
        errors: [read('API_KEY', 7, 23), read('API_KEY', 26, 37)],
      },
    ],
  });
});

describe('multibyte text before the read', () => {
  runShellRuleTests('no-secret-env-reads', noSecretEnvReads, {
    valid: [],
    invalid: [
      {
        // The emoji is a surrogate pair: 2 units, so `$API_KEY` is columns 10–18.
        name: 'emoji',
        code: 'echo "😀 $API_KEY"',
        errors: [read('API_KEY', 10, 18)],
      },
      {
        // Two BMP characters are 2 units one each, so `$API_KEY` is columns 10–18.
        name: 'CJK',
        code: 'echo "日本 $API_KEY"',
        errors: [read('API_KEY', 10, 18)],
      },
      {
        // `e` + U+0301 combining acute is 2 units.
        name: 'combining mark',
        code: 'echo "e\u0301 $API_KEY"',
        errors: [read('API_KEY', 10, 18)],
      },
    ],
  });
});
