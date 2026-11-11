/**
 * Compare mode for the corpus soak (issue #196).
 *
 * Reads two `results.json` files written by `soak.mjs` and reports what
 * differs between the runs: findings added and removed per config and rule,
 * and changes in parse failures, crashes, fix-safety failures, CRLF
 * mismatches and (for runs made with `--fix-checks`) real-shell rejections,
 * idempotence violations and conflicting-fix violations. A parser upgrade can change findings on unchanged input, and
 * this is the instrument that shows it (docs/maintaining/PARSER-UPGRADE-PLAYBOOK.md).
 *
 * Usage (through the soak entry point or directly):
 *
 *   pnpm soak:corpus compare BEFORE/results.json AFTER/results.json
 *
 * Exits 0 when the runs match, 1 when anything differs, 2 on a usage or
 * input error (including a file that is not a soak `results.json`), so that
 * 1 always means "the runs differ" and nothing else.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * The record categories compared, each with the fields that identify one
 * record. Identity deliberately excludes anything that varies between runs
 * on the same input (absolute paths, stack traces, worker scheduling), and
 * ordering never matters: records are compared as multisets.
 */
const CATEGORIES = {
  findings: {
    label: 'findings',
    // `fix` and `suggestions` are part of a finding's identity: a parser
    // change that loses an autofix leaves the finding in place and must
    // still be reported.
    key: (r) => [
      r.run,
      r.ruleId,
      r.path,
      r.line,
      r.column,
      r.endLine,
      r.endColumn,
      r.message,
      r.fix,
      r.suggestions,
    ],
  },
  parseFailures: {
    label: 'parse failures',
    key: (r) => [r.run, r.path, r.inScope, r.line, r.message],
  },
  crashes: {
    label: 'crashes',
    // The first line names the failure; the rest is a stack that embeds
    // machine-specific paths and line numbers.
    key: (r) => [r.run, r.path, r.crlf === true, firstLine(r.message)],
  },
  fixFailures: {
    label: 'fix-safety failures',
    key: (r) => [r.run, r.ruleId, r.path, r.kind, r.line, r.column],
  },
  crlfMismatches: {
    label: 'CRLF mismatches',
    key: (r) => [r.run, r.ruleId, r.path, r.kind, r.line, r.column, r.message],
  },
  // The three below are written only by a run with `--fix-checks`; see `fixChecksRan`.
  shellFailures: {
    label: 'real-shell rejections',
    fixChecks: true,
    key: (r) => [r.run, r.shell, r.ruleId, r.path, r.kind, r.line, r.column, firstLine(r.error)],
  },
  idempotenceFailures: {
    label: 'idempotence violations',
    fixChecks: true,
    key: (r) => [r.run, r.path, r.kind, r.ruleId, r.rules, r.line, r.column],
  },
  conflictFailures: {
    label: 'conflicting-fix violations',
    fixChecks: true,
    key: (r) => [r.run, r.path, r.kind, r.rules, r.range],
  },
};

/**
 * Whether a run asked the fix checks (`--fix-checks`): it records the shells
 * it used. A run that did not, including one written before the checks
 * existed, has no failure lists to compare, and an empty list there would
 * claim a clean result nobody looked for.
 */
const fixChecksRan = (value) => isObject(value.shells);

/** Thrown when a results value is not shaped like the soak's `results.json`. */
class ResultsShapeError extends Error {}

/** Whether `value` is a non-null, non-array object. */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Checks that `value` has the shape `soak.mjs` writes: a `projects` array of
 * named, pinned projects and an array of records for every category, each
 * with the fields its identity reads. A value that fails would otherwise
 * compare as "equal" (an empty object) or throw an unrelated error, and a
 * comparison must never report a verdict on input it cannot read. `label`
 * names the input in the error.
 */
export function validateResults(value, label) {
  const fail = (what) => {
    throw new ResultsShapeError(`${label}: ${what}`);
  };
  if (!isObject(value)) fail('expected a JSON object');
  if (!Array.isArray(value.projects)) fail('"projects" must be an array');
  value.projects.forEach((p, i) => {
    if (!isObject(p) || typeof p.name !== 'string' || typeof p.commit !== 'string') {
      fail(`"projects[${i}]" must have a string "name" and "commit"`);
    }
  });
  const ran = fixChecksRan(value);
  for (const [category, { label: what, fixChecks }] of Object.entries(CATEGORIES)) {
    const records = value[category];
    if (fixChecks && !ran && records === undefined) continue;
    if (!Array.isArray(records)) fail(`"${category}" (${what}) must be an array`);
    records.forEach((r, i) => {
      if (!isObject(r)) fail(`"${category}[${i}]" must be an object`);
      for (const field of ['run', 'path']) {
        if (typeof r[field] !== 'string') fail(`"${category}[${i}]" needs a string "${field}"`);
      }
      const needsRule = category === 'findings' || category === 'fixFailures';
      if (needsRule && typeof r.ruleId !== 'string') {
        fail(`"${category}[${i}]" needs a string "ruleId"`);
      }
      if (category === 'findings') {
        if (typeof r.fix !== 'boolean') fail(`"${category}[${i}]" needs a boolean "fix"`);
        if (!Number.isInteger(r.suggestions)) {
          fail(`"${category}[${i}]" needs an integer "suggestions"`);
        }
      }
    });
  }
}

/** The first line of `text`: the part of an error message that is stable across machines. */
function firstLine(text) {
  return String(text ?? '').split('\n', 1)[0];
}

/** A stable string identity for a record's key fields. */
function identity(fields) {
  return JSON.stringify(fields);
}

/**
 * `records` as a map from identity to `{ record, count }`, so duplicates
 * (the same finding twice) are compared by multiplicity, not collapsed.
 */
function tally(records, category) {
  const map = new Map();
  for (const record of records ?? []) {
    const id = identity(CATEGORIES[category].key(record));
    const entry = map.get(id);
    if (entry) entry.count++;
    else map.set(id, { record, count: 1 });
  }
  return map;
}

/** Orders records by file, then line, then column, then message, independent of input order. */
function byPlace(a, b) {
  return (
    a.path.localeCompare(b.path) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.column ?? 0) - (b.column ?? 0) ||
    String(a.message ?? '').localeCompare(String(b.message ?? ''))
  );
}

/**
 * The records present more times in `after` than in `before` (`added`) and
 * fewer times (`removed`), each repeated by the difference in count.
 */
function multisetDiff(before, after) {
  const added = [];
  const removed = [];
  for (const [id, entry] of after) {
    const had = before.get(id)?.count ?? 0;
    for (let i = had; i < entry.count; i++) added.push(entry.record);
  }
  for (const [id, entry] of before) {
    const has = after.get(id)?.count ?? 0;
    for (let i = has; i < entry.count; i++) removed.push(entry.record);
  }
  return { added: added.sort(byPlace), removed: removed.sort(byPlace) };
}

/** The group a record is reported under: its config (`run`) and, for findings, its rule. */
function groupOf(category, record) {
  const config = record.run ?? '(none)';
  return category === 'findings' || category === 'fixFailures' || category === 'shellFailures'
    ? { config, rule: record.ruleId ?? '(none)' }
    : { config, rule: undefined };
}

/**
 * Compares two parsed `results.json` values.
 *
 * Returns `{ equal, corpus, checks, groups }`. `corpus` lists differences in the
 * pinned projects or file counts (a comparison across different corpora is
 * not a parser comparison, so any such difference is reported). `groups` is
 * one entry per category, config and rule that differs, with its `added` and
 * `removed` records, ordered by category, config, then rule.
 */
export function compareResults(before, after) {
  validateResults(before, 'first results');
  validateResults(after, 'second results');
  const corpus = [];
  const pins = (r) => new Map((r.projects ?? []).map((p) => [p.name, p]));
  const beforePins = pins(before);
  const afterPins = pins(after);
  for (const name of [...new Set([...beforePins.keys(), ...afterPins.keys()])].sort()) {
    const b = beforePins.get(name);
    const a = afterPins.get(name);
    if (!b) corpus.push(`project ${name} only in the second run`);
    else if (!a) corpus.push(`project ${name} only in the first run`);
    else {
      if (b.commit !== a.commit) corpus.push(`project ${name}: commit ${b.commit} → ${a.commit}`);
      if (b.files !== a.files) corpus.push(`project ${name}: ${b.files} → ${a.files} files`);
    }
  }

  // The fix-check failure lists mean something only if both runs asked.
  const beforeRan = fixChecksRan(before);
  const afterRan = fixChecksRan(after);
  const checks = [];
  if (beforeRan !== afterRan) {
    checks.push(
      `fix checks (--fix-checks) ran only in the ${beforeRan ? 'first' : 'second'} run, so its real-shell, idempotence and conflict results are not compared`,
    );
  } else if (beforeRan) {
    for (const name of ['bash', 'sh']) {
      const b = before.shells[name];
      const a = after.shells[name];
      if (JSON.stringify(b) !== JSON.stringify(a)) {
        const show = (x) => (x ? `${x.realPath} ${x.version} ${x.sha256 ?? ''}`.trim() : 'none');
        checks.push(`${name} shell differs: ${show(b)} → ${show(a)}`);
      }
    }
  }

  const groups = [];
  for (const category of Object.keys(CATEGORIES)) {
    if (CATEGORIES[category].fixChecks && !(beforeRan && afterRan)) continue;
    const diff = multisetDiff(tally(before[category], category), tally(after[category], category));
    const buckets = new Map();
    const bucket = (record, side) => {
      const { config, rule } = groupOf(category, record);
      const id = identity([config, rule]);
      if (!buckets.has(id)) buckets.set(id, { category, config, rule, added: [], removed: [] });
      buckets.get(id)[side].push(record);
    };
    diff.added.forEach((r) => bucket(r, 'added'));
    diff.removed.forEach((r) => bucket(r, 'removed'));
    groups.push(
      ...[...buckets.values()].sort(
        (a, b) =>
          a.config.localeCompare(b.config) ||
          String(a.rule ?? '').localeCompare(String(b.rule ?? '')),
      ),
    );
  }
  return {
    equal: corpus.length === 0 && checks.length === 0 && groups.length === 0,
    corpus,
    checks,
    groups,
  };
}

/** One record as a line of the report: `path:line` plus what distinguishes it. */
function describe(category, record) {
  const where = `${record.path}:${record.line ?? '?'}`;
  switch (category) {
    case 'findings':
      return `${where}:${record.column} ${record.message} [fix: ${record.fix ? 'yes' : 'no'}, suggestions: ${record.suggestions}]`;
    case 'crashes':
      return `${record.path} ${firstLine(record.message)}`;
    case 'fixFailures':
      return `${where} ${record.kind}`;
    case 'shellFailures':
      return `${where} ${record.shell} rejects the ${record.kind}: ${firstLine(record.error)}`;
    case 'idempotenceFailures':
      return `${where} ${record.kind}${record.rules ? ` (${record.rules.join(', ')})` : ''}${record.ruleId ? ` ${record.ruleId}` : ''}`;
    case 'conflictFailures':
      return `${where} ${record.kind} (${record.rules.join(', ')}) at ${record.range.join('-')}`;
    default:
      return `${where} ${record.message ?? record.kind ?? ''}`.trimEnd();
  }
}

/** The comparison as a plain-text report; "the runs match" when nothing differs. */
export function formatReport(comparison) {
  if (comparison.equal) return 'the runs match\n';
  const lines = [];
  if (comparison.corpus.length > 0) {
    lines.push('corpus differs (the runs are not comparable as a parser comparison):');
    for (const c of comparison.corpus) lines.push(`  ${c}`);
    lines.push('');
  }
  if (comparison.checks.length > 0) {
    lines.push('fix checks differ:');
    for (const c of comparison.checks) lines.push(`  ${c}`);
    lines.push('');
  }
  for (const group of comparison.groups) {
    const { label } = CATEGORIES[group.category];
    const subject = group.rule === undefined ? label : `${label} for ${group.rule}`;
    lines.push(`[${group.config}] ${subject}: +${group.added.length} -${group.removed.length}`);
    for (const r of group.added) lines.push(`  + ${describe(group.category, r)}`);
    for (const r of group.removed) lines.push(`  - ${describe(group.category, r)}`);
  }
  return `${lines.join('\n')}\n`;
}

/** CLI: `compare BEFORE AFTER`. Returns the process exit code. */
export function runCompare(argv, stdout = process.stdout, stderr = process.stderr) {
  const paths = argv.filter((a) => a !== '--');
  if (paths.length !== 2) {
    stderr.write('usage: compare BEFORE/results.json AFTER/results.json\n');
    return 2;
  }
  let comparison;
  try {
    const [before, after] = paths.map((p) => JSON.parse(readFileSync(p, 'utf8')));
    comparison = compareResults(before, after);
  } catch (error) {
    // Unreadable input (a filesystem error carries a `code`), invalid JSON or a
    // wrong shape is an input error; anything else is a bug and should surface.
    const inputError =
      error instanceof ResultsShapeError ||
      error instanceof SyntaxError ||
      typeof error.code === 'string';
    if (!inputError) throw error;
    stderr.write(`cannot compare: ${error.message}\n`);
    return 2;
  }
  stdout.write(formatReport(comparison));
  return comparison.equal ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCompare(process.argv.slice(2));
}
