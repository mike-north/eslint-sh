/**
 * Entrypoint policies identify privilege requests and actual process handoffs,
 * even when a known interpreter runs opaque command text. These outcomes are
 * properties of the outer programs; embedded text is never treated as syntax.
 */
import { Linter } from 'eslint';
import sh from '@eslint-sh/eslint-plugin';
import { expect, it } from 'vitest';
import pack from '../src/index.js';

/** Runs only the policy under test so declaration sidecars do not affect its outcome. */
function lint(code: string, rule: string, options?: Record<string, unknown>): Linter.LintMessage[] {
  return new Linter().verify(
    code,
    {
      files: ['**/*.sh'],
      plugins: { sh, entrypoint: pack },
      language: 'sh/sh',
      rules: { [`entrypoint/${rule}`]: options === undefined ? 'error' : ['error', options] },
    },
    { filename: 'entrypoint.sh' },
  );
}

it.each(['sudo', '/usr/bin/sudo'])(
  'retains the privilege warning for %s before an embedded command',
  (sudo) => {
    expect(lint(`${sudo} bash -c "echo hi"`, 'no-root-commands')).toMatchObject([
      {
        messageId: 'viaPrivilegeWrapper',
        message: '`sudo` asks for root; the entrypoint should already run as the service user.',
      },
    ]);
  },
);

it.each(['bash', 'sh'])('retains configured root-command policy for interpreter %s', (shell) => {
  expect(lint(`${shell} -c "echo hi"`, 'no-root-commands', { commands: [shell] })).toMatchObject([
    { messageId: 'needsRoot' },
  ]);
});

it.each(['bash', 'sh', 'sudo bash'])(
  'keeps %s command text outside the root-command policy',
  (shell) => {
    expect(
      lint(`${shell} -c "useradd bob"`, 'no-root-commands', { privilegeWrappers: [] }),
    ).toEqual([]);
  },
);

it.each(['bash', 'sh', 'sudo bash'])(
  'exec %s replaces the entrypoint even with an embedded command',
  (shell) => {
    expect(lint(`exec ${shell} -c "echo hi"`, 'require-exec-handoff')).toEqual([]);
  },
);
