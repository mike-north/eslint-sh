/** Real shell source exercises parsing, analysis, and rules through ESLint. */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const probe = join(dirname(fileURLToPath(import.meta.url)), 'real-long-chain-probe.mjs');

/** Isolate stack exhaustion and bound the time spent linting each source. */
function lint(shape: string): unknown {
  const result = spawnSync(process.execPath, [probe, shape], { encoding: 'utf8', timeout: 90_000 });
  if (result.status !== 0) throw new Error(`probe failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

it.each(['and', 'arithmetic'])(
  'lints a real 10,000-link %s chain',
  (shape) => {
    expect(lint(shape)).toEqual([]);
  },
  120_000,
);

it('reports eval at the beginning of a real 10,000-link list', () => {
  // The rule reports the whole `eval x` command: columns 1 through 6, end exclusive.
  expect(lint('report')).toMatchObject([
    {
      ruleId: 'sh/no-eval',
      messageId: 'noEval',
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 7,
      message:
        '`eval` runs text as shell code at run time, so the code it executes cannot be statically reviewed. Write the commands directly instead.',
    },
  ]);
}, 120_000);
