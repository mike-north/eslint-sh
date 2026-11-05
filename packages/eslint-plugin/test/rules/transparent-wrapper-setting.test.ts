/**
 * Project wrapper facts must reach every wrapper-following policy through
 * either public package. Expectations describe the commands the fixtures run,
 * independently of the resolver's table construction.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import umbrella from '../../../eslint-sh/dist/index.js';
import plugin, { commentPragma, createWrapperRule } from '../../src/index.js';

/** Runs one policy with a shared project wrapper and an explicit shell target. */
function lint(
  sh: typeof plugin,
  code: string,
  rule: string,
  options?: object,
  facts: object = {},
  dialect: 'bash' | 'posix' = 'bash',
) {
  return new Linter().verify(code, {
    plugins: { sh },
    language: 'sh/sh',
    languageOptions: dialect === 'bash' ? { dialect, minBashVersion: '3.2' } : { dialect },
    settings: {
      sh: { declarationConvention: commentPragma, transparentWrappers: ['with-retry'], ...facts },
    },
    rules: { [`sh/${rule}`]: options === undefined ? 'error' : ['error', options] },
  });
}

for (const [name, sh] of [
  ['plugin', plugin],
  ['umbrella', umbrella],
] as const) {
  describe(`${name}: shared transparent wrappers`, () => {
    it.each([
      ['no-eval', 'with-retry eval "$x"\n', undefined, 'noEval'],
      ['no-dynamic-invocation', 'with-retry "$cmd"\n', undefined, 'dynamicInvocation'],
      ['no-unchecked-cd', 'with-retry cd /tmp\n', undefined, 'uncheckedCd'],
      ['compat/no-wait-n', 'with-retry wait -n\n', undefined, 'waitNext'],
      ['compat/no-test-v', 'with-retry test -v VAR\n', undefined, 'testV'],
      [
        'compat/no-negative-array-index',
        "with-retry unset 'arr[-1]'\n",
        undefined,
        'negativeIndex',
      ],
      ['compat/no-printf-time-format', "with-retry printf '%(%Y)T' -1\n", undefined, 'printfTime'],
      ['compat/no-mapfile', 'with-retry mapfile rows\n', undefined, 'mapfile'],
      [
        'compat/no-associative-arrays',
        'with-retry declare -A map\n',
        undefined,
        'associativeArray',
      ],
      ['compat/no-case-attributes', 'with-retry declare -l name\n', undefined, 'caseAttribute'],
      ['compat/no-nameref', 'with-retry declare -n ref=target\n', undefined, 'nameref'],
      ['compat/no-declare-g', 'with-retry declare -g name\n', undefined, 'declareGlobal'],
      ['compat/no-globstar', 'with-retry shopt -s globstar\n', undefined, 'globstar'],
      ['compat/no-lastpipe-semantics', 'with-retry shopt -s lastpipe\n', undefined, 'lastpipe'],
      [
        'no-masked-exit-status',
        'with-retry export VALUE=$(false)\n',
        undefined,
        'maskedExitStatus',
      ],
    ] as const)('makes %s follow the project wrapper', (rule, code, options, messageId) => {
      expect(lint(sh, code, rule, options).map((m) => m.messageId)).toEqual([messageId]);
    });

    it.each([
      ['compat/no-source', 'with-retry source ./lib.sh\n', 'source'],
      ['compat/no-let', 'with-retry let n=1+2\n', 'let'],
      ['compat/no-double-bracket', "with-retry '[[' x ']]'\n", 'doubleBracket'],
    ])('makes the POSIX policy %s follow project wrappers', (rule, code, messageId) => {
      expect(lint(sh, code, rule, undefined, {}, 'posix').map((m) => m.messageId)).toEqual([
        messageId,
      ]);
    });

    it('shares flag-bearing specs between both declaration rules', () => {
      const facts = { transparentWrappers: [{ names: ['with-retry'], argFlags: ['-n'] }] };
      const code = '# uses: with-retry curl\nwith-retry -n 3 curl x\n';
      expect(lint(sh, code, 'no-unused-declarations', undefined, facts)).toEqual([]);
      const missing = code.replace('with-retry curl\n', 'with-retry\n');
      expect(
        lint(sh, missing, 'no-undeclared-commands', undefined, facts).map((m) => m.message),
      ).toEqual([expect.stringContaining("'curl' is used but not declared")]);
    });

    it.each(['/opt/bin/with-retry', './bin/with-retry'])(
      'follows the path wrapper %s consistently',
      (path) => {
        const facts = { networkWrapper: 'with-retry' };
        const code = `# uses: ${path}\n${path} curl x\n`;
        expect(
          lint(sh, code, 'no-undeclared-commands', undefined, facts).map((m) => m.message),
        ).toEqual([expect.stringContaining("'curl' is used but not declared")]);
        expect(
          lint(
            sh,
            code.replace(`${path}\n`, `${path} curl\n`),
            'no-unused-declarations',
            undefined,
            facts,
          ),
        ).toEqual([]);
        expect(lint(sh, code, 'require-network-wrapper', undefined, facts)).toEqual([]);
      },
    );

    it('rejects a network option that disagrees with the shared policy', () => {
      expect(() =>
        lint(
          sh,
          'curl x\n',
          'require-network-wrapper',
          { wrapper: 'audit-run' },
          { networkWrapper: 'with-retry' },
        ),
      ).toThrow(/wrapper.*networkWrapper/u);
    });

    it('a custom spec replaces the default option shape for the same name', () => {
      const facts = { transparentWrappers: [{ names: ['timeout'], argFlags: ['--ticket'] }] };
      const code = '# uses: timeout\ntimeout --ticket 3 curl x\n';
      expect(
        lint(sh, code, 'no-undeclared-commands', undefined, facts).map((m) => m.message),
      ).toEqual([expect.stringContaining("'curl' is used but not declared")]);
      expect(
        lint(sh, 'timeout --ticket 3 "$cmd"\n', 'no-dynamic-invocation', undefined, facts).map(
          (m) => m.messageId,
        ),
      ).toEqual(['dynamicInvocation']);
    });

    it('uses an explicit network spec for a default wrapper name in all three policies', () => {
      const facts = {
        transparentWrappers: [],
        networkWrapper: { names: ['timeout'], argFlags: ['--ticket'] },
      };
      const code = '# uses: timeout curl\ntimeout --ticket 3 curl x\n';
      expect(lint(sh, code, 'no-unused-declarations', undefined, facts)).toEqual([]);
      expect(lint(sh, code, 'require-network-wrapper', undefined, facts)).toEqual([]);
      expect(
        lint(
          sh,
          code.replace('timeout curl\n', 'timeout\n'),
          'no-undeclared-commands',
          undefined,
          facts,
        ).map((m) => m.message),
      ).toEqual([expect.stringContaining("'curl' is used but not declared")]);
    });

    it('also exposes the shared network wrapper to fixed-table rules', () => {
      expect(
        lint(sh, 'with-retry eval x\n', 'no-eval', undefined, {
          transparentWrappers: [],
          networkWrapper: 'with-retry',
        }).map((m) => m.messageId),
      ).toEqual(['noEval']);
    });

    it('accepts equivalent network option/spec spellings', () => {
      const option = { wrapper: { argFlags: ['--ticket', '-t'], names: ['audit-run'] } };
      const facts = { networkWrapper: { names: ['audit-run'], argFlags: ['-t', '--ticket'] } };
      expect(
        lint(sh, 'audit-run --ticket 3 curl x\n', 'require-network-wrapper', option, facts),
      ).toEqual([]);
    });

    it('rejects contradictory network/project specs', () => {
      expect(() =>
        lint(sh, 'true\n', 'no-eval', undefined, {
          networkWrapper: { names: ['with-retry'], argFlags: ['-n'] },
        }),
      ).toThrow(/conflicts.*networkWrapper/u);
    });

    it('rejects duplicate project names instead of choosing by list order', () => {
      expect(() =>
        lint(sh, 'true\n', 'no-eval', undefined, {
          transparentWrappers: ['with-retry', { names: ['with-retry'], argFlags: ['-n'] }],
        }),
      ).toThrow(/duplicate wrapper name/u);
    });

    it('does not give an executable path the semantics of a shell builtin', () => {
      const facts = { transparentWrappers: [{ names: ['with-retry'], shellBuiltin: true }] };
      expect(lint(sh, './with-retry eval x\n', 'no-eval', undefined, facts)).toEqual([]);
      expect(
        lint(sh, 'with-retry eval x\n', 'no-eval', undefined, facts).map((m) => m.messageId),
      ).toEqual(['noEval']);
    });

    it('an unknown wrapper flag remains unknown instead of guessing the target', () => {
      expect(
        lint(sh, 'with-retry --unknown curl x\n', 'no-dynamic-invocation').map((m) => m.messageId),
      ).toEqual(['dynamicInvocation']);
      expect(
        lint(
          sh,
          '# uses: with-retry curl\nwith-retry --unknown curl x\n',
          'no-unused-declarations',
        ),
      ).toEqual([]);
    });

    it('uses project wrappers to locate an allowed secret sink', () => {
      expect(
        lint(sh, 'with-retry sink "$API_TOKEN"\n', 'no-secret-env-reads', {
          allowedSinks: ['sink'],
        }),
      ).toEqual([]);
    });

    it.each([
      ['no-undeclared-commands', { transparentWrappers: ['with-retry'] }],
      ['no-unused-declarations', { transparentWrappers: ['with-retry'] }],
      ['no-dynamic-invocation', { allowWrappers: ['with-retry'] }],
    ])('rejects removed options for %s through its schema', (rule, options) => {
      expect(() => lint(sh, 'true\n', rule, options)).toThrow(/(properties|options|items)/u);
    });

    it.each([null, 42, [''], [{ names: [] }], [{ names: ['r'], extra: true }]])(
      'rejects malformed shared wrapper facts %j',
      (value) => {
        expect(() =>
          lint(sh, 'true\n', 'no-eval', undefined, { transparentWrappers: value }),
        ).toThrow(/transparentWrappers/u);
      },
    );
  });
}

it('a factory rule follows shared wrappers outside its required wrapper', () => {
  const rule = createWrapperRule({ commands: ['curl'], wrapper: 'audit-run' });
  const messages = new Linter().verify('with-retry curl x\n', {
    plugins: { sh: plugin, policy: { rules: { network: rule } } },
    language: 'sh/sh',
    settings: { sh: { transparentWrappers: ['with-retry'] } },
    rules: { 'policy/network': 'error' },
  });
  expect(messages.map((m) => m.messageId)).toEqual(['unwrappedCommand']);
});

it('real bash executes the operand through both absolute and relative wrapper paths', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eslint-sh-wrapper-'));
  writeFileSync(join(dir, 'with-retry'), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
  for (const path of [join(dir, 'with-retry'), './with-retry']) {
    expect(
      execFileSync('/bin/bash', ['-c', '"$1" printf "%s" wrapped', 'bash', path], {
        cwd: dir,
        encoding: 'utf8',
      }),
    ).toBe('wrapped');
  }
});
