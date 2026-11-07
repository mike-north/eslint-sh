/**
 * The replacement/addition contract of #249, exercised through real ESLint.
 * Expected finding lines are handwritten: defaults occupy line 1, a replacement
 * line 2, and an addition line 3. Configurations must never share mutable policy.
 */
import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';
import { verifyShell } from './helpers.js';

/** Each fixture distinguishes a built-in name from two project-specific names. */
const policies = [
  {
    rule: 'no-secret-flags',
    base: 'patterns',
    extra: 'additionalPatterns',
    code: 'cli --token=x\ncli --vault-pass=x\ncli --pin=x\n',
    replacement: '^--vault-pass$',
    addition: '^--pin$',
    overlap: 'token',
  },
  {
    rule: 'no-secret-env-reads',
    base: 'patterns',
    extra: 'additionalPatterns',
    code: 'echo "$API_TOKEN"\necho "$VAULT_PASS"\necho "$PIN"\n',
    replacement: '^VAULT_PASS$',
    addition: '^PIN$',
    overlap: 'TOKEN',
  },
  {
    rule: 'require-tty-guard',
    base: 'commands',
    extra: 'additionalCommands',
    code: 'read value\nask value\nprompt value\n',
    replacement: 'ask',
    addition: 'prompt',
    overlap: 'read',
  },
  {
    rule: 'require-network-wrapper',
    base: 'commands',
    extra: 'additionalCommands',
    code: 'curl x\naws s3 ls\nhttp x\n',
    replacement: 'aws',
    addition: 'http',
    overlap: 'curl',
  },
] as const;

for (const policy of policies) {
  describe(`sh/${policy.rule}: replacement and addition`, () => {
    /** The network policy needs a wrapper binding; the other rules are self-contained. */
    const binding = policy.rule === 'require-network-wrapper' ? { wrapper: 'retry' } : {};
    /** ESLint runs the complete rule; line lists capture both missed and duplicate findings. */
    const lines = (options: Readonly<Record<string, unknown>>): number[] =>
      verifyShell(policy.code, {
        rules: { [`sh/${policy.rule}`]: ['error', { ...binding, ...options }] },
      }).map(({ line }) => line);

    it('default only catches the ordinary built-in case', () => {
      expect(lines({})).toEqual([1]);
    });
    it('replacement only drops unlisted defaults', () => {
      expect(lines({ [policy.base]: [policy.replacement] })).toEqual([2]);
    });
    it('addition only preserves defaults and catches the added name', () => {
      expect(lines({ [policy.extra]: [policy.addition] })).toEqual([1, 3]);
    });
    it('replacement plus addition checks their union without restoring defaults', () => {
      expect(
        lines({ [policy.base]: [policy.replacement], [policy.extra]: [policy.addition] }),
      ).toEqual([2, 3]);
    });
    it('empty replacement removes all built-in names', () => {
      expect(lines({ [policy.base]: [] })).toEqual([]);
    });
    it('empty addition preserves defaults', () => {
      expect(lines({ [policy.extra]: [] })).toEqual([1]);
    });
    it('empty replacement plus addition checks only the added name', () => {
      expect(lines({ [policy.base]: [], [policy.extra]: [policy.addition] })).toEqual([3]);
    });
    it('both lists empty check no names', () => {
      expect(lines({ [policy.base]: [], [policy.extra]: [] })).toEqual([]);
    });
    it('overlapping entries produce one finding per occurrence', () => {
      expect(lines({ [policy.extra]: [policy.overlap, policy.overlap] })).toEqual([1]);
      expect(
        lines({ [policy.base]: [policy.addition], [policy.extra]: [policy.addition] }),
      ).toEqual([3]);
    });
    it('keeps policies isolated across files and repeated configurations on one Linter', () => {
      const linter = new Linter();
      /** The same source receives an independent policy according to its filename. */
      const config = [
        { files: ['**/*.sh'], plugins: { sh }, language: 'sh/sh' },
        { files: ['default.sh'], rules: { [`sh/${policy.rule}`]: ['error', binding] } },
        {
          files: ['custom.sh'],
          rules: {
            [`sh/${policy.rule}`]: [
              'error',
              {
                ...binding,
                [policy.base]: [policy.replacement],
                [policy.extra]: [policy.addition],
              },
            ],
          },
        },
      ];
      for (const filename of ['custom.sh', 'default.sh', 'custom.sh', 'default.sh']) {
        expect(linter.verify(policy.code, config, { filename }).map(({ line }) => line)).toEqual(
          filename === 'default.sh' ? [1] : [2, 3],
        );
      }
    });
  });
}

describe("additionalPatterns uses each rule's existing compiler contract", () => {
  it('flag additions preserve defaults and ignore case in both the source and name', () => {
    expect(
      verifyShell('cli --token=x --VAULT-PASS=x --vault-pass=x\n', {
        rules: { 'sh/no-secret-flags': ['error', { additionalPatterns: ['^--Vault-Pass$'] }] },
      }).map(({ column, endColumn }) => [column, endColumn]),
    ).toEqual([
      [5, 14],
      [15, 29],
      [30, 44],
    ]);
  });
  it('env additions preserve defaults and match exact case', () => {
    expect(
      verifyShell('echo "$API_TOKEN" "$VAULT_PASS" "$vault_pass" "$sort_key"\n', {
        rules: { 'sh/no-secret-env-reads': ['error', { additionalPatterns: ['^VAULT_PASS$'] }] },
      }).map(({ column, endColumn }) => [column, endColumn]),
    ).toEqual([
      [7, 17],
      [20, 31],
    ]);
  });
  it('flag additions treat an astral character as one Unicode atom', () => {
    expect(
      verifyShell('cli --😀=x --aa=x\n', {
        rules: { 'sh/no-secret-flags': ['error', { additionalPatterns: ['^--.$'] }] },
      }).map(({ column, endColumn }) => [column, endColumn]),
    ).toEqual([[5, 11]]);
  });
  for (const rule of ['no-secret-flags', 'no-secret-env-reads']) {
    it(`${rule} accepts a Unicode range rejected by flagless validation`, () => {
      const code =
        rule === 'no-secret-flags' ? 'cli --VAULT=x --123=x\n' : 'echo "$VAULT" "$vault"\n';
      const pattern =
        rule === 'no-secret-flags'
          ? String.raw`^--[\u{41}-\u{5A}]+$`
          : String.raw`^[\u{41}-\u{5A}]+$`;
      expect(
        verifyShell(code, {
          rules: { [`sh/${rule}`]: ['error', { additionalPatterns: [pattern] }] },
        }).map(({ column, endColumn }) => [column, endColumn]),
      ).toEqual(rule === 'no-secret-flags' ? [[5, 14]] : [[7, 13]]);
    });
    for (const pattern of ['(', String.raw`\q`, '(a+)+']) {
      it(`${rule} compiles additional ${JSON.stringify(pattern)} on first lint, not config resolution`, async () => {
        const eslint = new ESLint({
          overrideConfigFile: true,
          overrideConfig: [
            {
              files: ['**/*.sh'],
              plugins: { sh },
              language: 'sh/sh',
              rules: { [`sh/${rule}`]: ['error', { additionalPatterns: ['valid', pattern] }] },
            },
          ],
        });
        expect(JSON.stringify(await eslint.calculateConfigForFile('probe.sh'))).toContain(
          'additionalPatterns',
        );
        // No replacement list is present: additions must still be compiled, even on an empty file.
        await expect(eslint.lintText('', { filePath: 'probe.sh' })).rejects.toThrow(
          `rules["sh/${rule}"].additionalPatterns[1]`,
        );
        await expect(eslint.lintText('', { filePath: 'probe.sh' })).rejects.toThrow(
          JSON.stringify(pattern),
        );
      });
    }
  }
  it('rejects the removed network option as an unknown property', () => {
    expect(() =>
      verifyShell('curl x\n', {
        rules: {
          'sh/require-network-wrapper': [
            'error',
            { wrapper: 'retry', alsoTreatAsNetwork: ['aws'] },
          ],
        },
      }),
    ).toThrow(/Unexpected property "alsoTreatAsNetwork"/u);
  });
});
