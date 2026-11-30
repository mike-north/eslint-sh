/**
 * Rule membership, shape and behavior of the deployment-target presets
 * `bash-3.2` and `posix-portable` (https://github.com/mike-north/eslint-sh/issues/154).
 *
 * Every expected value is written by hand from the issue and the catalog:
 *
 * - criterion 1: `bash-3.2` is `languageOptions.minBashVersion: '3.2'` plus
 *   twenty-one `compat/*` version gates; empty-array nounset checks require
 *   an explicit opt-in because non-local safety contracts can cause noise.
 *   `posix-portable` retains all twenty-two version gates, the POSIX-only
 *   gates of issue #210, the shebang/dialect check, and `require-strict-mode`
 *   set to `set -eu`. The catalog-driven column check lives in
 *   `configs-rules-catalog.test.ts`.
 * - criterion 2: the posix pack and `require-strict-mode` do not fight. A
 *   `#!/bin/sh` script with `set -eu` is clean, and a script without it gets
 *   exactly one strict-mode error whose suggestion (`set -eu`, no `pipefail`)
 *   leaves the file clean under the same pack.
 *
 * Fixtures run through the `Linter` with the pack extended from a user entry
 * that carries `files`, as a user's config does.
 *
 * @see ../docs/compat.md
 * @see ../../../design/RULES.md — the `require-strict-mode` and compat pack entries
 */
import { readFileSync } from 'node:fs';
import { Linter } from 'eslint';
import { defineConfig } from 'eslint/config';
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';

const text = String.raw;

/** Hand-written membership shared by the target presets, excluding the Bash opt-in. */
const COMPAT_GATES = [
  'sh/compat/no-append-all-redirect',
  'sh/compat/no-associative-arrays',
  'sh/compat/no-brace-sequence-padding-step',
  'sh/compat/no-case-attributes',
  'sh/compat/no-case-fallthrough',
  'sh/compat/no-case-modification',
  'sh/compat/no-coproc',
  'sh/compat/no-declare-g',
  'sh/compat/no-epoch-variables',
  'sh/compat/no-fd-variable',
  'sh/compat/no-globstar',
  'sh/compat/no-lastpipe-semantics',
  'sh/compat/no-mapfile',
  'sh/compat/no-nameref',
  'sh/compat/no-negative-array-index',
  'sh/compat/no-parameter-transformation',
  'sh/compat/no-pipe-all',
  'sh/compat/no-printf-time-format',
  'sh/compat/no-test-v',
  'sh/compat/no-unicode-escape',
  'sh/compat/no-wait-n',
];

/** Gates every Bash satisfies, so only `posix-portable` has a use for them. */
const POSIX_ONLY_GATES = ['sh/compat/no-double-bracket', 'sh/compat/no-let', 'sh/compat/no-source'];

describe("sh.configs['bash-3.2'] membership and shape (criterion 1)", () => {
  const pack = sh.configs['bash-3.2'];

  it('enables exactly twenty-one compat version gates, all at error', () => {
    expect(pack.rules).toEqual(Object.fromEntries(COMPAT_GATES.map((rule) => [rule, 'error'])));
  });

  it('requires Bash 3.2 support through languageOptions', () => {
    expect(pack.languageOptions).toEqual({ dialect: 'bash', minBashVersion: '3.2' });
  });

  it('is a files-less single object that registers this plugin and selects sh/sh', () => {
    expect(Array.isArray(pack)).toBe(false);
    expect(Object.keys(pack).sort()).toEqual([
      'language',
      'languageOptions',
      'name',
      'plugins',
      'rules',
    ]);
    expect(pack.name).toBe('sh/bash-3.2');
    expect(pack.language).toBe('sh/sh');
    expect(pack.plugins?.sh).toBe(sh);
  });
});

describe("sh.configs['posix-portable'] membership and shape (criterion 1)", () => {
  const pack = sh.configs['posix-portable'];

  it('enables only effective compat gates and the target/shebang consistency check', () => {
    expect(pack.rules).toEqual({
      'sh/shebang-matches-dialect': 'error',
      ...Object.fromEntries([...COMPAT_GATES, ...POSIX_ONLY_GATES].map((rule) => [rule, 'error'])),
    });
  });

  it('selects the posix dialect and sets no minBashVersion', () => {
    expect(pack.languageOptions).toEqual({ dialect: 'posix' });
  });

  it('is a files-less single object that registers this plugin and selects sh/sh', () => {
    expect(Array.isArray(pack)).toBe(false);
    expect(Object.keys(pack).sort()).toEqual([
      'language',
      'languageOptions',
      'name',
      'plugins',
      'rules',
    ]);
    expect(pack.name).toBe('sh/posix-portable');
    expect(pack.language).toBe('sh/sh');
    expect(pack.plugins?.sh).toBe(sh);
  });

  it('does not share its rules record with another preset', () => {
    expect(pack.rules).not.toBe(sh.configs['bash-3.2'].rules);
    expect(pack.rules).not.toBe(sh.configs.recommended.rules);
  });
});

/** Lints `source` as `script.sh` under `recommended` extended by `pack`, applying fixes. */
function lintWithPack(pack: 'bash-3.2' | 'posix-portable', source: string) {
  const config = defineConfig([
    { files: ['**/*.sh'], extends: [sh.configs.recommended, sh.configs[pack]] },
  ]);
  const linter = new Linter();
  return {
    messages: linter.verify(source, config, { filename: 'script.sh' }),
    fixed: linter.verifyAndFix(source, config, { filename: 'script.sh' }),
  };
}

/** The fields a finding is asserted on. */
function summarize(messages: readonly Linter.LintMessage[]) {
  return messages.map(({ ruleId, severity, line, column }) => ({
    ruleId,
    severity,
    line,
    column,
  }));
}

describe('bash-3.2 end to end', () => {
  /** An empty optional argument list is the old-Bash failure this opt-in checks. */
  const emptyArraySource = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'extra=()',
    'run_tool "${extra[@]}"',
    '',
  ].join('\n');

  it('does not enable the empty-array nounset rule implicitly', () => {
    expect(sh.configs['bash-3.2'].rules).not.toHaveProperty('sh/compat/no-nounset-empty-array');
    expect(lintWithPack('bash-3.2', emptyArraySource).messages).toEqual([]);
  });

  it.each([
    { minBashVersion: '3.2', count: 1 },
    { minBashVersion: '4.3', count: 1 },
    { minBashVersion: '4.4', count: 0 },
  ])('honors the explicit opt-in on Bash $minBashVersion', ({ minBashVersion, count }) => {
    const config = defineConfig({
      files: ['**/*.sh'],
      extends: [sh.configs['bash-3.2']],
      languageOptions: { minBashVersion },
      rules: { 'sh/compat/no-nounset-empty-array': 'error' },
    });
    const messages = new Linter().verify(emptyArraySource, config, { filename: 'script.sh' });
    expect(summarize(messages)).toEqual(
      count === 1
        ? [{ ruleId: 'sh/compat/no-nounset-empty-array', severity: 2, line: 4, column: 11 }]
        : [],
    );
  });

  it('reports mapfile, an associative array and ${v,,} in a Bash 3.2 script', () => {
    const source = [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      'mapfile -t lines < input.txt',
      'declare -A seen',
      'name=ABC',
      'echo "${name,,}"',
      '',
    ].join('\n');
    expect(summarize(lintWithPack('bash-3.2', source).messages).map((m) => m.ruleId)).toEqual([
      'sh/compat/no-mapfile',
      'sh/compat/no-associative-arrays',
      'sh/compat/no-case-modification',
    ]);
  });

  it('is silent on a script that sticks to Bash 3.2 features', () => {
    const source = text`#!/usr/bin/env bash
set -euo pipefail
while IFS= read -r line; do
  echo "$line"
done < input.txt
`;
    expect(lintWithPack('bash-3.2', source).messages).toEqual([]);
  });
});

describe('posix-portable and require-strict-mode do not fight (criterion 2)', () => {
  it('a #!/bin/sh script with set -eu is clean', () => {
    const source = '#!/bin/sh\nset -eu\necho ok\n';
    expect(lintWithPack('posix-portable', source).messages).toEqual([]);
  });

  it('a script without strict mode gets one error that asks for set -eu, not pipefail', () => {
    const { messages } = lintWithPack('posix-portable', '#!/bin/sh\necho ok\n');
    expect(summarize(messages)).toEqual([
      { ruleId: 'sh/require-strict-mode', severity: 2, line: 1, column: 1 },
    ]);
    expect(messages[0]?.message).toContain('set -eu');
    expect(messages[0]?.message).not.toContain('pipefail');
  });

  it('inserting the suggested set -eu after the shebang satisfies the pack', () => {
    const source = '#!/bin/sh\necho ok\n';
    const { fixed, messages } = lintWithPack('posix-portable', source);
    expect(fixed.output).toBe(source);
    const edit = messages[0]?.suggestions?.[0]?.fix;
    if (edit === undefined) throw new Error('Expected the strict-mode suggestion');
    const edited = source.slice(0, edit.range[0]) + edit.text + source.slice(edit.range[1]);
    expect(edited).toBe('#!/bin/sh\nset -eu\necho ok\n');
    expect(lintWithPack('posix-portable', edited).messages).toEqual([]);
  });

  it('a bash-ism in a strict #!/bin/sh script is reported by the compat gate alone', () => {
    const source = '#!/bin/sh\nset -eu\nmapfile -t lines < input.txt\n';
    expect(summarize(lintWithPack('posix-portable', source).messages)).toEqual([
      { ruleId: 'sh/compat/no-mapfile', severity: 2, line: 3, column: 1 },
    ]);
  });

  it('the pack still reports a bash shebang under the posix dialect', () => {
    const source = '#!/usr/bin/env bash\nset -eu\necho ok\n';
    expect(summarize(lintWithPack('posix-portable', source).messages).map((m) => m.ruleId)).toEqual(
      ['sh/shebang-matches-dialect'],
    );
  });
});

/**
 * The sentence that introduces `posix-portable` in a markdown file: from its
 * bullet to the first full stop followed by whitespace, with lines joined.
 */
function introducingSentence(relativePath: string): string {
  const markdown = readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const start = markdown.indexOf("- **`sh.configs['posix-portable']`**");
  expect(start, relativePath).toBeGreaterThanOrEqual(0);
  const sentence = /^.*?\.(?=\s)/su.exec(markdown.slice(start))?.[0] ?? '';
  return sentence.replace(/\s+/gu, ' ');
}

describe('the sentence introducing posix-portable says what it does and does not check (issue #210)', () => {
  it.each(['../docs/compat.md', '../../eslint-sh/README.md'])('%s', (relativePath) => {
    const sentence = introducingSentence(relativePath);
    expect(sentence).toContain('on dash');
    expect(sentence).toContain('but not `local`, `echo -e`');
    expect(sentence).toContain('does not prove a script runs under every POSIX `sh`');
  });
});

/** The hand-written target contract excludes policy and inert compatibility checks. */
describe('target presets contain only target-dependent findings', () => {
  const allowed = new Set([...COMPAT_GATES, ...POSIX_ONLY_GATES, 'sh/shebang-matches-dialect']);
  it.each(['bash-3.2', 'posix-portable'] as const)(
    '%s stays within the target-rule allowlist',
    (target) => {
      for (const rule of Object.keys(sh.configs[target].rules ?? {})) {
        expect(allowed.has(rule), rule).toBe(true);
      }
    },
  );
  it('posix-portable alone imposes no missing strict-mode policy', () => {
    const config = defineConfig({ files: ['**/*.sh'], extends: [sh.configs['posix-portable']] });
    expect(new Linter().verify('#!/bin/sh\necho ok\n', config, { filename: 'script.sh' })).toEqual(
      [],
    );
  });
});
