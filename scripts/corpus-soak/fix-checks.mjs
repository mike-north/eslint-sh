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
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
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
 * Identifies the shell a run used, so a result can be tied to the program
 * that produced it: the path asked for, the file it resolves to, a SHA-256
 * of that file, and a version. A shell that prints its version with
 * `--version` (bash) is asked; one that does not (dash) is looked up in the
 * Debian package database, and on a system without that (or without the
 * package) the version is `unknown`. The path and hash always identify the
 * binary, so an unknown version does not leave the run anonymous. `run`
 * executes a command and returns its standard output or undefined; tests
 * replace it. Returns undefined when the shell cannot be found.
 */
export function describeShell(nameOrPath, run = runForOutput) {
  const path = resolveExecutable(nameOrPath);
  if (path === undefined) return undefined;
  const realPath = realpathSync(path);
  const sha256 = createHash('sha256').update(readFileSync(realPath)).digest('hex');
  const first = run(path, ['--version'])?.split('\n')[0]?.trim();
  if (first) return { path, realPath, sha256, version: first };
  const dpkg = run('dpkg-query', ['-W', '-f=${Version}', basename(realPath)]);
  return {
    path,
    realPath,
    sha256,
    version: dpkg ? `${basename(realPath)} ${dpkg} (dpkg)` : 'unknown',
  };
}

/** Runs `cmd` and returns its standard output, or undefined if it fails. */
function runForOutput(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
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
 *   `rules` lists the rules whose fixes it applied: the fixable findings
 *   that remained on `first`'s output, which is the second run's first pass.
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
    const rules = [...new Set(fixable(first).map((m) => m.ruleId))].sort();
    violations.push({ kind: 'changed-on-second-pass', rules });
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

/** The edits in `edits` once each: two with the same range and text are one fix offered twice. */
function distinctEdits(edits) {
  const seen = new Map();
  for (const e of edits) seen.set(`${e.range[0]}:${e.range[1]}:${e.text}`, e);
  return [...seen.values()];
}

/** The most edits in one conflict group that the subset search will enumerate. */
const MAX_GROUP_EDITS = 14;

/** Every ordering of `items` (they are few: edits inserting at one offset). */
function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

/**
 * Every text the region `[start, end)` of `body` can become by applying a
 * subset of `edits` (all inside the region) that do not overlap one another.
 * Edits that merely abut, or insert at one offset, can all be applied; the
 * order of insertions at one offset is free, so each order is an outcome.
 */
function regionOutcomes(body, start, end, edits) {
  const outcomes = new Set();
  const sorted = [...edits].sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
  for (let mask = 0; mask < 1 << sorted.length; mask++) {
    const chosen = sorted.filter((_, i) => mask & (1 << i));
    const compatible = chosen.every((e, i) => i === 0 || chosen[i - 1].range[1] <= e.range[0]);
    if (!compatible) continue;
    // Runs of edits at one offset (zero-width, so they all start where the run does).
    const runs = [];
    for (const e of chosen) {
      const last = runs.at(-1);
      if (
        last &&
        e.range[0] === last[0].range[0] &&
        e.range[1] === e.range[0] &&
        last[0].range[1] === last[0].range[0]
      ) {
        last.push(e);
      } else runs.push([e]);
    }
    const orders = runs.map((run) => (run.length <= 6 ? permutations(run) : [run]));
    const build = (k, acc) => {
      if (k === orders.length) return [acc];
      return orders[k].flatMap((order) => {
        let text = acc.text;
        let at = acc.at;
        for (const e of order) {
          text += body.slice(at, e.range[0]) + e.text;
          at = e.range[1];
        }
        return build(k + 1, { text, at });
      });
    };
    for (const { text, at } of build(0, { text: '', at: start })) {
      outcomes.add(text + body.slice(at, end));
    }
  }
  return outcomes;
}

/**
 * Whether `result` equals `body` with some pairwise non-overlapping subset of
 * `edits` applied. Edits are taken group by group (see `conflictGroups`, with
 * lone edits as groups of one); each group's region has a set of possible
 * outcomes (`regionOutcomes`) and the search walks `result` left to right
 * matching one outcome per group, with the text between groups unchanged.
 * Returns `{ ok: true }`, or `{ ok: false, group }` naming the group the
 * match got stuck at, or `{ ok: null }` when a group is too large to search.
 */
function consistentWithSubset(body, edits, result) {
  const all = [];
  for (const e of distinctEdits(edits).sort(
    (a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1],
  )) {
    const last = all.at(-1);
    if (last && e.range[0] <= last.end) {
      last.edits.push(e);
      last.end = Math.max(last.end, e.range[1]);
    } else all.push({ start: e.range[0], end: e.range[1], edits: [e] });
  }
  if (all.some((g) => g.edits.length > MAX_GROUP_EDITS)) return { ok: null };
  let stuck = 0;
  const walk = (index, from, at) => {
    if (index === all.length) return body.slice(from) === result.slice(at);
    const g = all[index];
    const gap = body.slice(from, g.start);
    if (!result.startsWith(gap, at)) return false;
    stuck = Math.max(stuck, index);
    for (const outcome of regionOutcomes(body, g.start, g.end, g.edits)) {
      if (
        result.startsWith(outcome, at + gap.length) &&
        walk(index + 1, g.end, at + gap.length + outcome.length)
      ) {
        return true;
      }
    }
    return false;
  };
  return walk(0, 0, 0) ? { ok: true } : { ok: false, group: all[stuck] };
}

/**
 * The conflict check. `text` is the original file, `edits` every edit the
 * rules offer on it in one lint pass (the same shape `conflictGroups` takes),
 * and `output` the complete `--fix` result.
 *
 * Applying each edit alone changes only its own range: it removes the text in
 * `range` and inserts `text`. So whatever `--fix` does with them together:
 *
 * - **consistent**: `output` must equal `text` with some subset of the edits
 *   applied, the edits in it pairwise non-overlapping (abutting is fine). A
 *   fix may be dropped, because its rule stopped reporting once another fix
 *   landed; it may not be half-applied, merged with a neighbour's or applied
 *   twice;
 * - **lost text** (diagnosis): the characters of `text` in no edit's range
 *   ("survivors") must all be in `output`, in order;
 * - **duplicated text** (diagnosis): `output` may not be longer than the
 *   survivors plus, for each edit, the longer of its
 *   text and the text of its range (applied, it adds its text; dropped, it
 *   leaves its range).
 *
 * Only a file with a conflict group is checked: without one ESLint applies
 * every edit once, and these properties are ESLint's own. Returns the
 * violations (`kind: 'not-a-subset-application' | 'lost-text' |
 * 'duplicated-text'`), each naming the rules and range of the first conflict
 * group, or, for `not-a-subset-application`, of the group where no outcome
 * matched.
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
  // An edit that is applied adds its text; one that is not leaves the text of its range.
  const inserted = edits.reduce(
    (sum, e) => sum + Math.max(e.text.length, e.range[1] - e.range[0]),
    0,
  );

  const describe = (group) => ({
    rules: [...new Set(group.edits.map((e) => e.ruleId))].sort(),
    range: [group.start, group.end],
  });
  const violations = [];
  const consistent = consistentWithSubset(body, edits, result);
  if (consistent.ok === false) {
    const stuck = consistent.group;
    const at = groups.find((g) => g.start <= stuck.end && stuck.start <= g.end) ?? groups[0];
    violations.push({ kind: 'not-a-subset-application', ...describe(at) });
  }
  if (!isSubsequence(survivors, result)) {
    violations.push({ kind: 'lost-text', ...describe(groups[0]) });
  }
  if (result.length > survivors.length + inserted) {
    violations.push({ kind: 'duplicated-text', ...describe(groups[0]) });
  }
  return violations;
}
