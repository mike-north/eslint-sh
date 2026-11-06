/**
 * Command-name policies inspect real command words, never shell text embedded
 * in an argument. Chain-based policies still see the interpreter dependency.
 * Absolute transparent wrappers retain the same command policy as bare names.
 */
import { describe, expect, it } from 'vitest';
import { createWrapperRule } from '../src/rules/create-wrapper-rule.js';
import { harvestCommands } from '../src/command-harvest/harvest-commands.js';
import { sourceCodeFor } from './declaration-convention-harness.js';
import { verifyShell } from './helpers.js';

/** Each consumer's command of interest, written inside an opaque command string. */
const NAME_POLICIES = [
  ['no-eval', 'eval "$x"', 'noEval'],
  ['no-unchecked-cd', 'cd /tmp', 'uncheckedCd'],
  ['no-masked-exit-status', 'export x=$(false)', 'maskedExitStatus'],
  ['compat/no-test-v', 'test -v x', 'testV'],
  ['compat/no-globstar', 'shopt -s globstar', 'globstar'],
  ['compat/no-lastpipe-semantics', 'shopt -s lastpipe', 'lastpipe'],
  ['compat/no-negative-array-index', "unset 'a[-1]'", 'negativeIndex'],
  ['compat/no-declare-g', 'declare -g x', 'declareGlobal'],
  ['compat/no-associative-arrays', 'declare -A x', 'associativeArray'],
  ['compat/no-mapfile', 'mapfile x', 'mapfile'],
  ['compat/no-printf-time-format', 'printf "%(%s)T"', 'printfTime'],
  ['compat/no-wait-n', 'wait -n', 'waitNext'],
  ['compat/no-source', 'source ./lib', 'source'],
] as const;

describe.each(NAME_POLICIES)('%s and embedded commands', (rule, inner, messageId) => {
  it.each(['bash', 'sh', 'sudo bash'])(
    'does not treat %s command-string contents as syntax',
    (shell) => {
      const code = `${shell} -c '${inner.replaceAll("'", "'\\''")}'`;
      expect(
        verifyShell(code, {
          languageOptions: { minBashVersion: '3.2' },
          rules: { [`sh/${rule}`]: 'error' },
        }),
      ).toEqual([]);
    },
  );

  it('preserves its command policy behind an absolute transparent wrapper', () => {
    const messages = verifyShell(`/usr/bin/sudo ${inner}`, {
      languageOptions:
        rule === 'compat/no-source'
          ? { dialect: 'posix' }
          : { dialect: 'bash', minBashVersion: '3.2' },
      rules: { [`sh/${rule}`]: 'error' },
    });
    // Declaration status is a property of in-process builtins; that rule
    // deliberately follows command/builtin rather than a sudo child process.
    const expected = rule === 'no-masked-exit-status' ? [] : [messageId];
    expect(messages.map((message) => message.messageId)).toEqual(expected);
  });
});

it('wrapper policies still recognize a listed interpreter in the chain', () => {
  const rule = createWrapperRule({ commands: ['bash'], wrapper: 'audit' });
  const options = {
    plugins: { policy: { rules: { interpreter: rule } } },
    rules: { 'policy/interpreter': 'error' },
  };
  expect(verifyShell('sudo bash -c "curl x"', options)).toMatchObject([
    { ruleId: 'policy/interpreter', messageId: 'unwrappedCommand' },
  ]);
  expect(verifyShell('audit sudo bash -c "curl x"', options)).toEqual([]);
});

it('harvest retains interpreter word locations after following an absolute wrapper', () => {
  const source = sourceCodeFor('/usr/bin/sudo bash -c "curl x"');
  const used = harvestCommands(source).commands;
  expect([...used.keys()]).toEqual(['/usr/bin/sudo', 'bash']);
  expect(used.get('bash')?.node.range).toEqual([14, 18]);
});

it('an absolute transparent wrapper does not hide eval from the command-name policy', () => {
  expect(verifyShell('/usr/bin/sudo eval x', { rules: { 'sh/no-eval': 'error' } })).toMatchObject([
    { ruleId: 'sh/no-eval', messageId: 'noEval' },
  ]);
});

it('retains the declaration-splitting suggestion for a known child interpreter', () => {
  const messages = verifyShell('f() {\n  local result=$(bash -c "echo hi")\n}', {
    rules: { 'sh/no-masked-exit-status': 'error' },
  });
  expect(messages).toMatchObject([
    {
      messageId: 'maskedExitStatus',
      suggestions: [
        {
          messageId: 'declareThenAssign',
          fix: { text: 'local result\n  result=$(bash -c "echo hi")' },
        },
      ],
    },
  ]);
});

it.each(['/bin/bash', '/usr/bin/sudo bash', 'ksh93'])(
  'classifies %s command strings as embedded even inside an allowed dispatcher',
  (shell) => {
    const messages = verifyShell(`dispatch() { ${shell} -c "echo hi"; }`, {
      rules: { 'sh/no-dynamic-invocation': ['error', { allowInFunctions: ['dispatch'] }] },
    });
    expect(messages.map((message) => message.messageId)).toEqual(['embeddedCommand']);
  },
);

it.each([
  '/tmp/command export result=$(false)',
  '/tmp/builtin export result=$(false)',
  'command /tmp/command export result=$(false)',
  'builtin /tmp/builtin export result=$(false)',
  'command builtin /tmp/command export result=$(false)',
])('does not treat an external executable as an in-process declaration wrapper: %s', (code) => {
  expect(verifyShell(code, { rules: { 'sh/no-masked-exit-status': 'error' } })).toEqual([]);
});

it.each(['/tmp/command eval echo hi', '/tmp/builtin source ./lib'])(
  'keeps child-executable identity when judging scope observation: %s',
  (command) => {
    const messages = verifyShell(`f() {\n  local result=$(${command})\n}`, {
      rules: { 'sh/no-masked-exit-status': 'error' },
    });
    expect(messages).toMatchObject([
      {
        messageId: 'maskedExitStatus',
        suggestions: [
          { messageId: 'declareThenAssign', fix: { text: `local result\n  result=$(${command})` } },
        ],
      },
    ]);
  },
);
