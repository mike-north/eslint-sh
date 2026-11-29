/**
 * Shared wrapper precedence and equivalence are observable command semantics.
 * These regressions pin effective commands and policy findings, including the
 * boundary between transparent aliases and names approved for network policy.
 */
import type { Plugin } from '@eslint/core';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import umbrella, {
  resolveTransparentWrappers as umbrellaResolver,
} from '../../eslint-sh/dist/index.js';
import plugin, { commentPragma, resolveTransparentWrappers } from '../src/index.js';
import type { WrapperSpec } from '../src/index.js';
import { sourceCodeFor } from './declaration-convention-harness.js';

/** Lints one policy with the exact shared facts supplied by a consumer. */
function lint(sh: Plugin, code: string, facts: object, rule = 'no-eval', options?: object) {
  return new Linter().verify(code, {
    plugins: { sh },
    language: 'sh/sh',
    settings: { sh: facts },
    rules: { [`sh/${rule}`]: options === undefined ? 'error' : ['error', options] },
  });
}

for (const [name, sh, resolve] of [
  ['plugin', plugin, resolveTransparentWrappers],
  ['umbrella', umbrella, umbrellaResolver],
] as const) {
  describe(`${name}: wrapper precedence and comparison`, () => {
    it.each([
      ['./runner', 'basename first'],
      ['./runner', 'exact first'],
      ['/opt/bin/runner', 'basename first'],
      ['/opt/bin/runner', 'exact first'],
    ])('%s: the explicit path spec wins with %s', (path, order) => {
      const exact = { names: [path], argFlags: ['--ticket'] };
      const transparentWrappers =
        order === 'basename first' ? ['runner', exact] : [exact, 'runner'];
      expect(
        lint(sh, `${path} --ticket 3 eval x\n`, { transparentWrappers }).map((m) => m.messageId),
      ).toEqual(['noEval']);
    });

    it('unused-declaration completeness honors the resolved exact-name env override', () => {
      const facts = {
        declarationConvention: commentPragma,
        transparentWrappers: [{ names: ['env'], shellBuiltin: true }],
      };
      const code = "# uses: curl\n./env -S 'curl -V'\n";
      expect(lint(sh, code, facts, 'no-unused-declarations').map((m) => m.messageId)).toEqual([
        'unusedDeclaration',
      ]);
      expect(
        lint(sh, code, { declarationConvention: commentPragma }, 'no-unused-declarations'),
      ).toEqual([]);
      expect(lint(sh, '# uses: curl\n./env "$cmd"\n', facts, 'no-unused-declarations')).toEqual([]);
    });

    it.each(['transparentWrappers', 'networkWrapper'])(
      '%s: an exact-name override removes default utility path semantics',
      (binding) => {
        const spec = { names: ['env'], shellBuiltin: true };
        const facts =
          binding === 'networkWrapper' ? { networkWrapper: spec } : { transparentWrappers: [spec] };
        expect(
          lint(sh, './env eval x\n/tmp/env eval x\nenv eval x\n', facts).map((m) => [
            m.line,
            m.messageId,
          ]),
        ).toEqual([[3, 'noEval']]);
      },
    );

    it('replacing one built-in name retains its unrelated aliases', () => {
      const builtIns: readonly WrapperSpec[] = Object.freeze([
        Object.freeze({
          names: Object.freeze(['pack-run', 'pack-alias']),
          argFlags: Object.freeze(['--ticket']),
        }),
      ]);
      const sourceCode = sourceCodeFor(
        './pack-run eval x\n/tmp/pack-run eval x\n./pack-alias --ticket 3 eval x\npack-run eval x\n',
      );
      const table = resolve(
        {
          sourceCode,
          settings: { sh: { transparentWrappers: [{ names: ['pack-run'], shellBuiltin: true }] } },
        },
        builtIns,
      );
      expect(
        sourceCode
          .getCommandInventory()
          .commands.map(
            (site) => site.resolveInvokedCommand({ transparentWrappers: table }).effective,
          ),
      ).toEqual([
        { static: true, text: './pack-run' },
        { static: true, text: '/tmp/pack-run' },
        { static: true, text: 'eval' },
        { static: true, text: 'eval' },
      ]);
      expect(builtIns[0].names).toEqual(['pack-run', 'pack-alias']);
    });

    it.each(['noArgFlags', 'argFlags', 'unresolvableFlags', 'stopsChainFlags'])(
      '%s: omitted and empty flag lists have the same option shape',
      (field) => {
        const empty = { names: ['with-retry'], [field]: [] };
        expect(
          lint(
            sh,
            'with-retry curl x\n',
            { networkWrapper: 'with-retry' },
            'require-network-wrapper',
            { wrapper: empty },
          ),
        ).toEqual([]);
        expect(
          lint(sh, 'with-retry eval x\n', {
            networkWrapper: 'with-retry',
            transparentWrappers: [empty],
          }).map((m) => m.messageId),
        ).toEqual(['noEval']);
      },
    );

    it('transparent aliases may share a shape without becoming approved network wrappers', () => {
      const facts = {
        networkWrapper: { names: ['with-retry'], argFlags: ['-n'] },
        transparentWrappers: [{ names: ['with-retry', 'with-lock'], argFlags: ['-n'] }],
      };
      expect(lint(sh, 'with-lock -n 3 eval x\n', facts).map((m) => m.messageId)).toEqual([
        'noEval',
      ]);
      expect(
        lint(
          sh,
          'with-lock -n 3 curl x\nwith-retry -n 3 curl x\n',
          facts,
          'require-network-wrapper',
        ).map((m) => [m.line, m.messageId]),
      ).toEqual([[1, 'unwrappedCommand']]);
    });

    it('network aliases may share a shape with a narrower transparent entry', () => {
      const facts = {
        networkWrapper: { names: ['with-retry', 'retry'], argFlags: ['-n'] },
        transparentWrappers: [{ names: ['with-retry'], argFlags: ['-n'] }],
      };
      expect(
        lint(sh, 'retry -n 3 eval x\nwith-retry -n 3 eval x\n', facts).map((m) => m.messageId),
      ).toEqual(['noEval', 'noEval']);
    });

    it('overlapping names with different flag shapes remain configuration errors', () => {
      expect(() =>
        lint(sh, 'true\n', {
          networkWrapper: { names: ['with-retry'], argFlags: ['-n'] },
          transparentWrappers: [{ names: ['with-retry', 'with-lock'], argFlags: ['--ticket'] }],
        }),
      ).toThrow(/conflicts.*networkWrapper/u);
    });

    it('network rule options still compare the full approved name set', () => {
      expect(() =>
        lint(
          sh,
          'with-lock curl x\n',
          { networkWrapper: 'with-retry' },
          'require-network-wrapper',
          {
            wrapper: { names: ['with-retry', 'with-lock'] },
          },
        ),
      ).toThrow(/wrapper.*networkWrapper/u);
    });

    it('builds utility path aliases when only builtIns are supplied', () => {
      const sourceCode = sourceCodeFor('./bin/pack-run --ticket 3 eval x\n');
      const builtIns: readonly WrapperSpec[] = [{ names: ['pack-run'], argFlags: ['--ticket'] }];
      for (const facts of [{}, { transparentWrappers: ['unrelated'] }]) {
        const table = resolve({ sourceCode, settings: { sh: facts } }, builtIns);
        expect(
          sourceCode
            .getCommandInventory()
            .commands[0].resolveInvokedCommand({ transparentWrappers: table }).effective,
        ).toEqual({ static: true, text: 'eval' });
      }
    });
  });
}
