/**
 * The fix-quality checks of the corpus soak (issue #199): three questions the
 * soak's own parser cannot answer about an autofix or suggestion, because the
 * parser that produced the fix would also be the one judging it.
 *
 * 1. Does a real shell still accept the file? (`syntaxAccepts`)
 * 2. Is `--fix` stable, so that a second run changes nothing and reveals no
 *    fixable finding the first run left behind? (`idempotenceViolations`)
 * 3. When several rules edit overlapping or adjacent text, does `--fix` keep
 *    every character the fixes did not touch, and add no more than the fixes
 *    insert? (`conflictViolations`)
 *
 * The functions here are pure (apart from running the shell) and take plain
 * data, so `fix-checks.test.mjs` can pin each with hand-written fixtures; the
 * soak (`soak.mjs`) only decides what to feed them.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename } from 'node:path';

const BOM = '﻿';

/**
 * `text` with one ESLint edit (`{ range, text }`) applied. ESLint's ranges
 * count the file without its byte-order mark, so a leading BOM is set aside
 * for the edit and put back.
 */
export function applyEdit(text, edit) {
  const hasBom = text.startsWith(BOM);
  const body = hasBom ? text.slice(1) : text;
  const edited = body.slice(0, edit.range[0]) + edit.text + body.slice(edit.range[1]);
  return hasBom ? BOM + edited : edited;
}

/** The shell named by `nameOrPath`, resolved on `PATH`, or undefined when there is none. */
function resolveExecutable(nameOrPath) {
  try {
    const found = execFileSync('sh', ['-c', 'command -v -- "$1"', 'sh', nameOrPath], {
      encoding: 'utf8',
    }).trim();
    return found === '' ? undefined : found;
  } catch {
    return undefined;
  }
}

/**
 * Identifies the shell a run used, so a result can be tied to the exact
 * program that produced it: the path asked for, the file it resolves to, and
 * a version. A shell that prints its version with `--version` (bash) is asked;
 * one that does not (dash) is looked up in the Debian package database, and
 * reported as unknown when that has no answer either. Returns undefined when
 * the shell cannot be found.
 */
export function describeShell(nameOrPath) {
  const path = resolveExecutable(nameOrPath);
  if (path === undefined) return undefined;
  const realPath = realpathSync(path);
  const run = (cmd, args) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return undefined;
    }
  };
  const first = run(path, ['--version'])?.split('\n')[0]?.trim();
  if (first) return { path, realPath, version: first };
  const dpkg = run('dpkg-query', ['-W', '-f=${Version}', basename(realPath)]);
  return {
    path,
    realPath,
    version: dpkg
      ? `${basename(realPath)} ${dpkg} (dpkg)`
      : `${basename(realPath)} (version unknown)`,
  };
}

/**
 * Whether `shell` (a path) accepts `text` as syntactically valid: `shell -n`
 * reads the script from standard input and runs nothing. The environment is
 * reduced to `PATH` and a UTF-8 locale, so a result does not depend on the
 * caller's shell options. Returns `{ ok, error }`, with the shell's first
 * line of complaint when it rejects.
 */
export function syntaxAccepts(shell, text) {
  const result = spawnSync(shell, ['-n'], {
    input: text,
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C.UTF-8' },
    maxBuffer: 1 << 24,
  });
  if (result.error) throw result.error;
  if (result.status === 0) return { ok: true };
  const error = (result.stderr ?? '').split('\n').find((line) => line.trim() !== '') ?? '';
  return { ok: false, error: error.slice(0, 300) };
}

/**
 * Checks that `--fix` is stable. `first` is the result of `--fix` on the
 * original file and `second` the result of `--fix` on `first`'s output (each
 * `{ fixed, output, messages }`, as `Linter#verifyAndFix` returns). Returns
 * the violations, none when the file is stable:
 *
 * - `changed-on-second-pass`: the second run produced different text.
 * - `new-fixable-finding`: a finding with a fix remains after the second run
 *   that the first run did not leave (compared as rule and message, counted).
 * - `unsettled-fixable-finding`: a fixable finding remains after the first
 *   run itself, so `--fix` stopped (at ESLint's pass limit, or on a fix that
 *   changes nothing) with a fix still on offer.
 */
export function idempotenceViolations(first, second) {
  const violations = [];
  const fixable = (result) =>
    result.messages.filter((m) => m.fix !== undefined && m.ruleId !== null);
  const key = (m) => `${m.ruleId}\u0000${m.message}`;
  if (second.output !== first.output) {
    violations.push({ kind: 'changed-on-second-pass' });
  }
  const remaining = new Map();
  for (const m of fixable(first)) remaining.set(key(m), (remaining.get(key(m)) ?? 0) + 1);
  for (const m of fixable(first)) {
    violations.push({
      kind: 'unsettled-fixable-finding',
      ruleId: m.ruleId,
      line: m.line,
      column: m.column,
    });
  }
  for (const m of fixable(second)) {
    const left = remaining.get(key(m)) ?? 0;
    if (left > 0) remaining.set(key(m), left - 1);
    else violations.push({ kind: 'new-fixable-finding', ruleId: m.ruleId, line: m.line });
  }
  return violations;
}

/**
 * Groups edits that overlap or abut. Each edit is `{ range: [start, end], text,
 * ruleId }`; two edits belong together when their closed ranges meet
 * (`a.start <= b.end && b.start <= a.end`), directly or through a chain, so two
 * insertions at one offset, and a deletion next to an insertion, conflict as
 * well as two edits over the same characters. Returns only the groups of two
 * or more, each as `{ start, end, edits }`, in source order.
 */
export function conflictGroups(edits) {
  const sorted = [...edits].sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
  const groups = [];
  let current;
  for (const edit of sorted) {
    if (current !== undefined && edit.range[0] <= current.end) {
      current.edits.push(edit);
      current.end = Math.max(current.end, edit.range[1]);
    } else {
      current = { start: edit.range[0], end: edit.range[1], edits: [edit] };
      groups.push(current);
    }
  }
  return groups.filter((g) => g.edits.length > 1);
}

/** Whether `needle` is a subsequence of `haystack` (its characters in order, gaps allowed). */
function isSubsequence(needle, haystack) {
  let at = 0;
  for (let i = 0; i < haystack.length && at < needle.length; i++) {
    if (haystack[i] === needle[at]) at++;
  }
  return at === needle.length;
}

/**
 * The conflict check. `text` is the original file, `edits` every edit the
 * rules offer on it in one lint pass (the same shape `conflictGroups` takes),
 * and `output` the complete `--fix` result.
 *
 * Applying each edit alone changes only its own range: it removes the text in
 * `range` and inserts `text`. So whatever `--fix` does, taking all of them
 * together:
 *
 * - **lost text**: the characters of `text` that lie in no edit's range
 *   ("survivors") must all still be in `output`, in their order;
 * - **duplicated text**: `output` may not be longer than the survivors plus
 *   everything the edits insert, since each edit applied once adds at most
 *   its own `text`.
 *
 * Only a file with a conflict group is checked: without one ESLint applies
 * every edit once, and these properties are ESLint's own. Returns the
 * violations (`kind: 'lost-text' | 'duplicated-text'`), each naming the
 * rules in the first conflict group.
 */
export function conflictViolations(text, edits, output) {
  const groups = conflictGroups(edits);
  if (groups.length === 0) return [];
  const hasBom = text.startsWith(BOM);
  const body = hasBom ? text.slice(1) : text;
  const result = hasBom && output.startsWith(BOM) ? output.slice(1) : output;

  // The union of all ranges, merged, so survivors are taken once.
  const ranges = [...edits]
    .map((e) => e.range)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .reduce((merged, [start, end]) => {
      const last = merged.at(-1);
      if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
      return merged;
    }, []);
  let survivors = '';
  let from = 0;
  for (const [start, end] of ranges) {
    survivors += body.slice(from, start);
    from = Math.max(from, end);
  }
  survivors += body.slice(from);
  const inserted = edits.reduce((sum, e) => sum + e.text.length, 0);

  const group = groups[0];
  const where = {
    rules: [...new Set(group.edits.map((e) => e.ruleId))].sort(),
    range: [group.start, group.end],
  };
  const violations = [];
  if (!isSubsequence(survivors, result)) violations.push({ kind: 'lost-text', ...where });
  if (result.length > survivors.length + inserted) {
    violations.push({ kind: 'duplicated-text', ...where });
  }
  return violations;
}
