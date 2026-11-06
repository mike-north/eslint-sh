/**
 * The strict-mode API describes a requirement separately from the shared fact
 * of where a file establishes shell options. These outcomes exercise ESLint's
 * config validation, both consumers, and actual fixer bytes.
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';

/** Builds a real shell config; unknown inputs deliberately reach ESLint validation. */
function config(
  options: Record<string, unknown> = {},
  prologue?: unknown,
  ignoreWhenErrexit = true,
) {
  return {
    files: ['**/*.sh'],
    plugins: { sh },
    language: 'sh/sh',
    settings: { sh: { strictModePrologue: prologue } },
    rules: {
      'sh/require-strict-mode': ['error', options],
      'sh/no-unchecked-cd': ['error', { ignoreWhenErrexit }],
    },
  };
}

/** Reports semantic identities rather than snapshots of rule implementation. */
function findings(source: string, prologue?: unknown, ignoreWhenErrexit = true) {
  return new Linter()
    .verify(source, config({ requiredOptions: ['errexit'] }, prologue, ignoreWhenErrexit), {
      filename: 'script.sh',
    })
    .map(({ ruleId, messageId }) => [ruleId, messageId]);
}

/** Both policies report when the shared prologue leaves errexit disabled. */
const BOTH = [
  ['sh/require-strict-mode', 'missingStrictMode'],
  ['sh/no-unchecked-cd', 'uncheckedCd'],
];

describe('requiredOptions is an ESLint-validated requirement', () => {
  it.each([
    ['string mode', { mode: 'set -e' }, /Unexpected property "mode"/u],
    ['mode', { mode: ['errexit'] }, /Unexpected property "mode"/u],
    ['string requiredOptions', { requiredOptions: 'set -e' }, /should be array/u],
    ['empty requiredOptions', { requiredOptions: [] }, /fewer than 1 items/u],
    ['duplicate requiredOptions', { requiredOptions: ['errexit', 'errexit'] }, /duplicate items/u],
    ['unknown requiredOptions', { requiredOptions: ['strict'] }, /allowed values/u],
    ['short alias', { requiredOptions: ['e'] }, /allowed values/u],
    [
      'removed allowShebangOnly',
      { allowShebangOnly: true },
      /Unexpected property "allowShebangOnly"/u,
    ],
    [
      'removed withinStatements',
      { withinStatements: 10 },
      /Unexpected property "withinStatements"/u,
    ],
    ['separate fixText', { fixText: 'set -e' }, /Unexpected property "fixText"/u],
  ])('rejects %s as a named config error', (_name, options, detail) => {
    expect(() =>
      new Linter().verify('echo hi\n', config(options), { filename: 'script.sh' }),
    ).toThrow(/Key "sh\/require-strict-mode"/u);
    expect(() =>
      new Linter().verify('echo hi\n', config(options), { filename: 'script.sh' }),
    ).toThrow(detail);
  });

  it('formats a long-name requirement and preserves Unicode and CRLF byte for byte', () => {
    const linter = new Linter();
    const cfg = config({ requiredOptions: ['nounset', 'pipefail', 'errexit', 'posix'] });
    const source = '#!/bin/bash # 日本語 🚀\r\necho "é café"\r\n';
    const expected = '#!/bin/bash # 日本語 🚀\r\nset -ueo pipefail -o posix\r\necho "é café"\r\n';
    const fixed = linter.verifyAndFix(source, cfg, { filename: 'script.sh' });
    expect(Buffer.from(fixed.output)).toEqual(Buffer.from(expected));
    expect(fixed.messages).toEqual([]);
    expect(linter.verifyAndFix(fixed.output, cfg, { filename: 'script.sh' })).toMatchObject({
      fixed: false,
      output: expected,
      messages: [],
    });
  });

  it.each([
    ['bash', 'set -euo pipefail'],
    ['posix', 'set -eu'],
    ['bats', 'set -euo pipefail'],
  ])('retains the unconfigured %s dialect requirement', (dialect, prologue) => {
    const cfg = { ...config(), languageOptions: { dialect } };
    const fixed = new Linter().verifyAndFix('echo "日本語 🚀"\n', cfg, { filename: 'script.sh' });
    expect(fixed.output).toBe(`${prologue}\necho "日本語 🚀"\n`);
    expect(fixed.messages).toEqual([]);
  });
});

describe('one shared strictModePrologue fact for both rules', () => {
  const shebang = '#!/bin/bash -e\ncd /tmp\necho "日本語 🚀"\n';
  const sixth = '#!/bin/bash\na\nb\nc\nd\ne\nset -e\ncd /tmp\n';

  it('defaults to ignoring shebang flags in both rules', () => {
    expect(findings(shebang)).toEqual(BOTH);
  });
  it('#272: ordinary shebang -e enables both rules with allowShebangOnly true', () => {
    expect(findings(shebang, { allowShebangOnly: true })).toEqual([]);
  });
  it('#272: ordinary shebang -e retains both default reports with allowShebangOnly false', () => {
    expect(findings(shebang, { allowShebangOnly: false })).toEqual(BOTH);
  });
  it('defaults to a five-statement window in both rules', () => {
    expect(findings(sixth)).toEqual(BOTH);
  });
  it('counts statement six for both rules in an explicit window of ten', () => {
    expect(findings(sixth, { withinStatements: 10 })).toEqual([]);
  });
  it('still reports unchecked cd with ignoreWhenErrexit false', () => {
    expect(findings(shebang, { allowShebangOnly: true }, false)).toEqual([
      ['sh/no-unchecked-cd', 'uncheckedCd'],
    ]);
    expect(findings(sixth, { withinStatements: 10 }, false)).toEqual([
      ['sh/no-unchecked-cd', 'uncheckedCd'],
    ]);
  });
  it('keeps configurations and files isolated in one linter', () => {
    const linter = new Linter();
    for (const [filename, prologue, expected] of [
      ['allowed.sh', { allowShebangOnly: true }, []],
      ['default.sh', undefined, BOTH],
      ['explicit.sh', { allowShebangOnly: false }, BOTH],
      ['allowed-again.sh', { allowShebangOnly: true }, []],
    ] as const) {
      const messages = linter.verify(shebang, config({ requiredOptions: ['errexit'] }, prologue), {
        filename,
      });
      expect(messages.map(({ ruleId, messageId }) => [ruleId, messageId])).toEqual(expected);
    }
  });

  it('does not reuse a wider window for a later config of the same file', () => {
    const linter = new Linter();
    for (const [prologue, expected] of [
      [{ withinStatements: 10 }, []],
      [undefined, BOTH],
      [{ withinStatements: 5 }, BOTH],
      [{ withinStatements: 10 }, []],
    ] as const) {
      const messages = linter.verify(sixth, config({ requiredOptions: ['errexit'] }, prologue), {
        filename: 'script.sh',
      });
      expect(messages.map(({ ruleId, messageId }) => [ruleId, messageId])).toEqual(expected);
    }
  });

  for (const rule of ['sh/require-strict-mode', 'sh/no-unchecked-cd']) {
    it.each([
      null,
      false,
      'wide',
      [],
      { allowShebangOnly: 'yes' },
      { allowShebangOnly: null },
      { withinStatements: 0 },
      { withinStatements: -1 },
      { withinStatements: 1.5 },
      { withinStatements: '10' },
      { withinStatements: null },
      { unknown: true },
    ])(`${rule} rejects malformed shared value %j naming the shared setting`, (value) => {
      const cfg = { ...config({}, value), rules: { [rule]: 'error' } };
      expect(() => new Linter().verify('cd /tmp\n', cfg, { filename: 'script.sh' })).toThrow(
        /Invalid settings: \{ sh: \{ strictModePrologue:/u,
      );
    });
    it(`${rule} accepts an empty shared object as the defaults`, () => {
      const cfg = { ...config({}, {}), rules: { [rule]: 'error' } };
      const messages = new Linter().verify('cd /tmp\n', cfg, { filename: 'script.sh' });
      expect(messages.map((message) => message.ruleId)).toEqual([rule]);
    });
  }
});
