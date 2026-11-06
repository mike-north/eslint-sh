/**
 * `createWrapperRule`: how the factory validates its config, and how a
 * relative path to a listed command is matched. A malformed config throws a
 * `TypeError` naming the offending field; a command word containing a slash
 * matches a listed name by its basename, so `./kubectl` is `kubectl`.
 *
 * Expected positions are counted by hand from each fixture (1-based columns,
 * `endColumn` exclusive).
 *
 * @see docs/wrapper-rules.md — "`createWrapperRule`", "Commands run by path"
 * @see design/PACKAGES.md — `createWrapperRule`
 */
import { describe, expect, it } from 'vitest';
import { createWrapperRule } from '../src/index.js';
import type { WrapperRuleConfig } from '../src/index.js';
import { runShellRuleTests } from './rule-tester.js';

describe('createWrapperRule: a listed command run by relative path', () => {
  runShellRuleTests(
    'require-audit',
    createWrapperRule({ commands: ['kubectl'], wrapper: 'audit-run' }),
    {
      valid: [],
      invalid: [
        {
          name: './kubectl is kubectl',
          code: './kubectl get pods\n',
          errors: [
            {
              message: '`kubectl` must be run through `audit-run`.',
              line: 1,
              column: 1,
              endLine: 1,
              endColumn: 19,
            },
          ],
        },
      ],
    },
  );
});

describe('createWrapperRule: a malformed config names the offending field', () => {
  it.each<[string, unknown, RegExp]>([
    [
      'a commands list with one empty name',
      { commands: ['curl', ''], wrapper: 'retry' },
      /createWrapperRule config.commands:/u,
    ],
    [
      'a commands list holding a non-string',
      { commands: [['curl']], wrapper: 'retry' },
      /createWrapperRule config.commands:/u,
    ],
    [
      'a docs.url that is not a string',
      { commands: ['curl'], wrapper: 'retry', docs: { url: ['https://example.com'] } },
      /createWrapperRule config.docs\.url:/u,
    ],
    [
      'a wrapper that is an array of names',
      { commands: ['curl'], wrapper: ['retry'] },
      /createWrapperRule config.wrapper:/u,
    ],
    [
      'a wrapper that is a number',
      { commands: ['curl'], wrapper: 42 },
      /createWrapperRule config.wrapper:/u,
    ],
    [
      'a wrapper spec with an empty name',
      { commands: ['curl'], wrapper: { names: [''] } },
      /createWrapperRule config.wrapper:/u,
    ],
    [
      'a subcommand restriction with no names',
      { commands: ['git'], wrapper: 'retry', subcommands: { git: { names: [] } } },
      /createWrapperRule config.subcommands\.git\.names:/u,
    ],
  ])('throws a TypeError for %s', (_label, config, field) => {
    expect(() => createWrapperRule(config as WrapperRuleConfig)).toThrow(TypeError);
    expect(() => createWrapperRule(config as WrapperRuleConfig)).toThrow(field);
  });
});

describe('createWrapperRule: the meta of a rule made inside a test', () => {
  // Built per test rather than at module load, so each assertion observes the
  // factory call it describes.
  it('takes no options', () => {
    const rule = createWrapperRule({ commands: ['kubectl'], wrapper: 'audit-run' });
    expect(rule.meta.schema).toEqual([]);
  });

  it('lists every command, comma-separated, in the default description', () => {
    const rule = createWrapperRule({ commands: ['kubectl', 'terraform'], wrapper: 'audit-run' });
    expect(rule.meta.docs?.description).toBe(
      'Require `kubectl`, `terraform` to be run through `audit-run`',
    );
  });
});
