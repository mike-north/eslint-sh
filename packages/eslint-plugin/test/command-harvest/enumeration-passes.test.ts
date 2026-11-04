/**
 * The command harvest shares the file's command-site index (issue #181
 * review): with `no-undeclared-commands` and `no-unused-declarations` both on,
 * alongside every other command rule of `agent-authored`, a lint run calls
 * `enumerateCommands` exactly once per file.
 *
 * `enumerateCommands` is wrapped in a counting spy for this file. The spy
 * replaces the `sh-ast/analyze` module for everything this test loads,
 * including `@eslint-sh/ast-services`; the first test proves that, so a
 * harvest that went back to enumerating on its own could not hide from the
 * count.
 */
import { harvestFileCommands } from '@eslint-sh/ast-services';
import { Linter } from 'eslint';
import { parseSync } from 'sh-ast';
import { enumerateCommands } from 'sh-ast/analyze';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import shPlugin, { commentPragma } from '../../src/index.js';

vi.mock('sh-ast/analyze', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sh-ast/analyze')>();
  return { ...actual, enumerateCommands: vi.fn(actual.enumerateCommands) };
});

/** The counting spy installed by `vi.mock` above. */
const enumerate = vi.mocked(enumerateCommands);

/**
 * Files that run commands directly, through wrappers and inside `$(…)`. `c.sh` declares nothing,
 * so both of its commands are undeclared; `d.sh` declares `wget` and never runs it.
 */
const FILES: Readonly<Record<string, string>> = {
  'a.sh': '#!/bin/bash\n# uses: jq\nset -euo pipefail\njq . "$(mktemp)"\n',
  'b.sh': '#!/bin/bash\n# uses: curl\nset -euo pipefail\nsudo -u x curl -s https://x\n',
  'c.sh': '#!/bin/bash\nset -euo pipefail\nf() { git status; }\nf\nrsync -a . x\n',
  'd.sh': '#!/bin/bash\n# uses: jq wget\nset -euo pipefail\njq .\n',
};

/** Lints every file in `FILES` with `agent-authored` and the comment-pragma convention. */
function lintAll(): Linter.LintMessage[][] {
  const linter = new Linter();
  const config = [
    {
      files: ['**/*.sh'],
      ...shPlugin.configs['agent-authored'],
      settings: { sh: { declarationConvention: commentPragma } },
    },
  ];
  return Object.entries(FILES).map(([filename, text]) => linter.verify(text, config, { filename }));
}

beforeEach(() => {
  enumerate.mockClear();
});

describe('enumerateCommands passes per linted file', () => {
  it('the spy also counts passes made inside @eslint-sh/ast-services', () => {
    harvestFileCommands(parseSync('jq .\n'));
    expect(enumerate).toHaveBeenCalledTimes(1);
  });

  it('is one per file with both harvest rules and the rest of agent-authored on', () => {
    const results = lintAll();
    // Both harvest rules ran and reported (see FILES).
    const reported = (index: number, ruleId: string): number =>
      results[index]?.filter((message) => message.ruleId === ruleId).length ?? 0;
    expect(reported(2, 'sh/no-undeclared-commands')).toBe(2);
    expect(reported(3, 'sh/no-unused-declarations')).toBe(1);
    expect(enumerate).toHaveBeenCalledTimes(Object.keys(FILES).length);
    const roots = enumerate.mock.calls.map(([root]) => root);
    expect(new Set(roots).size).toBe(Object.keys(FILES).length);
  });
});
