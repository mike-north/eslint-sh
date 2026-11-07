/**
 * `createWrapperRule` (issue #99, criterion 1): the public factory a rule pack
 * calls to define its own "must be run through wrapper X" rule.
 *
 * The rules here are defined the way a third-party pack would: imported from
 * the package entry point, bound to the pack's own commands and wrapper, and
 * (in the integration suite) registered under the pack's own plugin key next
 * to this plugin's language. Expected positions are counted by hand from each
 * fixture (1-based columns, `endColumn` exclusive).
 *
 * @see https://eslint.org/docs/latest/extend/custom-rules
 * @see https://eslint.org/docs/latest/extend/plugins
 */
import { describe, expect, it } from 'vitest';
import { createWrapperRule } from '../src/index.js';
import type { WrapperRuleConfig } from '../src/index.js';
import { verifyShell } from './helpers.js';
import { runShellRuleTests } from './rule-tester.js';

/** A pack's rule: infrastructure CLIs must be run through its `audit-run` wrapper. */
const requireAudit = createWrapperRule({
  commands: ['kubectl', 'terraform'],
  wrapper: 'audit-run',
});

/**
 * A pack's rule with a subcommand restriction: only `npm publish` needs the
 * wrapper, and npm's `--prefix <dir>` may come first.
 */
const requireSignedPublish = createWrapperRule({
  commands: ['npm'],
  wrapper: { names: ['sign-run'], noArgFlags: ['--dry'] },
  subcommands: { npm: { names: ['publish'], argFlags: ['--prefix'] } },
});

describe('createWrapperRule: the rule it returns (criterion 1)', () => {
  it('is built with createRule: it declares meta.languages ["sh/sh"]', () => {
    expect(requireAudit.meta.languages).toEqual(['sh/sh']);
  });

  it("links the factory's docs page", () => {
    expect(requireAudit.meta.docs?.url).toBe(
      'https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/wrapper-rules.md',
    );
  });

  it('takes no options: the config is bound by the factory', () => {
    expect(requireAudit.meta.schema).toEqual([]);
  });

  it('describes the bound policy', () => {
    expect(requireAudit.meta.docs?.description).toBe(
      'Require `kubectl`, `terraform` to be run through `audit-run`',
    );
  });

  it('reports with the unwrappedCommand message', () => {
    expect(requireAudit.meta.messages).toEqual({
      unwrappedCommand: '`{{command}}` must be run through `{{wrapper}}`.',
    });
  });
});

describe('createWrapperRule: docs overrides', () => {
  const packDocsUrl = 'https://example.com/acme/rules/require-audit';

  it('uses a supplied docs.url and docs.description', () => {
    const rule = createWrapperRule({
      commands: ['kubectl'],
      wrapper: 'audit-run',
      docs: { url: packDocsUrl, description: 'Run kubectl through audit-run' },
    });
    expect(rule.meta.docs?.url).toBe(packDocsUrl);
    expect(rule.meta.docs?.description).toBe('Run kubectl through audit-run');
  });

  it('overrides each field independently, keeping the default for the other', () => {
    const urlOnly = createWrapperRule({
      commands: ['kubectl'],
      wrapper: 'audit-run',
      docs: { url: packDocsUrl },
    });
    expect(urlOnly.meta.docs?.description).toBe('Require `kubectl` to be run through `audit-run`');

    const descriptionOnly = createWrapperRule({
      commands: ['kubectl'],
      wrapper: 'audit-run',
      docs: { description: 'Audit kubectl' },
    });
    expect(descriptionOnly.meta.docs?.url).toBe(
      'https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/wrapper-rules.md',
    );
  });

  it('still declares meta.languages ["sh/sh"] with a pack docs URL', () => {
    const rule = createWrapperRule({ commands: ['x'], wrapper: 'y', docs: { url: packDocsUrl } });
    expect(rule.meta.languages).toEqual(['sh/sh']);
  });
});

describe('createWrapperRule: a third-party rule in RuleTester (criterion 1)', () => {
  runShellRuleTests('require-audit', requireAudit, {
    valid: [
      { name: 'a wrapper run by path wraps', code: '/opt/audit/bin/audit-run kubectl get pods\n' },
      { name: 'the wrapped command is clean', code: 'audit-run kubectl apply -f x.yaml\n' },
      { name: 'an unlisted command is clean', code: 'curl x\n' },
      {
        name: 'the wrapper encloses a default transparent wrapper',
        code: 'audit-run env A=1 terraform plan\n',
      },
    ],
    invalid: [
      {
        name: 'an unwrapped listed command reports',
        code: 'kubectl apply -f x.yaml\n',
        errors: [
          {
            messageId: 'unwrappedCommand',
            data: { command: 'kubectl', wrapper: 'audit-run' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 24,
          },
        ],
      },
      {
        name: 'a listed command run by path reports, named by its listed name',
        code: '/usr/local/bin/kubectl get pods\n',
        errors: [
          { message: '`kubectl` must be run through `audit-run`.', column: 1, endColumn: 32 },
        ],
      },
      {
        name: 'a listed command inside $(…) reports',
        code: 'out=$(terraform output)\n',
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 7, endLine: 1, endColumn: 23 }],
      },
    ],
  });

  runShellRuleTests('require-signed-publish', requireSignedPublish, {
    valid: [
      { name: 'a subcommand outside the restriction is clean', code: 'npm test\n' },
      {
        name: 'the wrapper with its declared flag encloses the command',
        code: 'sign-run --dry npm publish\n',
      },
      {
        name: 'an undeclared option before the subcommand leaves it unknown',
        code: 'npm --registry r publish\n',
      },
    ],
    invalid: [
      {
        name: 'the restricted subcommand reports, after a declared option',
        code: 'npm --prefix pkg publish\n',
        errors: [
          {
            message: '`npm publish` must be run through `sign-run`.',
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 25,
          },
        ],
      },
    ],
  });
});

describe('createWrapperRule: the wrapper must enclose the command', () => {
  // `nohup` is itself a transparent wrapper, so the chain for `nohup retry x`
  // is nohup → retry → x: the listed command comes first and `retry` runs
  // inside it, not around it.
  runShellRuleTests(
    'require-wrapped-nohup',
    createWrapperRule({ commands: ['nohup'], wrapper: 'retry' }),
    {
      valid: [{ name: 'the wrapper around the listed command wraps it', code: 'retry nohup x\n' }],
      invalid: [
        {
          name: 'the wrapper run by the listed command does not wrap it',
          code: 'nohup retry x\n',
          errors: [
            { message: '`nohup` must be run through `retry`.', line: 1, column: 1, endColumn: 14 },
          ],
        },
      ],
    },
  );
});

describe('createWrapperRule: registered by a third-party plugin (criterion 1)', () => {
  const acme = { rules: { 'require-audit': requireAudit } };

  it('runs under the pack’s own plugin key on the sh/sh language', () => {
    const messages = verifyShell('kubectl get pods\naudit-run kubectl get pods\n', {
      plugins: { acme },
      rules: { 'acme/require-audit': 'error' },
    });
    expect(messages.map(({ ruleId, line, message }) => ({ ruleId, line, message }))).toEqual([
      {
        ruleId: 'acme/require-audit',
        line: 1,
        message: '`kubectl` must be run through `audit-run`.',
      },
    ]);
  });
});

describe('createWrapperRule: config validation', () => {
  it.each<[string, unknown]>([
    ['a missing commands list', { wrapper: 'retry' }],
    ['a commands list with an empty name', { commands: [''], wrapper: 'retry' }],
    ['a missing wrapper', { commands: ['curl'] }],
    ['an empty wrapper name', { commands: ['curl'], wrapper: '' }],
    ['a wrapper spec with no names', { commands: ['curl'], wrapper: { names: [] } }],
    [
      'a subcommand restriction with no names',
      { commands: ['git'], wrapper: 'retry', subcommands: { git: { names: [] } } },
    ],
    ['an empty docs.url', { commands: ['curl'], wrapper: 'retry', docs: { url: '' } }],
    [
      'a non-string docs.description',
      { commands: ['curl'], wrapper: 'retry', docs: { description: 42 } },
    ],
  ])('throws a TypeError for %s', (_label, config) => {
    expect(() => createWrapperRule(config as WrapperRuleConfig)).toThrow(TypeError);
  });
});

describe('createWrapperRule: localInvocations validation (issue #195)', () => {
  const base = { commands: ['curl'], wrapper: 'retry' };
  it.each<[string, unknown, RegExp]>([
    [
      'a null entry',
      { curl: null },
      /createWrapperRule config.localInvocations\.curl: must be an object/u,
    ],
    [
      'an array entry',
      { curl: [] },
      /createWrapperRule config.localInvocations\.curl: must be an object/u,
    ],
    [
      'a string entry',
      { curl: '--version' },
      /createWrapperRule config.localInvocations\.curl: must be an object/u,
    ],
    [
      'argLists that is null',
      { curl: { argLists: null } },
      /createWrapperRule config.localInvocations\.curl\.argLists: must be an array of arrays/u,
    ],
    [
      'argLists holding a plain string',
      { curl: { argLists: ['--version'] } },
      /createWrapperRule config.localInvocations\.curl\.argLists: must be an array of arrays/u,
    ],
    [
      'a null localOperand',
      { 'git clone': { localOperand: null } },
      /createWrapperRule config.localInvocations\.git clone\.localOperand: must be an object/u,
    ],
    [
      'a missing localPrefixes',
      { 'git clone': { localOperand: {} } },
      /createWrapperRule config.localInvocations\.git clone\.localOperand\.localPrefixes: must be an array of non-empty strings/u,
    ],
    [
      'a string noArgFlags',
      { 'git clone': { localOperand: { localPrefixes: ['./'], noArgFlags: '-q' } } },
      /createWrapperRule config.localInvocations\.git clone\.localOperand\.noArgFlags: must be an array of non-empty strings/u,
    ],
    [
      'a null argFlags',
      { 'git clone': { localOperand: { localPrefixes: ['./'], argFlags: null } } },
      /createWrapperRule config.localInvocations\.git clone\.localOperand\.argFlags: must be an array of non-empty strings/u,
    ],
    [
      'an argFlags list with an empty name',
      { 'git clone': { localOperand: { localPrefixes: ['./'], argFlags: [''] } } },
      /createWrapperRule config.localInvocations\.git clone\.localOperand\.argFlags: must be an array of non-empty strings/u,
    ],
  ])('throws a targeted TypeError for %s', (_label, localInvocations, message) => {
    const config = { ...base, localInvocations } as unknown as WrapperRuleConfig;
    expect(() => createWrapperRule(config)).toThrow(TypeError);
    expect(() => createWrapperRule(config)).toThrow(message);
  });

  it('accepts a well-formed entry', () => {
    expect(() =>
      createWrapperRule({
        ...base,
        localInvocations: {
          curl: { argLists: [['--version']] },
          'git clone': {
            localOperand: { localPrefixes: ['./'], noArgFlags: ['-q'], argFlags: [] },
          },
        },
      }),
    ).not.toThrow();
  });
});

describe('createWrapperRule: localOperand reads the whole argument list (issue #195)', () => {
  const fetchRule = createWrapperRule({
    commands: ['fetcher'],
    wrapper: 'retry',
    localInvocations: {
      fetcher: {
        localOperand: { localPrefixes: ['./'], noArgFlags: ['-q'], argFlags: ['--depth'] },
      },
    },
  });
  const lines = (code: string) =>
    verifyShell(code, {
      plugins: { acme: { rules: { 'local-fetch': fetchRule } } },
      rules: { 'acme/local-fetch': 'error' },
    }).map(({ line }) => line);

  it.each(['fetcher ./x', 'fetcher -q ./x', 'fetcher ./x -q', 'fetcher ./x --depth 1 d -q'])(
    'allows %s',
    (code) => {
      expect(lines(`${code}\n`)).toEqual([]);
    },
  );

  it.each(['fetcher ./x --net', 'fetcher ./x -q --net', 'fetcher ./x d --other 1', 'fetcher x'])(
    'reports %s: an undeclared option after the operand, or a non-local operand',
    (code) => {
      expect(lines(`${code}\n`)).toEqual([1]);
    },
  );

  it('does not read words after a literal --', () => {
    expect(lines('fetcher ./x -- --net\n')).toEqual([]);
  });
});
