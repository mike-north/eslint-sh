/**
 * `sh/no-secret-flags` fixtures, one named group per acceptance criterion of
 * the rule's issue (#94). Expected locations are derived by hand from each
 * fixture's text: ESLint lines and columns are one-based, columns count UTF-16
 * code units, and `endColumn` is one past the last reported unit.
 *
 * @see design/RULES.md — Hygiene rules, `no-secret-flags` / `no-secret-env-reads`
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 * @see https://eslint.org/docs/latest/extend/custom-rules#options-schemas
 */
import { describe, expect, it } from 'vitest';
import { noSecretFlags } from '../src/rules/no-secret-flags.js';
import { verifyShell } from './helpers.js';
import { runShellRuleTests } from './rule-tester.js';

const sh = String.raw;

/** One `secretFlag` report on line 1 spanning the given one-based columns. */
function secretFlag(flag: string, column: number, endColumn: number) {
  return { messageId: 'secretFlag', data: { flag }, line: 1, column, endLine: 1, endColumn };
}

describe('criterion 1: default pattern, static value', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [
      { name: 'a flag outside the default pattern', code: 'curl --user=abc https://x' },
      { name: 'a pattern word not at the start of the flag', code: 'cmd --my-token=abc' },
      // Both were reported before #130; the secret word does not end the name.
      { name: '--author does not end at auth', code: 'git commit --author=Me' },
      {
        name: '--password-stdin before a positional argument',
        code: 'docker login --password-stdin reg',
      },
    ],
    invalid: [
      {
        name: 'one word: --token=abc',
        // `curl ` is 5 units, so the word starts at column 6; it is 11 units long.
        code: 'curl --token=abc https://x',
        errors: [secretFlag('--token', 6, 17)],
      },
      {
        name: 'two words: --token abc (flag word, then a static next word)',
        // `--token` is columns 6–12, then a space, then `abc` ends before column 17.
        code: 'curl --token abc',
        errors: [secretFlag('--token', 6, 17)],
      },
      {
        name: '--password',
        code: 'cmd --password=hunter2',
        errors: [secretFlag('--password', 5, 23)],
      },
      { name: '--passwd', code: 'cmd --passwd=hunter2', errors: [secretFlag('--passwd', 5, 21)] },
      { name: '--secret', code: 'cmd --secret=s', errors: [secretFlag('--secret', 5, 15)] },
      { name: '--api-key', code: 'cmd --api-key=k', errors: [secretFlag('--api-key', 5, 16)] },
      { name: '--apikey', code: 'cmd --apikey=k', errors: [secretFlag('--apikey', 5, 15)] },
      { name: '--auth', code: 'cmd --auth u:p', errors: [secretFlag('--auth', 5, 15)] },
      {
        name: 'a single-dash flag: -token',
        code: 'cmd -token abc',
        errors: [secretFlag('-token', 5, 15)],
      },
      {
        name: 'case-insensitive: --TOKEN',
        code: 'cmd --TOKEN=abc',
        errors: [secretFlag('--TOKEN', 5, 16)],
      },
      {
        name: 'quoting that resolves statically is still a literal value',
        code: `cmd "--password"='hunter2'`,
        errors: [secretFlag('--password', 5, 27)],
      },
      {
        name: 'a quoted static next word',
        code: "cmd --token 'abc'",
        errors: [secretFlag('--token', 5, 18)],
      },
      {
        name: 'every secret flag in one command, behind a wrapper and assignments',
        // `X=1 sudo mysql ` is 15 units; `--user=root ` is 12; `--password=hunter2` starts at 28.
        code: 'X=1 sudo mysql --user=root --password=hunter2 --token abc',
        errors: [secretFlag('--password', 28, 46), secretFlag('--token', 47, 58)],
      },
      {
        name: 'a flag inside a pipeline, function, and command substitution',
        // `f() { echo "$(login ` is 20 units, so `--token=abc` is columns 21–31.
        code: sh`f() { echo "$(login --token=abc)" | cat; }`,
        errors: [secretFlag('--token', 21, 32)],
      },
      {
        name: 'multibyte (emoji) before the flag: columns count UTF-16 units',
        // `echo "😀" ` is 5 + 4 + 1 = 10 units (the emoji is a surrogate pair).
        code: 'echo "😀" --token=abc',
        errors: [secretFlag('--token', 11, 22)],
      },
      {
        name: 'multibyte (CJK) value',
        // `--password=` is 11 units, `秘密` is 2.
        code: 'cmd --password=秘密',
        errors: [secretFlag('--password', 5, 18)],
      },
      {
        name: 'multibyte (combining mark) value',
        // `--token=` is 8 units; `e` + U+0301 is 2.
        code: 'cmd --token=é',
        errors: [secretFlag('--token', 5, 15)],
      },
    ],
  });
});

describe('criterion 2: dynamic values are fine', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [
      { name: 'one word, quoted parameter: --token="$TOKEN"', code: sh`cmd --token="$TOKEN"` },
      { name: 'two words, quoted parameter: --token "$TOKEN"', code: sh`cmd --token "$TOKEN"` },
      { name: 'command substitution: --password=$(cat f)', code: sh`cmd --password=$(cat f)` },
      { name: 'two words, unquoted parameter', code: sh`cmd --token $TOKEN` },
      { name: 'braced parameter', code: sh`cmd --token=\${TOKEN}` },
      { name: 'two words, command substitution', code: sh`cmd --token "$(pass show api)"` },
      { name: 'a partly dynamic value', code: sh`cmd --token=abc"$SUFFIX"` },
    ],
    invalid: [],
  });
});

describe('criterion 3: valueless flags are fine', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [
      { name: 'followed by another flag: --auth --verbose', code: 'cmd --auth --verbose' },
      { name: 'followed by nothing: --auth', code: 'cmd --auth' },
      { name: 'followed by the stdin marker -', code: 'cmd --password -' },
      { name: 'an empty value in one word', code: 'cmd --token=' },
      { name: 'an empty value in the next word', code: "cmd --token ''" },
    ],
    invalid: [
      {
        name: 'a valueless flag does not hide a later secret flag',
        // `cmd --auth ` is 11 units, so `--token` starts at column 12.
        code: 'cmd --auth --token abc',
        errors: [secretFlag('--token', 12, 23)],
      },
    ],
  });
});

describe('criterion 4: configurable pattern', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [
      {
        name: 'patterns replace the default list',
        code: 'cmd --token=abc',
        options: [{ patterns: ['^--pin$'] }],
      },
      {
        name: 'the exact-name list from the docs page leaves other secret-shaped flags alone',
        code: 'cmd --secret=s --auth-token t',
        options: [{ patterns: ['^--?(password|token|api-?key)$', '^--vault-pin$'] }],
      },
    ],
    invalid: [
      {
        name: 'a configured pattern reports; it is tested against the name without =value',
        code: 'cmd --pin=1234',
        options: [{ patterns: ['^--pin$'] }],
        errors: [secretFlag('--pin', 5, 15)],
      },
      {
        name: 'configured patterns are case-insensitive, like the default',
        code: 'cmd --PIN 1234',
        options: [{ patterns: ['^--pin$'] }],
        errors: [secretFlag('--PIN', 5, 15)],
      },
      {
        name: 'the exact-name list from the docs page reports its own names',
        // `cmd --password=x ` is 17 units, so `--vault-pin` starts at column 18.
        code: 'cmd --password=x --vault-pin 1234',
        options: [{ patterns: ['^--?(password|token|api-?key)$', '^--vault-pin$'] }],
        errors: [secretFlag('--password', 5, 17), secretFlag('--vault-pin', 18, 34)],
      },
      {
        name: 'any of several configured patterns reports',
        code: 'cmd --pin=1 --otp 2',
        options: [{ patterns: ['^--pin$', '^--otp$'] }],
        errors: [secretFlag('--pin', 5, 12), secretFlag('--otp', 13, 20)],
      },
    ],
  });

  /** Lints with the rule configured as `['warn', options]`. */
  function lintWithOptions(options: unknown) {
    return () =>
      verifyShell('cmd --token=abc\n', {
        plugins: { local: { rules: { 'no-secret-flags': noSecretFlags } } },
        rules: { 'local/no-secret-flags': ['warn', options] },
      });
  }

  it('rejects an invalid regex source when creating the rule, naming the option and source', () => {
    expect(lintWithOptions({ patterns: ['(unclosed'] })).toThrow(
      'rules["sh/no-secret-flags"].patterns[0]: must be a valid regular expression; received "(unclosed".',
    );
  });

  it('rejects an empty patterns list, which would silently disable the rule', () => {
    expect(lintWithOptions({ patterns: [] })).toThrow(/local\/no-secret-flags/u);
  });

  it('rejects an unknown option key', () => {
    expect(lintWithOptions({ pattern: ['^--pin$'] })).toThrow(/local\/no-secret-flags/u);
  });
});

describe('criterion 5: message names the flag and suggests alternatives', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [],
    invalid: [
      {
        name: 'full message text',
        code: 'cmd --api-key=k',
        errors: [
          {
            message:
              "'--api-key' passes a literal value on the command line, where any user can read it with `ps` and it is committed with the script. Read the secret from stdin, use a credential helper, or pass it to the child process through an environment variable instead.",
          },
        ],
      },
    ],
  });
});

describe('criterion 6: only command arguments are matched', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [
      { name: 'an assignment value: X="--token=abc"', code: 'X="--token=abc"' },
      { name: 'an exported assignment value', code: 'export X=--token=abc' },
      { name: 'a local assignment value', code: 'f() { local x=--token=abc; }' },
      { name: 'a heredoc body', code: 'cat <<EOF\n--token=abc\nEOF\n' },
      { name: 'a here-string', code: 'cat <<< "--token=abc"' },
      { name: 'a [[ ]] operand', code: sh`[[ $x == --token=abc ]]` },
      { name: 'a case pattern', code: sh`case "$1" in --token=abc) ;; esac` },
      { name: 'the command word itself', code: '--token=abc' },
    ],
    invalid: [
      {
        name: 'a command argument after a leading assignment still reports',
        code: 'X=1 cmd --token=abc',
        errors: [secretFlag('--token', 9, 20)],
      },
    ],
  });
});

/**
 * #130: the default pattern no longer reports a flag whose name continues past
 * the secret word into a non-secret suffix (the `-stdin` and `-file` safe
 * routes, or a longer word such as `--author`). Each flag list is copied from
 * the issue's acceptance criteria.
 */
describe('#130 criterion 1: names that continue past the secret word are clean', () => {
  const flags = [
    '--password-stdin',
    '--password-file',
    '--token-file',
    '--secret-file',
    '--passwd-file',
    '--author',
  ];
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [
      ...flags.map((flag) => ({ name: `${flag}=value (one word)`, code: `cmd ${flag}=value` })),
      ...flags.map((flag) => ({ name: `${flag} value (two words)`, code: `cmd ${flag} value` })),
      {
        name: 'the issue example: docker login --password-stdin <registry>',
        code: 'docker login --password-stdin registry.example.com',
      },
      { name: 'the issue example: --password-file ./secret', code: 'cmd --password-file ./secret' },
      { name: 'the issue example: --author "Jane"', code: 'git commit --author "Jane"' },
    ],
    invalid: [
      {
        name: 'an excluded flag does not hide a later secret flag',
        // `docker login --password-stdin ` is 7 + 6 + 17 = 30 units, so `--token` starts at column 31.
        code: 'docker login --password-stdin --token abc',
        errors: [secretFlag('--token', 31, 42)],
      },
    ],
  });
});

describe('#130 criterion 2: flags that carry the secret inline keep reporting', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [],
    invalid: [
      // `cmd ` is 4 units, so every flag starts at column 5; `endColumn` is 5 plus the reported text's length.
      { name: '--password=x', code: 'cmd --password=x', errors: [secretFlag('--password', 5, 17)] },
      { name: '--passwd x', code: 'cmd --passwd x', errors: [secretFlag('--passwd', 5, 15)] },
      { name: '--token x', code: 'cmd --token x', errors: [secretFlag('--token', 5, 14)] },
      { name: '--secret=x', code: 'cmd --secret=x', errors: [secretFlag('--secret', 5, 15)] },
      { name: '--api-key x', code: 'cmd --api-key x', errors: [secretFlag('--api-key', 5, 16)] },
      { name: '--apikey=x', code: 'cmd --apikey=x', errors: [secretFlag('--apikey', 5, 15)] },
      { name: '--auth x', code: 'cmd --auth x', errors: [secretFlag('--auth', 5, 13)] },
      {
        name: '--auth-token x (the auth- qualifier)',
        code: 'cmd --auth-token x',
        errors: [secretFlag('--auth-token', 5, 19)],
      },
      {
        name: '--access-token x (the access- qualifier, newly matched)',
        code: 'cmd --access-token x',
        errors: [secretFlag('--access-token', 5, 21)],
      },
    ],
  });
});

describe('#130 criterion 5: a patterns option still replaces the default entirely', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [],
    invalid: [
      {
        // The old prefix-only default, supplied by the user: nothing of the new
        // default (its `-stdin` exclusion) is merged back in.
        name: 'a user pattern matching --password-stdin reports it',
        // `docker login ` is 13 units; `--password-stdin reg` is 20.
        code: 'docker login --password-stdin reg',
        options: [{ patterns: ['^--?(password|passwd|token|secret|api-?key|auth)'] }],
        errors: [secretFlag('--password-stdin', 14, 34)],
      },
    ],
  });
});

/**
 * #130 left the exact shape of the default open beyond its two flag lists;
 * these pin the choices recorded in RULES.md: a letter directly after the
 * secret word stops the match (a digit or `-segment` does not), `authkey` and
 * `authorization` are secret words of their own, and only the `access-` and
 * `auth` qualifiers are matched before the secret word.
 */
describe('#130: what may follow the secret word, and its qualifiers', () => {
  runShellRuleTests('no-secret-flags', noSecretFlags, {
    valid: [
      { name: 'a letter after auth: --author x', code: 'cmd --author x' },
      { name: 'a letter after token: --tokens x', code: 'cmd --tokens x' },
      { name: 'a letter after token: --tokenizer x', code: 'cmd --tokenizer x' },
      { name: 'a letter after auth, single dash', code: 'grpcurl -authority example.com h:443' },
      { name: 'a negation qualifier is not matched', code: 'mysql --no-password db' },
    ],
    invalid: [
      // `cmd ` is 4 units, so each flag starts at column 5; `endColumn` is 5 plus the reported text's length.
      { name: '--authkey=x', code: 'cmd --authkey=x', errors: [secretFlag('--authkey', 5, 16)] },
      {
        name: 'the tailscale example: --authkey=tskey-abc',
        // `tailscale up ` is 13 units; `--authkey=tskey-abc` is 19.
        code: 'tailscale up --authkey=tskey-abc',
        errors: [secretFlag('--authkey', 14, 33)],
      },
      {
        name: '--authorization x',
        code: 'cmd --authorization x',
        errors: [secretFlag('--authorization', 5, 22)],
      },
      {
        name: '--authorization-token x',
        code: 'cmd --authorization-token x',
        errors: [secretFlag('--authorization-token', 5, 28)],
      },
      {
        name: 'a digit after the secret word: --password2 x',
        code: 'cmd --password2 x',
        errors: [secretFlag('--password2', 5, 18)],
      },
      {
        name: 'a digit after the secret word: --token1 x',
        code: 'cmd --token1 x',
        errors: [secretFlag('--token1', 5, 15)],
      },
      {
        name: 'a digit after the secret word: --secret2=x',
        code: 'cmd --secret2=x',
        errors: [secretFlag('--secret2', 5, 16)],
      },
      {
        name: 'the auth qualifier without a dash: --authtoken',
        code: 'cmd --authtoken x',
        errors: [secretFlag('--authtoken', 5, 18)],
      },
      {
        name: 'a further -segment after the secret word still matches: --secret-key',
        code: 'cmd --secret-key x',
        errors: [secretFlag('--secret-key', 5, 19)],
      },
    ],
  });
});
