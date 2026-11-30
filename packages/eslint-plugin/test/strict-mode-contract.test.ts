/**
 * The strict-mode API describes a requirement separately from the shared fact
 * of where a file establishes shell options. These outcomes exercise ESLint's
 * config validation, both consumers, and actual fixer bytes.
 */
import { spawnSync } from 'node:child_process';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';
import { verifyShell } from './helpers.js';

/** Builds a real shell config; unknown inputs deliberately reach ESLint validation. */
function config(
  options: Record<string, unknown> = {},
  prologue?: unknown,
  ignoreWhenErrexit = true,
): Linter.Config {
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

function applyStrictModeSuggestion(source: string, cfg: Linter.Config): string {
  const messages = new Linter().verify(source, cfg, { filename: 'script.sh' });
  const suggestion = messages[0]?.suggestions?.[0];
  if (suggestion === undefined) throw new Error('Expected a strict-mode suggestion');
  const {
    range: [start, end],
    text,
  } = suggestion.fix;
  return source.slice(0, start) + text + source.slice(end);
}

describe('shell edits use the terminator of the edited line', () => {
  it.each([
    ['an LF body after a shebang', '#!/bin/bash\n', '\n'],
    ['a file without a shebang', '', '\n'],
    ['an unterminated body after a shebang', '#!/bin/bash\n', ''],
  ])('preserves a quoted carriage return in %s when inserting strict mode', (_, header, ending) => {
    const body = `printf '<%s>\\n' '🎉 a\rb'${ending}`;
    const source = header + body;
    const edited = applyStrictModeSuggestion(source, config());
    for (const script of [source, edited]) {
      const run = spawnSync('bash', ['-c', script], { encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toBe('<🎉 a\rb>\n');
    }
    expect(edited).toBe(`${header}set -euo pipefail\n${body}`);
    expect(new Linter().verify(edited, config(), { filename: 'script.sh' })).toEqual([]);
  });

  it.each([
    {
      description: 'uses LF for its suggestion after an unrelated CRLF comment',
      rule: 'require-tty-guard',
      body: 'read \\\n  value\nprintf OK\n',
      edited: 'if [ -t 0 ]; then\nread \\\n  value\nfi\nprintf OK\n',
      stdout: 'OK',
    },
    {
      description: 'uses LF for its suggestion after an unrelated CRLF comment',
      rule: 'no-masked-exit-status',
      body: 'export value=$(printf hi)\nprintf \'<%s>\\n\' "$value"\n',
      edited: 'value=$(printf hi)\nexport value\nprintf \'<%s>\\n\' "$value"\n',
      stdout: '<hi>\n',
    },
    {
      description: 'keeps inserted CRLF out of shell syntax',
      rule: 'require-tty-guard',
      body: 'read value 3<$( #\r\n  printf /dev/null #\r\n) #\r\nprintf OK\n',
      edited:
        'if [ -t 0 ]; then #\r\nread value 3<$( #\r\n  printf /dev/null #\r\n) #\r\nfi #\r\nprintf OK\n',
      stdout: 'OK',
    },
    {
      description: 'keeps inserted CRLF out of shell syntax',
      rule: 'no-masked-exit-status',
      body: 'export value=$(printf hi) #\r\nprintf \'<%s>\\n\' "$value"\n',
      edited: 'value=$(printf hi) #\r\nexport value #\r\nprintf \'<%s>\\n\' "$value"\n',
      stdout: '<hi>\n',
    },
  ])('$rule $description', ({ rule, body, edited, stdout }) => {
    const header = '#!/bin/bash\n# 🎉 日本語\r\n';
    const source = header + body;
    const [message] = verifyShell(source, { rules: { [`sh/${rule}`]: 'error' } });
    const edit = message.suggestions?.[0]?.fix;
    if (edit === undefined) throw new Error('Expected an editor suggestion');
    const [start, end] = edit.range;
    const result = source.slice(0, start) + edit.text + source.slice(end);
    for (const script of [source, result]) {
      const run = spawnSync('bash', ['-c', script], { encoding: 'utf8', input: 'sample\n' });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toBe(stdout);
    }
    expect(result).toBe(header + edited);
  });
});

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
    const expected = '#!/bin/bash # 日本語 🚀\r\nset -ueo pipefail -o posix #\r\necho "é café"\r\n';
    const edited = applyStrictModeSuggestion(source, cfg);
    expect(Buffer.from(edited)).toEqual(Buffer.from(expected));
    expect(linter.verifyAndFix(edited, cfg, { filename: 'script.sh' })).toMatchObject({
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
    const edited = applyStrictModeSuggestion('echo "日本語 🚀"\n', cfg);
    expect(edited).toBe(`${prologue}\necho "日本語 🚀"\n`);
    expect(new Linter().verify(edited, cfg, { filename: 'script.sh' })).toEqual([]);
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
        /settings\.sh\.strictModePrologue/u,
      );
    });
    it(`${rule} accepts an empty shared object as the defaults`, () => {
      const cfg = { ...config({}, {}), rules: { [rule]: 'error' } };
      const messages = new Linter().verify('cd /tmp\n', cfg, { filename: 'script.sh' });
      expect(messages.map((message) => message.ruleId)).toEqual([rule]);
    });
  }
});
