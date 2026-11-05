/**
 * A file too deep to lint fails on its own: the rest of the ESLint run still
 * happens. Before this, a file with about 500 `elif` branches threw
 * `ShAnalyzeMaxDepthError` from a rule, which ESLint rethrows, so later files
 * were never linted. Runs the real `ESLint` class over real files, because
 * that rethrow is what ends a run.
 *
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#-eslintlintfilespatterns
 * @see ../src/language/shell-language.ts
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { beforeEach, describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';

const ALL_RULES = Object.fromEntries(
  Object.keys(shPlugin.rules).map((name) => [`sh/${name}`, 'error' as const]),
);

/** Both are inside the parser guard's limits, and past analysis's 500 levels. */
const PAST_ANALYSIS = `if a; then b; ${'elif c; then d; '.repeat(495)}else ${'{ '.repeat(10)}e; ${'}; '.repeat(10)}fi\n`;

const ANALYSIS_MESSAGE =
  "Parsing error: This file nests too deeply for eslint-sh's command analysis: it passes 500 levels, with each `elif` counting as one. eslint-sh refuses to lint it rather than report on only part of it. Reduce the nesting, for example by turning a long `elif` chain into a `case`, or by moving inner parts into functions.";

const CHAIN_MESSAGE =
  "Parsing error: This file nests too deeply for the shell parser: one chain passes 500 links here (arithmetic operators, `elif` branches, `!`, `time` or `coproc` prefixes, or function headers with no body of their own). eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Split the chain, for example into several statements or a `case`.";

let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'eslint-sh-depth-'));
});

/** Lints `a-deep.sh` holding `deep`, then `b-after.sh` holding `eval x`. */
async function lintDeepThenAfter(deep: string, rules: Record<string, 'error'>) {
  writeFileSync(join(cwd, 'a-deep.sh'), deep);
  writeFileSync(join(cwd, 'b-after.sh'), 'eval x\n');
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ['**/*.sh'], plugins: { sh: shPlugin }, language: 'sh/sh', rules },
    ] as ESLint.Options['overrideConfig'],
  });
  const results = await eslint.lintFiles(['*.sh']);
  return Object.fromEntries(
    results.map((result) => [
      result.filePath.slice(cwd.length + 1),
      result.messages.map(({ fatal, message, ruleId }) => ({ fatal, message, ruleId })),
    ]),
  );
}

describe('a file too deep to lint does not end the run', () => {
  it('past what command analysis takes: that file gets a fatal message, the next file its finding', async () => {
    const byFile = await lintDeepThenAfter(PAST_ANALYSIS, ALL_RULES);
    expect(byFile['a-deep.sh']).toEqual([{ fatal: true, message: ANALYSIS_MESSAGE, ruleId: null }]);
    expect(byFile['b-after.sh'].map(({ ruleId }) => ruleId)).toContain('sh/no-eval');
  }, 60_000);

  it('600 `elif` branches: refused by the guard, and the next file still gets its finding', async () => {
    const deep = `if a; then b; ${'elif c; then d; '.repeat(600)}fi\n`;
    const byFile = await lintDeepThenAfter(deep, ALL_RULES);
    expect(byFile['a-deep.sh']).toEqual([{ fatal: true, message: CHAIN_MESSAGE, ruleId: null }]);
    expect(byFile['b-after.sh'].map(({ ruleId }) => ruleId)).toContain('sh/no-eval');
  }, 60_000);

  it('the same whichever rules are on: a rule that never analyzes commands changes nothing', async () => {
    const byFile = await lintDeepThenAfter(PAST_ANALYSIS, { 'sh/no-eval': 'error' });
    expect(byFile['a-deep.sh']).toEqual([{ fatal: true, message: ANALYSIS_MESSAGE, ruleId: null }]);
    expect(byFile['b-after.sh'].map(({ ruleId }) => ruleId)).toEqual(['sh/no-eval']);
  }, 60_000);

  it('negative: 495 branches with no extra nesting lint normally', async () => {
    const deep = `if a; then b; ${'elif c; then d; '.repeat(495)}fi\n`;
    const byFile = await lintDeepThenAfter(deep, { 'sh/no-eval': 'error' });
    expect(byFile['a-deep.sh']).toEqual([]);
    expect(byFile['b-after.sh'].map(({ ruleId }) => ruleId)).toEqual(['sh/no-eval']);
  }, 60_000);
});
